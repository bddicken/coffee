import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { track, aim, advance, planMotion } from './motion.js';

test('a part toggled mid-flight turns around from where it is', () => {
  const t = track(1);
  aim(t, 0, 0.2);
  advance(t, 0.7, 1);
  assert.ok(Math.abs(t.v - 0.5) < 1e-9);
  aim(t, 1, 0.4);
  advance(t, 0.25, 1);
  assert.ok(Math.abs(t.v - 0.75) < 1e-9);
  advance(t, 1, 1);
  assert.equal(advance(t, 0.1, 1), false);
});

test('panels leave outward and carry what is mounted on them', () => {
  const part = (...b) => ({ box: new THREE.Box3(new THREE.Vector3(...b.slice(0, 3)), new THREE.Vector3(...b.slice(3))), panel: true, layer: 's' });
  const left = part(-0.5, 0, -0.3, -0.49, 0.6, 0.3), top = part(-0.5, 0.59, -0.3, 0.5, 0.6, 0.3), knob = part(-0.55, 0.2, 0, -0.5, 0.25, 0.05);
  planMotion([knob, left, top], new THREE.Box3());
  assert.ok(left.offset.x < 0 && top.offset.y > 0 && top.offset.x === 0);
  assert.ok(knob.offset.equals(left.offset) && knob.order === left.order);
});
