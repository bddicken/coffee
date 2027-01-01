import * as THREE from 'three';
import { LAYER, OVER, DEPTH } from './overlay.js';

// `color` is the legend swatch and the tint of fluid inside tubes; `body` is how the fluid looks in the open.
const FLOW_STYLES = {
  cold: { color: '#3d9df0', label: 'Cold water', body: '#a9cbe6', murk: 0.3 },
  hot: { color: '#f0643c', label: 'Hot water', body: '#e8cfc4', murk: 0.3, vapor: 1 },
  coffee: { color: '#c0702a', label: 'Coffee', body: '#4a1e06', murk: 1 },
  steam: { color: '#eef3fa', label: 'Steam', body: '#eef3fa', murk: 0.5 },
  heat: { color: '#ff9a2e', label: 'Heat', body: '#ff9a2e', murk: 0.8 },
  drain: { color: '#9c93c8', label: 'Drain', body: '#a09aa8', murk: 0.55 },
};
export const flowStyle = (type) => FLOW_STYLES[type] ?? { color: '#3cc8a0', label: type, body: '#3cc8a0', murk: 0.6 };

const v3 = (a) => new THREE.Vector3(...a);
const pathLength = (pts) => pts.reduce((s, p, i) => (i ? s + v3(p).distanceTo(v3(pts[i - 1])) : 0), 0);

// When each flow starts and how long it takes to reach its end, in seconds. Chained flows share about `total` seconds.
export function schedule(flows, total = 3.2) {
  const own = flows.map((f) => {
    if (f.kind === 'fill') return f.level[0] === f.level[1] ? 0.6 : 2.4;
    if (f.kind === 'heat') return 2.2;
    if (f.kind === 'spread') return 0.9;
    if (f.kind === 'jet') return 0.9;
    const len = pathLength(f.points);
    return f.kind === 'stream' ? THREE.MathUtils.clamp(len * 5, 0.08, 0.6) : Math.max(0.15, len * 4);
  });
  const run = (k) => {
    const out = [];
    flows.forEach((f, i) => {
      const prev = f.after !== null && f.after < i ? out[f.after] : null;
      const fixed = f.kind === 'fill' || f.kind === 'heat';
      const start = prev ? prev.start + prev.span : 0;
      out.push({ start, span: fixed ? own[i] : own[i] * k });
    });
    return out;
  };
  const longest = Math.max(0, ...run(1).map((s, i) => (['fill', 'heat'].includes(flows[i].kind) ? s.start : s.start + s.span)));
  return run(longest > 0 ? THREE.MathUtils.clamp(total / longest, 0.25, 1.6) : 1);
}

// Evenly spaced points along a polyline, with corners rounded off slightly.
function resample(points, step) {
  let pts = points.map(v3).filter((p, i, a) => !i || p.distanceTo(a[i - 1]) > 1e-5);
  if (pts.length < 2) pts = [pts[0], pts[0].clone().add(new THREE.Vector3(0, -1e-3, 0))];
  const even = (src) => {
    const len = src.reduce((s, p, i) => (i ? s + p.distanceTo(src[i - 1]) : 0), 0);
    const n = THREE.MathUtils.clamp(Math.ceil(len / step), 2, 600), out = [src[0].clone()];
    let i = 1, acc = 0;
    for (let k = 1; k < n; k++) {
      const at = (k / n) * len;
      while (i < src.length - 1 && acc + src[i].distanceTo(src[i - 1]) < at) { acc += src[i].distanceTo(src[i - 1]); i++; }
      out.push(src[i - 1].clone().lerp(src[i], (at - acc) / Math.max(src[i].distanceTo(src[i - 1]), 1e-9)));
    }
    out.push(src.at(-1).clone());
    return { out, len };
  };
  const { out, len } = even(pts);
  if (pts.length > 2) for (let pass = 0; pass < 2; pass++) {
    const prev = out.map((p) => p.clone());
    for (let i = 1; i < out.length - 1; i++) out[i].lerp(prev[i - 1].clone().add(prev[i + 1]).multiplyScalar(0.5), 0.5);
  }
  return { pts: out, len };
}

// A tube around `pts`. Vertices sit on the centerline; the vertex shader pushes them out along `normal`.
function sweep(pts, len, sides = 12) {
  const pos = [], nor = [], tan = [], path = [], idx = [];
  const t = new THREE.Vector3(), n = new THREE.Vector3(), b = new THREE.Vector3(), r = new THREE.Vector3();
  pts.forEach((p, i) => {
    t.subVectors(pts[Math.min(i + 1, pts.length - 1)], pts[Math.max(i - 1, 0)]).normalize();
    if (!i) n.set(Math.abs(t.y) < 0.9 ? 0 : 1, Math.abs(t.y) < 0.9 ? 1 : 0, 0);
    n.addScaledVector(t, -n.dot(t)).normalize();
    b.crossVectors(t, n);
    for (let j = 0; j <= sides; j++) {
      const a = (j / sides) * Math.PI * 2;
      r.copy(n).multiplyScalar(Math.cos(a)).addScaledVector(b, Math.sin(a));
      pos.push(p.x, p.y, p.z); nor.push(r.x, r.y, r.z); tan.push(t.x, t.y, t.z);
      path.push((i / (pts.length - 1)) * len, Math.cos(a), Math.sin(a));
      if (i && j) { const q = i * (sides + 1) + j, o = q - sides - 1; idx.push(o - 1, o, q, o - 1, q, q - 1); }
    }
  });
  const g = new THREE.BufferGeometry();
  for (const [k, a] of [['position', pos], ['normal', nor], ['aTan', tan], ['aPath', path]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, 3));
  g.setIndex(idx);
  return g;
}

