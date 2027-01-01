import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { createOverlay, COMPOSITE } from './overlay.js';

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
export function createPipeline(renderer, scene, camera, { aoRadius, aoBox, setting }) {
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
    uAO: { value: 1 }, uAperture: { value: 0 }, uFrame: { value: 0 },
    toneMappingExposure: { value: 1 }, uBloom: { value: 0.07 }, uVignette: { value: 0.15 },
  };

  // Autofocus lives in one pixel: r = focus distance, gb = sharp range, a = how far it still has to go.
  const focus = [0, 1].map(() => target({ type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }));
  const fu = {
    ...u, tPrevFocus: { value: null },
    uMeter: { value: new THREE.Vector4(0.5, 0.5, 0.1, 0.1) }, // center and half size of the metered area
    uRange: { value: new THREE.Vector4(0, 1e3, 1, 0) }, // depths that count, fallback, and how much of the range stays sharp
    uEase: { value: 1 }, uBand: { value: new THREE.Vector2(0.1, 0.3) },
    uUnproject: { value: camera.projectionMatrixInverse }, uCamWorld: { value: camera.matrixWorld }, uBody: { value: new THREE.Matrix4() },
  };
  const focusPass = fullscreen(`${COMMON}
    uniform sampler2D tPrevFocus; uniform vec4 uMeter, uRange; uniform float uEase; uniform vec2 uBand; uniform mat4 uUnproject, uCamWorld, uBody;
    // Whether the surface at uv belongs to the subject volume, which leaves out the countertop.
    bool onBody(vec2 uv) {
      vec4 p = uUnproject * vec4(vec3(uv, textureLod(tDepth, uv, 0.0).x) * 2.0 - 1.0, 1.0);
      vec3 q = (uBody * uCamWorld * vec4(p.xyz / p.w, 1.0)).xyz;
      return all(lessThan(abs(q), vec3(1.0)));
    }
    void main() {
      // Meter a spiral of points, widening the search when the center falls in a gap.
      float wsum = 0.0, sum = 0.0, nearest = 1e9;
      const int N = 64;
      float d[N];
      for (int ring = 0; ring < 3 && wsum == 0.0; ring++) {
        float grow = 1.0 + float(ring) * 2.5;
        for (int i = 0; i < N; i++) {
          float r = sqrt(float(i) / float(N)), a = float(i) * 2.39996;
          vec2 uv = clamp(uMeter.xy + vec2(cos(a), sin(a)) * r * grow * uMeter.zw, 0.0, 1.0);
          float z = viewDist(uv);
          d[i] = z >= uRange.x && z <= uRange.y && onBody(uv) ? z : -1.0;
          if (d[i] > 0.0) { nearest = min(nearest, z); wsum = 1.0; }
        }
      }
      float goal = uRange.z;
      if (wsum > 0.0) {
        // Favor the nearer surfaces, as a camera's autofocus does.
        wsum = 0.0;
        for (int i = 0; i < N; i++) if (d[i] > 0.0) {
          float w = (1.0 - float(i) / float(N) * 0.8) / (1.0 + pow((d[i] - nearest) / (uBand.x + nearest * 0.08), 2.0));
          sum += w / d[i]; wsum += w;
        }
        goal = wsum / sum;
      }
      vec4 prev = texelFetch(tPrevFocus, ivec2(0), 0);
      float k = prev.r > 0.0 ? uEase : 1.0;
      float f = 1.0 / mix(1.0 / max(prev.r, 1e-3), 1.0 / goal, k);
      // The sharp band grows with distance and never gets thinner than uBand.x.
      float band = max(uBand.x, f * uBand.y);
      vec2 range = vec2(max(f - band * 1.4, 0.01), f + band * 1.5);
      range = mix(range, vec2(min(range.x, uRange.x), max(range.y, uRange.y)), uRange.w);
      if (k < 1.0) range = mix(prev.gb, range, k);
      gl_FragColor = vec4(f, range, abs(goal - f) / goal);
    }`, fu);
  u.tFocus = { value: focus[0].texture };

  const COC = `
    uniform sampler2D tFocus; uniform float uAperture;
    // Thin-lens blur: grows with the inverse distance outside the sharp range.
    float coc(float d) {
      vec3 f = texelFetch(tFocus, ivec2(0), 0).rgb;
      // Up close, hold the blur per relative depth steady so the subject keeps its shape.
      float aperture = min(uAperture, f.x * 1.8);
      float off = d > f.z ? 1.0 / f.z - 1.0 / d : d < f.y ? (1.0 / f.y - 1.0 / d) * 0.6 : 0.0;
      return clamp(off * aperture, -1.0, 1.0);
    }`;

  const lit = target(), sum = target();
  const litPass = fullscreen(`${COMMON}${COC}
    uniform sampler2D tAO, tSum; uniform float uAO, uFrame;
    void main() {
      vec3 c = texture2D(tColor, vUv).rgb;
      c = any(isnan(c)) || any(isinf(c)) ? vec3(0.0) : clamp(c, 0.0, 60.0);
      float o = mix(1.0, texture2D(tAO, vUv).r, uAO);
      // Keep highlights from going muddy in occluded areas.
      o = mix(o, 1.0, smoothstep(2.0, 8.0, dot(c, vec3(0.33))));
      c *= o;
      // Alpha gathers how much of the pixel is out of focus, which antialiases silhouettes against the blur.
      float a = uAperture > 0.0 ? step(0.02, abs(coc(viewDist(vUv)))) : 0.0;
      if (uFrame > 0.0) {
        // Average in a compressed range so single bright samples cannot sparkle.
        vec4 p = texture2D(tSum, vUv);
        float k = 1.0 / (uFrame + 1.0);
        vec3 m = mix(p.rgb / (1.0 + p.rgb), c / (1.0 + c), k);
        c = m / max(1.0 - m, 1e-3);
        a = mix(p.a, a, k);
      }
      gl_FragColor = vec4(c, a);
    }`, { ...u, tSum: { value: sum.texture } });

  const half = target(), blurred = target(), smooth = target();
  const fromLit = { ...u, tColor: { value: lit.texture } };
  // The blur is gathered only from blocks wholly out of focus, so sharp edges leave no fringe in it.
  const downPass = fullscreen(`${COMMON}${COC}
    void main() {
      ivec2 size = textureSize(tColor, 0), base = ivec2(gl_FragCoord.xy) * 2;
      vec4 s = vec4(0.0); float top = 0.0, least = 1.0;
      for (int i = 0; i < 4; i++) {
        ivec2 q = min(base + ivec2(i & 1, i >> 1), size - 1);
        vec4 t = texelFetch(tColor, q, 0);
        float k = coc(viewDist((vec2(q) + 0.5) * uTexel));
        if (abs(k) > abs(top)) top = k;
        s += t * 0.25; least = min(least, t.a);
      }
      // Multisampling mixes the foreground into the pixels next to it.
      for (int i = 0; i < 4; i++) {
        ivec2 o = ivec2(i == 0 ? 2 : i == 1 ? -1 : 0, i == 2 ? 2 : i == 3 ? -1 : 1);
        least = min(least, texelFetch(tColor, clamp(base + o, ivec2(0), size - 1), 0).a);
      }
      gl_FragColor = vec4(s.rgb, least > 0.95 ? top : 0.0);
    }`, fromLit);
  const dofPass = fullscreen(`${COMMON}
    uniform float uMaxBlur, uFrame;
    vec4 tap(vec2 uv) {
      ivec2 size = textureSize(tColor, 0);
      return texelFetch(tColor, clamp(ivec2(uv * vec2(size)), ivec2(0), size - 1), 0);
    }
    void main() {
      vec4 c0 = tap(vUv);
      if (c0.a == 0.0) {
        // Fill the gap along silhouettes from the blurred side.
        for (int i = 1; i <= 12 && c0.a == 0.0; i++) {
          float a = float(i) * 2.39996;
          c0 = tap(vUv + vec2(cos(a), sin(a)) * (1.0 + float(i) * 0.4) * uTexel * 2.0);
        }
        if (c0.a == 0.0) { gl_FragColor = vec4(0.0); return; }
      }
      float r0 = abs(c0.a) * uMaxBlur;
      vec3 sum = c0.rgb; float wsum = 1.0;
      float spin = ign(gl_FragCoord.xy + uFrame * 5.588) * 6.2832;
      if (r0 > 0.5) for (int i = 1; i < 40; i++) {
        float r = sqrt(float(i) / 40.0) * r0, a = float(i) * 2.39996 + spin;
        vec4 s = tap(vUv + vec2(cos(a), sin(a)) * r * uTexel * 2.0);
        // Sharper samples must not bleed into the blurred background.
        float w = s.a == 0.0 ? 0.0 : clamp(abs(s.a) * uMaxBlur - r + 1.0, 0.0, 1.0);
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

  const copyPass = fullscreen('varying vec2 vUv; uniform sampler2D tColor; void main() { gl_FragColor = texture2D(tColor, vUv); }', fromLit);
  let turn = 0;
  const overlay = createOverlay(renderer, scene, camera, u);
  const finalPass = fullscreen(`${COMMON}${COMPOSITE}
    #include <tonemapping_pars_fragment>
    uniform sampler2D tDof, tBloom; uniform float uBloom, uVignette, uMaxBlur;
    void main() {
      vec4 lit = texture2D(tColor, vUv);
      vec3 c = lit.rgb;
      if (lit.a > 0.0) {
        vec4 b = texture2D(tDof, vUv);
        c = mix(c, b.rgb, lit.a * smoothstep(0.2, 1.5, abs(b.a) * uMaxBlur));
      }
      c = composite(c);
      c += texture2D(tBloom, vUv).rgb * uBloom;
      vec2 q = vUv - 0.5;
      c *= 1.0 - uVignette * smoothstep(0.25, 0.85, length(q * vec2(1.0, 0.85)));
      c = sRGBTransferOETF(vec4(ACESFilmicToneMapping(c), 1.0)).rgb;
      float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
      gl_FragColor = vec4(c + n * 0.01, 1.0);
    }`, { ...fromLit, ...overlay.uniforms, tDof: { value: smooth.texture }, tBloom: { value: mips[0].texture }, uMaxBlur: dofPass.uniforms.uMaxBlur });

  // While the setting dissolves it renders apart and shows through a backdrop behind the model.
  const room = target({ samples: 4, depthBuffer: true, depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType) });
  const veil = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: { tRoom: { value: room.texture }, tRoomDepth: { value: room.depthTexture }, tBackdrop: { value: setting.backdrop }, uMix: { value: 0 } },
    vertexShader: VERT,
    fragmentShader: `varying vec2 vUv; uniform sampler2D tRoom, tRoomDepth, tBackdrop; uniform float uMix;
      void main() {
        gl_FragColor = vec4(mix(texture2D(tRoom, vUv).rgb, texture2D(tBackdrop, vUv).rgb, uMix), 1.0);
        gl_FragDepth = uMix < 0.5 ? texture2D(tRoomDepth, vUv).x : 1.0;
      }`,
    depthFunc: THREE.AlwaysDepth,
  }));
  Object.assign(veil, { renderOrder: -10, frustumCulled: false, visible: false });
  scene.add(veil);

  const quad = new FullScreenQuad();
  const view = new THREE.Matrix4();
  const draw = (mat, out) => { quad.material = mat; renderer.setRenderTarget(out); quad.render(renderer); };

  return {
    uniforms: u, focus: fu, overlay,
    // 0 shows the setting, 1 the plain backdrop.
    dissolve(k) {
      veil.material.uniforms.uMix.value = k;
      if (veil.visible && (k <= 0 || k >= 1)) room.dispose();
      veil.visible = k > 0 && k < 1;
      scene.background = k >= 1 ? setting.backdrop : null;
    },
    setSize(w, h) {
      if (w === hdr.width && h === hdr.height) return;
      hdr.setSize(w, h); lit.setSize(w, h); sum.setSize(w, h); overlay.setSize(w, h);
      u.uFrame.value = 0;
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
    // Redraws only the moving flows over the last frame.
    refresh() { overlay.render(true); draw(finalPass, null); },
    // `more` folds another jittered sample into the last frame.
    render(more = false) {
      u.uFrame.value = more ? u.uFrame.value + 1 : 0;
      if (more) {
        draw(copyPass, sum);
        view.copy(camera.projectionMatrix);
        camera.projectionMatrix.elements[8] += (2 * halton(u.uFrame.value, 2)) / hdr.width;
        camera.projectionMatrix.elements[9] += (2 * halton(u.uFrame.value, 3)) / hdr.height;
        camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      }
      if (veil.visible) {
        room.setSize(hdr.width, hdr.height);
        // Same scene and lights, so the setting reuses its compiled shaders.
        const others = scene.children.filter((o) => o.visible && !o.isLight);
        for (const o of others) o.visible = false;
        setting.group.visible = true;
        renderer.setRenderTarget(room);
        renderer.render(scene, camera);
        setting.group.visible = false;
        for (const o of others) o.visible = true;
      }
      renderer.setRenderTarget(hdr);
      renderer.render(scene, camera);
      ao.render(renderer, null, hdr);
      if (u.uAperture.value > 0 && !more) {
        fu.tPrevFocus.value = focus[turn].texture;
        turn ^= 1;
        draw(focusPass, focus[turn]);
        u.tFocus.value = focus[turn].texture;
      }
      draw(litPass, lit);
      if (more) { camera.projectionMatrix.copy(view); camera.projectionMatrixInverse.copy(view).invert(); }
      overlay.render();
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
