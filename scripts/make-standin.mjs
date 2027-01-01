// Builds stand-in geometry for the Linea from the blueprint layout until the real model lands.
// Usage: npm run standin -- <path/to/layout.json>
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { readFileSync, writeFileSync } from 'node:fs';

globalThis.FileReader = class {
  readAsArrayBuffer(blob) {
    blob.arrayBuffer().then((r) => { this.result = r; this.onloadend(); });
  }
};

const layout = JSON.parse(readFileSync(process.argv[2] ?? '/cursor/stores/bc-aa5cb0e4-e9bd-47ba-ad26-45649010bf2c/internal/linea/layout-v2.json', 'utf8'));

const extra = {
  hose_clear: { transparent: true, opacity: 0.5 },
  silicone_clear: { transparent: true, opacity: 0.5 },
  led_white: { emissive: '#fff4e6' },
  display_red: { emissive: '#ff2a1a', emissiveIntensity: 0.6 },
};
const materials = Object.fromEntries(Object.entries(layout.materials).map(([name, m]) =>
  [name, new THREE.MeshStandardMaterial({ name, color: m.color, metalness: m.metalness, roughness: m.roughness, ...extra[name] })]));

// Everything below is in millimeters.
const box = (x0, y0, z0, x1, y1, z1) => new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
const orient = (g, axis) => (axis === 'x' ? g.rotateZ(-Math.PI / 2) : axis === 'z' ? g.rotateX(Math.PI / 2) : g);
const cyl = (axis, r, len, x, y, z, r2 = r, seg = 32) => orient(new THREE.CylinderGeometry(r, r2, len, seg), axis).translate(x, y, z);
// Closed-wall lathe from a [radius, along] outline, so shells have real thickness.
const lathe = (axis, outline, x, y, z) => orient(new THREE.LatheGeometry([...outline, outline[0]].map((p) => new THREE.Vector2(...p)), 40), axis).translate(x, y, z);
const vessel = (r, len, t, x, y, z) => lathe('x', [[0, -len / 2], [r, -len / 2], [r, len / 2], [0, len / 2], [0, len / 2 - t], [r - t, len / 2 - t], [r - t, t - len / 2], [0, t - len / 2]], x, y, z);
const sleeve = (r, len, t, x, y, z) => lathe('x', [[r - t, -len / 2], [r, -len / 2], [r, len / 2], [r - t, len / 2]], x, y, z);
const ring = (ri, ro, y0, y1, x, z) => lathe('y', [[ri, y0], [ro, y0], [ro, y1], [ri, y1]], x, 0, z);
const cup = (r, y0, y1, t, x, z) => lathe('y', [[0, y0], [r, y0], [r, y1], [r - t, y1], [r - t, y0 + t], [0, y0 + t]], x, 0, z);
const tray = ([x0, y0, z0], [x1, y1, z1], t = 3) => [box(x0, y0, z0, x1, y0 + t, z1), box(x0, y0, z0, x0 + t, y1, z1), box(x1 - t, y0, z0, x1, y1, z1), box(x0, y0, z0, x1, y1, z0 + t), box(x0, y0, z1 - t, x1, y1, z1)];
const tube = (pts, r) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, 'catmullrom', 0.15), pts.length * 8, r, 10);
const loop = (x0, x1, y, z, w) => tube([[x0, y, z - w], [x1 - 20, y, z - w], [x1, y, z], [x1 - 20, y, z + w], [x0, y, z + w]], 4);
const both = (f) => [-1, 1].flatMap(f);
const sbox = (s, a, b, y0, y1, z0, z1) => box(s < 0 ? -b : a, y0, z0, s < 0 ? -a : b, y1, z1);