const NOISE = `
  float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float noise(vec3 x) {
    vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
  float fbm(vec3 p) { return 0.55 * noise(p) + 0.3 * noise(p * 2.03 + 7.1) + 0.15 * noise(p * 4.1 + 3.7); }
`;
const HEAD = `${DEPTH}${NOISE}
  uniform vec3 uColor, uBody; uniform float uTime, uHead, uLen, uR, uMurk, uGas, uThrough, uSeed, uFade;
  varying vec3 vV; varying vec3 vN; varying vec3 vPath; varying vec3 vW;
  const vec3 KEY = vec3(-0.42, 0.78, 0.46);
  // How visible fluid is at this fragment: in the open, or seen through the part that carries it.
  float seen(float slack) {
    float b = behind(-vV.z);
    float open = 1.0 - smoothstep(slack, slack * 2.0 + 0.0005, b);
    return max(max(open, texture2D(tMarks, gl_FragCoord.xy * uTexel).b), uThrough);
  }
  vec4 over(vec3 c, float a) { a = clamp(a, 0.0, 1.0) * uFade; return vec4(c * a, a); }
`;
const VERT = (radius, extra = '') => `
  attribute vec3 aTan, aPath;
  uniform float uR, uLen, uTime, uPx, uHead, uSeed;
  varying vec3 vV; varying vec3 vN; varying vec3 vPath; varying vec3 vW;
  ${NOISE}
  void main() {
    vPath = aPath;
    float t = aPath.x / uLen;
    vec3 c = position;
    float r = ${radius}, squash = 0.0;
    ${extra}
    vec4 mv = viewMatrix * vec4(c, 1.0);
    // Keep thin lines at least a couple of pixels wide from afar.
    r = max(r, uPx * -mv.z);
    vec3 o = normal * r;
    if (squash > 0.0) o *= vec3(1.5, 0.45, 1.5);
    vW = c + o;
    mv = viewMatrix * vec4(vW, 1.0);
    vV = mv.xyz; vN = mat3(viewMatrix) * normal;
    gl_Position = projectionMatrix * mv;
  }`;

const PIPE = `uniform float uSoft;
void main() {
  float s = vPath.x, vis = seen(uR * 0.6);
  if (vis <= 0.0) discard;
  vec3 n = normalize(vN), v = -normalize(vV);
  float face = abs(dot(n, v));
  float w = max(uR * 6.0, uPx * -vV.z * 6.0);
  float speed = w * 3.0 * (1.0 + uGas);
  float along = (s - uTime * speed) / w;
  float streak = fbm(vec3(along * 0.5, vPath.yz * 1.5 + uSeed));
  float surge = 0.5 + 0.5 * sin(along * 2.2 + streak * 4.0);
  float front = uHead - s + face * 0.8 * uR;
  float lead = uHead < uLen ? exp(-max(front, 0.0) / (w * 1.5)) : 0.0;
  if (uSoft > 0.0) {
    // A current drifting through a larger body of fluid.
    if (front < 0.0) discard;
    float drift = smoothstep(0.35, 0.85, fbm(vec3(along * 0.5, vPath.yz * 1.5 + uSeed)) * 0.7 + surge * 0.45);
    float ends = smoothstep(0.0, 0.05, s / uLen) * smoothstep(1.0, 0.95, s / uLen);
    gl_FragColor = over(mix(uColor, vec3(1.0, 0.9, 0.8), 0.12) * (1.1 + 0.7 * drift), face * face * (0.2 + 0.75 * drift) * ends * vis * smoothstep(0.0, uR * 2.0, front));
    return;
  }
  if (uSoft < 0.0) {
    // A thin, broken rivulet running over a surface.
    if (front < 0.0 || uHead <= 0.0) discard;
    float run = smoothstep(0.3, 0.75, streak * 0.8 + surge * 0.3);
    float glint = pow(max(dot(reflect(-v, normalize(n + (streak - 0.5) * 0.8)), KEY), 0.0), 20.0);
    gl_FragColor = over(mix(uBody, uColor, 0.6) * (0.6 + 0.6 * run) + glint * 0.5, smoothstep(0.1, 0.9, face) * (0.35 + 0.45 * run) * vis * smoothstep(0.0, uR * 2.0, front));
    return;
  }
  // The window cut into the carrying part, there before the fluid arrives.
  float cut = smoothstep(-uR * 0.3, uR * 0.4, behind(-vV.z)) * texture2D(tMarks, gl_FragCoord.xy * uTexel).b;
  float lip = smoothstep(0.0, 0.3, face);
  // From afar the fluid takes the whole width.
  float thin = smoothstep(0.5, 1.0, uPx * -vV.z / uR);
  vec4 bore = over(vec3(0.015, 0.016, 0.018) + 0.03 * face, cut * mix(0.8, 0.5, uGas) * lip * vis);
  if (front < 0.0 || uHead <= 0.0) { if (bore.a < 0.01) discard; gl_FragColor = bore; return; }
  float inner = mix(smoothstep(0.0, 0.4, face), smoothstep(0.35, 0.6, face), cut * (1.0 - thin));
  // Sparse bubbles carried along.
  vec3 cell = vec3((s - uTime * speed * 1.2) / w * 3.0, vPath.yz * 1.5 + uSeed);
  vec3 id = floor(cell);
  float beads = step(0.82, hash(id)) * (1.0 - smoothstep(0.1, 0.28, length((fract(cell) - 0.5) * vec3(0.8, 1.2, 1.2)))) * (1.0 - uGas);
  float body = mix(0.5, 1.2, smoothstep(0.2, 0.8, streak * 0.75 + surge * 0.35));
  float light = 0.6 + 0.5 * max(dot(n, KEY), 0.0);
  float spec = pow(max(dot(reflect(-v, n), KEY), 0.0), 30.0);
  vec3 base = uMurk > 0.9 ? mix(uBody * 1.5, uColor * 0.8, smoothstep(0.4, 0.7, streak)) : uColor;
  vec3 col = base * body * light * (0.5 + 0.65 * face) + (beads * 0.3 + spec * 0.5) * (1.0 - uGas) + uColor * 0.7 * lead;
  float a = mix(0.95, 0.5 + 0.45 * smoothstep(0.3, 0.7, streak), uGas) * inner * smoothstep(0.0, uR * 0.6, front);
  vec4 f = over(col, a * vis);
  gl_FragColor = f + bore * (1.0 - f.a);
  if (gl_FragColor.a < 0.01) discard;
}`;

