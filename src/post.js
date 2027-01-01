import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';

const VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const COMMON = `
  varying vec2 vUv;
  uniform sampler2D tColor, tDepth;
  uniform vec2 uTexel, uClip;
  #include <packing>
  float viewDist(vec2 uv) { return -perspectiveDepthToViewZ(textureLod(tDepth, uv, 0.0).x, uClip.x, uClip.y); }
  float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
`;

export function fullscreen(fragmentShader, uniforms) {
  return new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false });
}

// Sub-pixel offsets averaged once the view rests. Spread over 1.5 pixels to suppress moiré on fine geometry.
const JITTER = 12;
const halton = (i, b) => { let f = 1, r = 0; for (; i > 0; i = Math.floor(i / b)) { f /= b; r += f * (i % b); } return (r - 0.5) * 1.5; };

const target = (opts = {}) => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, ...opts });

// One geometry pass into an HDR target; occlusion, depth of field, bloom and grading derive from it.
export function createPipeline(renderer, scene, camera, { aoRadius, aoBox }) {
  const depth = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
  const hdr = target({ samples: 4, depthBuffer: true, depthTexture: depth, storeMultisampledColorBuffer: false, storeMultisampledDepthBuffer: false });
  const ao = new GTAOPass(scene, camera, 1, 1, { depthTexture: depth });
  ao.output = GTAOPass.OUTPUT.Off;
  ao.updateGtaoMaterial({ radius: aoRadius, distanceExponent: 1.6, thickness: aoRadius * 1.5, scale: 1.3, samples: 12, distanceFallOff: 1 });
  ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
  ao.setSceneClipBox(aoBox);

  const u = {
    tColor: { value: hdr.texture }, tDepth: { value: depth }, tAO: { value: ao.gtaoMap },
    uTexel: { value: new THREE.Vector2() }, uClip: { value: new THREE.Vector2(camera.near, camera.far) },
    uAO: { value: 1 }, uFocus: { value: new THREE.Vector2(1, 2) }, uAperture: { value: 0 }, uFrame: { value: 0 },
    toneMappingExposure: { value: 1 }, uBloom: { value: 0.07 }, uVignette: { value: 0.15 },
  };
  const COC = `
    uniform vec2 uFocus; uniform float uAperture;
    // Thin-lens blur: grows with the inverse distance outside the sharp range.
    float coc(float d) {
      float off = d > uFocus.y ? 1.0 / uFocus.y - 1.0 / d : d < uFocus.x ? 1.0 / uFocus.x - 1.0 / d : 0.0;
      return clamp(off * uAperture, -1.0, 1.0);
    }`;

  const lit = target(), sum = target();
  const litPass = fullscreen(`${COMMON}
    uniform sampler2D tAO, tSum; uniform float uAO, uFrame;
    void main() {
      vec3 c = texture2D(tColor, vUv).rgb;
      c = any(isnan(c)) || any(isinf(c)) ? vec3(0.0) : clamp(c, 0.0, 60.0);
      float o = mix(1.0, texture2D(tAO, vUv).r, uAO);
      // Keep highlights from going muddy in occluded areas.
      o = mix(o, 1.0, smoothstep(2.0, 8.0, dot(c, vec3(0.33))));
      c *= o;
      if (uFrame > 0.0) {
        // Average in a compressed range so single bright samples cannot sparkle.
        vec3 p = texture2D(tSum, vUv).rgb;
        vec3 m = mix(p / (1.0 + p), c / (1.0 + c), 1.0 / (uFrame + 1.0));
        c = m / max(1.0 - m, 1e-3);
      }
      gl_FragColor = vec4(c, 1.0);
    }`, { ...u, tSum: { value: sum.texture } });

  const half = target(), blurred = target(), smooth = target();
  const fromLit = { ...u, tColor: { value: lit.texture } };
  const downPass = fullscreen(`${COMMON}${COC}
    void main() {
      vec3 c = vec3(0.0); float k = 0.0, wsum = 0.0;
      for (int i = 0; i < 4; i++) {
        vec2 uv = vUv + (vec2(i & 1, i >> 1) - 0.5) * uTexel;
        float s = coc(viewDist(uv)), w = 0.02 + abs(s);
        c += texture2D(tColor, uv).rgb * w; wsum += w; k += s;
      }
      gl_FragColor = vec4(c / wsum, k * 0.25);
    }`, fromLit);
  const dofPass = fullscreen(`${COMMON}
    uniform float uMaxBlur, uFrame;
    void main() {
      vec4 c0 = texture2D(tColor, vUv);
      float r0 = abs(c0.a) * uMaxBlur;
      vec3 sum = c0.rgb; float wsum = 1.0;
      float spin = ign(gl_FragCoord.xy + uFrame * 5.588) * 6.2832;
      if (r0 > 0.5) for (int i = 1; i < 40; i++) {
        float r = sqrt(float(i) / 40.0) * r0, a = float(i) * 2.39996 + spin;
        vec4 s = textureLod(tColor, vUv + vec2(cos(a), sin(a)) * r * uTexel * 2.0, 0.0);
        // Sharper samples must not bleed into the blurred background.
        float w = clamp(abs(s.a) * uMaxBlur - r + 1.0, 0.0, 1.0);
        sum += s.rgb * w; wsum += w;
      }
      gl_FragColor = vec4(sum / wsum, c0.a);
    }`, { ...u, tColor: { value: half.texture }, uMaxBlur: { value: 8 } });
  const smoothPass = fullscreen(`${COMMON}
    void main() {
      vec4 c0 = texture2D(tColor, vUv); vec3 sum = c0.rgb; float wsum = 1.0;
      for (int i = 0; i < 4; i++) {
        vec4 s = texture2D(tColor, vUv + (vec2(i & 1, i >> 1) * 2.0 - 1.0) * uTexel * 2.0);
        float w = clamp(1.0 - abs(s.a - c0.a) * 4.0, 0.0, 1.0);
        sum += s.rgb * w; wsum += w;
      }
      gl_FragColor = vec4(sum / wsum, c0.a);
    }`, { ...u, tColor: { value: blurred.texture } });

  // Bloom chain
  const mips = Array.from({ length: 5 }, () => target());
  const bloomDown = fullscreen(`varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uStep; uniform float uFirst;
    void main() {
      vec3 c = texture2D(tSrc, vUv).rgb * 4.0;
      c += texture2D(tSrc, vUv + uStep).rgb + texture2D(tSrc, vUv - uStep).rgb;
      c += texture2D(tSrc, vUv + vec2(uStep.x, -uStep.y)).rgb + texture2D(tSrc, vUv + vec2(-uStep.x, uStep.y)).rgb;
      c /= 8.0;
      if (uFirst > 0.5) { float l = max(c.r, max(c.g, c.b)); c *= smoothstep(1.2, 3.0, l) * min(1.0, 12.0 / max(l, 1e-3)); }
      gl_FragColor = vec4(c, 1.0);
    }`, { tSrc: { value: null }, uStep: { value: new THREE.Vector2() }, uFirst: { value: 0 } });
  const bloomUp = fullscreen(`varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uStep;
    void main() {
      vec3 c = vec3(0.0);
      for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++)
        c += texture2D(tSrc, vUv + vec2(i, j) * uStep).rgb * float((2 - abs(i)) * (2 - abs(j)));
      gl_FragColor = vec4(c / 16.0, 1.0);
    }`, { tSrc: { value: null }, uStep: { value: new THREE.Vector2() } });
  Object.assign(bloomUp, { blending: THREE.AdditiveBlending, transparent: true });

  // Snapshot of the last frame, dissolved away when the setting appears or disappears.
  const prev = target();
  const copyPass = fullscreen('varying vec2 vUv; uniform sampler2D tColor; void main() { gl_FragColor = texture2D(tColor, vUv); }', fromLit);
  let fade = 0, fadeTime = 1, last = 0, snap = false;

  const finalPass = fullscreen(`${COMMON}${COC}
    #include <tonemapping_pars_fragment>
    uniform sampler2D tDof, tBloom, tPrev; uniform float uBloom, uVignette, uMaxBlur, uFade;
    void main() {
      vec3 c = texture2D(tColor, vUv).rgb;
      float k = abs(coc(viewDist(vUv))) * uMaxBlur;
      if (k > 0.0) c = mix(c, texture2D(tDof, vUv).rgb, smoothstep(0.2, 1.5, k));
      c += texture2D(tBloom, vUv).rgb * uBloom;
      if (uFade > 0.0) c = mix(c, texture2D(tPrev, vUv).rgb, uFade);
      vec2 q = vUv - 0.5;
      c *= 1.0 - uVignette * smoothstep(0.25, 0.85, length(q * vec2(1.0, 0.85)));
      c = sRGBTransferOETF(vec4(ACESFilmicToneMapping(c), 1.0)).rgb;
      float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
      gl_FragColor = vec4(c + n * 0.01, 1.0);
    }`, { ...fromLit, tDof: { value: smooth.texture }, tBloom: { value: mips[0].texture }, uMaxBlur: dofPass.uniforms.uMaxBlur, tPrev: { value: prev.texture }, uFade: { value: 0 } });

  const quad = new FullScreenQuad();
  const view = new THREE.Matrix4();
  const draw = (mat, out) => { quad.material = mat; renderer.setRenderTarget(out); quad.render(renderer); };

  return {
    uniforms: u,
    get fading() { return snap || fade > 0; },
    crossfade(seconds) { if (seconds > 0 && last) { snap = true; fadeTime = seconds; } },
    setSize(w, h) {
      if (w === hdr.width && h === hdr.height) return;
      hdr.setSize(w, h); lit.setSize(w, h); sum.setSize(w, h); prev.setSize(w, h);
      u.uFrame.value = 0;
      snap = false; fade = 0;
      const hw = Math.ceil(w / 2), hh = Math.ceil(h / 2);
      for (const t of [half, blurred, smooth]) t.setSize(hw, hh);
      // Occlusion is low frequency; cap its cost on dense displays.
      const s = Math.min(1, 1100 / h);
      ao.setSize(Math.ceil(w * s), Math.ceil(h * s));
      mips.forEach((m, i) => m.setSize(Math.max(1, hw >> i), Math.max(1, hh >> i)));
      u.uTexel.value.set(1 / w, 1 / h);
      dofPass.uniforms.uMaxBlur.value = hh * 0.02;
    },
    get settling() { return u.uFrame.value < JITTER - 1; },
    // `more` folds another jittered sample into the last frame.
    render(more = false) {
      const now = performance.now();
      u.uFrame.value = more ? u.uFrame.value + 1 : 0;
      if (more) {
        draw(copyPass, sum);
        view.copy(camera.projectionMatrix);
        camera.projectionMatrix.elements[8] += (2 * halton(u.uFrame.value, 2)) / hdr.width;
        camera.projectionMatrix.elements[9] += (2 * halton(u.uFrame.value, 3)) / hdr.height;
        camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      }
      if (snap) { draw(copyPass, prev); fade = 1; snap = false; } else fade = Math.max(0, fade - (now - last) / 1000 / fadeTime);
      last = now;
      finalPass.uniforms.uFade.value = fade * fade * (3 - 2 * fade);
      renderer.setRenderTarget(hdr);
      renderer.render(scene, camera);
      ao.render(renderer, null, hdr);
      draw(litPass, lit);
      if (more) { camera.projectionMatrix.copy(view); camera.projectionMatrixInverse.copy(view).invert(); }
      if (u.uAperture.value > 0) { draw(downPass, half); draw(dofPass, blurred); draw(smoothPass, smooth); }
      let src = lit;
      mips.forEach((m, i) => {
        bloomDown.uniforms.tSrc.value = src.texture;
        bloomDown.uniforms.uStep.value.set(1 / src.width, 1 / src.height);
        bloomDown.uniforms.uFirst.value = i ? 0 : 1;
        draw(bloomDown, m); src = m;
      });
      renderer.autoClear = false;
      for (let i = mips.length - 1; i > 0; i--) {
        bloomUp.uniforms.tSrc.value = mips[i].texture;
        bloomUp.uniforms.uStep.value.set(1 / mips[i].width, 1 / mips[i].height);
        draw(bloomUp, mips[i - 1]);
      }
      renderer.autoClear = true;
      draw(finalPass, null);
    },
  };
}
