import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { createPipeline } from './post.js';
import { loadSetting, buildSetting, bakeShadow, ENV_PEAK, SHADOW, TOP_TILE } from './setting.js';
import { finishMaterial, WORLD_GRAIN } from './materials.js';
import { normalizeComponent } from './data.js';
import { buildOcclusion } from './occlusion.js';

export const FLOW_STYLES = {
  cold: { color: '#2f8cff', label: 'Cold water' },
  hot: { color: '#ff5a36', label: 'Hot water' },
  coffee: { color: '#d9822b', label: 'Coffee' },
  steam: { color: '#f2f6ff', label: 'Steam' },
  heat: { color: '#ffd23f', label: 'Heat' },
  drain: { color: '#9d8cff', label: 'Drain' },
};
export const flowStyle = (type) => FLOW_STYLES[type] ?? { color: '#3cc8a0', label: type };

// Vertical fields of view: about 56 mm on the counter, and the 40° that authored close-ups assume for inspection.
const FOV = { exterior: 24, inspect: 40 };
const HOME_DIR = new THREE.Vector3(0.55, 0.24, 1).normalize();
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const v3 = (a) => new THREE.Vector3(...a);

function backdrop() {
  const c = Object.assign(document.createElement('canvas'), { width: 512, height: 512 });
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(256, 256, 0, 256, 256, 300);
  grad.addColorStop(0, '#6f6862');
  grad.addColorStop(1, '#2c2927');
  g.fillStyle = grad;
  g.fillRect(0, 0, 512, 512);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Adds a rim glow for highlighted parts and a neutral x-ray look for ghosted ones.
const focusDist = { value: 1 };
function patchMaterial(material, env) {
  const u = { uGlow: { value: new THREE.Color() }, uGhost: { value: 0 }, uGlass: { value: 0 }, uFocus: focusDist };
  if (!material.isMeshStandardMaterial) return u;
  const grain = material.userData.worldGrain ? WORLD_GRAIN : '';
  const clear = material.userData.seeThrough;
  material.customProgramCacheKey = () => `part${grain ? 'g' : ''}${clear ? material.opacity : ''}`;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u, env.uniforms);
    shader.fragmentShader = 'uniform vec3 uGlow;\nuniform float uGhost, uGlass, uFocus;\n' + shader.fragmentShader
      .replace('#include <envmap_physical_pars_fragment>', env.chunk)
      .replace('#include <lights_physical_fragment>', grain + '\n#include <lights_physical_fragment>')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float rim = 1.0 - abs(dot(normal, normalize(vViewPosition)));
        diffuseColor.rgb = mix(diffuseColor.rgb, uGlow, clamp(uGlow.r - 0.3, 0.0, 1.0) * 0.6);
        totalEmissiveRadiance += uGlow * (0.1 + 1.2 * rim * rim * rim);`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        // The environment map carries the highlights; the key light only models diffuse surfaces.
        reflectedLight.directSpecular = vec3(0.0);
        #ifdef USE_CLEARCOAT
        clearcoatSpecularDirect = vec3(0.0);
        #endif`)
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
        ${clear ? `vec3 spec = reflectedLight.indirectSpecular;
        float shown = clamp(gl_FragColor.a / ${Math.max(material.opacity, 0.01).toFixed(3)}, 0.0, 1.0);
        gl_FragColor = vec4(max(gl_FragColor.rgb - spec, 0.0) * gl_FragColor.a + spec * shown, mix(gl_FragColor.a, shown, rim * rim * rim * rim * 0.6));` : ''}
        gl_FragColor = mix(gl_FragColor, vec4(gl_FragColor.rgb + uGlow * 0.4, gl_FragColor.a * (0.1 + 0.5 * rim * rim)), uGlass);
        // Fade ghosts between the camera and the subject so close-ups stay clear.
        float depthFade = smoothstep(0.45, 0.95, length(vViewPosition) / uFocus);
        gl_FragColor = mix(gl_FragColor, vec4(vec3(0.75), (0.01 + 0.1 * rim * rim) * mix(0.15, 1.0, depthFade)), uGhost);
        ${clear ? 'gl_FragColor.rgb *= mix(1.0, gl_FragColor.a, max(uGhost, uGlass));' : ''}`);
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
        gl_FragColor = vec4(col, uAlpha * mix(0.6, 1.0, pulse));
      }`,
    transparent: true,
    depthTest: !xray,
    depthWrite: false,
  });
}