const shapes = {
  upper_surround: () => [...both((s) => sbox(s, 343, 346.5, 262, 444, -280, 98)), box(-346, 280, -282, 346, 444, -278)],
  rear_panel: () => [box(-310, 110, -242, 310, 284, -238)],
  side_panel: (c, s) => [sbox(s, 307, 311, 110, 280, -240, 96)],
  cup_tray_rim: () => [...both((s) => sbox(s, 323, 346, 440, 444, -292, 98)), box(-346, 440, -292, 346, 444, -258)],
  cup_tray: (c) => tray(c.min, c.max),
  cup_grids: () => Array.from({ length: 16 }, (_, i) => box(-316 + i * 40, 428, -250, -290 + i * 40, 432, 94)),
  control_panel: () => [box(-315, 298, 236, 315, 410, 239), ...both((s) => sbox(s, 312, 315, 298, 410, 98, 239)), box(-315, 298, 98, 315, 300, 239)],
  group_cover: () => [box(-313, 409, 98, 313, 412, 238)],
  base_frame: () => [box(-302, 100, -236, 302, 106, 74), ...both((s) => sbox(s, 290, 302, 29, 110, -236, 74)), box(-302, 29, -236, 302, 110, -226), box(-302, 29, 64, 302, 110, 74)],
  upper_frame: () => [
    ...both((s) => [sbox(s, 300, 304, 108, 140, -230, 96), sbox(s, 300, 304, 108, 372, -230, -190), sbox(s, 300, 304, 108, 372, 60, 96), sbox(s, 300, 304, 330, 372, -230, 96), sbox(s, 334, 338, 372, 440, -260, 96)]),
    box(-338, 372, -262, 338, 440, -258), box(-300, 376, 84, 300, 396, 94), box(-300, 128, 82, 300, 142, 94), box(-300, 250, -244, 300, 276, -238),
  ],
  front_rails: () => both((s) => sbox(s, 250, 294, 29, 34, 74, 250)),
  feet: () => both((s) => [[232, -195], [269, 155]].map(([x, z]) => box(s * x - 36, 0, z - 23, s * x + 36, 29, z + 23))),
  front_base: () => [box(-329, 29, 259, 329, 110, 262), ...both((s) => sbox(s, 326, 329, 29, 110, 74, 262))],
  drip_tray: () => tray([-326, 88, 100], [326, 110, 260]),
  drip_grid: () => Array.from({ length: 20 }, (_, i) => box(-325, 119, 102 + i * 8, 325, 122, 105 + i * 8)),
  drain_box: (c) => tray(c.min, c.max),
  electronics_box: (c) => tray(c.min, c.max, 2),
  coffee_boiler: () => [vessel(50, 470, 3, 0, 211, 6)],
  coffee_insulation: () => [sleeve(58, 440, 8, 0, 211, 6)],
  coffee_element: () => [cyl('x', 21, 24, -245, 200, 6, 21, 6), loop(-235, 195, 200, 6, 12)],
  coffee_probe: () => [cyl('z', 3, 42, 25, 225, 55), cyl('z', 12, 12, 25, 225, 66, 12, 6)],
  steam_boiler: () => [vessel(75, 444, 2.5, 0, 245, -148)],
  steam_insulation: () => [sleeve(88, 420, 13, 0, 245, -148)],
  steam_element: () => [cyl('x', 21, 24, -232, 205, -148, 21, 6), loop(-222, 172, 198, -148, 14), loop(-222, 150, 212, -148, 10)],
  level_probe: () => [cyl('y', 2.5, 120, -60, 295, -148), cyl('y', 10, 14, -60, 330, -148, 10, 6)],
  low_level_probe: () => [cyl('y', 2.5, 130, -14, 290, -148), cyl('y', 10, 14, -14, 330, -148, 10, 6)],
  steam_probe: () => [cyl('y', 3, 76, 101, 296, -103), cyl('y', 10, 12, 101, 311, -103, 10, 6)],
  group: (c, s) => {
    const x = s * 120;
    return [
      lathe('y', [[0, 284], [46.5, 284], [46.5, 320], [38, 320], [38, 292], [0, 292]], x, 0, 173),
      lathe('z', [[26, 0], [30, 0], [30, 1], [26, 1]], 0, 0, 0).scale(1.1, 0.6, 110).translate(x, 298, 30),
      box(x - 40, 240, 0, x + 40, 285, 60),
    ];
  },
  group_cap: (c, s) => [cyl('y', 55, 10, s * 120, 325, 173)],
  bayonet_ring: (c, s) => [ring(36.5, 55, 273, 283, s * 120, 173), ring(36.5, 47, 262, 273, s * 120, 173)],
  group_gasket: (c, s) => [ring(28.5, 35.8, 277.4, 285.6, s * 120, 173)],
  shower_screen: (c, s) => [ring(5, 28.7, 277.2, 283.8, s * 120, 173)],
  diffuser_screw: (c, s) => [cyl('y', 4.5, 12, s * 120, 282, 173)],
  basket: (c, s) => [cup(30, 253, 277.5, 1, s * 120, 173)],
  puck: (c, s) => [cyl('y', 28.8, 12, s * 120, 260, 173)],
  portafilter: (c, s) => {
    const x = s * 120;
    return [cup(36, 228, 277.5, 4, x, 173), tube([[x, 255, 205], [x - 45, 228, 360]], 13), ...both((d) => tube([[x, 230, 175], [x + d * 18, 200, 181]], 5))];
  },
  pump_motor: () => [cyl('x', 60, 200, 80, -720, 0), box(0, -800, -60, 160, -780, 60), box(60, -665, -25, 110, -640, 25)],
  pump_head: () => [cyl('x', 37, 90, 227, -720, 0)],
  steam_knob: (c, s) => [cyl('z', 25, 53, s * 278, 354, 266)],
  pressure_gauge: () => [cyl('z', 28, 50, 0, 354, 215)],
  barista_lights: () => [-180, -60, 60, 180].map((x) => cyl('y', 12, 8, x, 298, 205)),
  steam_valve: (c, s) => [cyl('z', 15, 65, s * 278, 354, 182), cyl('z', 5, 30, s * 278, 354, 225), cyl('y', 10, 56, s * 281, 326, 194)],
  hot_water_spout: () => [cyl('y', 5, 30, 218, 283, 172), cyl('y', 12, 27, 218, 256, 172, 8)],
  safety_valve: () => [cyl('y', 25, 72, 48, 356, -140)],
};

