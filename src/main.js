import { loadCatalog, loadEntry, resolveLayers, resolveViews, renderMarkdown } from './data.js';
import { createViewer } from './viewer.js';
import { flowStyle } from './flow.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter(Boolean));
  return node;
};
const button = (text, onclick, props = {}) => el('button', { textContent: text, onclick, ...props });

async function start() {
  const catalog = await loadCatalog();
  const wanted = new URLSearchParams(location.search).get('entry');
  const entry = catalog.find((e) => e.id === wanted) ?? catalog[0];
  document.title = `${entry.title} · Coffee Guide`;
  $('title').textContent = entry.title;
  $('title').title = entry.subtitle ?? '';
  if (catalog.length > 1) {
    const sel = $('entries');
    sel.append(...catalog.map((e) => el('option', { value: e.id, textContent: e.title, selected: e.id === entry.id })));
    sel.onchange = () => { location.search = `?entry=${encodeURIComponent(sel.value)}`; };
    sel.hidden = false;
    $('title').hidden = true;
  }

  const { modelUrl, manifest, walkthrough } = await loadEntry(entry.id);
  const viewer = await createViewer($('stage'), { modelUrl, components: manifest.components, layers: manifest.layers }, {
    onProgress: (p) => { $('status').textContent = `Loading model… ${Math.round(p * 100)}%`; },
    onSelect: (c) => {
      $('info').hidden = !c;
      $('panel').hidden = !c && $('tour').hidden;
      if (!c) return;
      $('info-title').textContent = c.label;
      $('info-body').textContent = c.description;
    },
  });

  const layers = resolveLayers(manifest.layers, viewer.components);
  const views = resolveViews(manifest.views, layers).filter((v) => !v.below || viewer.hasBelow);
  const outer = layers.find((l) => l.shell)?.id;
  const steps = walkthrough.steps;
  let viewIndex = 0, stepIndex = -1;

  function sync() {
    const step = steps[stepIndex], view = views[viewIndex];
    [...$('views').children].forEach((b, i) => b.setAttribute('aria-pressed', i === viewIndex));
    if (!step) return viewer.setView({ isVisible: view.isVisible, below: view.open, xray: view.xray });
    const shown = new Set(step.layers ?? layers.filter((l) => !l.shell).map((l) => l.id));
    // Only the outermost shell layer counts, so hiding insulation alone keeps the machine assembled.
    viewer.setView({ isVisible: (c) => shown.has(c.layer), step, below: !!outer && !shown.has(outer) });
  }
  function show(i) {
    // Choosing the current view again recenters it.
    const reframe = views[i].framed || views[viewIndex].framed || i === viewIndex;
    viewIndex = i;
    sync();
    if (reframe) views[i].below ? viewer.showAll() : views[i].framed ? viewer.frameShown() : viewer.home();
  }
  $('views').append(...views.map((v, i) => button(v.label, () => show(i))));
  $('views').hidden = views.length < 2;
  $('start').hidden = !steps.length;
  $('start').title = walkthrough.title;
  $('start').onclick = () => goTo(0);
  $('info-close').onclick = () => viewer.select(null);

  function updateInset() {
    const touring = stepIndex >= 0, narrow = innerWidth <= 760;
    const r = $('panel').getBoundingClientRect();
    viewer.setInset({
      left: 0, top: 0,
      right: touring && !narrow ? innerWidth - r.left : 0,
      bottom: touring ? (narrow ? innerHeight - r.top : 0) : innerHeight - $('dock').getBoundingClientRect().top,
    });
  }

  function goTo(i) {
    stepIndex = Math.max(-1, Math.min(steps.length - 1, i));
    renderTour();
    viewer.select(null);
    updateInset();
    const step = steps[stepIndex];
    if (!step) viewIndex = 0;
    sync();
    step ? viewer.focus(step) : viewer.home();
    (step ? $('tour').querySelector('.primary') : $('start')).focus({ preventScroll: true });
  }

  const reading = (label, value) => value && el('div', {}, el('dt', { textContent: label }), el('dd', { textContent: value }));

  function renderTour() {
    const step = steps[stepIndex], tour = $('tour');
    tour.hidden = !step;
    $('dock').hidden = !!step;
    if (!step) return tour.replaceChildren();
    const last = stepIndex === steps.length - 1;
    const types = [...new Set(step.flows.map((f) => f.type))];
    tour.replaceChildren(
      button('×', () => goTo(-1), { className: 'close', ariaLabel: 'Exit walkthrough' }),
      el('div', { className: 'step' },
        el('h2', { textContent: step.title }),
        el('dl', { className: 'readings' }, reading('Pressure', step.pressure), reading('Temperature', step.temperature)),
        el('div', { className: 'prose', innerHTML: renderMarkdown(step.body) }),
        el('ul', { className: 'legend' }, ...types.map((t) => {
          const { color, label } = flowStyle(t);
          return el('li', {}, el('i', { style: `background:${color}` }), label);
        })),
      ),
      el('div', { className: 'nav' },
        button('‹', () => goTo(stepIndex - 1), { className: 'prev', disabled: stepIndex === 0, ariaLabel: 'Previous step' }),
        el('span', { className: 'count', textContent: `${stepIndex + 1} / ${steps.length}`, ariaLabel: `Step ${stepIndex + 1} of ${steps.length}` }),
        button(last ? 'Finish' : 'Next', () => goTo(last ? -1 : stepIndex + 1), { className: 'primary' }),
      ),
      el('progress', { max: steps.length, value: stepIndex + 1, ariaHidden: 'true' }),
    );
  }

  addEventListener('keydown', (e) => {
    if (e.target.matches('select')) return;
    if (e.key === 'Escape') $('info').hidden && stepIndex >= 0 ? goTo(-1) : viewer.select(null);
    if (stepIndex < 0) return;
    if (e.key === 'ArrowRight' && stepIndex < steps.length - 1) goTo(stepIndex + 1);
    if (e.key === 'ArrowLeft' && stepIndex > 0) goTo(stepIndex - 1);
  });
  addEventListener('resize', updateInset);

  $('status').hidden = true;
  $('ui').hidden = false;
  updateInset();
  sync();
  viewer.home(true);
}

start().catch((err) => {
  console.error(err);
  $('status').hidden = false;
  $('status').textContent = `Something went wrong: ${err.message}`;
});
