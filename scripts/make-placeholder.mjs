// Generates placeholder geometry and manifest for the Linea until the real model lands.
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { writeFileSync, mkdirSync } from 'node:fs';

globalThis.FileReader = class {
  readAsArrayBuffer(blob) {
    blob.arrayBuffer().then((r) => { this.result = r; this.onloadend(); });
  }
};

const mat = (color, metalness, roughness, extra = {}) => new THREE.MeshStandardMaterial({ color, metalness, roughness, ...extra });
const M = {
  steel: mat(0xd8dadc, 1, 0.22),
  chrome: mat(0xf0f0f0, 1, 0.06),
  brushed: mat(0xb8bcc0, 1, 0.38),
  dark: mat(0x2a2a2c, 0.3, 0.5),
  black: mat(0x151515, 0, 0.35),
  red: mat(0xb3121b, 0.1, 0.3),
  copper: mat(0xd98a5f, 1, 0.28),
  brass: mat(0xd4a84b, 1, 0.3),
  boiler: mat(0xc9c6c0, 1, 0.32),
  element: mat(0x6d6a66, 1, 0.4),
  motor: mat(0x2f4a63, 0.4, 0.45),
  pcb: mat(0x1f6b45, 0.1, 0.5),
  white: mat(0xf4f1ea, 0, 0.15),
  coffee: mat(0x4a2a16, 0, 0.4),
  glass: mat(0xffffff, 0, 0.05, { transparent: true, opacity: 0.25 }),
};

const scene = new THREE.Scene();
const components = [];
let current;

function part(id, label, subassembly, layer, system, description, build) {
  current = new THREE.Group();
  current.name = id;
  current.userData = { id, layer, system };
  scene.add(current);
  components.push({ id, label, subassembly, layer, system, description });
  build();
}
function add(geo, material, x = 0, y = 0, z = 0, rot) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  if (rot) m.rotation.set(...rot);
  current.add(m);
  return m;
}
const box = (w, h, d, material, x, y, z, r = 0.004) =>
  add(r > 0.003 ? new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2, h / 2, d / 2)) : new THREE.BoxGeometry(w, h, d), material, x, y, z);
const AX = { x: [0, 0, Math.PI / 2], y: [0, 0, 0], z: [Math.PI / 2, 0, 0] };
const cyl = (r, len, material, x, y, z, axis = 'y', r2 = r) =>
  add(new THREE.CylinderGeometry(r, r2, len, 32), material, x, y, z, AX[axis]);
const ball = (r, material, x, y, z, s = [1, 1, 1]) => add(new THREE.SphereGeometry(r, 24, 12), material, x, y, z).scale.set(...s);
const tube = (pts, r, material) => {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, 'catmullrom', 0.2);
  return add(new THREE.TubeGeometry(curve, pts.length * 10, r, 10), material);
};

const W = 0.69, GX = [-0.13, 0.13];

// Shell
part('side_panels', 'Side panels', 'Bodywork', 'shell', 'body', 'Brushed stainless panels that enclose the boilers and plumbing.', () => {
  for (const s of [-1, 1]) {
    box(0.012, 0.42, 0.4, M.steel, s * W / 2, 0.28, -0.07, 0.005);
    box(0.012, 0.07, 0.14, M.steel, s * W / 2, 0.105, 0.2, 0.005);
    box(0.004, 0.03, 0.16, M.red, s * (W / 2 + 0.007), 0.36, -0.07, 0.002);
  }
});
part('front_panel', 'Front panel', 'Bodywork', 'shell', 'body', 'Polished splash panel behind the group heads and the fascia above them.', () => {
  box(W, 0.26, 0.01, M.chrome, 0, 0.27, 0.07);
  box(W, 0.09, 0.012, M.steel, 0, 0.445, 0.13);
  box(W, 0.01, 0.06, M.steel, 0, 0.4, 0.1);
  box(0.14, 0.022, 0.004, M.red, 0, 0.2, 0.077, 0.002);
});
part('rear_panel', 'Rear panel', 'Bodywork', 'shell', 'body', 'Rear access panel for servicing the boilers and pump.', () => {
  box(W, 0.42, 0.012, M.steel, 0, 0.28, -0.27);
});
part('cup_tray', 'Cup warmer', 'Bodywork', 'shell', 'body', 'Perforated top tray that uses rising boiler heat to warm cups, ringed by a guard rail.', () => {
  box(W, 0.012, 0.41, M.brushed, 0, 0.49, -0.07);
  for (let i = -6; i <= 6; i++) box(0.03, 0.002, 0.3, M.dark, i * 0.045, 0.4965, -0.07, 0.001);
  tube([[-0.33, 0.53, 0.11], [-0.33, 0.53, -0.26], [0.33, 0.53, -0.26], [0.33, 0.53, 0.11]], 0.006, M.chrome);
  for (const [x, z] of [[-0.33, 0.1], [-0.33, -0.25], [0.33, -0.25], [0.33, 0.1]]) cyl(0.005, 0.04, M.chrome, x, 0.51, z);
});
part('drip_tray', 'Drip tray', 'Bodywork', 'fittings', 'body', 'Catches spent water and drips and routes them to the drain.', () => {
  box(W, 0.06, 0.2, M.steel, 0, 0.1, 0.17, 0.008);
  box(W - 0.03, 0.004, 0.17, M.dark, 0, 0.131, 0.17, 0.002);
  for (let i = 0; i < 44; i++) box(0.007, 0.005, 0.17, M.chrome, -0.322 + i * 0.015, 0.134, 0.17, 0.002);
});

