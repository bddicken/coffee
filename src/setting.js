import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { fullscreen } from './post.js';

const BASE = `${import.meta.env.BASE_URL}setting/`;
export const ENV_PEAK = 6; // matches scripts/setting/env.py
// Lifts and neutralizes the baked light toward bright daylight.
const GRADE = 'vec3(1.5, 1.6, 1.8)';
export const SHADOW = 'pow(sh.r, 2.4) * mix(0.45, 1.0, sh.g)';

// The café is built and lit in Blender by scripts/setting; its diffuse light arrives prebaked.
export async function loadSetting(gltfLoader) {
  const tex = async (name) => {
    const t = await new THREE.TextureLoader().loadAsync(BASE + name);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const [meta, gltf, lightmap, outside, env] = await Promise.all([
    fetch(`${BASE}cafe.json`).then((r) => r.json()),
    gltfLoader.loadAsync(`${BASE}cafe.glb`),
    tex('lightmap.jpg'), tex('outside.jpg'), tex('env.jpg'),
  ]);
  lightmap.flipY = false;
  lightmap.channel = 1;
  env.mapping = THREE.EquirectangularReflectionMapping;
  return { meta, root: gltf.scene, lightmap, outside, env };
}

export function buildSetting({ meta, root, lightmap, outside }, { envMap, aniso, shadow }) {
  const group = new THREE.Group();
  const backbar = [];
  let top;
  const uniforms = { tShadow: { value: shadow.texture }, uShadowRect: { value: shadow.rect } };
  root.traverse((o) => {
    if (!o.isMesh) return;
    const src = o.material;
    const part = o.parent === root ? o.name : o.parent.name;
    if (part.startsWith('backbar')) backbar.push(o);
    if (part === 'glow') {
      o.material = new THREE.MeshBasicMaterial({ color: new THREE.Color(...meta.glow[src.name]) });
      return;
    }
    const m = src.clone();
    const perVertex = !!o.geometry.attributes.color;
    const counter = part === 'counter';
    if (counter) top = o;
    if (!perVertex) Object.assign(m, { side: THREE.FrontSide, lightMap: lightmap, lightMapIntensity: meta.lightmap });
    Object.assign(m, { forceSinglePass: true, envMap, envMapIntensity: ENV_PEAK });
    for (const t of [m.map, m.normalMap, m.roughnessMap]) if (t) t.anisotropy = aniso;
    m.customProgramCacheKey = () => `baked${perVertex}${counter}`;
    m.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.fragmentShader = 'uniform sampler2D tShadow; uniform vec4 uShadowRect;\n' + shader.fragmentShader
        .replace('#include <color_fragment>', '')
        .replace('#include <aomap_fragment>', `
          vec3 baked = ${perVertex ? `vColor.rgb * vColor.rgb * ${meta.vertex.toFixed(4)}` : 'lightMapIrradiance'};
          float open = clamp(dot(baked, vec3(0.333)) * 2.5, 0.15, 1.0);
          baked = mix(vec3(dot(baked, vec3(0.2126, 0.7152, 0.0722))), baked, 0.5) * ${GRADE};
          ${counter ? `
          vec3 wp = cameraPosition + (vec4(-vViewPosition, 0.0) * viewMatrix).xyz;
          vec2 sh = mix(vec2(1.0), texture2D(tShadow, (wp.xz - uShadowRect.xy) * uShadowRect.zw).rg, step(-0.003, wp.y));
          baked *= ${SHADOW};
          open *= sh.r * sh.r;` : ''}
          reflectedLight.directDiffuse = vec3(0.0);
          reflectedLight.directSpecular = vec3(0.0);
          reflectedLight.indirectDiffuse = material.diffuseContribution * baked;
          reflectedLight.indirectSpecular *= open;`);
    };
    o.material = m;
  });
  group.add(root);

  // What shows through the windows.
  const sky = new THREE.Mesh(new THREE.SphereGeometry(20, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { map: { value: outside }, uScale: { value: meta.outside } },
    vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `#include <common>
      uniform sampler2D map; uniform float uScale; varying vec3 vDir;
      void main() { gl_FragColor = vec4(textureLod(map, equirectUv(normalize(vDir)), 0.0).rgb * uScale, 1.0); }`,
  }));
  sky.renderOrder = -1;
  group.add(sky);
  const b = new THREE.Box3().setFromObject(top);
  return {
    group,
    // Lets the model reflect the countertop it stands on.
    counter: { ...uniforms, tStone: { value: top.material.map }, uCounter: { value: new THREE.Vector4(b.min.x, b.min.z, b.max.x, b.max.z) } },
    // Walls are one-sided; clear the back bar too when the camera orbits behind it.
    update(eye) { for (const o of backbar) o.visible = eye.z > meta.backbar + 0.15; },
  };
}

