import * as THREE from 'three';

// Average linear color of a material, texture included.
const colors = new Map();
let swatch;
export function averageColor(mat) {
  if (!colors.has(mat)) {
    const c = mat.color ? mat.color.clone() : new THREE.Color(0.5, 0.5, 0.5);
    const img = mat.map?.image;
    if (img && !img.data) {
      swatch ??= Object.assign(document.createElement('canvas'), { width: 4, height: 4 }).getContext('2d', { willReadFrequently: true });
      swatch.clearRect(0, 0, 4, 4);
      swatch.drawImage(img, 0, 0, 4, 4);
      const d = swatch.getImageData(0, 0, 4, 4).data, sum = [0, 0, 0];
      for (let i = 0; i < 64; i++) if (i % 4 < 3) sum[i % 4] += (d[i] / 255) ** 2.2 / 16;
      c.multiply(new THREE.Color(...sum));
    } else if (img) c.multiplyScalar(0.6);
    colors.set(mat, c);
  }
  return colors.get(mat);
}

// Average brightness, so dark parts also look dark in reflections.
function toneOf(mat) {
  const c = averageColor(mat);
  return Math.round(255 * Math.min(1, (c.r + c.g + c.b) / 3 + 0.05));
}

// Coarse occupancy grid of the assembled model (r = occupied, g = brightness), so polished panels reflect the body around them.
// `inner` is the same grid without the meshes `isShell` picks out.
export function buildOcclusion(model, bounds, cells = 80, isShell = () => false) {
  const size = bounds.getSize(new THREE.Vector3());
  const cell = Math.max(size.x, size.y, size.z) / cells;
  const origin = bounds.min.clone().addScalar(-cell * 2);
  const [nx, ny, nz] = size.toArray().map((s) => Math.ceil(s / cell) + 4);
  let data = new Uint8Array(nx * ny * nz * 2), inner;
  const box = new THREE.Box3(), m = new THREE.Matrix4();
  const toGrid = new THREE.Matrix4().makeScale(1 / cell, 1 / cell, 1 / cell).multiply(new THREE.Matrix4().makeTranslation(-origin.x, -origin.y, -origin.z));
  let tone = 0;
  const mark = (x, y, z) => {
    const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
    if (i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz) return;
    const d = ((k * ny + j) * nx + i) * 2;
    data[d] = 255;
    if (tone > data[d + 1]) data[d + 1] = tone;
  };
  const meshes = [];
  model.traverse((o) => { if (o.isMesh) meshes.push(o); });
  const fill = (o) => {
    const mat = [o.material].flat()[0];
    if (mat.transparent || box.setFromObject(o).max.y < 0) return;
    tone = toneOf(mat);
    const { position } = o.geometry.attributes, index = o.geometry.index?.array;
    const e = m.multiplyMatrices(toGrid, o.matrixWorld).elements;
    const g = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
      g[i * 3] = e[0] * x + e[4] * y + e[8] * z + e[12];
      g[i * 3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
      g[i * 3 + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
    }
    const n = index ? index.length : position.count;
    for (let t = 0; t + 2 < n; t += 3) {
      let a = (index ? index[t] : t) * 3, b = (index ? index[t + 1] : t + 1) * 3, c = (index ? index[t + 2] : t + 2) * 3;
      const len = (p, q) => Math.max(Math.abs(g[p] - g[q]), Math.abs(g[p + 1] - g[q + 1]), Math.abs(g[p + 2] - g[q + 2]));
      let ab = len(a, b), ac = len(a, c);
      const bc = len(b, c);
      if (ab < 0.8 && ac < 0.8 && bc < 0.8) { mark(g[a], g[a + 1], g[a + 2]); continue; }
      // Walk from the corner opposite the shortest edge, so slivers stay cheap.
      if (ab <= ac && ab <= bc) { [a, c] = [c, a]; ab = bc; } else if (ac <= ab && ac <= bc) { [a, b] = [b, a]; ac = bc; }
      const ax = g[a], ay = g[a + 1], az = g[a + 2];
      const ux = g[b] - ax, uy = g[b + 1] - ay, uz = g[b + 2] - az, vx = g[c] - ax, vy = g[c + 1] - ay, vz = g[c + 2] - az;
      const rows = Math.min(Math.ceil(Math.max(ab, ac) / 0.8), cells * 2), wide = Math.min(len(b, c), cells * 2) / 0.8;
      for (let i = 0; i <= rows; i++) {
        const p = i / rows, cols = Math.ceil(wide * p);
        for (let j = 0; j <= cols; j++) {
          const q = cols ? j / cols : 0;
          mark(ax + (ux + (vx - ux) * q) * p, ay + (uy + (vy - uy) * q) * p, az + (uz + (vz - uz) * q) * p);
        }
      }
    }
  };
  const grid = (d) => Object.assign(new THREE.Data3DTexture(d, nx, ny, nz), { format: THREE.RGFormat, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, unpackAlignment: 1, needsUpdate: true });
  meshes.filter((o) => !isShell(o)).forEach(fill);
  inner = grid(data);
  data = data.slice();
  meshes.filter(isShell).forEach(fill);
  return { texture: grid(data), inner, cell, origin, extent: new THREE.Vector3(nx, ny, nz).multiplyScalar(cell) };
}

// World-space triangles of a set of meshes, nine numbers each.
export function triangles(meshes) {
  const count = (g) => (g.index ?? g.attributes.position).count;
  const out = new Float32Array(meshes.reduce((s, m) => s + count(m.geometry) * 3, 0));
  const p = new THREE.Vector3();
  let o = 0;
  for (const { geometry: g, matrixWorld } of meshes) {
    const pos = g.attributes.position, world = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) p.fromBufferAttribute(pos, i).applyMatrix4(matrixWorld).toArray(world, i * 3);
    for (let i = 0, n = count(g); i < n; i++, o += 3) {
      const j = (g.index ? g.index.getX(i) : i) * 3;
      out[o] = world[j]; out[o + 1] = world[j + 1]; out[o + 2] = world[j + 2];
    }
  }
  return out;
}

