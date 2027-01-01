import * as THREE from 'three';

// Camera layers for what is drawn apart from the solid scene.
export const LAYER = { ghost: 1, glass: 2, mark: 3, flow: 4, ground: 5 };
export const OVER = { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, depthWrite: false };

// Shared by every overlay shader. `behind` is how far (meters) a fragment lies behind the solid scene.
export const DEPTH = `
  uniform sampler2D tDepth, tMarks; uniform vec2 uTexel, uClip;
  #include <packing>
  float dist(float z) { return -perspectiveDepthToViewZ(z, uClip.x, uClip.y); }
  float behind(float d) { return d - dist(textureLod(tDepth, gl_FragCoord.xy * uTexel, 0.0).x); }
`;

const VERT = `varying vec3 vN; varying vec3 vV; varying float vY; varying vec3 vW;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vW = (modelMatrix * vec4(position, 1.0)).xyz;
    vN = normalMatrix * normal; vV = mv.xyz; vY = vW.y;
    gl_Position = projectionMatrix * mv;
  }`;
const HEAD = `${DEPTH}
  uniform float uClipY, uAlpha, uCarry, uDist, uCut; uniform vec3 uTint; uniform vec4 uSpot;
  varying vec3 vN; varying vec3 vV; varying float vY; varying vec3 vW;
  vec3 facing() { vec3 n = normalize(vN); return dot(n, vV) > 0.0 ? -n : n; }
  const vec3 KEY = vec3(-0.42, 0.78, 0.46);`;
const CLIP = 'if (vY < max(uClipY, uCut) || behind(-vV.z) > 0.0) discard;';

