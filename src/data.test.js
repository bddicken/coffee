import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseManifest, parseWalkthrough, resolveLayers, resolveViews, renderMarkdown } from './data.js';

test('parses walkthrough steps, fields and prose', () => {
  const w = parseWalkthrough(`# Title\n\nIntro\n\n## Heat\n\nSome **text**.\n\n- a normal bullet\n\n- **Pressure:** 3 → 9 bar\n- Temperature: 93 °C\n- Components: \`a\`, b\n- Layers: inner\n- Camera: [1, 2, 3] -> [0, -0.5, 0]\n- Flow (hot): [0, 0, 0], [0.1, 2e-1, -3]\n- Flow (cold kind=fill d=90 in=a,b after=0 level=0.2-0.8): [0, 0, 0], [1, 0, 0]\n\n## Bare\n\nOnly prose.`);
  assert.equal(w.title, 'Title');
  assert.equal(w.intro, 'Intro');
  assert.deepEqual(w.steps[0], {
    title: 'Heat', body: 'Some **text**.\n\n- a normal bullet', pressure: '3 → 9 bar', temperature: '93 °C',
    components: ['a', 'b'], layers: ['inner'], camera: { position: [1, 2, 3], target: [0, -0.5, 0] },
    flows: [
      { type: 'hot', points: [[0, 0, 0], [0.1, 0.2, -3]], kind: 'pipe', diameter: 0.008, in: [], after: null, level: [1, 1] },
      { type: 'cold', points: [[0, 0, 0], [1, 0, 0]], kind: 'fill', diameter: 0.09, in: ['a', 'b'], after: 0, level: [0.2, 0.8] },
    ],
  });
  assert.equal(w.steps[1].layers, null);
  assert.equal(renderMarkdown('<b> *x*'), '<p>&lt;b&gt; <em>x</em></p>');
});

test('infers the shell layer for a bare manifest array', () => {
  const { components, layers } = parseManifest([{ id: 'a', layer: 'core' }, { id: 'b', layer: 'exterior' }]);
  const resolved = resolveLayers(layers, components);
  assert.deepEqual(resolved.filter((l) => l.shell).map((l) => l.id), ['exterior']);
  const [closed, open] = resolveViews([], resolved);
  assert.ok(closed.isVisible(components[1]) && !closed.open);
  assert.ok(open.open && open.isVisible(components[0]) && !open.isVisible(components[1]));
});

test('every entry walkthrough references known components and layers', () => {
  const read = (p) => readFileSync(new URL(`../public/entries/${p}`, import.meta.url), 'utf8');
  for (const { id } of JSON.parse(read('index.json'))) {
    const m = parseManifest(JSON.parse(read(`${id}/manifest.json`)));
    const ids = new Set(m.components.map((c) => c.id));
    const layers = new Set(resolveLayers(m.layers, m.components).map((l) => l.id));
    const known = new Set([...ids, ...layers, ...m.components.map((c) => c.subassembly)]);
    for (const v of m.views) for (const k of [...(v.show ?? []), ...(v.hide ?? []), ...(v.xray ?? [])]) assert.ok(known.has(k), `${id} / ${v.label}: unknown ${k}`);
    for (const s of parseWalkthrough(read(`${id}/walkthrough.md`)).steps) {
      s.flows.forEach((f, i) => assert.ok(f.after === null || (f.after >= 0 && f.after < i), `${id} / ${s.title}: flow ${i} follows ${f.after}`));
      for (const c of [...s.components, ...s.flows.flatMap((f) => f.in)]) assert.ok(ids.has(c), `${id} / ${s.title}: unknown component ${c}`);
      for (const l of s.layers ?? []) assert.ok(layers.has(l), `${id} / ${s.title}: unknown layer ${l}`);
    }
  }
});