// Frame
part('frame', 'Chassis', 'Chassis', 'frame', 'body', 'Welded steel frame that carries the weight of both boilers.', () => {
  box(W - 0.03, 0.012, 0.33, M.brushed, 0, 0.076, -0.1);
  for (const x of [-0.325, 0.325]) for (const z of [-0.255, 0.055]) box(0.018, 0.4, 0.018, M.brushed, x, 0.28, z, 0);
  for (const z of [-0.255, 0.055]) box(0.66, 0.016, 0.016, M.brushed, 0, 0.475, z, 0);
  for (const x of [-0.325, 0.325]) box(0.016, 0.016, 0.31, M.brushed, x, 0.475, -0.1, 0);
});
part('feet', 'Feet', 'Chassis', 'frame', 'body', 'Adjustable feet that level the machine on the counter.', () => {
  for (const x of [-0.29, 0.29]) for (const z of [-0.22, 0.2]) {
    cyl(0.022, 0.06, M.chrome, x, 0.04, z, 'y', 0.016);
    cyl(0.02, 0.01, M.black, x, 0.005, z);
  }
});

// Externals that stay visible
GX.forEach((x, i) => {
  const side = i ? 'right' : 'left', Side = i ? 'Right' : 'Left';
  part(`group_${side}`, `${Side} group head`, 'Group head', 'fittings', 'brew', 'Saturated group welded directly to the coffee boiler, so brew water and group stay at the same temperature.', () => {
    cyl(0.04, 0.1, M.chrome, x, 0.355, 0.12, 'z');
    cyl(0.048, 0.07, M.chrome, x, 0.345, 0.17);
    ball(0.048, M.chrome, x, 0.38, 0.17, [1, 0.5, 1]);
    cyl(0.052, 0.015, M.chrome, x, 0.312, 0.17);
  });
  part(`portafilter_${side}`, `${Side} portafilter`, 'Group head', 'fittings', 'brew', 'Holds the basket of ground coffee and locks into the group head.', () => {
    cyl(0.045, 0.03, M.chrome, x, 0.29, 0.17, 'y', 0.035);
    cyl(0.008, 0.025, M.chrome, x, 0.265, 0.17);
    for (const s of [-1, 1]) add(new THREE.CylinderGeometry(0.006, 0.005, 0.025, 16), M.chrome, x + s * 0.012, 0.248, 0.17, [0, 0, s * 0.7]);
    cyl(0.008, 0.05, M.chrome, x, 0.29, 0.23, 'z');
    add(new THREE.CylinderGeometry(0.016, 0.012, 0.11, 24), M.black, x, 0.285, 0.3, [Math.PI / 2 + 0.1, 0, 0]);
  });
  part(`keypad_${side}`, `${Side} keypad`, 'Controls', 'fittings', 'controls', 'Programmable dose buttons that open the group solenoid valve.', () => {
    box(0.1, 0.03, 0.012, M.black, x, 0.45, 0.14, 0.005);
    for (let b = 0; b < 4; b++) cyl(0.007, 0.006, M.chrome, x - 0.033 + b * 0.022, 0.45, 0.147, 'z');
  });
});
part('cup', 'Espresso cup', 'Service', 'fittings', 'brew', 'A preheated ceramic cup keeps the shot hot.', () => {
  const prof = [[0, 0], [0.02, 0], [0.024, 0.005], [0.034, 0.03], [0.037, 0.06], [0.033, 0.06], [0.03, 0.03], [0.02, 0.01], [0, 0.01]].map((p) => new THREE.Vector2(...p));
  add(new THREE.LatheGeometry(prof, 40), M.white, -0.13, 0.145, 0.17);
  cyl(0.06, 0.008, M.white, -0.13, 0.141, 0.17, 'y', 0.045);
  cyl(0.032, 0.004, M.coffee, -0.13, 0.19, 0.17);
  add(new THREE.TorusGeometry(0.014, 0.004, 10, 20), M.white, -0.093, 0.178, 0.17);
});
for (const [s, side] of [[-1, 'left'], [1, 'right']]) {
  part(`steam_wand_${side}`, `${s < 0 ? 'Left' : 'Right'} steam wand`, 'Steam', 'fittings', 'steam', 'Articulated wand that injects dry steam into milk to heat and texture it.', () => {
    cyl(0.025, 0.03, M.black, s * 0.28, 0.45, 0.15, 'z');
    ball(0.016, M.chrome, s * 0.28, 0.39, 0.15);
    tube([[s * 0.28, 0.39, 0.15], [s * 0.28, 0.35, 0.17], [s * 0.3, 0.27, 0.2], [s * 0.3, 0.2, 0.21]], 0.006, M.chrome);
    cyl(0.009, 0.04, M.black, s * 0.296, 0.29, 0.193);
  });
}
part('gauge', 'Pressure gauge', 'Controls', 'fittings', 'controls', 'Dual gauge showing brew pressure and steam boiler pressure.', () => {
  cyl(0.034, 0.012, M.chrome, 0, 0.445, 0.14, 'z');
  cyl(0.029, 0.004, M.white, 0, 0.445, 0.146, 'z');
  add(new THREE.BoxGeometry(0.003, 0.024, 0.002), M.red, 0.006, 0.452, 0.149, [0, 0, -0.7]);
  add(new THREE.CylinderGeometry(0.03, 0.03, 0.003, 32), M.glass, 0, 0.445, 0.152, AX.z);
});