const STREAM = `void main() {
  float s = vPath.x, t = s / uLen;
  if (s > uHead) discard;
  float vis = seen(uR);
  vec3 n = normalize(vN), v = -normalize(vV);
  float face = abs(dot(n, v));
  // Falling liquid speeds up, so its pattern stretches on the way down.
  float fall = sqrt(s / 0.01 + 1.0) * 2.2 - uTime * 9.0;
  float st = fbm(vec3(fall * 0.5, vPath.yz * 1.6 + uSeed));
  float fine = noise(vec3(fall * 1.4, vPath.yz * 4.0 + uSeed));
  vec3 pn = normalize(n + (vec3(st, fine, st) - 0.5) * 0.5);
  vec3 r = reflect(-v, pn);
  float spec = pow(max(dot(r, KEY), 0.0), 30.0) * 1.6 + pow(max(dot(r, normalize(vec3(0.8, 0.3, 0.5))), 0.0), 50.0) * 0.8;
  float edge = smoothstep(0.0, 0.35, face);
  float rim = 1.0 - face;
  vec3 col; float a;
  if (uMurk > 0.9) {
    // Espresso: a dark core marbled with streaks and bands of crema, lighter as it thins.
    float slow = sqrt(s / 0.01 + 1.0) * 2.4 - uTime * 4.0;
    float tw = slow * 0.9 + uSeed;
    vec2 q = mat2(cos(tw), sin(tw), -sin(tw), cos(tw)) * vPath.yz;
    float streak = fbm(vec3(slow * 0.8, q * 1.1 + uSeed));
    float pulse = noise(vec3(slow * 1.1, uSeed, 1.0));
    float crema = smoothstep(0.34, 0.78, streak * 0.62 + pulse * 0.42 + t * 0.1);
    vec3 tone = mix(uBody * 2.0, uColor * 0.8, smoothstep(0.0, 0.7, crema));
    tone = mix(tone, vec3(0.75, 0.42, 0.16), smoothstep(0.6, 1.0, crema) * 0.55 + rim * rim * 0.12);
    col = tone * (0.55 + 0.6 * max(dot(n, KEY), 0.0) + 0.3 * face);
    col += spec * vec3(1.0, 0.85, 0.7) * 0.6;
    a = edge * mix(1.0, 0.85, t);
  } else {
    float glint = smoothstep(0.55, 0.8, fine) * 0.5 + smoothstep(0.5, 0.75, st) * 0.35;
    col = mix(uBody, uColor, 0.2) * (0.7 + 0.5 * st) + spec + glint * 0.6;
    a = (uMurk + 0.05 + 0.45 * rim * rim + glint * 0.4 + spec * 0.5) * edge;
  }
  gl_FragColor = over(col, min(a, 1.0) * vis);
}`;

// A ripple where a stream lands.
const SPLASH_V = `varying vec3 vV; varying vec3 vN; varying vec3 vPath; varying vec3 vW;
  void main() { vPath = vec3(position.xy, 0.0); vN = vec3(0.0, 1.0, 0.0); vW = (modelMatrix * vec4(position, 1.0)).xyz;
    vec4 mv = viewMatrix * vec4(vW, 1.0); vV = mv.xyz; gl_Position = projectionMatrix * mv; }`;
const SPLASH = `void main() {
  if (uHead < uLen) discard;
  float r = length(vPath.xy);
  float grow = smoothstep(0.0, 1.2, uHead - uLen);
  float wob = noise(vec3(vPath.xy * 2.5 + uSeed, uTime * 1.5));
  float rr = r / (0.3 + 0.7 * grow) + (wob - 0.5) * 0.25;
  float ring = 0.5 + 0.5 * sin(r * 16.0 - uTime * 14.0 + wob * 3.0);
  if (uMurk > 0.9) {
    // A small pool with a ring of crema.
    float a = (1.0 - smoothstep(0.45, 0.85, rr)) * step(r, 1.0) * min(grow * 4.0, 1.0);
    vec3 col = mix(uBody * 1.6, uColor * 0.7, smoothstep(0.3, 0.8, rr) * (0.5 + 0.4 * wob)) + ring * 0.03;
    gl_FragColor = over(col, a * 0.92 * seen(uR * 1.5));
    return;
  }
  float a = (1.0 - smoothstep(0.2, 1.0, r)) * min(grow * 2.0, 1.0);
  vec3 col = mix(uBody, uColor, 0.3) * (0.6 + ring * 0.6);
  gl_FragColor = over(col, a * (0.2 + 0.4 * ring) * seen(uR * 1.5));
}`;

