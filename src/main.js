import { loadCatalog, loadEntry, resolveLayers, renderMarkdown, humanize } from './data.js';
import { createViewer, flowStyle } from './viewer.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

async function start() {
  const catalog = await loadCatalog();
  const wanted = new URLSearchParams(location.search).get('entry');
  const entry = catalog.find((e) => e.id === wanted) ?? catalog[0];
  document.title = `${entry.title} · Coffee Guide`;
  $('title').textContent = entry.title;
  $('subtitle').textContent = entry.subtitle ?? '';
  if (catalog.length > 1) {
    const sel = $('entries');
    sel.append(...catalog.map((e) => el('option', { value: e.id, textContent: e.title, selected: e.id === entry.id })));
    sel.onchange = () => { location.search = `?entry=${encodeURIComponent(sel.value)}`; };
    sel.hidden = false;
  }

  const { modelUrl, manifest, walkthrough } = await loadEntry(entry.id);
  let layers = [];
  const layerLabel = (id) => layers.find((l) => l.id === id)?.label ?? id;

  const viewer = await createViewer($('stage'), { modelUrl, components: manifest.components }, {
    onProgress: (p) => { $('status').textContent = `Loading model… ${Math.round(p * 100)}%`; },
    onSelect: (c) => {
      $('info').hidden = !c;
      if (!c) return;
      $('info-meta').textContent = [c.subassembly && humanize(c.subassembly), humanize(c.system), layerLabel(c.layer)].filter(Boolean).join(' · ');
      $('info-title').textContent = c.label;
      $('info-body').textContent = c.description;
    },
  });

  layers = resolveLayers(manifest.layers, viewer.components);
  const systems = [...new Set(viewer.components.map((c) => c.system))];
  const shownLayers = new Set(layers.map((l) => l.id));
  const shownSystems = new Set(systems);
  const steps = walkthrough.steps;
  let stepIndex = -1;

  const toggles = [];
  function addToggle(parent, set, id, label) {
    const box = el('input', { type: 'checkbox', onchange: () => { box.checked ? set.add(id) : set.delete(id); sync(); } });
    toggles.push({ box, set, id });
    $(parent).append(el('label', {}, box, el('span', { textContent: label })));
  }
  layers.forEach((l) => addToggle('layers', shownLayers, l.id, l.label));
  systems.forEach((s) => addToggle('systems', shownSystems, s, humanize(s)));

  const isVisible = (c) => shownLayers.has(c.layer) && shownSystems.has(c.system);
  function sync() {
    for (const { box, set, id } of toggles) box.checked = set.has(id);
    const shell = layers.filter((l) => l.shell);
    $('exterior').setAttribute('aria-pressed', shell.every((l) => shownLayers.has(l.id)));
    $('strip').setAttribute('aria-pressed', shell.every((l) => !shownLayers.has(l.id)));
    // Only the outermost shell layer counts, so hiding insulation alone keeps the machine assembled.
    const below = shell.length > 0 && !shownLayers.has(shell[0].id);
    $('below').hidden = !(viewer.hasBelow && below && stepIndex < 0);
    viewer.setView({ isVisible, step: steps[stepIndex], below });
  }
  function showLayers(ids) {
    shownLayers.clear();
    ids.forEach((id) => shownLayers.add(id));
    sync();
  }
  const allLayers = layers.map((l) => l.id);
  const innerLayers = layers.filter((l) => !l.shell).map((l) => l.id);
  let viewingBelow = false;
  $('exterior').onclick = () => {
    showLayers(allLayers);
    if (viewingBelow) viewer.home();
    viewingBelow = false;
  };
  $('below').onclick = () => { viewingBelow = true; viewer.showAll(); };
  $('strip').onclick = () => showLayers(allLayers.filter((id) => shownLayers.has(id) && innerLayers.includes(id)));
  $('info-close').onclick = () => viewer.select(null);
  $('reset').onclick = () => {
    viewingBelow = false;
    stepIndex < 0 ? viewer.home() : viewer.focus(steps[stepIndex]);
  };

  function updateInset() {
    const left = $('controls').getBoundingClientRect();
    const tour = $('tour').hidden ? { left: innerWidth, top: innerHeight } : $('tour').getBoundingClientRect();
    viewer.setInset(innerWidth <= 760
      ? { left: 0, right: 0, top: left.bottom, bottom: innerHeight - tour.top }
      : { left: left.right, right: innerWidth - tour.left, top: 0, bottom: 0 });
  }

  function goTo(i) {
    stepIndex = Math.max(-1, Math.min(steps.length - 1, i));
    viewingBelow = false;
    viewer.select(null);
    renderTour();
    updateInset();
    systems.forEach((s) => shownSystems.add(s));
    const step = steps[stepIndex];
    showLayers(step ? step.layers ?? innerLayers : allLayers);
    step ? viewer.focus(step) : viewer.home();
    $('tour').querySelector('.primary').focus({ preventScroll: true });
  }

  const button = (text, onclick, props = {}) => el('button', { textContent: text, onclick, ...props });
  const reading = (label, value) => value && el('div', {}, el('dt', { textContent: label }), el('dd', { textContent: value }));

  function renderTour() {
    const tour = $('tour');
    tour.hidden = !steps.length;
    tour.classList.toggle('active', stepIndex >= 0);
    const step = steps[stepIndex];
    if (!step) {
      tour.replaceChildren(
        el('p', { className: 'eyebrow', textContent: `Walkthrough · ${steps.length} steps` }),
        el('h2', { textContent: walkthrough.title }),
        el('div', { className: 'prose', innerHTML: renderMarkdown(walkthrough.intro) }),
        button('Start walkthrough', () => goTo(0), { className: 'primary' }),
      );
      return;
    }
    const last = stepIndex === steps.length - 1;
    const prev = button('Previous', () => goTo(stepIndex - 1), { disabled: stepIndex === 0 });
    const next = button(last ? 'Finish' : 'Next', () => goTo(last ? -1 : stepIndex + 1), { className: 'primary' });
    const types = [...new Set(step.flows.map((f) => f.type))];
    tour.replaceChildren(
      button('×', () => goTo(-1), { className: 'close', ariaLabel: 'Exit walkthrough' }),
      el('p', { className: 'eyebrow', textContent: `Step ${stepIndex + 1} of ${steps.length}` }),
      el('div', { className: 'progress' }, ...steps.map((s, i) =>
        button('', () => goTo(i), { className: i <= stepIndex ? 'done' : '', ariaLabel: `Step ${i + 1}: ${s.title}`, title: s.title }))),
      el('div', { className: 'step' },
        el('h2', { textContent: step.title }),
        el('dl', { className: 'readings' }, ...[reading('Pressure', step.pressure), reading('Temperature', step.temperature)].filter(Boolean)),
        el('div', { className: 'prose', innerHTML: renderMarkdown(step.body) }),
        el('ul', { className: 'legend' }, ...types.map((t) => {
          const { color, label } = flowStyle(t);
          return el('li', {}, el('i', { style: `background:${color}` }), label);
        })),
      ),
      el('div', { className: 'nav' }, prev, next),
    );
  }

  addEventListener('keydown', (e) => {
    if (e.target.matches('select')) return;
    if (e.key === 'Escape') viewer.select(null);
    if (stepIndex < 0) return;
    if (e.key === 'ArrowRight' && stepIndex < steps.length - 1) goTo(stepIndex + 1);
    if (e.key === 'ArrowLeft' && stepIndex > 0) goTo(stepIndex - 1);
  });
  addEventListener('resize', updateInset);

  if (innerWidth <= 760) $('toggles').open = false;
  $('status').hidden = true;
  $('ui').hidden = false;
  renderTour();
  updateInset();
  sync();
  viewer.home(true);
}

start().catch((err) => {
  console.error(err);
  $('status').hidden = false;
  $('status').textContent = `Something went wrong: ${err.message}`;
});
