import { test } from 'node:test';
import assert from 'node:assert/strict';
import { schedule, buildFlows } from './flow.js';

test('chained flows start in turn and share the time budget', () => {
  const flow = (kind, after, len = 2) => ({ kind, after, level: [0, 1], points: [[0, 0, 0], [len, 0, 0]] });
  const [a, b, c, d] = schedule([flow('pipe', null), flow('stream', 0), flow('fill', 1), flow('pipe', null, 1)], 3);
  assert.equal(a.start, 0);
  assert.equal(d.start, 0);
  assert.ok(Math.abs(b.start - a.span) < 1e-9);
  assert.ok(Math.abs(c.start - 3) < 1e-9);
  assert.ok(d.span < a.span);
});

test('fluid stops where a spout turns solid and jets stop at the surface below', () => {
  const flow = (kind, after, points, extra) => ({ type: 'coffee', kind, after, in: [], diameter: 0.006, points, ...extra });
  const { group } = buildFlows([
    flow('pipe', null, [[0, 0.3, 0], [0, 0.25, 0], [0, 0.2, 0]], { in: ['spout'] }),
    flow('pipe', 0, [[0, 0.2, 0], [0.02, 0.18, 0]], { in: ['spout'] }),
    flow('jet', 1, [[0, 0.15, 0], [0, 0.05, 0]], { floor: { y: 0.12 } }),
  ], {}, () => [], () => true, () => 0.22);
  const lens = group.children.map((m) => m.material.uniforms.uLen.value);
  assert.equal(lens.length, 3);
  assert.ok(Math.abs(lens[0] - 0.05) < 1e-6);
  assert.ok(Math.abs(lens[2] - 0.03) < 1e-6);
});