// Plumes are ribbons that turn to face the camera.
const PLUME_V = `
  attribute vec3 aTan, aPath;
  uniform float uR, uLen, uTime, uSeed, uWide;
  varying vec3 vV; varying vec3 vN; varying vec3 vPath; varying vec3 vW;
  void main() {
    float t = aPath.x / uLen;
    vec4 mv = viewMatrix * vec4(position, 1.0);
    vec3 tv = mat3(viewMatrix) * aTan;
    vec3 side = normalize(cross(tv, normalize(mv.xyz)) + 1e-5);
    float r = uR + uWide * uLen * pow(t, 0.8);
    mv.xyz += side * aPath.y * r;
    vPath = vec3(aPath.x, aPath.y, r); vN = tv; vV = mv.xyz; vW = position;
    gl_Position = projectionMatrix * mv;
  }`;
const PLUME = `uniform float uDense;
void main() {
  float s = vPath.x, t = s / uLen, x = vPath.y;
  float reach = uHead / uLen;
  if (t > reach) discard;
  float flow = sqrt(t + 0.05) * 3.0 - uTime * (1.2 + 1.8 * uGas);
  vec3 q = vec3(x * 1.3 + uSeed, flow, uTime * 0.4 + uSeed);
  float wisp = fbm(q + vec3(fbm(q * 1.7) * 1.2, 0.0, 0.0));
  float core = exp(-x * x * mix(6.0, 2.2, t));
  float d = core * mix(1.0, smoothstep(0.28, 0.72, wisp) * 2.0, smoothstep(0.05, 0.5, t));
  d *= smoothstep(0.0, 0.04, t) * (1.0 - smoothstep(0.35, 1.0, t)) * smoothstep(0.0, 0.3, reach - t + step(1.0, reach));
  d *= 1.0 - smoothstep(0.7, 1.0, abs(x));
  gl_FragColor = over(uBody * (0.75 + 0.4 * wisp), d * uDense * seen(vPath.z));
}`;

// Soft puffs of steam that travel along a jet and, on meeting a surface, roll outward across it.
const PUFF_V = `
  attribute vec4 aPuff;
  uniform vec3 uA, uAxis, uDrift; uniform float uLen, uTime, uHead, uFloor, uWide;
  varying vec3 vV; varying vec3 vN; varying vec3 vPath; varying vec3 vW;
  void main() {
    float age = fract(aPuff.x + uTime * (0.3 + 0.2 * aPuff.y));
    float hit = uFloor > -1e8 ? max((uA.y - uFloor) / max(-uAxis.y, 0.2), 0.004) : uLen;
    float total = hit + uWide;
    float travel = total * (1.0 - pow(1.0 - age, 2.4));
    float ang = aPuff.z * 6.2832;
    vec3 out2 = normalize(vec3(uAxis.x, 0.0, uAxis.z) * 1.2 + uDrift * 1.1 + vec3(cos(ang), 0.0, sin(ang)) * 0.9 + 1e-4);
    float roll = max(travel - hit, 0.0), k = roll / uWide;
    float r = 0.002 + travel * 0.33 * (0.7 + 0.6 * aPuff.w);
    vec3 c = uA + uAxis * min(travel, hit);
    // Some puffs roll far out along the surface, others curl upward sooner.
    float lift = aPuff.w * aPuff.w;
    c += out2 * (roll * (1.1 - 0.6 * lift) + travel * 0.08);
    c.y = max(c.y, uFloor + r * 0.45) + k * k * uWide * (0.15 + 0.9 * lift) + k * uWide * 0.1;
    c += vec3(-out2.z, 0.0, out2.x) * sin(age * 6.0 + aPuff.w * 6.0) * r * 0.6;
    float shown = smoothstep(0.0, 0.3, uHead / uLen * 1.3 - travel / total);
    float a = smoothstep(0.0, 0.08, age) * (1.0 - smoothstep(0.3, 1.0, age)) * shown;
    vec4 mv = viewMatrix * vec4(c, 1.0);
    float spin = aPuff.w * 6.28 + age * (aPuff.y - 0.5) * 4.0;
    vec2 q = mat2(cos(spin), sin(spin), -sin(spin), cos(spin)) * position.xy;
    vW = c + (vec4(position.xy * r, 0.0, 0.0) * viewMatrix).xyz;
    mv.xy += position.xy * r;
    vPath = vec3(q, a); vN = vec3(aPuff.z * 10.0, r, age); vV = mv.xyz;
    gl_Position = projectionMatrix * mv;
  }`;
const PUFF = `uniform float uFloor, uDense;
void main() {
  float d = length(vPath.xy);
  vec3 q = vec3(vPath.xy * 1.4 + vN.x, vN.x + vN.z * 2.0);
  float wisp = fbm(q + fbm(q * 1.3) * 1.2);
  float a = (1.0 - smoothstep(0.0, 1.0, d)) * smoothstep(0.28, 0.8, wisp + 0.3 * (1.0 - d) - 0.15 * vN.z);
  a *= smoothstep(uFloor, uFloor + vN.y * 0.5, vW.y);
  gl_FragColor = over(uBody * (0.65 + 0.6 * wisp), a * vPath.z * uDense * seen(vN.y));
}`;

