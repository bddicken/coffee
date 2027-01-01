import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { finishMaterial } from './materials.js';
import { buildOcclusion, triangles, walls } from './occlusion.js';

test('adds finishes to shared materials and keeps authored ones', () => {
  const steel = finishMaterial(new THREE.MeshStandardMaterial({ name: 'stainless_brushed.001', metalness: 1, roughness: 0.3 }));
  assert.ok(steel.isMeshPhysicalMaterial && 'PHYSICAL' in steel.defines);
  assert.equal(steel.roughness, 0.3);
  assert.ok(steel.anisotropy > 0 && steel.userData.worldGrain);
  assert.equal(steel.clone().userData.worldGrain, true);

  const authored = finishMaterial(new THREE.MeshPhysicalMaterial({ name: 'gauge_face', clearcoat: 0.2 }));
  assert.equal(authored.clearcoat, 0.2);
  const other = new THREE.MeshStandardMaterial({ name: 'ceramic' });
  assert.equal(finishMaterial(other), other);
  const dial = new THREE.MeshStandardMaterial({ name: 'gauge_face' });
  assert.equal(finishMaterial(dial, true, true), dial);

  const key = (emissiveIntensity) => finishMaterial(new THREE.MeshStandardMaterial({ name: 'display_red', emissive: 0xff2a1a, emissiveIntensity })).emissiveIntensity;
  assert.equal(key(10), key(0.5));

  const tint = (name) => finishMaterial(new THREE.MeshStandardMaterial({ name, color: new THREE.Color(0.5, 0.5, 0.5) })).color.b;
  assert.ok(tint('brass') < 0.5);
  assert.equal(tint('brass_nickel'), 0.5);
});

test('fills the occupancy grid across large and sliver triangles', () => {
  const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0.02, 0, 1, 1, 1, 1], 3));
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial());
  mesh.position.x = 5;
  mesh.updateMatrixWorld();
  const { texture, cell, origin } = buildOcclusion(mesh, new THREE.Box3().setFromObject(mesh), 20);
  const { data, width, height } = texture.image;
  const at = (x, y, z) => data[((Math.floor((z - origin.z) / cell) * height + Math.floor((y - origin.y) / cell)) * width + Math.floor((x - origin.x) / cell)) * 2];
  assert.equal(at(5.3, 0.3, 0), 255);
  assert.equal(at(5.5, 0.5, 1), 255);
  assert.equal(at(5.8, 0.8, 0), 0);
});

test('counts the walls around a point inside a single-sided shell', () => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
  mesh.position.x = 5;
  mesh.updateMatrixWorld();
  const tris = triangles([mesh]);
  assert.equal(walls(tris, new THREE.Vector3(5.1, 0.2, -0.1)), 6);
  assert.equal(walls(tris, new THREE.Vector3(6, 0, 0)), 1);
});
