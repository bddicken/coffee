import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseManifest, parseWalkthrough, resolveLayers, renderMarkdown } from './data.js';

test('parses walkthrough steps, fields and prose', () => {
  const w = parseWalkthrough(`# Title\n\nIntro\n\n## Heat\n\nSome **text**.\n\n- a normal bullet\n\n- **Pressure:** 3 → 9 bar\n- Temperature: 93 °C\n- Components: \`a\`, b\n- Layers: inner\n- Camera: [1, 2, 3] -> [0, -0.5, 0]\n- Flow (hot): [0, 0, 0], [0.1, 2e-1, -3]\n\n## Bare\n\nOnly prose.`);
  assert.equal(w.title, 'Title');
  assert.equal(w.intro, 'Intro');
  assert.deepEqual(w.steps[0], {
    title: 'Heat', body: 'Some **text**.\n\n- a normal bullet', pressure: '3 → 9 bar', temperature: '93 °C',
    components: ['a', 'b'], layers: ['inner'], camera: { position: [1, 2, 3], target: [0, -0.5, 0] },
    flows: [{ type: 'hot', points: [[0, 0, 0], [0.1, 0.2, -3]] }],
  });
  assert.equal(w.steps[1].layers, null);
  assert.equal(renderMarkdown('<b> *x*'), '<p>&lt;b&gt; <em>x</em></p>');
});

test('infers the shell layer for a bare manifest array', () => {
  const { components, layers } = parseManifest([{ id: 'a', layer: 'core' }, { id: 'b', layer: 'exterior' }]);
  assert.deepEqual(resolveLayers(layers, components).filter((l) => l.shell).map((l) => l.id), ['exterior']);
});

test('every entry walkthrough references known components and layers', () => {
  const read = (p) => readFileSync(new URL(`../public/entries/${p}`, import.meta.url), 'utf8');
  for (const { id } of JSON.parse(read('index.json'))) {
    const m = parseManifest(JSON.parse(read(`${id}/manifest.json`)));
    const ids = new Set(m.components.map((c) => c.id));
    const layers = new Set(resolveLayers(m.layers, m.components).map((l) => l.id));
    for (const s of parseWalkthrough(read(`${id}/walkthrough.md`)).steps) {
      for (const c of s.components) assert.ok(ids.has(c), `${id} / ${s.title}: unknown component ${c}`);
      for (const l of s.layers ?? []) assert.ok(layers.has(l), `${id} / ${s.title}: unknown layer ${l}`);
    }
  }
});
