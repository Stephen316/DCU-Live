import assert from 'node:assert/strict';
import { appendFileSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

const root = resolve(process.argv[2] ?? '../build/ci/mobile-web');
const html = readFileSync(resolve(root, 'index.html'), 'utf8');
const scripts = [...html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["']/gi)].map(match => match[1]);
assert(scripts.length, 'No startup scripts in index.html');
const bytes = scripts.reduce((total, src) => {
  const path = new URL(src, 'https://local.invalid/').pathname;
  const start = path.indexOf('/_expo/');
  assert(start >= 0, 'Unexpected startup script: ' + src);
  return total + gzipSync(readFileSync(resolve(root, path.slice(start + 1)))).length;
}, 0);
const assets = resolve(root, 'assets');
const fonts = readdirSync(assets, { recursive: true }).filter(file => /\.(ttf|woff2?|otf)$/i.test(file));
assert(fonts.length, 'Missing app fonts');
const fontBytes = fonts.reduce((total, font) => total + readFileSync(resolve(assets, font)).length, 0);

// Leave headroom over the 431 KB entry and 16 KB icon subset. Lazy chunks are excluded.
for (const [label, size, limit] of [['Startup JS (gzip)', bytes, 500000], ['Bundled fonts', fontBytes, 40000]]) {
  const message = label + ': ' + size + ' bytes (limit ' + limit + ')';
  console.log(message);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, '- ' + message + '\n');
  if (size > limit) {
    console.error('Bundle budget exceeded: ' + message);
    process.exitCode = 1;
  }
}