// Bakes the model's soft shadow on the countertop: r = sky visibility, g = key light visibility.
export function bakeShadow(renderer, model, bounds, keyDir) {
  const c = bounds.getCenter(new THREE.Vector3()), size = bounds.getSize(new THREE.Vector3());
  const top = size.y * 1.02 + 0.001;
  const reach = top * 1.6;
  const span = Math.max(size.x, size.z) + reach * 2;
  const N = 512;
  const rt = () => new THREE.WebGLRenderTarget(N, N, { type: THREE.HalfFloatType, depthBuffer: false });
  const heights = rt(), out = rt();
  // Highest and lowest surface over each point, gathered with max blending.
  const holder = new THREE.Scene();
  holder.overrideMaterial = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, depthTest: false, depthWrite: false, forceSinglePass: true,
    blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    uniforms: { uTop: { value: top } },
    vertexShader: `varying float vY;
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vY = w.y; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform float uTop; varying float vY;
      void main() { if (vY < -0.001) discard; float y = clamp(vY, 0.0, uTop); gl_FragColor = vec4(y + 0.01, uTop - y + 0.01, 0.0, 1.0); }`,
  });
  const cam = new THREE.OrthographicCamera(-span / 2, span / 2, span / 2, -span / 2, 0, top * 4);
  cam.position.set(c.x, top * 2, c.z);
  cam.up.set(0, 0, -1);
  cam.lookAt(c.x, 0, c.z);

  const bake = fullscreen(`varying vec2 vUv; uniform sampler2D tH; uniform float uSpan, uTop, uReach; uniform vec3 uKey;
    // (low, high) of the column at p; low > high when empty.
    vec2 col(vec2 p) {
      vec2 uv = p / uSpan + 0.5;
      vec2 h = textureLod(tH, vec2(uv.x, 1.0 - uv.y), 0.0).rg;
      return h.r <= 0.005 ? vec2(1e3, -1e3) : vec2(uTop - h.g + 0.01, h.r - 0.01);
    }
    void main() {
      vec2 p = (vUv - 0.5) * uSpan;
      float j0 = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      float sky = 0.0;
      const int DIRS = 16, STEPS = 16;
      for (int i = 0; i < DIRS; i++) {
        float a = (float(i) + j0) / float(DIRS) * 6.2832;
        vec2 d = vec2(cos(a), sin(a));
        float blocked = 0.0;
        for (int j = 0; j < STEPS; j++) {
          float t = (float(j) + 0.5) / float(STEPS);
          float r = t * t * uReach + uSpan / 1024.0;
          vec2 h = col(p + d * r);
          if (h.y > -1.0) {
            // Share of the cosine-weighted slice this column covers.
            vec2 s = h * h / (h * h + r * r);
            blocked = max(blocked, (s.y - s.x) * (1.0 - t * t * t));
          }
        }
        sky += 1.0 - blocked;
      }
      float contact = smoothstep(0.0, uTop * 0.05, col(p).x);

      vec3 tx = normalize(cross(uKey, vec3(0.0, 1.0, 0.0))), ty = cross(tx, uKey);
      float lit = 0.0;
      const int RAYS = 24, MARCH = 24;
      for (int i = 0; i < RAYS; i++) {
        float a = float(i) * 2.39996 + j0 * 6.2832, r = sqrt((float(i) + 0.5) / float(RAYS)) * 0.3;
        vec3 d = normalize(uKey + (tx * cos(a) + ty * sin(a)) * r);
        float len = uTop / max(d.y, 0.15), vis = 1.0;
        for (int j = 0; j < MARCH; j++) {
          float t = (float(j) + j0) / float(MARCH);
          vec3 q = d * (t * t * len);
          vec2 h = col(p + q.xz);
          if (q.y > h.x - 0.01 * uTop && q.y < h.y) { vis = 0.0; break; }
        }
        lit += vis;
      }
      gl_FragColor = vec4(sky / float(DIRS) * mix(0.1, 1.0, contact), lit / float(RAYS) * contact, 0.0, 1.0);
    }`, { tH: { value: heights.texture }, uSpan: { value: span }, uTop: { value: top }, uReach: { value: reach }, uKey: { value: keyDir } });
  const quad = new FullScreenQuad(bake);
  return {
    rect: new THREE.Vector4(c.x - span / 2, c.z - span / 2, 1 / span, 1 / span),
    texture: out.texture,
    update() {
      const parent = model.parent, prev = renderer.getClearColor(new THREE.Color()), prevA = renderer.getClearAlpha();
      holder.add(model);
      renderer.setClearColor(0x000000, 0);
      renderer.setRenderTarget(heights);
      renderer.render(holder, cam);
      renderer.setClearColor(prev, prevA);
      parent.add(model);
      renderer.setRenderTarget(out);
      quad.render(renderer);
      renderer.setRenderTarget(null);
    },
  };
}
