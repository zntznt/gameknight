// The offline shelf only opens if every module the app imports is precached.
// A missing one is easy to overlook, since the HTTP cache or a second visit
// papers over it.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('every module reachable from app.js is in the service worker shell', () => {
  const shell = read('sw.js').match(/const SHELL = \[([\s\S]*?)\];/)[1];
  const seen = new Set(['app.js']);
  // A Set visits entries added mid-loop, so this walks the whole import graph.
  // ponytail: flat js/ folder and `from` imports only; resolve paths if that changes.
  for (const file of seen) {
    for (const [, dep] of read(`js/${file}`).matchAll(/\bfrom ['"]\.\/([^'"]+)['"]/g)) seen.add(dep);
  }
  assert.ok(seen.size > 1, 'found no imports, so the pattern above has rotted');
  const missing = [...seen].filter((file) => !shell.includes(`'./js/${file}'`));
  assert.deepEqual(missing, []);
});
