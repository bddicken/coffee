import * as THREE from 'three';

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// A value that travels linearly between 0 and 1 and can turn around anywhere on the way.
export const track = (v = 1) => ({ v, to: v, wait: 0 });
export function aim(t, to, wait = 0) {
  if (t.to === to) return;
  t.to = to;
  // Mid-flight reversals respond at once.
  t.wait = t.v === 0 || t.v === 1 ? wait : 0;
}
export function advance(t, dt, seconds) {
  if (t.v === t.to) return false;
  if (dt <= t.wait) { t.wait -= dt; return true; }
  const step = (dt - t.wait) / seconds;
  t.wait = 0;
  t.v = t.to > t.v ? Math.min(t.to, t.v + step) : Math.max(t.to, t.v - step);
  return true;
}

// Panels travel while still solid and fade near the far end; other parts fade throughout.
export const pose = (v, panel) => ({
  away: (1 - v) ** 2,
  opacity: panel ? smooth(0, 0.6, v) : smooth(0, 0.85, v),
});

const area = (s) => { const d = s.toArray().sort((a, b) => b - a); return d[0] * d[1]; };

// Where each part goes when hidden. `parts` are { box, panel }; fills in `offset` and `order` (0 = first out, last in).
export function planMotion(parts, bounds) {
  // Measure from the shell itself, so handles sticking out of it do not skew the directions.
  const shell = new THREE.Box3();
  for (const p of parts) if (p.panel) shell.union(p.box);
  if (shell.isEmpty()) shell.copy(bounds);
  const center = shell.getCenter(new THREE.Vector3()), half = shell.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  const radius = half.length();
  const info = parts.map((p) => ({ p, c: p.box.getCenter(new THREE.Vector3()), s: p.box.getSize(new THREE.Vector3()) }));
  const hosts = [];
  for (const i of info.filter((i) => i.p.panel).sort((a, b) => area(b.s) - area(a.s))) {
    // Knobs, badges and keys ride along with the panel they are mounted on.
    const near = i.p.box.clone().expandByScalar(radius * 0.02);
    const vol = (b) => { const d = b.getSize(new THREE.Vector3()); return d.x * d.y * d.z; };
    const grip = (h) => vol(near.clone().intersect(h.p.box.clone().expandByScalar(radius * 0.01)));
    const host = area(i.s) < radius * radius * 0.12 && hosts
      .filter((h) => h.p.layer === i.p.layer && area(h.s) > area(i.s) * 3 && near.intersectsBox(h.p.box))
      .sort((a, b) => grip(b) - grip(a))[0];
    if (host) { Object.assign(i.p, { offset: host.p.offset, order: host.p.order }); continue; }
    hosts.push(i);
    const rel = i.c.clone().sub(center).divide(half);
    const s = i.s.toArray(), r = rel.toArray();
    const thin = s.indexOf(Math.min(...s));
    const dir = new THREE.Vector3();
    const side = Math.abs(r[0]) > Math.abs(r[2]) ? 0 : 2;
    if (s[thin] < Math.max(...s) * 0.15 && Math.abs(r[thin]) > 0.15) dir.setComponent(thin, Math.sign(r[thin]));
    else if (Math.abs(r[side]) > 0.45) dir.setComponent(side, Math.sign(r[side]));
    else dir.y = 1;
    // Nothing sinks through the counter.
    if (dir.y < 0) dir.set(0, 0, 1);
    const travel = radius * (i.p.outer === false ? 0.12 : 0.4);
    i.p.offset = dir.multiplyScalar(travel);
    if (i.p.offset.y === 0 && i.p.outer !== false) i.p.offset.y = travel * 0.12;
    // Top first, then around the body.
    i.p.order = THREE.MathUtils.clamp(0.5 - rel.y * 0.4 + rel.x * 0.1, 0, 1);
  }
  for (const { p, c, s } of info) {
    if (p.panel) continue;
    const out = c.clone().sub(center);
    out.y = Math.max(out.y, 0) + radius * 0.5;
    p.offset = out.normalize().multiplyScalar(Math.min(radius * 0.06, s.length() * 0.25));
    p.order = THREE.MathUtils.clamp(0.5 + ((c.x - center.x) / half.x) * 0.5, 0, 1);
  }
  return parts;
}