// Internals
part('steam_boiler', 'Steam boiler', 'Steam boiler', 'internals', 'steam', 'Large insulated boiler that holds water and steam at about 1.5 bar and 127 °C.', () => {
  cyl(0.085, 0.46, M.boiler, 0, 0.36, -0.16, 'x');
  for (const s of [-1, 1]) ball(0.085, M.boiler, s * 0.23, 0.36, -0.16, [0.35, 1, 1]);
  cyl(0.012, 0.03, M.brass, 0.1, 0.455, -0.16);
});
part('steam_element', 'Steam heating element', 'Steam boiler', 'internals', 'heating', 'Immersion element that keeps the steam boiler at pressure.', () => {
  cyl(0.03, 0.02, M.brass, -0.265, 0.33, -0.16, 'x');
  for (const dz of [-0.015, 0.015]) tube([[-0.26, 0.33, -0.16 + dz], [0.15, 0.33, -0.16 + dz], [0.17, 0.35, -0.16 + dz], [-0.2, 0.35, -0.16 + dz]], 0.005, M.element);
});
part('coffee_boiler', 'Coffee boiler', 'Coffee boiler', 'internals', 'brew', 'Independent brew boiler held at about 93 °C, feeding both saturated groups.', () => {
  cyl(0.055, 0.4, M.boiler, 0, 0.37, -0.005, 'x');
  for (const s of [-1, 1]) ball(0.055, M.boiler, s * 0.2, 0.37, -0.005, [0.35, 1, 1]);
  for (const x of GX) cyl(0.035, 0.06, M.boiler, x, 0.36, 0.05, 'z');
});
part('coffee_element', 'Coffee heating element', 'Coffee boiler', 'internals', 'heating', 'PID-controlled element that holds brew temperature within a fraction of a degree.', () => {
  cyl(0.022, 0.02, M.brass, 0.225, 0.36, -0.005, 'x');
  tube([[0.22, 0.35, -0.005], [-0.15, 0.35, -0.005], [-0.17, 0.37, -0.005], [0.2, 0.37, -0.005]], 0.005, M.element);
});
GX.forEach((x, i) => {
  const side = i ? 'right' : 'left';
  part(`solenoid_${side}`, `${i ? 'Right' : 'Left'} solenoid valve`, 'Group head', 'internals', 'brew', 'Three-way valve that starts the shot and vents pressure when it ends.', () => {
    box(0.03, 0.03, 0.03, M.brass, x, 0.29, 0.03);
    cyl(0.016, 0.04, M.black, x, 0.255, 0.03);
  });
});
part('pump_motor', 'Pump motor', 'Pump', 'internals', 'water', 'Electric motor that spins the rotary vane pump during brewing and autofill.', () => {
  cyl(0.055, 0.16, M.motor, 0.12, 0.15, -0.15, 'x');
  for (let i = 0; i < 6; i++) cyl(0.059, 0.006, M.motor, 0.06 + i * 0.024, 0.15, -0.15, 'x');
  box(0.12, 0.02, 0.08, M.dark, 0.12, 0.092, -0.15);
});
part('pump', 'Rotary vane pump', 'Pump', 'internals', 'water', 'Raises mains water from about 3 bar to a steady 9 bar brewing pressure.', () => {
  cyl(0.035, 0.06, M.brass, 0.005, 0.15, -0.15, 'x');
  cyl(0.01, 0.03, M.brass, 0.005, 0.195, -0.15);
});
part('water_inlet', 'Water inlet', 'Plumbing', 'internals', 'water', 'Brings filtered mains water into the machine.', () => {
  tube([[-0.05, 0.08, -0.22], [-0.05, 0.11, -0.2], [0.005, 0.12, -0.15]], 0.007, M.copper);
});
part('brew_line', 'Brew supply line', 'Plumbing', 'internals', 'water', 'Carries pressurized water from the pump through a preheating coil into the coffee boiler.', () => {
  tube([[0.005, 0.21, -0.15], [-0.1, 0.24, -0.16], [-0.18, 0.3, -0.16], [-0.1, 0.39, -0.16], [0.05, 0.39, -0.16], [0.1, 0.3, -0.1], [0.05, 0.28, -0.02], [0.0, 0.32, -0.005]], 0.005, M.copper);
});
part('fill_line', 'Autofill line', 'Plumbing', 'internals', 'water', 'Refills the steam boiler when its level probe senses low water.', () => {
  tube([[0.005, 0.21, -0.15], [0.15, 0.24, -0.16], [0.18, 0.28, -0.16]], 0.005, M.copper);
  box(0.025, 0.025, 0.025, M.black, 0.15, 0.24, -0.16);
});
part('steam_line', 'Steam lines', 'Steam', 'internals', 'steam', 'Draw dry steam from the top of the boiler to each wand valve.', () => {
  for (const s of [-1, 1]) tube([[s * 0.15, 0.44, -0.16], [s * 0.15, 0.46, -0.12], [s * 0.28, 0.45, -0.02], [s * 0.28, 0.44, 0.12], [s * 0.28, 0.39, 0.15]], 0.005, M.copper);
});
part('drain_line', 'Drain manifold', 'Plumbing', 'internals', 'water', 'Collects water vented by the solenoid valves.', () => {
  tube([[-0.13, 0.29, 0.03], [-0.13, 0.2, 0.03], [-0.05, 0.12, 0.02], [-0.05, 0.08, 0.02]], 0.008, M.dark);
});
part('controller', 'Control board', 'Electronics', 'internals', 'controls', 'Runs the PID temperature loops, dosing and boiler autofill.', () => {
  box(0.16, 0.1, 0.05, M.dark, -0.2, 0.16, -0.03);
  box(0.14, 0.08, 0.004, M.pcb, -0.2, 0.16, -0.003, 0.001);
  for (let i = 0; i < 4; i++) box(0.02, 0.02, 0.012, M.black, -0.25 + i * 0.033, 0.17, 0.004, 0.001);
});

const manifest = {
  layers: [
    { id: 'shell', label: 'Body panels', shell: true },
    { id: 'fittings', label: 'Groups & fittings' },
    { id: 'frame', label: 'Frame' },
    { id: 'internals', label: 'Internals' },
  ],
  components,
};

const dir = new URL('../public/entries/linea/', import.meta.url);
mkdirSync(dir, { recursive: true });
writeFileSync(new URL('manifest.json', dir), JSON.stringify(manifest, null, 2) + '\n');
const glb = await new GLTFExporter().parseAsync(scene, { binary: true });
writeFileSync(new URL('linea.glb', dir), Buffer.from(glb));
console.log(`Wrote ${components.length} components, ${(glb.byteLength / 1e6).toFixed(1)} MB`);
