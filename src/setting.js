import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { fullscreen } from './post.js';

const BASE = `${import.meta.env.BASE_URL}setting/`;
export const ENV_PEAK = 6; // matches scripts/setting/env.py
// Lifts and neutralizes the baked light toward bright daylight.
const GRADE = 'vec3(1.5, 1.6, 1.8)';
export const SHADOW = 'mix(0.06, 1.0, pow(sh.r, 2.4)) * mix(0.5, 1.0, sh.g)';
export const TOP_TILE = 1.83; // meters covered by the countertop texture, as in scripts/setting/cafe.py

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
          // Satin sheen, held back where the body hides the room.
          open *= 1.4 * sh.r * sh.r;` : ''}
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
    counter: { ...uniforms, tTop: { value: top.material.map }, uCounter: { value: new THREE.Vector4(b.min.x, b.min.z, b.max.x, b.max.z) } },
    // Walls are one-sided; clear the back bar too when the camera orbits behind it.
    update(eye) { for (const o of backbar) o.visible = eye.z > meta.backbar + 0.15; },
  };
}

// Bakes the model's soft shadow on the countertop: r = sky visibility, g = key light visibility.
export function bakeShadow(renderer, model, bounds, keyDir) {
  const c = bounds.getCenter(new THREE.Vector3()), size = bounds.getSize(new THREE.Vector3());
  const top = size.y * 1.02 + 0.001;
  const reach = top * 1.2;
  const span = Math.max(size.x, size.z) + reach * 2;
  const N = 768;
  const rt = () => new THREE.WebGLRenderTarget(N, N, { type: THREE.HalfFloatType, depthBuffer: false });
  const heights = rt(), out = rt();
  // Highest and lowest surface over each point, gathered with max blending in two height bands
  // so that a handle sticking out above the base does not cast a solid wall of shadow.
  const holder = new THREE.Scene();
  holder.overrideMaterial = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, depthTest: false, depthWrite: false, forceSinglePass: true,
    blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    uniforms: { uTop: { value: top } },
    vertexShader: `varying float vY;
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vY = w.y; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform float uTop; varying float vY;
      void main() { if (vY < -0.001) discard; float y = clamp(vY, 0.0, uTop); vec2 h = vec2(y + 0.01, uTop - y + 0.01);
        gl_FragColor = y < uTop * 0.3 ? vec4(h, 0.0, 0.0) : vec4(0.0, 0.0, h); }`,
  });
  const cam = new THREE.OrthographicCamera(-span / 2, span / 2, span / 2, -span / 2, 0, top * 4);
  cam.position.set(c.x, top * 2, c.z);
  cam.up.set(0, 0, -1);
  cam.lookAt(c.x, 0, c.z);

  const bake = fullscreen(`varying vec2 vUv; uniform sampler2D tH; uniform float uSpan, uTop, uReach; uniform vec3 uKey;
    vec4 bands(vec2 p) {
      vec2 uv = p / uSpan + 0.5;
      return textureLod(tH, vec2(uv.x, 1.0 - uv.y), 0.0);
    }
    // (low, high) of one band; low > high when empty.
    vec2 band(vec2 h) { return h.r <= 0.005 ? vec2(1e3, -1e3) : vec2(uTop - h.g + 0.01, h.r - 0.01); }
    vec2 col(vec2 p) {
      vec4 b = bands(p);
      vec2 lo = band(b.rg), hi = band(b.ba);
      return vec2(min(lo.x, hi.x), max(lo.y, hi.y));
    }
    bool inside(vec2 h, float y) { return y > h.x - 0.01 * uTop && y < h.y + 0.02 * uTop; }
    // Overlap of an interval with four equal slices of the cosine-weighted sky.
    vec4 cover(vec2 s, float o, float w) {
      vec4 a = o + vec4(0.0, 1.0, 2.0, 3.0) * w;
      return clamp((min(a + w, vec4(s.y)) - max(a, vec4(s.x))) / w, 0.0, 1.0);
    }
    void main() {
      vec2 p = (vUv - 0.5) * uSpan;
      float j0 = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      float sky = 0.0;
      const int DIRS = 16, STEPS = 20;
      for (int i = 0; i < DIRS; i++) {
        float a = (float(i) + j0) / float(DIRS) * 6.2832;
        vec2 d = vec2(cos(a), sin(a));
        // Union of what every column along this direction hides, with finer slices near the horizon.
        vec4 low = vec4(0.0), high = vec4(0.0);
        for (int j = 0; j < STEPS; j++) {
          float t = (float(j) + 0.5) / float(STEPS);
          float r = t * t * uReach + uSpan / 1536.0;
          vec2 h = col(p + d * r);
          if (h.y < -1.0) continue;
          vec2 s = h * h / (h * h + r * r);
          float fade = 1.0 - t * t * t;
          low = max(low, cover(s, 0.0, 0.05) * fade);
          high = max(high, cover(s, 0.2, 0.2) * fade);
        }
        sky += 1.0 - dot(low, vec4(0.05)) - dot(high, vec4(0.2));
      }
      // Tight darkening right around whatever touches the counter.
      float contact = 0.0;
      for (int i = 0; i < 16; i++) {
        float a = float(i) * 2.39996 + j0 * 6.2832, r = sqrt((float(i) + 0.5) / 16.0) * uTop * 0.035;
        contact += smoothstep(0.0, uTop * 0.035, col(p + vec2(cos(a), sin(a)) * r).x);
      }
      contact /= 16.0;

      vec3 tx = normalize(cross(uKey, vec3(0.0, 1.0, 0.0))), ty = cross(tx, uKey);
      float lit = 0.0;
      const int RAYS = 24, MARCH = 24;
      for (int i = 0; i < RAYS; i++) {
        float a = float(i) * 2.39996 + j0 * 6.2832, r = sqrt((float(i) + 0.5) / float(RAYS)) * 0.35;
        vec3 d = normalize(uKey + (tx * cos(a) + ty * sin(a)) * r);
        float len = uTop / max(d.y, 0.15), vis = 1.0;
        for (int j = 0; j < MARCH; j++) {
          float t = (float(j) + j0) / float(MARCH);
          vec3 q = d * (t * t * len);
          vec4 b = bands(p + q.xz);
          vec2 lo = band(b.rg), hi = band(b.ba);
          // Both bands filled means solid body; thin walls alone would let rays slip through.
          if (lo.y > -1.0 && hi.y > -1.0 ? inside(vec2(lo.x, hi.y), q.y) : inside(lo, q.y) || inside(hi, q.y)) { vis = 0.0; break; }
        }
        lit += vis;
      }
      gl_FragColor = vec4(sky / float(DIRS) * mix(0.2, 1.0, contact), lit / float(RAYS) * contact, 0.0, 1.0);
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

// Product-photography lighting for inspection: a broad top light and tall strips with dark gaps between,
// which give polished and brushed metal its shape.
export function buildStudio(pmrem, size) {
  const scene = new THREE.Scene();
  const dome = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec3 vDir;
      // Soft-edged panel centered on azimuth a and elevation e, in radians.
      float panel(vec2 p, vec2 c, vec2 h, float soft) {
        vec2 d = p - c; d.x = mod(d.x + 3.14159, 6.28318) - 3.14159;
        vec2 k = 1.0 - smoothstep(h - soft, h + soft, abs(d));
        return k.x * k.y;
      }
      void main() {
        vec3 d = normalize(vDir);
        vec2 p = vec2(atan(d.z, d.x), asin(d.y));
        vec3 c = mix(vec3(0.03, 0.029, 0.028), vec3(0.13, 0.135, 0.15), smoothstep(-0.4, 0.7, d.y));
        c += vec3(0.22) * exp(-abs(d.y - 0.02) * 12.0);
        // Overhead softbox, brighter toward the key side.
        vec2 o = d.xz / max(d.y, 0.05);
        float box = (1.0 - smoothstep(0.45, 0.6, abs(o.x + 0.25))) * (1.0 - smoothstep(0.3, 0.42, abs(o.y - 0.1)));
        c += vec3(1.0, 0.97, 0.93) * 2.4 * box * step(0.0, d.y) * (0.7 - 0.5 * o.x);
        c += vec3(1.0, 0.94, 0.86) * 6.0 * panel(p, vec2(2.7, 0.5), vec2(0.4, 0.28), 0.06);
        c += vec3(0.86, 0.93, 1.0) * 3.5 * panel(p, vec2(0.35, 0.3), vec2(0.12, 0.5), 0.04);
        c += vec3(1.0) * 0.9 * panel(p, vec2(1.5, 0.2), vec2(0.45, 0.18), 0.12);
        c += vec3(0.88, 0.94, 1.0) * 4.0 * panel(p, vec2(-1.1, 0.4), vec2(0.16, 0.45), 0.05);
        c += vec3(1.0, 0.96, 0.9) * 2.2 * panel(p, vec2(-2.4, 0.3), vec2(0.3, 0.3), 0.08);
        gl_FragColor = vec4(c, 1.0);
      }`,
  }));
  scene.add(dome);
  const tex = pmrem.fromScene(scene, 0, 0.1, 100, { size }).texture;
  dome.geometry.dispose(); dome.material.dispose();
  return tex;
}