export async function createViewer(container, { modelUrl, components: manifest }, { onSelect, onProgress }) {
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  renderer.transmissionResolutionScale = 0.5;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.VSMShadowMap;
  renderer.shadowMap.autoUpdate = false; // the scene is static between transitions
  container.appendChild(renderer.domElement);

  const loader = new GLTFLoader().setDRACOLoader(new DRACOLoader()).setMeshoptDecoder(MeshoptDecoder);
  const [gltf, assets] = await Promise.all([loader.loadAsync(modelUrl, (e) => e.total && onProgress(e.loaded / e.total)), loadSetting(loader)]);
  const model = gltf.scene;
  model.updateMatrixWorld(true);
  // The floor is y = 0. Frame the body above it; parts reaching below (e.g. under a counter) show only on demand.
  const full = new THREE.Box3().setFromObject(model);
  const bounds = new THREE.Box3();
  const meshBox = new THREE.Box3();
  model.traverse((o) => {
    if (!o.isMesh) return;
    meshBox.setFromObject(o);
    if (meshBox.max.y > 0) bounds.union(meshBox);
  });
  if (bounds.isEmpty()) bounds.copy(full);
  bounds.min.y = 0;
  const center = bounds.getCenter(new THREE.Vector3());
  const size = bounds.getSize(new THREE.Vector3());
  const radius = size.length() / 2;
  const belowY = -size.y * 0.05;
  const hasBelow = full.min.y < belowY;
  const clip = new THREE.Plane(new THREE.Vector3(0, 1, 0), radius * 0.002);
  renderer.localClippingEnabled = hasBelow;

  // Scene and lighting
  const scene = new THREE.Scene();
  const { meta } = assets;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const probe = pmrem.fromEquirectangular(assets.env).texture;
  pmrem.dispose();
  assets.env.dispose();
  const studio = backdrop();
  const keyDir = v3(meta.key).normalize();
  const key = new THREE.DirectionalLight(0xfff8f0, 1.2);
  key.position.copy(center).addScaledVector(keyDir, radius * 5);
  key.target.position.copy(center);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.radius = 10;
  key.shadow.intensity = 0.6;
  key.shadow.blurSamples = 12;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = radius * 0.004;
  const reachShadow = Math.max(radius * 1.6, full.getSize(new THREE.Vector3()).length() * 0.6);
  Object.assign(key.shadow.camera, { left: -reachShadow, right: reachShadow, top: reachShadow, bottom: -reachShadow, near: radius * 0.5, far: radius * 12 });
  scene.add(key, key.target);

  const f = (n) => n.toFixed(4);
  const vec = (a) => `vec3(${a.map(f).join(', ')})`;
  const occ = buildOcclusion(model, bounds);
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const shadow = bakeShadow(renderer, model, bounds, keyDir);
  const setting = buildSetting(assets, { envMap: probe, aniso: maxAniso, shadow });
  const env = {
    uniforms: { uOcclusion: { value: 1 }, tOcc: { value: occ.texture }, ...setting.counter },
    chunk: `uniform float uOcclusion; uniform highp sampler3D tOcc; uniform sampler2D tShadow, tTop; uniform vec4 uShadowRect, uCounter;\n` + THREE.ShaderChunk.envmap_physical_pars_fragment
      .replace('return PI * envMapColor.rgb * envMapIntensity;', 'return PI * envMapColor.rgb * envMapIntensity * 1.15;')
      .replace('reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );',
        `reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );
        vec3 wp = cameraPosition + ( vec4( -vViewPosition, 0.0 ) * viewMatrix ).xyz;
        // March the occupancy grid to find where the body blocks its own reflections.
        float blocked = 0.0, tone = 0.0;
        if ( uOcclusion > 0.0 ) {
          const float CELL = ${occ.cell.toFixed(5)};
          vec3 o = wp + transformDirectionByInverseViewMatrix( normal, viewMatrix ) * CELL * 2.5 - ${vec(occ.origin.toArray())};
          float t = CELL * 0.5;
          for ( int i = 0; i < 20; i ++ ) {
            vec3 q = ( o + reflectVec * t ) / ${vec(occ.extent.toArray())};
            if ( any( lessThan( q, vec3( 0.0 ) ) ) || any( greaterThan( q, vec3( 1.0 ) ) ) ) break;
            float lod = clamp( log2( t / CELL * ( 0.15 + roughness * 1.5 ) ), 1.0, 3.5 );
            vec2 s = textureLod( tOcc, q, lod ).rg;
            float b = smoothstep( 0.1, 1.0, s.r * ( 1.0 + lod * 1.3 ) );
            if ( b > blocked ) { blocked = b; tone = s.g / max( s.r, 1e-3 ); }
            if ( blocked > 0.98 ) break;
            t += max( CELL * 0.8, t * 0.2 );
          }
        }
        // Downward rays that land on the countertop pick up its color, mixed with the room its finish mirrors.
        vec3 top = vec3( 0.0 );
        float onCounter = 0.0;
        if ( uOcclusion > 0.0 && reflectVec.y < 0.0 && wp.y > 0.0 ) {
          float d = wp.y / max( -reflectVec.y, 1e-3 );
          vec2 h = wp.xz + reflectVec.xz * d;
          vec2 edge = min( h - uCounter.xy, uCounter.zw - h );
          float soft = 0.01 + d * ( 0.1 + roughness * 0.6 );
          onCounter = 0.45 * smoothstep( -soft, soft, min( edge.x, edge.y ) );
          vec2 sh = textureLod( tShadow, ( h - uShadowRect.xy ) * uShadowRect.zw, 0.0 ).rg;
          vec3 albedo = textureLod( tTop, h / ${TOP_TILE.toFixed(2)}, 3.0 + log2( 1.0 + d * roughness * 400.0 ) ).rgb;
          top = mix( vec3( dot( albedo, vec3( 0.33 ) ) ), albedo, 0.45 ) * 1.6 * ${SHADOW};
        }
        // A nearby proxy sphere gives flat panels some parallax.
        vec3 rel = wp - ${vec(center.toArray())};
        reflectVec = normalize( reflectVec * ${f(radius * 1.6)} + rel * min( 1.0, ${f(radius)} / max( length( rel ), 1e-4 ) ) );`)
      .replace('return envMapColor.rgb * envMapIntensity;', `
        // shortcut: blocked rays bounce upward off an assumed horizontal surface, trace a real second bounce if recesses look flat.
        vec3 bounce = textureLod( envMap, normalize( vec3( reflectVec.x, abs( reflectVec.y ) + 0.25, reflectVec.z ) ), roughnessToMip( max( roughness, 0.4 ) ) ).rgb;
        return mix( mix( envMapColor.rgb * envMapIntensity, top, onCounter ), bounce * tone * 0.9 * envMapIntensity, blocked * 0.8 );`),
  };
  const finished = new Map();
  let glazed = false;
  model.traverse((o) => { if (o.isMesh) glazed ||= [o.material].flat().some((m) => m.name.startsWith('glass')); });
  const finish = (src, hasUv) => {
    if (!finished.has(src)) {
      const m = finishMaterial(src, hasUv, glazed);
      for (const v of Object.values(m)) if (v?.isTexture) v.anisotropy = maxAniso;
      if (m.isMeshStandardMaterial) Object.assign(m, { envMap: probe, envMapIntensity: ENV_PEAK });
      finished.set(src, m);
    }
    return finished.get(src);
  };

  // Components
  const byId = new Map(manifest.map((c) => [c.id, c]));
  const components = new Map();
  const pickable = [];
  (function walk(node, owner) {
    const isGltfNode = gltf.parser.associations.get(node)?.nodes !== undefined;
    const name = node.userData.name ?? node.name;
    const id = isGltfNode && (node.userData.id ?? (byId.has(name) ? name : null));
    if (id) {
      owner = components.get(id);
      if (!owner) {
        const data = byId.get(id) ?? normalizeComponent({ id, layer: node.userData.layer, system: node.userData.system });
        owner = { data, meshes: [], box: new THREE.Box3(), cur: { opacity: 1, ghost: 0, glass: 0, glow: 0 }, to: { opacity: 1, ghost: 0, glass: 0, glow: 0 } };
        components.set(id, owner);
      }
    }
    if (node.isMesh) {
      node.castShadow = node.receiveShadow = true;
      if (!node.geometry.attributes.normal) node.geometry.computeVertexNormals();
      const crosses = hasBelow && meshBox.setFromObject(node).min.y < belowY;
      const mats = [node.material].flat().map((src) => {
        const m = finish(src, !!node.geometry.attributes.uv).clone();
        m.forceSinglePass = true;
        if (crosses) Object.assign(m, { clippingPlanes: [clip], clipShadows: true });
        return { m, opacity: m.opacity, transparent: m.transparent, depthWrite: m.depthWrite, u: patchMaterial(m, env) };
      });
      node.material = Array.isArray(node.material) ? mats.map((x) => x.m) : mats[0].m;
      if (owner) {
        node.userData.component = owner.data.id;
        owner.meshes.push({ node, mats });
        owner.box.expandByObject(node);
        pickable.push(node);
      }
    }
    for (const child of node.children) walk(child, owner);
  })(model, null);
  for (const c of manifest) if (!components.has(c.id)) console.warn(`Component "${c.id}" is in the manifest but not in the model`);

  scene.add(model);
  shadow.update();
  scene.add(setting.group);
  // Marks the counter plane while parts below it are shown.
  const grid = new THREE.GridHelper(radius * 3, 12, 0xffffff, 0xffffff);
  grid.position.set(center.x, 0, center.z);
  Object.assign(grid.material, { transparent: true, opacity: 0, depthWrite: false });
  scene.add(grid);

  const flows = new THREE.Group();
  scene.add(flows);

  // Camera and controls
  const camera = new THREE.PerspectiveCamera(FOV.exterior, container.clientWidth / container.clientHeight, radius * 0.03, Math.max(radius * 40, 30));
  const controls = new OrbitControls(camera, renderer.domElement);
  Object.assign(controls, { enableDamping: true, dampingFactor: 0.08, rotateSpeed: 0.7, zoomSpeed: 0.8, minDistance: radius * 0.1, maxDistance: radius * 9, maxPolarAngle: Math.PI * 0.52, maxTargetRadius: radius * 1.2 });
  controls.cursor.copy(center);

  const post = createPipeline(renderer, scene, camera, { aoRadius: radius * 0.15, aoBox: full.clone().expandByScalar(radius * 0.4) });
  let inset = { left: 0, right: 0, top: 0, bottom: 0 };
  let needsRender = true;
  let scale = 1; // fraction of full resolution, lowered while motion is too slow
  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    // About 4 megapixels at most.
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2, Math.sqrt(4.2e6 / (w * h))) * scale);
    renderer.setSize(w, h);
    const buf = renderer.getDrawingBufferSize(new THREE.Vector2());
    post.setSize(buf.x, buf.y);
    camera.aspect = w / h;
    // Shift the projection so the model sits centered in the area the panels leave free.
    camera.setViewOffset(w, h, (inset.right - inset.left) / 2, (inset.bottom - inset.top) / 2, w, h);
    needsRender = true;
  }
  resize();
  addEventListener('resize', resize);

  const SHOT_TAN = Math.tan(THREE.MathUtils.degToRad(FOV.inspect / 2));
  let halfTan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  function freeHalfTan() {
    const w = container.clientWidth, h = container.clientHeight;
    return halfTan * Math.max(0.3, Math.min(h - inset.top - inset.bottom, w - inset.left - inset.right) / h);
  }

  function frame(box, margin = 1.25, dir = HOME_DIR) {
    const target = box.getCenter(new THREE.Vector3());
    const w = container.clientWidth, h = container.clientHeight;
    const tanY = halfTan * Math.max(0.3, (h - inset.top - inset.bottom) / h);
    const tanX = halfTan * Math.max(0.3 * w / h, (w - inset.left - inset.right) / h);
    const right = new THREE.Vector3().crossVectors(camera.up, dir).normalize(), up = new THREE.Vector3().crossVectors(dir, right);
    // Closest distance at which every corner of the box fits the free area.
    let dist = (radius * 0.45) / Math.sin(Math.atan(freeHalfTan()));
    for (let i = 0; i < 8; i++) {
      const p = new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).sub(target);
      dist = Math.max(dist, p.dot(dir) + margin * Math.max(Math.abs(p.dot(right)) / tanX, Math.abs(p.dot(up)) / tanY));
    }
    return { position: target.clone().addScaledVector(dir, dist), target };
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

  // Whether `outer` wraps around `inner`, like a boiler around its heating element.
  const feeler = new THREE.Raycaster();
  const axes = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].map(v3);
  const volume = (b) => { const d = b.getSize(new THREE.Vector3()).max(new THREE.Vector3().setScalar(radius * 0.01)); return d.x * d.y * d.z; };
  function surrounds(outer, p) {
    const meshes = outer.meshes.map((x) => x.node);
    const reach = (feeler.far = outer.box.getSize(new THREE.Vector3()).length());
    // Cast inward so single-sided shells are hit too.
    return axes.filter((d) => {
      feeler.set(p.clone().addScaledVector(d, reach), d.clone().negate());
      return feeler.intersectObjects(meshes, false).length > 0;
    }).length >= 5;
  }
  function encloses(outer, inner) {
    const shared = outer.box.clone().intersect(inner.box);
    if (shared.isEmpty() || volume(outer.box) <= volume(inner.box) || volume(shared) < volume(inner.box) * 0.4) return false;
    if (surrounds(outer, shared.getCenter(new THREE.Vector3()))) return true;
    // Bent parts can have an empty box center, so also test a point on their surface.
    const { node } = inner.meshes[0];
    const pos = node.geometry.attributes.position;
    for (let i = 0; i < pos.count; i += Math.ceil(pos.count / 16)) {
      const p = new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(node.matrixWorld);
      if (shared.containsPoint(p)) return surrounds(outer, p);
    }
    return false;
  }

  // Visibility and highlighting
  const state = { isVisible: () => true, step: null, highlight: new Set(), shells: new Set(), below: false, stepBelow: false, inspect: false };
  let selected = null;
  let reveal = 0;
  function apply() {
    needsRender = true;
    for (const [id, c] of components) {
      const lit = state.highlight.has(id);
      c.to.opacity = lit || state.isVisible(c.data) ? 1 : 0;
      // In the café the assembled machine stays solid; highlights only glow.
      c.to.glass = state.inspect && state.shells.has(id) ? 1 : 0;
      c.to.ghost = state.inspect && state.highlight.size > 0 && !lit && id !== selected ? 1 : 0;
      c.to.glow = id === selected ? 1.4 : lit ? c.lit : 0;
    }
  }

  function paint({ cur, meshes }, pulse) {
    const solid = cur.opacity * (1 - cur.ghost) * (1 - cur.glass);
    for (const { node, mats } of meshes) {
      node.visible = cur.opacity > 0.01;
      node.castShadow = solid > 0.5;
      for (const { m, u, ...base } of mats) {
        const transparent = base.transparent || solid < 1;
        if (m.transparent !== transparent) { m.transparent = transparent; m.needsUpdate = true; }
        m.depthWrite = base.depthWrite && solid > 0.5;
        m.opacity = base.opacity * cur.opacity * (m.isMeshStandardMaterial ? 1 : 1 - 0.85 * Math.max(cur.ghost, cur.glass));
        u.uGhost.value = cur.ghost * cur.opacity;
        u.uGlass.value = cur.glass;
        u.uGlow.value.setRGB(1, 0.5, 0.15).multiplyScalar(cur.glow * pulse);
      }
    }
  }

  function setFlows(list, viewDist) {
    for (const m of [...flows.children]) { m.geometry.dispose(); m.material.dispose(); flows.remove(m); }
    const r = viewDist * 0.0045; // constant on-screen thickness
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
    const hits = raycaster.intersectObjects(pickable.filter((n) => of(n).opacity > 0), false).filter((h) => !hasBelow || clip.distanceToPoint(h.point) >= 0);
    // Prefer solid parts over see-through ones in front of them.
    const hit = hits.find((h) => !of(h.object).ghost && !of(h.object).glass) ?? hits.find((h) => !of(h.object).ghost) ?? hits[0];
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

  // The café only frames the assembled machine; inspection happens against a plain backdrop.
  function showSetting(on) {
    setting.group.visible = on;
    scene.background = on ? null : studio;
    // Dolly with the lens change so the subject keeps its size on screen.
    const before = halfTan;
    camera.fov = on ? FOV.exterior : FOV.inspect;
    halfTan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    camera.updateProjectionMatrix();
    camera.position.sub(controls.target).multiplyScalar(before / halfTan).add(controls.target);
    if (tween) { tween.from.radius *= before / halfTan; tween.to.radius *= before / halfTan; }
    controls.maxDistance = (radius * 9 * SHOT_TAN) / halfTan;
    // f/2.8 on a 24 mm tall sensor, in units of the largest blur (2% of the frame height).
    const focal = 0.012 / halfTan;
    post.uniforms.uAperture.value = on ? (focal * focal) / 2.8 / 0.024 / 2 / 0.02 : 0;
  }
  showSetting(true);

  // Loop
  const timer = new THREE.Timer();
  const sph = new THREE.Spherical();
  const lastView = new THREE.Matrix4();
  let shadowDirty = true, castersDirty = false, slow = 0, still = 0, motionScale = 1, rendered = false;
  renderer.setAnimationLoop((now) => {
    timer.update(now);
    const raw = timer.getDelta(), dt = Math.min(raw, 0.5);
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
    camera.updateMatrixWorld();
    let busy = !lastView.equals(camera.matrixWorld), settling = false;
    lastView.copy(camera.matrixWorld);

    const k = reducedMotion ? 1 : 1 - Math.exp(-dt * 7);
    const pulse = 0.85 + 0.15 * Math.sin(t * 3);
    for (const c of components.values()) {
      let dirty = !c.painted || c.cur.glow > 0;
      for (const key in c.to) {
        const d = c.to[key] - c.cur[key];
        if (d === 0) continue;
        c.cur[key] = Math.abs(d) < 0.005 ? c.to[key] : c.cur[key] + d * k;
        dirty = settling = shadowDirty = true;
        if (key === 'opacity') castersDirty = true;
      }
      if (dirty) { paint(c, pulse); busy = true; }
      c.painted = true;
    }
    const revealTo = state.below ? 1 : 0;
    if (reveal !== revealTo) {
      reveal = Math.abs(revealTo - reveal) < 0.005 ? revealTo : reveal + (revealTo - reveal) * k;
      settling = shadowDirty = busy = true;
    }
    busy ||= flows.children.length > 0;

    // Trade resolution for frame rate while things move; sharpen again at rest.
    if (busy) {
      still = 0;
      if (rendered) slow = raw > 1 / 40 ? slow + 1 : Math.max(0, slow - 0.5);
      if (slow > 30 && motionScale > 0.6) { motionScale = Math.max(0.6, motionScale * 0.8); slow = 0; }
    } else still += raw;
    const want = busy || still < 0.3 ? motionScale : 1;
    if (want !== scale && !post.fading) { scale = want; resize(); }
    rendered = busy || needsRender || post.fading;
    if (!rendered) {
      if (want === scale && post.settling) post.render(true);
      return;
    }
    needsRender = false;

    // Shadows of a dense model are costly, so refresh them when a transition ends.
    if (!settling) {
      if (shadowDirty) renderer.shadowMap.needsUpdate = true;
      if (castersDirty && !state.inspect) { shadow.update(); castersDirty = false; }
      shadowDirty = false;
    }
    clip.constant = radius * 0.002 - reveal * full.min.y * 1.05;
    focusDist.value = camera.position.distanceTo(controls.target);
    grid.visible = reveal > 0.01;
    grid.material.opacity = 0.12 * reveal;
    // Keep the whole body sharp from afar and narrow the focus for close-ups.
    const depthOfFocus = Math.min(radius * 0.6, focusDist.value * 0.15);
    post.uniforms.uFocus.value.set(Math.max(focusDist.value - depthOfFocus, 0.01), focusDist.value + depthOfFocus);
    setting.update(camera.position);
    for (const { material: { uniforms } } of flows.children) {
      uniforms.uTime.value = t;
      uniforms.uReveal.value = reducedMotion ? 1 : Math.min(1, uniforms.uReveal.value + dt / 1.2);
    }
    post.render();
  });

  function shotFor(step) {
    if (step.camera) {
      const target = v3(step.camera.target);
      // Authored shots assume a landscape view; back off when the free area or the lens is narrower.
      const position = v3(step.camera.position).sub(target).multiplyScalar(SHOT_TAN / freeHalfTan()).add(target);
      return { position, target };
    }
    const box = new THREE.Box3();
    for (const id of state.highlight) box.union(components.get(id).box);
    for (const f of step.flows) for (const p of f.points) box.expandByPoint(v3(p));
    return frame(box.isEmpty() ? bounds : box);
  }

  function setBelow(below) {
    state.below = hasBelow && below;
    controls.cursor.copy(state.below ? full.getCenter(new THREE.Vector3()) : center);
    controls.maxTargetRadius = state.below ? full.getSize(new THREE.Vector3()).length() * 0.6 : radius * 1.2;
    controls.maxPolarAngle = Math.PI * (state.below ? 0.9 : 0.52);
  }

  return {
    components: [...components.values()].map((c) => c.data),
    select,
    setInset(next) { inset = next; resize(); },
    // `below` means the outer shell is off: it reveals parts under the floor and swaps the café for a plain backdrop.
    // A step reveals those parts when its subject reaches down there.
    setView({ isVisible, step = null, below = false }) {
      const lit = (step?.components ?? []).filter((id) => components.has(id)).map((id) => components.get(id));
      const entered = step !== state.step;
      if (entered) {
        state.step = step;
        state.highlight = new Set(lit.map((c) => c.data.id));
        state.shells = new Set(lit.filter((o) => lit.some((i) => i !== o && encloses(o, i))).map((c) => c.data.id));
        state.stepBelow = !!step && ((step.camera && Math.min(step.camera.position[1], step.camera.target[1]) < belowY) ||
          lit.some((c) => c.box.min.y < belowY) || step.flows.some((f) => f.points.some((p) => p[1] < belowY)));
      }
      state.isVisible = isVisible;
      setBelow(step ? state.stepBelow : below);
      const inspect = below || state.below;
      if (inspect !== state.inspect) {
        state.inspect = inspect;
        post.crossfade(reducedMotion ? 0 : 0.5);
        showSetting(!inspect);
      }
      if (entered) {
        const shot = step && shotFor(step);
        const dist = shot ? (shot.position.distanceTo(shot.target) * freeHalfTan()) / SHOT_TAN : 1;
        setFlows(step?.flows ?? [], dist);
        // Small parts get a stronger glow so they stay findable.
        for (const c of lit) c.lit = THREE.MathUtils.lerp(0.9, 0.5, THREE.MathUtils.smoothstep(c.box.getSize(new THREE.Vector3()).length() / dist, 0.06, 0.2));
      }
      apply();
      // The occupancy grid only describes the complete model on the counter.
      env.uniforms.uOcclusion.value = !state.inspect && [...components.values()].every((c) => c.to.opacity || c.box.max.y < 0) ? 1 : 0;
    },
    hasBelow,
    home(instant) { flyTo(frame(bounds), instant); },
    showAll() { flyTo(frame(full, 1.3)); },
    focus(step) { flyTo(shotFor(step)); },
  };
}
