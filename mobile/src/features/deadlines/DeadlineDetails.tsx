import { Deadline } from '../../core/deadline';
import { useWeekModel } from '../../state/root';
import { DeadlineSheet } from './DeadlineRows';
import { DeadlinesModel } from './DeadlinesModel';

export function DeadlineDetails({ open, model, onClose }: {
  open: Deadline | null;
  model: DeadlinesModel;
  onClose: () => void;
}) {
  const week = useWeekModel();
  return (
    <DeadlineSheet
      deadline={open}
      moduleName={open ? week.moduleName(open.moduleKey) : ''}
      voting={!!open && model.voting(open)}
      voteError={model.voteFailure && model.voteFailure.id === open?.id ? model.voteFailure.message : null}
      standing={open ? model.standing(open) : null}
      isMine={open ? model.isMine(open) : false}
      moderation={model.moderation}
      completed={open ? model.isCompleted(open) : false}
      detailsProblem={open ? model.details.problem(open) : null}
      detailsReported={open ? model.details.reported.has(open.id) : false}
      onClose={onClose}
      actions={{
        onConfirm: () => open && void model.toggleConfirmation(open),
        onDispute: () => open && void model.toggleDispute(open),
        onEdit: (fields, details) => open && void model.edit(open, fields, details),
        onRename: (label) => open && void model.rename(open, label),
        onDelete: () => open && void model.remove(open),
        onReport: (reason) => open && void model.report(open, reason),
        onHideAuthor: () => open && void model.hideAuthor(open),
        onSaveDetails: (text) => open && void model.details.save(open, text),
        onReportDetails: () => open && void model.details.report(open),
        onVerify: () => open && void model.toggleVerified(open),
        onToggleCompleted: () => open && model.toggleCompleted(open),
      }}
    />
  );
}
