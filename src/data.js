// All knowledge of the on-disk data formats lives here. See README.md for the spec.

const BASE = `${import.meta.env?.BASE_URL ?? '/'}entries/`;

export const humanize = (id) => String(id).replace(/[_-]+/g, ' ').replace(/^./, (c) => c.toUpperCase());

async function get(path, as = 'json') {
  const res = await fetch(BASE + path);
  if (!res.ok) throw new Error(`Could not load ${path} (${res.status})`);
  return res[as]();
}

export const loadCatalog = () => get('index.json');

export async function loadEntry(id) {
  const [manifest, walkthrough] = await Promise.all([
    get(`${id}/manifest.json`),
    get(`${id}/walkthrough.md`, 'text'),
  ]);
  return { modelUrl: `${BASE}${id}/${id}.glb`, manifest: parseManifest(manifest), walkthrough: parseWalkthrough(walkthrough) };
}

export function parseManifest(raw) {
  const components = (Array.isArray(raw) ? raw : raw.components).map(normalizeComponent);
  return { components, layers: raw.layers ?? [], views: raw.views ?? [] };
}

export const normalizeComponent = (c) => ({
  ...c,
  label: c.label || humanize(c.id),
  layer: c.layer || 'other',
  system: c.system || 'other',
  description: c.description || '',
});

// Declared layers first (outermost to innermost), then any undeclared ones in order of appearance.
export function resolveLayers(declared, components) {
  const layers = declared.map((l) => ({ label: humanize(l.id), shell: false, ...l }));
  for (const { layer } of components) {
    if (!layers.some((l) => l.id === layer)) layers.push({ id: layer, label: humanize(layer), shell: false });
  }
  if (!layers.some((l) => l.shell)) {
    const guess = layers.filter((l) => /shell|exterior|outer|body|panel|housing|casing|cover|enclosure/i.test(l.id));
    for (const l of guess.length ? guess : layers.slice(0, 1)) l.shell = true;
  }
  return layers;
}

// Stages of the control that peels the model back. Without declared views, each shell layer comes off in turn.
export function resolveViews(declared, layers) {
  const shells = layers.filter((l) => l.shell).map((l) => l.id);
  const views = declared.length ? declared : [
    { label: 'Exterior' },
    ...shells.map((id, i) => ({ label: i ? `No ${layers.find((l) => l.id === id).label.toLowerCase()}` : 'Inside', hide: shells.slice(0, i + 1) })),
  ];
  const among = (list, c) => list.includes(c.id) || list.includes(c.layer) || list.includes(c.subassembly);
  return views.map(({ label, show, hide = [], xray = [], below = false }) => ({
    label, xray, below, framed: !!show || below,
    open: !!show || hide.includes(shells[0]),
    isVisible: (c) => (!show || among(show, c)) && !among(hide, c),
  }));
}

const FIELD = /^\s*[-*]\s*\**\s*(pressure|temperature|components|layers|camera|flow)\s*(?:\(([^)]*)\))?\s*\**\s*:\s*\**\s*(.*)$/i;
const list = (s) => s.split(',').map((v) => v.replace(/`/g, '').trim()).filter(Boolean);
const points = (s) => [...s.matchAll(/[[(]\s*([-\d.eE+]+)\s*,\s*([-\d.eE+]+)\s*,\s*([-\d.eE+]+)\s*[\])]/g)].map((m) => m.slice(1).map(Number));

const DIAMETER = { pipe: 8, stream: 3, jet: 4, spread: 50, fill: 100, heat: 20 };

// `cold kind=stream d=6 in=a,b after=0 level=0.2-0.8`. Diameters are millimeters in the file and meters here.
function parseFlow(spec, pts) {
  const [type = 'cold', ...attrs] = (spec || '').trim().split(/\s+/).filter(Boolean);
  const a = Object.fromEntries(attrs.map((s) => s.split('=')));
  const kind = a.kind in DIAMETER ? a.kind : type.toLowerCase() === 'heat' ? 'heat' : 'pipe';
  const [from, to = from] = (a.level ?? '1').split('-').map(Number);
  return {
    type: type.toLowerCase(), points: pts, kind, diameter: (Number(a.d) || DIAMETER[kind]) / 1000,
    in: list(a.in ?? ''), after: a.after === undefined ? null : Number(a.after), level: [from, to],
  };
}

export function parseWalkthrough(md) {
  const [intro, ...sections] = md.replace(/\r/g, '').split(/^##\s+/m);
  const steps = sections.map((section) => {
    const [title, ...lines] = section.split('\n');
    const step = { title: title.trim(), body: '', components: [], layers: null, camera: null, flows: [] };
    const body = [];
    for (const line of lines) {
      const m = line.match(FIELD);
      if (!m) { body.push(line); continue; }
      const [, key, type, value] = m;
      switch (key.toLowerCase()) {
        case 'components': step.components = list(value); break;
        case 'layers': step.layers = list(value); break;
        case 'camera': {
          const [position, target] = points(value);
          if (target) step.camera = { position, target };
          break;
        }
        case 'flow': {
          const pts = points(value);
          if (pts.length > 1) step.flows.push(parseFlow(type, pts));
          break;
        }
        default: step[key.toLowerCase()] = value.trim();
      }
    }
    step.body = body.join('\n').trim();
    return step;
  });
  return {
    title: intro.match(/^#\s+(.+)$/m)?.[1].trim() || 'Walkthrough',
    intro: intro.replace(/^#\s+.+$/m, '').trim(),
    steps,
  };
}

const escape = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const inline = (s) => escape(s)
  .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
  .replace(/\*(.+?)\*/g, '<em>$1</em>')
  .replace(/`(.+?)`/g, '<code>$1</code>');

export const renderMarkdown = (md) => md.split(/\n\s*\n/).filter((b) => b.trim()).map((block) => {
  const lines = block.trim().split('\n');
  if (lines.every((l) => /^\s*[-*]\s/.test(l))) return `<ul>${lines.map((l) => `<li>${inline(l.replace(/^\s*[-*]\s+/, ''))}</li>`).join('')}</ul>`;
  return `<p>${inline(lines.join(' '))}</p>`;
}).join('');
