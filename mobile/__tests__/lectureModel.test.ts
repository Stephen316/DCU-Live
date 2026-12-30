import { CancellationRules, CancellationStatus } from '../src/core/cancellation';
import { makeDeadline } from '../src/core/deadline';
import { createServices } from '../src/data/services';
import { MemoryKV } from '../src/data/storage';
import { LectureModel } from '../src/features/lecture/LectureModel';
import { at, event } from './helpers';

const lecture = event('EEG1001[1]OC/L1/01', at(2026, 9, 23, 9), at(2026, 9, 23, 11), { id: 'lec' });

async function setup() {
  const services = await createServices({ kv: new MemoryKV(), secrets: { get: async () => null, set: async () => {}, remove: async () => {} }, env: {}, alerts: null });
  return { services, model: new LectureModel(services, lecture) };
}

describe('Class page', () => {
  test('a report that goes through clears the failure shown for the one before', async () => {
    const { services, model } = await setup();
    const submit = services.cancellations.submit.bind(services.cancellations);
    services.cancellations.submit = async () => { throw new Error('offline'); };
    await model.report('cancelled');
    expect(model.errorText).toBe("Couldn't send that report.");

    services.cancellations.submit = submit;
    await model.report('cancelled');
    expect(model.errorText).toBeNull();
    expect(model.status.myStance).toBe('cancelled');
  });

  test("the tour ending on the page takes its practice report with it, so the real ones that follow are the student's own", async () => {
    const { services, model } = await setup();
    model.setPractice(true);
    await model.report('cancelled');
    expect(model.status.myStance).toBe('cancelled');

    // Skipped mid-way: the pretend report goes, and nothing was sent.
    model.setPractice(false);
    expect(model.status.myStance).toBeNull();

    await model.report('on');
    expect(model.status.myStance).toBe('on');
    await model.withdrawReport();
    const key = CancellationRules.eventKey(lecture);
    expect(await services.cancellations.tallies([key])).toEqual([]);
    expect(model.status.myStance).toBeNull();
  });

  describe('with no signal', () => {
    const down = async () => { throw new Error('offline'); };
    const due = new Date(Date.now() + 3 * 86_400_000);
    const key = CancellationRules.eventKey(lecture);

    test('a cancelled class stays cancelled, and the page says it may be out of date', async () => {
      const { services } = await setup();
      services.verdicts.verdicts = down;
      services.cancellations.tallies = down;
      const model = new LectureModel(services, lecture, [], { current: new CancellationStatus(4, 1, 'cancelled', { eventKey: key, state: 'cancelled' }) });
      await model.load();
      expect(model.status.verdict?.state).toBe('cancelled');
      expect(model.status.reportCount).toBe(4);
      expect(model.statusUnchecked).toBe(true);
    });

    test('a report sent on the page outlives a timetable refresh', async () => {
      const { services } = await setup();
      const seen = { current: CancellationStatus.none };
      await new LectureModel(services, lecture, [], seen).report('cancelled');
      expect(new LectureModel(services, lecture, [], seen).status.myStance).toBe('cancelled');
    });

    test('a verdict since withdrawn does clear once the server answers', async () => {
      const { services } = await setup();
      const model = new LectureModel(services, lecture, [], { current: new CancellationStatus(0, 0, null, { eventKey: key, state: 'cancelled' }) });
      await model.load();
      expect(model.status.verdict).toBeNull();
      expect(model.statusUnchecked).toBe(false);
    });

    test('a deadline that failed to delete stays, and one that failed to add does not', async () => {
      const { services } = await setup();
      const mine = makeDeadline({ moduleKey: 'EEG1001', title: 'Mine', due, submitterID: services.reporter.current, isMine: true });
      const model = new LectureModel(services, lecture, [mine]);
      services.deadlines.withdraw = down;
      services.deadlines.submit = down;
      services.deadlines.deadlinesForModule = down;
      await model.removeDeadline(mine);
      expect(model.deadlines.map((d) => d.title)).toEqual(['Mine']);
      expect(model.errorText).toBe("Couldn't remove that deadline.");
      await model.addDeadline({ title: 'Ghost', kind: 'assignment', due, gradeWeight: 0 });
      expect(model.deadlines.map((d) => d.title)).toEqual(['Mine']);
      expect(model.errorText).toBe("Couldn't share that deadline.");
    });

    test("switching sides, when only the first half gets through, shows no report rather than the old one", async () => {
      const { services, model } = await setup();
      await model.report('cancelled');
      services.cancellations.submit = down;
      await model.report('on');
      expect(await services.cancellations.tallies([key])).toEqual([]);
      expect(model.status.myStance).toBeNull();
      expect(model.status.reportCount).toBe(0);
      expect(model.errorText).toBe("Your earlier report was taken back, but the new one didn't send. Try again.");
    });
  });
});
