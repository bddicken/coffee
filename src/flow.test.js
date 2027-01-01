import { test } from 'node:test';
import assert from 'node:assert/strict';
import { schedule } from './flow.js';

test('chained flows start in turn and share the time budget', () => {
  const flow = (kind, after, len = 2) => ({ kind, after, level: [0, 1], points: [[0, 0, 0], [len, 0, 0]] });
  const [a, b, c, d] = schedule([flow('pipe', null), flow('stream', 0), flow('fill', 1), flow('pipe', null, 1)], 3);
  assert.equal(a.start, 0);
  assert.equal(d.start, 0);
  assert.ok(Math.abs(b.start - a.span) < 1e-9);
  assert.ok(Math.abs(c.start - 3) < 1e-9);
  assert.ok(d.span < a.span);
});
