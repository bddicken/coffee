import * as THREE from 'three';

// Average brightness of a material, so dark parts also look dark in reflections.
function tones() {
  const cache = new Map();
  let px;
  return (mat) => {
    if (!cache.has(mat)) {
      let l = mat.color ? (mat.color.r + mat.color.g + mat.color.b) / 3 : 0.5;
      const img = mat.map?.image;
      if (img && !img.data) {
        px ??= Object.assign(document.createElement('canvas'), { width: 4, height: 4 }).getContext('2d', { willReadFrequently: true });
        px.drawImage(img, 0, 0, 4, 4);
        l *= (px.getImageData(0, 0, 4, 4).data.reduce((s, v, i) => s + (i % 4 < 3 ? v : 0), 0) / (48 * 255)) ** 2.2;
      } else if (img) l *= 0.6;
      cache.set(mat, Math.round(255 * Math.min(1, l + 0.05)));
    }
    return cache.get(mat);
  };
}

// Coarse occupancy grid of the assembled model (r = occupied, g = brightness), so polished panels reflect the body around them.
export function buildOcclusion(model, bounds, cells = 80) {
  const size = bounds.getSize(new THREE.Vector3());
  const cell = Math.max(size.x, size.y, size.z) / cells;
  const origin = bounds.min.clone().addScalar(-cell * 2);
  const [nx, ny, nz] = size.toArray().map((s) => Math.ceil(s / cell) + 4);
  const data = new Uint8Array(nx * ny * nz * 2);
  const toneOf = tones(), box = new THREE.Box3(), m = new THREE.Matrix4();
  const toGrid = new THREE.Matrix4().makeScale(1 / cell, 1 / cell, 1 / cell).multiply(new THREE.Matrix4().makeTranslation(-origin.x, -origin.y, -origin.z));
  let tone = 0;
  const mark = (x, y, z) => {
    const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
    if (i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz) return;
    const d = ((k * ny + j) * nx + i) * 2;
    data[d] = 255;
    if (tone > data[d + 1]) data[d + 1] = tone;
  };
  model.traverse((o) => {
    if (!o.isMesh) return;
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
  });
  const texture = new THREE.Data3DTexture(data, nx, ny, nz);
  Object.assign(texture, { format: THREE.RGFormat, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, unpackAlignment: 1, needsUpdate: true });
  return { texture, cell, origin, extent: new THREE.Vector3(nx, ny, nz).multiplyScalar(cell) };
}