const SPREAD = `uniform vec3 uA, uAxis;
void main() {
  vec3 rel = vW - uA;
  float along = dot(rel, uAxis), h = clamp(along / uLen, 0.0, 1.0);
  vec3 side = (rel - uAxis * along) / uR;
  float rad = length(side);
  float grain = fbm(side * 5.0 + uAxis * h);
  // Wets outward from the center first, then soaks through.
  float at = rad * 0.4 + h * 0.6 + (grain - 0.5) * 0.25;
  float age = uHead / uLen * 1.2 - at;
  float wet = smoothstep(0.0, 0.1, age);
  if (wet <= 0.0) discard;
  float seep = fbm(side * 10.0 + uAxis * (h * 2.5 - uTime * 1.2));
  vec3 n = normalize(vN), v = -normalize(vV);
  float face = abs(dot(n, v));
  float edge = 1.0 - smoothstep(0.0, 0.15, age);
  float spec = pow(max(dot(reflect(-v, normalize(n + (seep - 0.5) * 0.6)), KEY), 0.0), 20.0);
  vec3 col; float a;
  if (uMurk > 0.9) {
    // Soaked grounds darken and glisten.
    col = mix(uBody * 0.8, uColor * 0.45, smoothstep(0.5, 0.75, seep)) * (0.6 + 0.5 * max(dot(n, KEY), 0.0)) + spec * 0.3 + uColor * edge * 0.5;
    a = 0.5 + 0.25 * seep;
  } else {
    // A shimmering pool with drops falling through it.
    float drops = smoothstep(0.62, 0.8, noise(side * 22.0 + uAxis * (h * 4.0 - uTime * 5.0)));
    col = mix(uBody, uColor, 0.55) * (0.6 + 0.5 * seep + 0.5 * drops) + spec * 0.5 + uColor * edge * 0.4;
    a = 0.14 + 0.15 * seep + 0.3 * drops + 0.2 * (1.0 - face) * (1.0 - face);
  }
  gl_FragColor = over(col, wet * a * seen(0.001));
}`;

const GATHER = `uniform vec3 uA, uAxis;
void main() {
  vec3 rel = vW - uA;
  float h = clamp(dot(rel, uAxis) / uLen, 0.0, 1.0);
  if (uHead <= 0.0 || h > uHead / uLen) discard;
  vec3 dir = normalize(rel - uAxis * dot(rel, uAxis) + 1e-6);
  float drip = smoothstep(0.45, 0.75, noise(dir * 9.0 + uAxis * (h * 3.0 - uTime * 4.0)));
  float face = abs(dot(normalize(vN), -normalize(vV)));
  vec3 col = mix(uBody * 1.3, uColor * 0.7, drip);
  gl_FragColor = over(col, (0.12 + 0.5 * drip + 0.3 * h) * (0.5 + 0.5 * (1.0 - face)) * seen(0.001));
}`;

// Water in a horizontal cylinder. Back faces below the surface stand in for the surface itself.
const FILL = `uniform vec3 uA, uAxis; uniform float uLevel, uWarm, uBoil; uniform vec3 uCool;
void main() {
  vec3 eye = cameraPosition, dir = normalize(vW - eye);
  float top = uA.y - uR + 2.0 * uR * uLevel;
  float wave = (sin(vW.x * 90.0 + uTime * 2.0) + sin(vW.z * 120.0 - uTime * 2.6 + vW.x * 40.0)) * uR * (0.006 + 0.012 * uBoil);
  bool full = uLevel > 0.995;
  float y = top + (full ? 1.0 : wave);
  vec3 tint = mix(uCool, uColor, uWarm);
  tint = mix(vec3(dot(tint, vec3(0.33))), tint, 0.75);
  float vis = seen(0.001);
  vec3 n = normalize(vN), v = -normalize(vV);
  float face = abs(dot(n, v));
  if (vW.y > y) {
    // Steam gathering in the headroom.
    if (!gl_FrontFacing || uBoil <= 0.0) discard;
    float h = clamp((vW.y - top) / (uA.y + uR - top + 1e-4), 0.0, 1.0);
    vec3 q = vW / uR * vec3(1.6, 2.4, 1.6) + vec3(uTime * 0.15, -uTime * 0.5, 0.0);
    float wisp = smoothstep(0.4, 0.8, fbm(q + fbm(q * 1.5 + uTime * 0.2)));
    gl_FragColor = over(vec3(0.85, 0.88, 0.92), wisp * 0.3 * uBoil * (1.0 - h * 0.6) * smoothstep(0.0, 0.5, face) * vis);
    return;
  }
  if (!gl_FrontFacing) {
    if (full || dir.y > -1e-3 || eye.y < top) discard;
    vec3 p = eye + dir * ((top - eye.y) / dir.y);
    vis = max(vis, step(behind(-(viewMatrix * vec4(p, 1.0)).z), 0.001));
    float rip = fbm(vec3(p.xz / uR * 5.0, uTime * (0.6 + 2.5 * uBoil)));
    float graze = 1.0 - abs(dir.y);
    vec3 col = tint * (0.6 + 0.5 * rip) + pow(rip, 5.0) * 2.0 + graze * graze * 0.2;
    gl_FragColor = over(col, (0.32 + 0.3 * graze) * vis);
    return;
  }
  float depth = clamp((y - vW.y) / (2.0 * uR), 0.0, 1.0);
  vec3 q = (vW - uA) / uR;
  // Slow convection, quicker and rising as it heats.
  float rise = uTime * (0.15 + 0.5 * uBoil + 0.2 * uWarm);
  float swirl = fbm(q * vec3(2.0, 2.5, 2.0) + vec3(uTime * 0.08, -rise, 0.0) + 0.8 * noise(q * 3.0 + uTime * 0.3));
  vec3 cell = vec3(q.x * 14.0, q.y * 7.0 - uTime * 5.0, q.z * 14.0);
  vec3 id = floor(cell), f = fract(cell) - 0.5;
  float bub = step(0.8, hash(id)) * (1.0 - smoothstep(0.12, 0.3, length(f * vec3(1.0, 1.6, 1.0)))) * uBoil;
  float line = full ? 0.0 : 1.0 - smoothstep(0.0, uR * 0.05, y - vW.y);
  vec3 col = tint * (0.4 + 0.6 * swirl) * (1.1 - 0.5 * depth) + bub * 0.7 + line * 0.5;
  float a = 0.08 + 0.16 * swirl + 0.22 * (1.0 - face) * (1.0 - face) + 0.08 * depth + bub * 0.5 + line * 0.4;
  gl_FragColor = over(col, a * vis);
}`;

