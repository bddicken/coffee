import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { normalizeComponent } from './data.js';

export const FLOW_STYLES = {
  cold: { color: '#2f8cff', label: 'Cold water' },
  hot: { color: '#ff5a36', label: 'Hot water' },
  coffee: { color: '#d9822b', label: 'Coffee' },
  steam: { color: '#f2f6ff', label: 'Steam' },
  heat: { color: '#ffd23f', label: 'Heat' },
  drain: { color: '#9d8cff', label: 'Drain' },
};
export const flowStyle = (type) => FLOW_STYLES[type] ?? { color: '#3cc8a0', label: type };

const HOME_DIR = new THREE.Vector3(0.55, 0.28, 1).normalize();
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const v3 = (a) => new THREE.Vector3(...a);

// Product-photography studio baked into the environment map: a graded dome with soft-edged
// softboxes and dark flags, which is what gives polished steel its contrast.
function studioEnvironment() {
  const env = new THREE.Scene();
  env.add(new THREE.Mesh(new THREE.SphereGeometry(20, 64, 32), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: `varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `varying vec3 vDir;
      // Soft rectangle in azimuth/elevation degrees.
      float box(vec2 p, vec2 c, vec2 h, float soft) {
        vec2 d = p - c; d.x = mod(d.x + 180.0, 360.0) - 180.0;
        vec2 e = smoothstep(h + soft, h - soft, abs(d));
        return e.x * e.y;
      }
      void main() {
        vec3 d = normalize(vDir);
        vec2 p = degrees(vec2(atan(d.x, d.z), asin(d.y)));
        float l = d.y > 0.0 ? mix(0.75, 0.45, smoothstep(0.0, 0.8, d.y)) : mix(0.5, 0.12, smoothstep(0.0, 0.5, -d.y));
        l += 0.5 * exp(-abs(p.y - 6.0) / 8.0);
        l *= 1.0 - 0.85 * box(p, vec2(0.0, -7.0), vec2(180.0, 3.0), 3.0);
        l *= 1.0 - 0.8 * box(p, vec2(-15.0, 15.0), vec2(7.0, 30.0), 5.0);
        l *= 1.0 - 0.8 * box(p, vec2(100.0, 15.0), vec2(8.0, 30.0), 5.0);
        l *= 1.0 - 0.7 * box(p, vec2(-160.0, 15.0), vec2(10.0, 30.0), 5.0);
        vec3 c = vec3(l);
        c += vec3(1.0, 0.95, 0.9) * 5.0 * box(p, vec2(-55.0, 28.0), vec2(22.0, 16.0), 4.0);
        c += vec3(0.92, 0.96, 1.0) * 2.5 * box(p, vec2(60.0, 18.0), vec2(20.0, 18.0), 6.0);
        c += 6.0 * box(p, vec2(135.0, 20.0), vec2(4.0, 28.0), 2.0);
        c += 6.0 * box(p, vec2(-120.0, 20.0), vec2(4.0, 28.0), 2.0);
        c += 3.0 * box(p, vec2(20.0, 30.0), vec2(14.0, 10.0), 5.0);
        c += 2.5 * box(p, vec2(180.0, 25.0), vec2(25.0, 10.0), 5.0);
        vec2 top = abs(d.xz / max(d.y, 0.01));
        c += 4.0 * step(0.0, d.y) * (1.0 - smoothstep(0.6, 0.75, top.x)) * (1.0 - smoothstep(0.4, 0.55, top.y));
        gl_FragColor = vec4(c, 1.0);
      }`,
  })));
  return env;
}

function radialTexture(inner, outer, size = 256) {
  const c = Object.assign(document.createElement('canvas'), { width: size, height: size });
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, inner);
  grad.addColorStop(1, outer);
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Adds a rim glow for highlighted parts and a neutral x-ray look for ghosted ones.
function patchMaterial(material) {
  const u = { uGlow: { value: new THREE.Color() }, uGhost: { value: 0 } };
  if (!material.isMeshStandardMaterial) return u;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.fragmentShader = 'uniform vec3 uGlow;\nuniform float uGhost;\n' + shader.fragmentShader
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float rim = 1.0 - abs(dot(normal, normalize(vViewPosition)));
        diffuseColor.rgb = mix(diffuseColor.rgb, uGlow, clamp(uGlow.r - 0.3, 0.0, 1.0) * 0.6);
        totalEmissiveRadiance += uGlow * (0.1 + 1.2 * rim * rim * rim);`)
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
        gl_FragColor = mix(gl_FragColor, vec4(vec3(0.75), 0.02 + 0.18 * rim * rim), uGhost);`);
  };
  return u;
}

function flowMaterial(color, length, xray) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uTime: { value: 0 }, uLength: { value: length }, uAlpha: { value: xray ? 0.8 : 1 }, uReveal: { value: 0 } },
    vertexShader: `varying vec2 vUv; varying float vFacing;
      void main() { vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vFacing = abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz)));
        gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 uColor; uniform float uTime, uLength, uAlpha, uReveal; varying vec2 vUv; varying float vFacing;
      void main() {
        if (vUv.x > uReveal) discard;
        float d = fract(vUv.x * uLength - uTime * 1.4);
        float pulse = smoothstep(0.05, 0.6, d) * (1.0 - smoothstep(0.62, 0.72, d));
        vec3 col = mix(uColor * 0.6, uColor * 1.3 + 0.12, pulse) * mix(0.25, 1.1, smoothstep(0.1, 0.8, vFacing));
        gl_FragColor = vec4(col, uAlpha * mix(0.75, 1.0, pulse));
      }`,
    transparent: true,
    depthTest: !xray,
    depthWrite: !xray,
  });
}

export async function createViewer(container, { modelUrl, components: manifest }, { onSelect, onProgress }) {
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(container.clientWidth, container.clientHeight);
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 0.85;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.VSMShadowMap;
  container.appendChild(renderer.domElement);

  const loader = new GLTFLoader().setDRACOLoader(new DRACOLoader()).setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(modelUrl, (e) => e.total && onProgress(e.loaded / e.total));
  const model = gltf.scene;
  model.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(model);
  const center = bounds.getCenter(new THREE.Vector3());
  const size = bounds.getSize(new THREE.Vector3());
  const radius = size.length() / 2;

  // Components
  const byId = new Map(manifest.map((c) => [c.id, c]));
  const components = new Map();
  const pickable = [];
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  (function walk(node, owner) {
    const isGltfNode = gltf.parser.associations.get(node)?.nodes !== undefined;
    const name = node.userData.name ?? node.name;
    const id = isGltfNode && (node.userData.id ?? (byId.has(name) ? name : null));
    if (id) {
      owner = components.get(id);
      if (!owner) {
        const data = byId.get(id) ?? normalizeComponent({ id, layer: node.userData.layer, system: node.userData.system });
        owner = { data, meshes: [], box: new THREE.Box3(), cur: { opacity: 1, ghost: 0, glow: 0 }, to: { opacity: 1, ghost: 0, glow: 0 } };
        components.set(id, owner);
      }
    }
    if (node.isMesh) {
      node.castShadow = node.receiveShadow = true;
      if (!node.geometry.attributes.normal) node.geometry.computeVertexNormals();
      const mats = [node.material].flat().map((src) => {
        for (const v of Object.values(src)) if (v?.isTexture) v.anisotropy = maxAniso;
        if (!owner) return src;
        const m = src.clone();
        return { m, opacity: m.opacity, transparent: m.transparent, depthWrite: m.depthWrite, u: patchMaterial(m) };
      });
      if (owner) {
        node.material = Array.isArray(node.material) ? mats.map((x) => x.m) : mats[0].m;
        node.userData.component = owner.data.id;
        owner.meshes.push({ node, mats });
        owner.box.expandByObject(node);
        pickable.push(node);
      }
    }
    for (const child of node.children) walk(child, owner);
  })(model, null);
  for (const c of manifest) if (!components.has(c.id)) console.warn(`Component "${c.id}" is in the manifest but not in the model`);

  // Scene and lighting
  // Project reflections onto a nearby sphere so flat steel panels pick up gradients like in a real studio.
  const f = (n) => n.toFixed(4);
  THREE.ShaderChunk.envmap_physical_pars_fragment = THREE.ShaderChunk.envmap_physical_pars_fragment.replace(
    'reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );',
    `reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );
    vec3 rel = cameraPosition + ( vec4( -vViewPosition, 0.0 ) * viewMatrix ).xyz - vec3( ${f(center.x)}, ${f(center.y)}, ${f(center.z)} );
    reflectVec = normalize( reflectVec * ${f(radius * 2.2)} + rel );`,
  );
  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(studioEnvironment(), 0.02).texture;
  pmrem.dispose();
  scene.background = radialTexture('#a39c94', '#4f4a46', 512);
  scene.add(model);

  const key = new THREE.DirectionalLight(0xfff6ec, 1.2);
  key.position.copy(center).add(new THREE.Vector3(-0.8, 3.5, 1.0).multiplyScalar(radius));
  key.target.position.copy(center);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.radius = 10;
  key.shadow.blurSamples = 16;
  key.shadow.bias = -0.0005;
  key.shadow.normalBias = radius * 0.004;
  key.shadow.intensity = 0.8;
  Object.assign(key.shadow.camera, { left: -radius * 1.6, right: radius * 1.6, top: radius * 1.6, bottom: -radius * 1.6, near: radius * 0.5, far: radius * 8 });
  scene.add(key, key.target);

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(radius * 20, radius * 20), new THREE.ShadowMaterial({ opacity: 0.35, depthWrite: false }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = bounds.min.y;
  floor.receiveShadow = true;
  const contact = new THREE.Mesh(
    new THREE.PlaneGeometry(size.x * 1.7, size.z * 1.7),
    new THREE.MeshBasicMaterial({ map: radialTexture('rgba(0,0,0,0.75)', 'rgba(0,0,0,0)'), transparent: true, depthWrite: false }),
  );
  contact.rotation.x = -Math.PI / 2;
  contact.position.set(center.x, bounds.min.y + radius * 0.001, center.z);
  contact.userData.noAO = true;
  scene.add(floor, contact);

  const flows = new THREE.Group();
  flows.userData.noAO = true;
  scene.add(flows);

  // Camera and controls
  const camera = new THREE.PerspectiveCamera(32, container.clientWidth / container.clientHeight, radius * 0.02, radius * 40);
  const controls = new OrbitControls(camera, renderer.domElement);
  Object.assign(controls, { enableDamping: true, dampingFactor: 0.08, rotateSpeed: 0.7, zoomSpeed: 0.8, minDistance: radius * 0.15, maxDistance: radius * 9, maxPolarAngle: Math.PI * 0.52, maxTargetRadius: radius * 1.2 });
  controls.cursor.copy(center);

  // Post-processing
  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
  composer.addPass(new RenderPass(scene, camera));
  const ao = new GTAOPass(scene, camera, 1, 1);
  ao.updateGtaoMaterial({ radius: radius * 0.18, distanceExponent: 1.5, thickness: radius * 0.3, scale: 1.2, samples: 16 });
  ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 });
  ao.setSceneClipBox(bounds.clone().expandByScalar(radius * 0.3));
  ao._overrideVisibility = function () {
    scene.traverseVisible((o) => {
      if (o.userData.noAO || o.isPoints || o.isLine) { o.visible = false; this._visibilityCache.push(o); }
    });
  };
  composer.addPass(ao);
  composer.addPass(new OutputPass());

  let inset = { left: 0, right: 0, top: 0, bottom: 0 };
  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    renderer.setSize(w, h);
    composer.setSize(w, h);
    camera.aspect = w / h;
    // Shift the projection so the model sits centered in the area the panels leave free.
    camera.setViewOffset(w, h, (inset.right - inset.left) / 2, (inset.bottom - inset.top) / 2, w, h);
  }
  resize();
  addEventListener('resize', resize);

  const halfTan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  function freeHalfTan() {
    const w = container.clientWidth, h = container.clientHeight;
    return halfTan * Math.max(0.3, Math.min(h - inset.top - inset.bottom, w - inset.left - inset.right) / h);
  }

  function frame(box, dir = HOME_DIR) {
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    const dist = Math.max(sphere.radius, radius * 0.45) / Math.sin(Math.atan(freeHalfTan())) * 0.95;
    return { position: sphere.center.clone().addScaledVector(dir, dist), target: sphere.center };
  }

  let tween = null;
  function flyTo({ position, target }, instant = false) {
    if (instant || reducedMotion) {
      camera.position.copy(position);
      controls.target.copy(target);
      controls.update();
      tween = null;
      return;
    }
    const from = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
    const to = new THREE.Spherical().setFromVector3(position.clone().sub(target));
    to.theta = from.theta + THREE.MathUtils.euclideanModulo(to.theta - from.theta + Math.PI, Math.PI * 2) - Math.PI;
    tween = { t: 0, from, to, fromTarget: controls.target.clone(), toTarget: target.clone() };
  }
  controls.addEventListener('start', () => { tween = null; });

  // Visibility and highlighting
  let state = { isVisible: () => true, highlight: new Set() };
  let selected = null;
  function apply() {
    for (const [id, c] of components) {
      const lit = state.highlight.has(id);
      c.to.opacity = lit || state.isVisible(c.data) ? 1 : 0;
      c.to.ghost = state.highlight.size > 0 && !lit && id !== selected ? 1 : 0;
      c.to.glow = id === selected ? 1.4 : lit ? 0.5 : 0;
    }
  }

  function paint({ cur, meshes }, pulse) {
    const solid = cur.opacity * (1 - cur.ghost);
    for (const { node, mats } of meshes) {
      node.visible = cur.opacity > 0.01;
      node.castShadow = solid > 0.5;
      node.userData.noAO = solid < 0.5 || mats.every((x) => x.transparent || x.m.transmission > 0);
      for (const { m, u, ...base } of mats) {
        const transparent = base.transparent || solid < 1;
        if (m.transparent !== transparent) { m.transparent = transparent; m.needsUpdate = true; }
        m.depthWrite = base.depthWrite && solid > 0.5;
        m.opacity = base.opacity * cur.opacity * (m.isMeshStandardMaterial ? 1 : 1 - 0.9 * cur.ghost);
        u.uGhost.value = cur.ghost * cur.opacity;
        u.uGlow.value.setRGB(1, 0.5, 0.15).multiplyScalar(cur.glow * pulse);
      }
    }
  }

  function setFlows(list) {
    for (const m of [...flows.children]) { m.geometry.dispose(); m.material.dispose(); flows.remove(m); }
    // Thinner tubes for close-up steps.
    const extent = new THREE.Box3().setFromPoints(list.flatMap((f) => f.points.map(v3))).getSize(new THREE.Vector3()).length();
    const r = THREE.MathUtils.clamp(extent * 0.02, radius * 0.004, radius * 0.014);
    for (const f of list) {
      const curve = new THREE.CatmullRomCurve3(f.points.map(v3), false, 'catmullrom', 0.15);
      const length = curve.getLength();
      const geo = new THREE.TubeGeometry(curve, Math.min(600, Math.max(32, Math.ceil(length / r))), r, 10);
      const { color } = flowStyle(f.type);
      for (const xray of [true, false]) {
        const mesh = new THREE.Mesh(geo, flowMaterial(color, length / (r * 9), xray));
        mesh.renderOrder = xray ? 10 : 11;
        flows.add(mesh);
      }
    }
  }

  // Picking
  const raycaster = new THREE.Raycaster();
  function pick(e) {
    const rect = renderer.domElement.getBoundingClientRect();
    raycaster.setFromCamera(new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1), camera);
    const of = (n) => components.get(n.userData.component).to;
    const hits = raycaster.intersectObjects(pickable.filter((n) => of(n).opacity > 0), false);
    // Prefer solid parts over ghosted ones in front of them.
    const hit = hits.find((h) => !of(h.object).ghost) ?? hits[0];
    return hit?.object.userData.component ?? null;
  }
  let down = null;
  const canvas = renderer.domElement;
  canvas.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
  canvas.addEventListener('pointerup', (e) => {
    if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 5) select(pick(e));
    down = null;
  });

  function select(id) {
    selected = id;
    apply();
    onSelect(id ? components.get(id).data : null);
  }

  // Loop
  const timer = new THREE.Timer();
  const sph = new THREE.Spherical();
  renderer.setAnimationLoop((now) => {
    timer.update(now);
    const dt = Math.min(timer.getDelta(), 0.5);
    const t = timer.getElapsed();
    if (tween) {
      tween.t = Math.min(1, tween.t + dt / 1.3);
      const k = ease(tween.t), { from, to } = tween;
      sph.set(THREE.MathUtils.lerp(from.radius, to.radius, k), THREE.MathUtils.lerp(from.phi, to.phi, k), THREE.MathUtils.lerp(from.theta, to.theta, k));
      controls.target.lerpVectors(tween.fromTarget, tween.toTarget, k);
      camera.position.setFromSpherical(sph).add(controls.target);
      if (tween.t === 1) tween = null;
    }
    controls.update();

    const k = reducedMotion ? 1 : 1 - Math.exp(-dt * 7);
    const pulse = 0.85 + 0.15 * Math.sin(t * 3);
    for (const c of components.values()) {
      let dirty = !c.painted || c.cur.glow > 0;
      for (const key in c.to) {
        const d = c.to[key] - c.cur[key];
        if (d === 0) continue;
        c.cur[key] = Math.abs(d) < 0.005 ? c.to[key] : c.cur[key] + d * k;
        dirty = true;
      }
      if (dirty) paint(c, pulse);
      c.painted = true;
    }
    contact.material.opacity += ((state.highlight.size ? 0.3 : 1) - contact.material.opacity) * k;
    for (const { material: { uniforms } } of flows.children) {
      uniforms.uTime.value = t;
      uniforms.uReveal.value = reducedMotion ? 1 : Math.min(1, uniforms.uReveal.value + dt / 1.2);
    }
    composer.render(dt);
  });

  return {
    components: [...components.values()].map((c) => c.data),
    select,
    setInset(next) { inset = next; resize(); },
    setView({ isVisible, highlight = [], flows: list }) {
      state = { isVisible, highlight: new Set(highlight.filter((id) => components.has(id))) };
      apply();
      if (list) setFlows(list);
    },
    home(instant) { flyTo(frame(bounds), instant); },
    focus(step) {
      if (step.camera) {
        const target = v3(step.camera.target);
        // Authored shots assume a landscape view; back off when the free area is narrower.
        const position = v3(step.camera.position).sub(target).multiplyScalar(halfTan / freeHalfTan()).add(target);
        return flyTo({ position, target });
      }
      const box = new THREE.Box3();
      for (const id of state.highlight) box.union(components.get(id).box);
      for (const f of step.flows) for (const p of f.points) box.expandByPoint(v3(p));
      flyTo(frame(box.isEmpty() ? bounds : box));
    },
  };
}
