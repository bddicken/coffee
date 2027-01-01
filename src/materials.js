import * as THREE from 'three';
import { averageColor } from './occlusion.js';

// Finishes for the shared material names in the model blueprint. Clearcoat and anisotropy the glTF already carries win.
const FINISHES = {
  stainless_brushed: { anisotropy: 0.5 },
  gauge_face: { clearcoat: 1, clearcoatRoughness: 0.03 },
  // Fixed emission whatever the file says. The tint softens pure red toward how lit keys photograph.
  display_red: { glow: 1.1, tint: [1, 2, 5] },
  led_white: { glow: 3.5 },
  logo_red: { clearcoat: 0.8, clearcoatRoughness: 0.12 },
  label_plate: { clearcoat: 0.5, clearcoatRoughness: 0.2 },
  plastic_black: { clearcoat: 0.3, clearcoatRoughness: 0.2 },
  pcb_green: { clearcoat: 0.5, clearcoatRoughness: 0.25 },
  // The first matching name wins, so specific names come before general ones.
  brass_nickel: {},
  // `toward` pulls the average base color toward a measured one, keeping each texture's variation.
  brass: { toward: [0.76, 0.56, 0.24], pull: 0.7 },
  copper_element: { toward: [0.6, 0.28, 0.14], pull: 0.5 },
  copper: { toward: [0.8, 0.4, 0.22], pull: 0.6 },
  insulation: { toward: [0.72, 0.73, 0.75], pull: 1, bump: 0.8 },
  // Tamped grounds: deep brown with a soft sheen.
  coffee_grounds: { toward: [0.035, 0.012, 0.005], pull: 1, rough: 0.7, sheen: 0.3, sheenRoughness: 0.5, sheenColor: new THREE.Color(0.3, 0.16, 0.08) },
  wire_bundle: { clearcoat: 0.25, clearcoatRoughness: 0.3 },
};

// `glazed`: the model has real glass, so dials need no painted-on coat.
export function finishMaterial(src, hasUv = true, glazed = false) {
  if (!src.isMeshStandardMaterial) return src;
  // Smooths cut-out perforations under multisampling.
  if (src.alphaTest > 0) src.alphaToCoverage = true;
  if (src.transparent && (src.opacity < 1 || src.map) && !src.transmission) {
    // Blended glass and tubing keep their reflections at full strength.
    src.userData.seeThrough = true;
    // Tubing and milky plastics scatter light; glass stays clear.
    if (!src.name.startsWith('glass')) src.userData.milky = src.opacity > 0.35 && src.opacity < 1 ? 1 : 0.5;
    return Object.assign(src, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
  }
  const name = Object.keys(FINISHES).find((n) => src.name.startsWith(n) && /^($|[._\-\s])/.test(src.name.slice(n.length)));
  const { glow, tint = [1, 1, 1], toward, pull, bump, rough, ...finish } = FINISHES[name] ?? {};
  if (glow) {
    src.emissiveIntensity = glow;
    src.emissive.multiply(new THREE.Color(...tint));
    return src;
  }
  if (rough) src.roughness *= rough;
  if (toward) {
    const avg = averageColor(src).toArray();
    src.color.multiply(new THREE.Color(...toward.map((m, i) => (m / Math.max(avg[i], 0.005)) ** pull)));
  }
  if (bump) src.normalScale?.multiplyScalar(bump);
  if (!Object.keys(finish).length && !(src.anisotropy > 0 && !hasUv)) return src;
  if (glazed && name === 'gauge_face') return src;
  const m = src.isMeshPhysicalMaterial ? src : new THREE.MeshPhysicalMaterial();
  if (m !== src) {
    THREE.MeshStandardMaterial.prototype.copy.call(m, src);
    m.defines = { STANDARD: '', PHYSICAL: '' };
  }
  if (finish.anisotropy && !m.anisotropy) {
    m.anisotropy = finish.anisotropy;
    m.userData.worldGrain = true;
  }
  if (m.anisotropy > 0 && !hasUv) m.userData.worldGrain = true;
  if ((finish.clearcoat && !m.clearcoat) || (finish.sheen && !m.sheen)) Object.assign(m, finish);
  return m;
}

// Brushing runs horizontally around the body whatever the UV layout is.
export const WORLD_GRAIN = `
  #ifdef USE_ANISOTROPY
  {
    vec3 grainN = transformDirectionByInverseViewMatrix(normal, viewMatrix);
    vec3 grain = abs(grainN.y) > 0.8 ? vec3(1.0, 0.0, 0.0) : normalize(cross(vec3(0.0, 1.0, 0.0), grainN));
    grain = mat3(viewMatrix) * grain;
    grain = normalize(grain - normal * dot(grain, normal));
    // Highlights stretch across the grain, so the rough (tangent) axis is perpendicular to it.
    tbn = mat3(cross(grain, normal), grain, normal);
  }
  #endif
`;