const GLOW_V = `varying vec3 vV; varying vec3 vN; varying vec3 vPath; varying vec3 vW;
  void main() { vW = (modelMatrix * vec4(position, 1.0)).xyz; vec4 mv = viewMatrix * vec4(vW, 1.0);
    vV = mv.xyz; vN = normalMatrix * normal; vPath = vec3(0.0); gl_Position = projectionMatrix * mv; }`;
const GLOW = `uniform vec3 uA, uAxis;
void main() {
  float s = dot(vW - uA, uAxis);
  float inside = smoothstep(0.0, uLen * 0.06, s) * smoothstep(-uLen * 0.05, 0.0, uLen - s);
  float k = clamp(uHead / uLen, 0.0, 1.0) * inside;
  if (k <= 0.0 || behind(-vV.z) > 0.002 * -vV.z + 0.0005) discard;
  float face = abs(dot(normalize(vN), -normalize(vV)));
  float flick = 0.85 + 0.3 * noise(vW * 60.0 + uTime * 1.5);
  // Dull red first, then orange.
  vec3 col = mix(vec3(0.8, 0.06, 0.01), vec3(2.4, 0.55, 0.08), k) * flick * (0.35 + 0.9 * face * face);
  gl_FragColor = vec4(col * k * uFade, 0.7 * k * uFade);
}`;

function ribbon(pts, len) {
  const pos = [], tan = [], path = [], idx = [], t = new THREE.Vector3();
  pts.forEach((p, i) => {
    t.subVectors(pts[Math.min(i + 1, pts.length - 1)], pts[Math.max(i - 1, 0)]).normalize();
    for (const side of [-1, 1]) { pos.push(p.x, p.y, p.z); tan.push(t.x, t.y, t.z); path.push((i / (pts.length - 1)) * len, side, 0); }
    if (i) { const q = i * 2; idx.push(q - 2, q - 1, q, q - 1, q + 1, q); }
  });
  const g = new THREE.BufferGeometry();
  for (const [k, a] of [['position', pos], ['aTan', tan], ['aPath', path]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, 3));
  return g.setIndex(idx);
}

// A closed cylinder from a to b.
function cylinder(a, b, r) {
  const len = a.distanceTo(b);
  const g = new THREE.CylinderGeometry(r, r, len, 48, 1);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()));
  const m = a.clone().lerp(b, 0.5);
  return g.translate(m.x, m.y, m.z);
}

// A film of drops running together from the underside of a soaked disc to where the next flow leads.
function gather(spread, f, u, add) {
  const top = v3(spread.points.at(-1)), to = v3(f.points[1]), len = top.distanceTo(to);
  if (len < 0.005) return false;
  const axis = to.clone().sub(top).normalize();
  const prof = [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.9, 1].map((t) => new THREE.Vector2(THREE.MathUtils.lerp(spread.diameter * 0.45, f.diameter * 0.3, 1 - (1 - t) ** 2.2), t * len));
  const g = new THREE.LatheGeometry(prof, 40);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis)).translate(top.x, top.y, top.z);
  const mesh = add(g, GLOW_V, GATHER, { side: THREE.DoubleSide }, 1);
  mesh.material.uniforms = { ...u, uA: { value: top }, uAxis: { value: axis }, uLen: { value: len }, uR: { value: spread.diameter / 2 } };
  return true;
}