// Ghosted context, see-through shells, highlight masks and flows. Ghosts and shells keep only their nearest
// surface, so dense geometry reads as one clean layer instead of piling up into fog.
// Each mesh on these layers carries `userData.overlay = { ghost, glass, mark, carry, tint }`.
export function createOverlay(renderer, scene, camera, { tDepth, uTexel, uClip }) {
  const rt = (opts) => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, ...opts });
  const veil = rt({ minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const ground = rt({ minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const shell = rt({ samples: 4 }), fluid = rt({ samples: 4 });
  const marks = rt({ type: THREE.UnsignedByteType, samples: 4, depthBuffer: false });
  const shared = { tDepth, uTexel, uClip, tMarks: { value: marks.texture }, uDist: { value: 1 }, uClipY: { value: -1e9 }, uSpot: { value: new THREE.Vector4() } };

  const make = (channel, frag, opts = {}) => {
    const m = new THREE.ShaderMaterial({
      uniforms: { ...shared, tMarks: { value: null }, uAlpha: { value: 1 }, uCarry: { value: 0 }, uCut: { value: -1e9 }, uTint: { value: new THREE.Color() } },
      vertexShader: VERT, fragmentShader: HEAD + frag, side: THREE.DoubleSide, forceSinglePass: true, ...opts,
    });
    m.onBeforeRender = (r, s, c, g, o) => {
      const d = o.userData.overlay;
      m.uniforms.uAlpha.value = d[channel];
      m.uniforms.uCarry.value = d.carry;
      m.uniforms.uCut.value = d.cut;
      m.uniforms.uTint.value.copy(d.tint);
      m.uniformsNeedUpdate = true;
    };
    return m;
  };
  // r = shade, g = coverage, b = distance relative to the subject, a = rim.
  const ghost = make('ghost', `void main() {
    ${CLIP}
    vec3 n = facing();
    gl_FragColor = vec4(0.5 + 0.5 * dot(n, KEY), uAlpha, -vV.z / uDist, 1.0 - abs(dot(n, normalize(vV))));
  }`);
  // The surface flows land on gets its own layer, so nearer ghosts cannot hide it. It fades away from where they land.
  const floor = make('ghost', `void main() {
    ${CLIP}
    vec3 n = facing();
    float k = 1.0 - smoothstep(0.35, 1.0, distance(vW.xz, uSpot.xz) / uSpot.w);
    gl_FragColor = vec4(0.5 + 0.5 * dot(n, KEY), uAlpha * k, -vV.z / uDist, 1.0 - abs(dot(n, normalize(vV))));
  }`);
  const glassDepth = make('glass', `void main() { ${CLIP} gl_FragColor = vec4(0.0); }`, { colorWrite: false });
  const glass = make('glass', `void main() {
    ${CLIP}
    vec3 n = facing(), v = -normalize(vV);
    float rim = 1.0 - abs(dot(n, v)), f = rim * rim * rim;
    vec3 r = reflect(-v, n);
    float spec = pow(max(dot(r, KEY), 0.0), 40.0) + 0.5 * pow(max(dot(r, normalize(vec3(0.85, 0.2, 0.45))), 0.0), 80.0);
    float light = 0.55 + 0.45 * dot(n, KEY);
    // Ease into the solid part below a cut.
    float ease = 1.0 - smoothstep(0.0, 0.012, vY - uCut);
    float a = clamp(0.05 + 0.05 * light + 0.7 * f + spec * 0.4 + ease * ease * 0.8, 0.0, 0.85) * uAlpha;
    vec3 c = uTint * light * (0.7 + 1.1 * f) + spec * 0.9;
    gl_FragColor = vec4(c * a, a);
  }`, OVER);
  // r = marked, g = marked and in view, b = carries a flow and is in view.
  const mark = make('mark', `void main() {
    if (vY < uClipY) discard;
    float seen = behind(-vV.z) > 0.002 * -vV.z + 0.0005 ? 0.0 : 1.0;
    gl_FragColor = vec4(uAlpha, uAlpha * seen, vY < uCut ? 0.0 : uCarry * seen, 1.0);
  }`, { depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor });

  const clear = new THREE.Color();
  const active = { ghost: false, glass: false, mark: false, flow: false, ground: false };
  const pass = (layer, material) => {
    camera.layers.set(layer);
    scene.overrideMaterial = material;
    renderer.render(scene, camera);
  };
  const begin = (t) => { t.setSize(...size); renderer.setRenderTarget(t); renderer.clear(); };
  function apart(fn) {
    const bg = scene.background, alpha = renderer.getClearAlpha(), mask = camera.layers.mask, auto = scene.matrixWorldAutoUpdate;
    renderer.getClearColor(clear);
    scene.background = null;
    scene.matrixWorldAutoUpdate = false;
    renderer.setClearColor(0x000000, 0);
    renderer.autoClear = false;
    fn();
    renderer.autoClear = true;
    renderer.setClearColor(clear, alpha);
    scene.background = bg; scene.overrideMaterial = null; camera.layers.mask = mask; scene.matrixWorldAutoUpdate = auto;
  }
  const uniforms = {
    tVeil: { value: veil.texture }, tGround: { value: ground.texture }, uGround: { value: 0 }, tShell: { value: shell.texture }, tFluid: { value: fluid.texture }, tMarks: shared.tMarks,
    uOn: { value: new THREE.Vector4() }, uAccent: { value: new THREE.Color(1.0, 0.62, 0.3) }, uPx: { value: 1 },
  };
  let size = [1, 1];
  return {
    shared, active, uniforms,
    get on() { return active.ghost || active.ground || active.glass || active.mark || active.flow; },
    setSize(w, h) { size = [w, h]; uniforms.uPx.value = Math.max(1, h / 900); },
    // `moving` redraws only the flows over the layers kept from the last full render.
    render(moving = false) {
      uniforms.uOn.value.set(+active.ghost, +active.glass, +active.mark, +active.flow);
      uniforms.uGround.value = +active.ground;
      if (!this.on) return;
      apart(() => {
        if (!moving) {
          begin(marks);
          if (active.mark) pass(LAYER.mark, mark);
          if (active.ghost) { begin(veil); pass(LAYER.ghost, ghost); }
          if (active.ground) { begin(ground); pass(LAYER.ground, floor); }
          if (active.glass) { begin(shell); pass(LAYER.glass, glassDepth); pass(LAYER.glass, glass); }
        }
        if (active.flow) { begin(fluid); pass(LAYER.flow, null); }
      });
    },
  };
}

// Lays the overlay over `c`. Expects COMMON from post.js.
export const COMPOSITE = `
  uniform sampler2D tVeil, tGround, tShell, tFluid, tMarks; uniform vec4 uOn; uniform vec3 uAccent; uniform float uPx, uGround;
  float edges(sampler2D t, vec4 g) {
    vec2 o = uTexel * uPx;
    vec4 s0 = texture2D(t, vUv + vec2(o.x, 0.0)), s1 = texture2D(t, vUv - vec2(o.x, 0.0));
    vec4 s2 = texture2D(t, vUv + vec2(0.0, o.y)), s3 = texture2D(t, vUv - vec2(0.0, o.y));
    float jump = max(max(abs(s0.b - g.b), abs(s1.b - g.b)), max(abs(s2.b - g.b), abs(s3.b - g.b)));
    float crease = max(max(abs(s0.r - g.r), abs(s1.r - g.r)), max(abs(s2.r - g.r), abs(s3.r - g.r)));
    return max(smoothstep(0.01, 0.04, jump), 0.5 * smoothstep(0.1, 0.35, crease));
  }
  vec3 composite(vec3 c) {
    if (uOn.x > 0.0) {
      vec4 g = texture2D(tVeil, vUv);
      if (g.g > 0.0) {
        float edge = edges(tVeil, g);
        // Fade ghosts between the camera and the subject, and those lying over a solid part.
        float near = mix(0.0, 1.0, smoothstep(0.55, 0.95, g.b)) * mix(1.0, 0.45, smoothstep(1.2, 2.2, g.b));
        float overSolid = textureLod(tDepth, vUv, 0.0).x < 1.0 ? 0.25 : 1.0;
        // Context recedes toward the edges of the frame.
        near *= mix(1.0, 0.55, smoothstep(0.25, 0.7, length(vUv - 0.5)));
        float a = (0.02 + 0.035 * g.r + 0.06 * g.a * g.a + 0.085 * edge) * g.g * near * overSolid;
        c = mix(c, vec3(0.6, 0.64, 0.7) * (0.5 + 0.6 * g.r + 0.4 * edge), a);
      }
    }
    if (uGround > 0.0) {
      vec4 g = texture2D(tGround, vUv);
      if (g.g > 0.0) {
        float edge = edges(tGround, g);
        float a = (0.06 + 0.12 * g.r + 0.08 * g.a * g.a + 0.18 * edge) * g.g;
        c = mix(c, vec3(0.62, 0.65, 0.7) * (0.45 + 0.7 * g.r + 0.4 * edge), a);
      }
    }
    vec4 f = uOn.w > 0.0 ? texture2D(tFluid, vUv) : vec4(0.0);
    c = c * (1.0 - f.a) + f.rgb;
    if (uOn.y > 0.0) { vec4 s = texture2D(tShell, vUv) * (1.0 - 0.6 * f.a); c = c * (1.0 - s.a) + s.rgb; }
    if (uOn.z > 0.0) {
      vec2 m = texture2D(tMarks, vUv).rg, around = vec2(0.0);
      float halo = 0.0;
      for (int i = 0; i < 12; i++) {
        float a = float(i) * 0.5236;
        vec2 d = vec2(cos(a), sin(a)) * uTexel * uPx;
        around = max(around, texture2D(tMarks, vUv + d * 1.6).rg);
        halo += texture2D(tMarks, vUv + d * (i % 2 == 0 ? 4.0 : 7.0)).r;
      }
      // Parts buried inside other solid parts keep a faint trace.
      c = mix(c, uAccent, max(m.r - m.g, 0.0) * 0.1 * (1.0 - f.a));
      float line = max(max(around.g - m.g, 0.0), max(around.r - m.r, 0.0) * 0.6);
      c += uAccent * halo / 12.0 * (1.0 - min(m.r * 2.0, 1.0)) * 0.25;
      c = mix(c, uAccent * 1.5, min(line, 1.0) * (1.0 - f.a * 0.7));
    }
    return c;
  }`;