function generic({ min, max }) {
  const size = max.map((v, i) => v - min[i]);
  const mid = max.map((v, i) => (v + min[i]) / 2);
  const long = size.indexOf(Math.max(...size));
  const [a, b] = size.filter((_, i) => i !== long);
  if (Math.abs(a - b) < 4 && size[long] > a * 1.3) return [cyl('xyz'[long], a / 2, size[long], ...mid, a / 2, 16)];
  return [box(...min, ...max)];
}

const scene = new THREE.Scene();
for (const c of layout.components) {
  const route = layout.routes[c.id];
  const side = c.id.endsWith('_left') ? -1 : c.id.endsWith('_right') ? 1 : 0;
  const shape = shapes[c.id] || (side && shapes[c.id.replace(/_(left|right)$/, '')]) || generic;
  const parts = route ? route.paths.map((p) => tube(p, route.od / 2)) : shape(c, side);
  const geo = mergeGeometries(parts).scale(0.001, 0.001, 0.001);
  const mesh = new THREE.Mesh(geo, materials[c.material]);
  mesh.name = c.id;
  mesh.userData = { id: c.id, layer: c.layer, system: c.system };
  scene.add(mesh);
}

const glb = await new GLTFExporter().parseAsync(scene, { binary: true });
writeFileSync(new URL('../public/entries/linea/linea.glb', import.meta.url), Buffer.from(glb));
console.log(`Wrote ${layout.components.length} components, ${(glb.byteLength / 1e6).toFixed(1)} MB`);
