import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile, example } from '../modules.mjs';
import { preview } from '../preview.mjs';
import { along, curve } from '../draw.mjs';

test('the preview is the opening of the music, the same every time', () => {
  const a = preview(compile(example())), b = preview(compile(example()));
  assert.ok(a.chords.length && a.notes.length && a.weather.length);
  assert.deepEqual(a, b);
  const A_MINOR = new Set([9, 11, 0, 2, 4, 5, 7]);
  for (const c of a.chords) for (const n of c.notes) assert.ok(A_MINOR.has(Math.round(n) % 12), `${n} is in key`);
});

test('a different seed opens differently', () => {
  const r = example(); r.seed = 8;
  assert.notDeepEqual(preview(compile(r)).notes, preview(compile(example())).notes);
});

test('a line is evenly spaced dots from port to port', () => {
  const pts = along(curve([0, 0], [300, 120]));
  assert.deepEqual(pts[0], [0, 0]);
  assert.ok(Math.hypot(pts.at(-1)[0] - 300, pts.at(-1)[1] - 120) < 0.01);
  const gaps = pts.slice(1).map(([x, y], i) => Math.hypot(x - pts[i][0], y - pts[i][1]));
  assert.ok(Math.max(...gaps) - Math.min(...gaps) < 1);
});