// How many of the six axis directions from `p` meet a front face of `tris` when looking inward, in one sweep.
export function walls(tris, p) {
  const q = [p.x, p.y, p.z];
  let hit = 0, n = 0;
  for (let i = 0; i < tris.length && n < 6; i += 9) {
    for (let ax = 0; ax < 3; ax++) {
      if ((hit & (3 << (ax * 2))) === 3 << (ax * 2)) continue;
      const u = (ax + 1) % 3, v = (ax + 2) % 3;
      const au = tris[i + u] - q[u], av = tris[i + v] - q[v], bu = tris[i + 3 + u] - q[u], bv = tris[i + 3 + v] - q[v], cu = tris[i + 6 + u] - q[u], cv = tris[i + 6 + v] - q[v];
      const w0 = bu * cv - bv * cu, w1 = cu * av - cv * au, w2 = au * bv - av * bu;
      const area = w0 + w1 + w2;
      // Counterclockwise seen from +axis means the face looks toward +axis.
      if (area > 0 ? w0 < 0 || w1 < 0 || w2 < 0 : area === 0 || w0 > 0 || w1 > 0 || w2 > 0) continue;
      const d = (w0 * tris[i + ax] + w1 * tris[i + 3 + ax] + w2 * tris[i + 6 + ax]) / area - q[ax];
      if (d * area <= 0) continue;
      const bit = (d > 0 ? 1 : 2) << (ax * 2);
      if (!(hit & bit)) { hit |= bit; n++; }
    }
  }
  return n;
}

// Meshes that cannot be seen from anywhere around the assembled model, found by rendering ids from many viewpoints.
// Yields between viewpoints so the work can be spread over idle moments.
export function* findHidden(renderer, meshes, bounds, N = 384) {
  const scene = new THREE.Scene();
  const mat = new THREE.ShaderMaterial({
    uniforms: { uId: { value: new THREE.Vector3() } }, side: THREE.DoubleSide,
    vertexShader: 'varying float vY; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vY = w.y; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: 'uniform vec3 uId; varying float vY; void main() { if (vY < -0.002) discard; gl_FragColor = vec4(uId, 1.0); }',
  });
  mat.onBeforeRender = (r, s, c, g, o) => { const i = o.userData.i; mat.uniforms.uId.value.set((i & 255) / 255, (i >> 8) / 255, 0); mat.uniformsNeedUpdate = true; };
  meshes.forEach((m, i) => {
    // See-through parts hide nothing.
    if ([m.material].flat().some((x) => x.userData.seeThrough || x.alphaTest || x.transmission)) return;
    const proxy = new THREE.Mesh(m.geometry, mat);
    proxy.matrixAutoUpdate = false;
    proxy.matrix.copy(m.matrixWorld);
    proxy.userData.i = i + 1;
    scene.add(proxy);
  });
  const { center, radius } = bounds.getBoundingSphere(new THREE.Sphere());
  const cam = new THREE.PerspectiveCamera(50, 1, radius * 0.05, radius * 6);
  const rt = new THREE.WebGLRenderTarget(N, N, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const px = new Uint8Array(N * N * 4), seen = new Uint8Array(meshes.length + 1);
  const views = [];
  for (const [el, n] of [[0.02, 16], [0.35, 12], [0.75, 8], [1.3, 3]]) for (let i = 0; i < n; i++) views.push([el, ((i + el) / n) * Math.PI * 2]);
  for (const [el, az] of views) {
    cam.position.setFromSphericalCoords(radius * 2.3, Math.PI / 2 - el, az).add(center);
    cam.lookAt(center);
    const prev = renderer.getRenderTarget(), bg = renderer.getClearColor(new THREE.Color()), a = renderer.getClearAlpha();
    renderer.setClearColor(0, 0);
    renderer.setRenderTarget(rt);
    renderer.render(scene, cam);
    renderer.readRenderTargetPixels(rt, 0, 0, N, N, px);
    renderer.setRenderTarget(prev);
    renderer.setClearColor(bg, a);
    for (let i = 0; i < px.length; i += 4) seen[px[i] | (px[i + 1] << 8)] = 1;
    yield;
  }
  rt.dispose(); mat.dispose();
  return new Set(scene.children.filter((p) => !seen[p.userData.i]).map((p) => meshes[p.userData.i - 1]));
}