// Builds the animated fluids of one step. `meshesOf(id)` gives the meshes of a component, for glowing elements;
// `isShell(id)` tells which parts are drawn see-through, and `cutOf(id)` the height below which they stay solid.
export function buildFlows(flows, shared, meshesOf, isShell, cutOf = () => -1e9) {
  const group = new THREE.Group();
  const times = schedule(flows);
  const clock = { uTime: { value: 0 }, uFade: { value: 1 } };
  const items = [];
  const heated = new Set(flows.filter((f) => f.kind === 'heat').flatMap((f) => f.in.slice(1)));

  flows.forEach((f, i) => {
    const st = flowStyle(f.type), R = f.diameter / 2;
    const a = v3(f.points[0]), b = v3(f.points.at(-1));
    const axis = b.clone().sub(a).normalize();
    const u = {
      ...shared, ...clock,
      uColor: { value: new THREE.Color(st.color) }, uBody: { value: new THREE.Color(st.body) },
      uHead: { value: 0 }, uLen: { value: Math.max(a.distanceTo(b), 1e-3) }, uR: { value: R }, uMurk: { value: st.murk },
      uGas: { value: f.type === 'steam' ? 1 : 0 }, uThrough: { value: 0 }, uSeed: { value: i * 3.7 }, uPx: { value: 0.0022 },
      uA: { value: a }, uAxis: { value: axis }, uSoft: { value: 0 },
    };
    const add = (geo, vertexShader, frag, opts = {}, order = 2) => {
      const mat = new THREE.ShaderMaterial({ uniforms: u, vertexShader, fragmentShader: 'uniform float uPx;\n' + HEAD + frag, ...OVER, forceSinglePass: true, ...opts });
      const mesh = new THREE.Mesh(geo, mat);
      Object.assign(mesh, { frustumCulled: false, renderOrder: order });
      mesh.layers.set(LAYER.flow);
      group.add(mesh);
      return mesh;
    };
    const plume = (pts, len, wide, dense, r = R) => {
      const pu = { ...u, uLen: { value: len }, uR: { value: r }, uWide: { value: wide }, uDense: { value: dense }, uHead: { value: 0 }, uBody: { value: new THREE.Color(0.9, 0.92, 0.95) }, uGas: { value: f.kind === 'jet' ? 1 : 0 } };
      const mesh = add(ribbon(pts, len), PLUME_V, PLUME, { side: THREE.DoubleSide }, 4);
      mesh.material.uniforms = pu;
      return pu;
    };
    const item = { f, u, ...times[i], extra: [] };
    items.push(item);

    if (f.kind === 'pipe') {
      const prev = flows[f.after];
      // Below a soaked disc the gathered drops stand in for the first stretch.
      const gathered = prev?.kind === 'spread' && gather(prev, f, u, add);
      let path = gathered && f.points.length > 2 ? f.points.slice(1) : f.points;
      // Fluid disappears into solid spouts.
      const cut = Math.max(-1e9, ...f.in.map(cutOf));
      if (cut > -1e8) {
        if (path !== f.points) path = [v3(f.points[0]).lerp(v3(f.points[1]), 0.8).toArray(), ...path];
        path = path.filter((p) => p[1] > cut);
        if (path.length < 2) return;
      }
      const { pts, len } = resample(path, Math.max(R * 0.8, 0.002));
      u.uLen.value = len;
      const soft = f.in.every(isShell) && f.in.some((id) => flows.some((g) => g.kind === 'fill' && g.in.includes(id)));
      u.uSoft.value = soft ? 1 : 0;
      // Wide passages run only partly full, so their core grows more slowly.
      u.uR.value = soft || R < 0.006 ? R * 0.8 : 0.0048 + (R - 0.006) * 0.3;
      // Without a carrier the fluid runs in the open; let some of it show through whatever covers it.
      if (!f.in.length) { u.uThrough.value = 0.8; u.uSoft.value = -1; }
      // In the open, fluid spreads into a flat rivulet.
      add(sweep(pts, len), VERT('uR', f.in.length ? '' : 'squash = 1.0;'), PIPE, { depthWrite: !u.uSoft.value });
    } else if (f.kind === 'stream') {
      const thick = st.murk > 0.9;
      // Start just inside the outlet so no cap shows.
      const { pts, len } = resample(thick ? [a.clone().addScaledVector(axis, -R * 1.5).toArray(), ...f.points.slice(1)] : f.points, thick ? 0.0015 : 0.004);
      u.uLen.value = len;
      u.uPx.value = thick ? 0.0013 : 0.0016;
      if (len < 0.05) u.uThrough.value = 0.7;
      if (thick) {
        u.uR.value = R * 1.5;
        // Espresso clings to the lip, necks down like a mouse tail and sways, with swells running down it.
        add(sweep(pts, len, 14), VERT(
          'uR * mix(1.35, 0.5, 1.0 - exp(-aPath.x / 0.018)) * mix(1.0, 0.75, t) * (1.0 + smoothstep(0.0, 0.3, t) * (0.55 * (noise(vec3(sqrt(aPath.x / 0.01 + 1.0) * 2.64 - uTime * 4.4, uSeed, 1.0)) - 0.5) + 0.1 * sin(sqrt(aPath.x / 0.01 + 1.0) * 12.0 - uTime * 20.0 + uSeed)))',
          `float sway = uR * 1.4 * smoothstep(0.0, 0.6, t) * (1.0 - 0.5 * t * t);
          float ph = sqrt(aPath.x / 0.01 + 1.0) * 2.4 - uTime * 4.0;
          c.x += (sin(uTime * 2.1 + uSeed + aPath.x * 18.0) * 0.6 + (noise(vec3(ph * 0.6, uSeed, 3.0)) - 0.5) * 1.3) * sway;
          c.z += (cos(uTime * 1.7 + uSeed * 2.0 + aPath.x * 16.0) * 0.6 + (noise(vec3(ph * 0.6, uSeed, 7.0)) - 0.5) * 1.3) * sway;`), STREAM, { depthWrite: true });
      } else {
        add(sweep(pts, len, 14), VERT('uR * mix(1.15, 0.72, 1.0 - exp(-aPath.x / 0.03)) * (1.0 + 0.12 * sin(aPath.x * 400.0 - uTime * 30.0))',
          'c.x += sin(aPath.x * 60.0 - uTime * 9.0 + uSeed) * uR * 0.12 * t; c.z += cos(aPath.x * 50.0 - uTime * 7.0 + uSeed) * uR * 0.1 * t;'), STREAM);
      }
      if (len > 0.02) {
        const splash = add(new THREE.CircleGeometry(1, 32), SPLASH_V, SPLASH, { side: THREE.DoubleSide }, 1);
        splash.rotation.x = -Math.PI / 2;
        splash.scale.setScalar(Math.max(R * 4, thick ? 0.011 : 0.008));
        splash.position.copy(b).y += 0.0008;
        if (st.vapor) {
          // Vapor rising off hot water.
          const up = resample([b.toArray(), b.clone().lerp(a, 1.3).toArray()], 0.01);
          item.extra.push(plume(up.pts, up.len, 0.22, 0.22, R * 2));
        }
      }
    } else if (f.kind === 'jet') {
      const reach = a.distanceTo(b), jets = flows.filter((g) => g.kind === 'jet').length;
      const n = Math.max(20, Math.round(160 / jets)), g = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(2, 2));
      const seeds = Float32Array.from({ length: n * 4 }, (_, k) => (k % 4 ? Math.abs(Math.sin(k * 12.9898 + i * 78.233) * 43758.5453) % 1 : k / 4 / n));
      g.setAttribute('aPuff', new THREE.InstancedBufferAttribute(seeds, 4));
      g.instanceCount = n;
      const floor = f.floor && axis.y < -0.2 ? f.floor.y : -1e9;
      Object.assign(u, { uFloor: { value: floor }, uDrift: { value: f.floor?.drift ?? new THREE.Vector3() }, uWide: { value: Math.max(reach, 0.04) * 1.8 }, uDense: { value: 0.26 } });
      add(g, PUFF_V, PUFF, { side: THREE.DoubleSide }, 4);
      // A faint core right at the outlet.
      const core = Math.min(reach, floor > -1e8 ? (a.y - floor) / -axis.y : reach);
      const { pts, len } = resample([f.points[0], a.clone().addScaledVector(axis, core).toArray()], 0.004);
      item.extra.push(plume(pts, len, 0.25, 0.35, Math.max(R, 0.0008)));
    } else if (f.kind === 'spread') {
      add(cylinder(a, b, R * 0.98), GLOW_V, SPREAD, {}, 1);
    } else if (f.kind === 'fill') {
      const hot = f.in.some((id) => heated.has(id));
      Object.assign(u, { uLevel: { value: f.level[0] }, uWarm: { value: hot ? 0 : 1 }, uBoil: { value: 0 }, uCool: { value: new THREE.Color(FLOW_STYLES.cold.color) } });
      item.hot = hot;
      add(cylinder(a, b, R), GLOW_V, FILL, { side: THREE.BackSide }, 0);
      add(cylinder(a, b, R), GLOW_V, FILL, { side: THREE.FrontSide }, 1);
    } else if (f.kind === 'heat') {
      for (const src of meshesOf(f.in[0])) {
        const mesh = add(src.geometry, GLOW_V, GLOW, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 }, 0);
        mesh.matrixAutoUpdate = false;
        mesh.matrix.copy(src.matrixWorld);
        mesh.userData.borrowed = true;
      }
      if (!meshesOf(f.in[0]).length) {
        const { pts, len } = resample(f.points, 0.005);
        u.uLen.value = len; u.uThrough.value = 0.6;
        add(sweep(pts, len), VERT('uR'), PIPE);
      }
    }
  });
  group.updateMatrixWorld(true);

  return {
    group,
    // `t` is seconds since the flows began.
    update(t) {
      clock.uTime.value = t + 10;
      for (const { f, u, start, span, extra, hot } of items) {
        const k = THREE.MathUtils.clamp((t - start) / span, 0, 1), len = u.uLen.value;
        // Runs on past the end so landing ripples can grow.
        u.uHead.value = k <= 0 ? 0 : k < 1 ? k * len : len + (t - start - span) + 1e-4;
        if (f.kind === 'pipe' && k >= 1) u.uHead.value = len + 1;
        for (const e of extra) e.uHead.value = (f.kind === 'jet' ? k : THREE.MathUtils.clamp((t - start - span) / 1.2, 0, 1)) * e.uLen.value;
        if (f.kind === 'fill') {
          const e = k * k * (3 - 2 * k);
          u.uLevel.value = THREE.MathUtils.lerp(f.level[0], f.level[1], e);
          if (hot) {
            u.uWarm.value = THREE.MathUtils.smoothstep(t - start, 0.3, 3.5);
            // Only a partly filled vessel boils off into headroom.
            u.uBoil.value = THREE.MathUtils.smoothstep(t - start, 1.5, 4) * (f.level[1] < 0.95 ? 1 : 0.25);
          }
        }
      }
    },
    dispose() {
      for (const m of group.children) { if (!m.userData.borrowed) m.geometry.dispose(); m.material.dispose(); }
      group.removeFromParent();
    },
  };
}
