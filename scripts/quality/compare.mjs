import { readFileSync, writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';

const folder = new URL('../../build/ci/screenshots/', import.meta.url);
const read = file => PNG.sync.read(readFileSync(new URL(file, folder)));
for (const name of ['phone', 'desktop']) {
  const base = read('base/' + name + '.png');
  const current = read(name + '.png');
  const { width, height } = current;
  const diff = new PNG({ width, height });
  const changed = pixelmatch(base.data, current.data, diff.data, width, height, { threshold: 0.1 });
  const ratio = changed / (width * height);
  console.log(name + ' changed ' + (100 * ratio).toFixed(3) + '%');
  if (ratio > 0.005) {
    writeFileSync(new URL(name + '-diff.png', folder), PNG.sync.write(diff));
    console.error('Visual change exceeds 0.5%. Review the screenshot artifact.');
    process.exitCode = 1;
  }
}
