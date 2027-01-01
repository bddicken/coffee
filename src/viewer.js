import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { createPipeline } from './post.js';
import { loadSetting, buildSetting, buildStudio, bakeShadow, ENV_PEAK, SHADOW, TOP_TILE } from './setting.js';
import { finishMaterial, WORLD_GRAIN } from './materials.js';
import { normalizeComponent, resolveLayers } from './data.js';
import { buildOcclusion, averageColor, triangles, walls, findHidden } from './occlusion.js';
import { buildFlows } from './flow.js';
import { LAYER, OVER } from './overlay.js';
import { track, aim, advance, pose, planMotion } from './motion.js';

// Vertical fields of view: about 56 mm on the counter, and the 40° that authored close-ups assume for inspection.
const FOV = { exterior: 24, inspect: 40 };
const HOME_DIR = new THREE.Vector3(0.55, 0.24, 1).normalize();
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const v3 = (a) => new THREE.Vector3(...a);

function backdrop() {
  const c = Object.assign(document.createElement('canvas'), { width: 512, height: 512 });
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(256, 230, 0, 256, 256, 330);
  grad.addColorStop(0, '#5d5a58');
  grad.addColorStop(0.55, '#3b3938');
  grad.addColorStop(1, '#222120');
  g.fillStyle = grad;
  g.fillRect(0, 0, 512, 512);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Lights parts with the café or the studio and lets them fade.
function patchMaterial(material, env) {
  const u = { uFade: { value: 1 }, uCut: { value: -1e9 } };
  if (!material.isMeshStandardMaterial) return u;
  const grain = material.userData.worldGrain ? WORLD_GRAIN : '';
  const clear = material.userData.seeThrough, milky = material.userData.milky ?? 0;
  // One premultiplied program serves solid and fading parts alike, so the first fade never stalls on a compile.
  const shared = !clear && !material.transparent && !material.alphaTest && !material.transmission;
  if (shared) Object.assign(material, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
  material.customProgramCacheKey = () => `part${grain ? 'g' : ''}${clear ? `c${milky}` : ''}${shared ? 's' : ''}`;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u, env.uniforms);
    shader.fragmentShader = 'uniform float uFade, uCut;\n' + shader.fragmentShader
      .replace('#include <envmap_physical_pars_fragment>', env.chunk)
      // Widen highlights where normals vary within a pixel, which calms shimmer in motion.
      .replace('#include <lights_physical_fragment>', grain + '\n' + THREE.ShaderChunk.lights_physical_fragment
        .replace('float geometryRoughness = max( max( dxy.x, dxy.y ), dxy.z );',
          'vec3 dpx = max( abs( dFdx( normal ) ), abs( dFdy( normal ) ) );\nfloat geometryRoughness = max( max( max( dxy.x, dxy.y ), dxy.z ), min( 0.25, 0.6 * max( max( dpx.x, dpx.y ), dpx.z ) ) );'))
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        // The environment map carries the highlights; the key light mostly models diffuse surfaces.
        reflectedLight.directSpecular *= uStudio * 0.35;
        #ifdef USE_CLEARCOAT
        clearcoatSpecularDirect *= uStudio * 0.35;
        #endif
        if (uStudio > 0.0 && uOcclusion > 0.0) {
          // Light falls off inside the crowded frame.
          vec3 wn = transformDirectionByInverseViewMatrix(nonPerturbedNormal, viewMatrix);
          vec3 wp = cameraPosition + (vec4(-vViewPosition, 0.0) * viewMatrix).xyz;
          float crowd = textureLod(tOcc, occUv(wp + wn * OCC_CELL * 5.0), 3.0).r + textureLod(tOcc, occUv(wp + wn * OCC_CELL * 12.0 + vec3(0.0, OCC_CELL * 6.0, 0.0)), 3.5).r;
          float open = mix(1.0, clamp(1.3 - crowd * 4.0, 0.3, 1.0), uStudio * uOcclusion);
          reflectedLight.indirectDiffuse *= open;
          reflectedLight.indirectSpecular *= mix(1.0, open, 0.6);
        }`)
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
        ${shared ? `float fade = uFade;
        if (uCut > -1e8) {
          // Below the cut a see-through part stays solid.
          if (cameraPosition.y + (vec4(-vViewPosition, 0.0) * viewMatrix).y < uCut) fade = 1.0;
          else if (fade < 0.5) discard;
        }
        gl_FragColor = vec4(gl_FragColor.rgb * fade, fade);` : ''}
        ${clear ? `vec3 spec = reflectedLight.indirectSpecular + reflectedLight.directSpecular;
        float rim = 1.0 - abs(dot(normal, normalize(vViewPosition)));
        float shown = uFade;
        ${milky ? `// Thicker-looking toward the silhouette, where the view crosses more wall.
        gl_FragColor.a = mix(gl_FragColor.a, shown, ${milky.toFixed(2)} * 0.45 * rim * rim);
        gl_FragColor.rgb += diffuseColor.rgb * ${milky.toFixed(2)} * 0.12;` : ''}
        gl_FragColor = vec4(max(gl_FragColor.rgb - spec, 0.0) * gl_FragColor.a + spec * shown, mix(gl_FragColor.a, shown, rim * rim * rim * rim * 0.6));` : ''}`);
  };
  return u;
}

export async function createViewer(container, { modelUrl, components: manifest, layers = [] }, { onSelect, onProgress }) {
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
  const probeTarget = pmrem.fromEquirectangular(assets.env), probe = probeTarget.texture;
  const studioEnv = buildStudio(pmrem, probeTarget.width);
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
  const byId = new Map(manifest.map((c) => [c.id, c]));
  const shellsOf = (list) => resolveLayers(layers, list).filter((l) => l.shell).map((l) => l.id);
  const idOf = (node) => {
    const isGltfNode = gltf.parser.associations.get(node)?.nodes !== undefined;
    const name = node.userData.name ?? node.name;
    return isGltfNode && (node.userData.id ?? (byId.has(name) ? name : null));
  };
  const [outermost] = shellsOf(manifest);
  const isOuter = (o) => {
    for (; o; o = o.parent) { const id = idOf(o); if (id) return (byId.get(id)?.layer ?? o.userData.layer) === outermost; }
    return false;
  };
  const occ = buildOcclusion(model, bounds, 80, isOuter);
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const shadow = bakeShadow(renderer, model, bounds, keyDir);
  const setting = buildSetting(assets, { envMap: probe, aniso: maxAniso, shadow });
  const env = {
    uniforms: { uOcclusion: { value: 1 }, tOcc: { value: occ.texture }, uStudio: { value: 0 }, tStudio: { value: studioEnv }, ...setting.counter },
    chunk: `uniform float uOcclusion, uStudio; uniform highp sampler3D tOcc; uniform samplerCube tStudio; uniform sampler2D tShadow, tTop; uniform vec4 uShadowRect, uCounter;
      const float OCC_CELL = ${occ.cell.toFixed(5)};
      vec3 occUv(vec3 p) { return (p - ${vec(occ.origin.toArray())}) / ${vec(occ.extent.toArray())}; }
      #ifdef ENVMAP_TYPE_PMREM
      // Blends from the café to the studio; both come back at their final strength.
      vec3 envAt(vec3 d, float lod) {
        vec3 c = uStudio < 1.0 ? textureLod(envMap, d, lod).rgb * envMapIntensity : vec3(0.0);
        return uStudio > 0.0 ? mix(c, textureLod(tStudio, d, lod).rgb * 1.6, uStudio) : c;
      }
      #endif
` + THREE.ShaderChunk.envmap_physical_pars_fragment
      .replace('vec4 envMapColor = textureLod( envMap, envMapRotation * worldNormal, ENVMAP_MAX_LOD );', 'vec3 envMapColor = envAt( envMapRotation * worldNormal, ENVMAP_MAX_LOD );')
      .replace('return PI * envMapColor.rgb * envMapIntensity;', 'return PI * envMapColor * mix(1.15, 1.0, uStudio);')
      .replace('vec4 envMapColor = textureLod( envMap, envMapRotation * reflectVec, roughnessToMip( roughness ) );', 'vec3 envMapColor = envAt( envMapRotation * reflectVec, roughnessToMip( roughness ) );')
      .replace('reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );',
        `reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );
        vec3 wp = cameraPosition + ( vec4( -vViewPosition, 0.0 ) * viewMatrix ).xyz;
        // March the occupancy grid to find where the body blocks its own reflections.
        float blocked = 0.0, tone = 0.0;
        if ( uOcclusion > 0.0 ) {
          const float CELL = OCC_CELL;
          vec3 o = wp + transformDirectionByInverseViewMatrix( normal, viewMatrix ) * CELL * 2.5;
          float t = CELL * 0.5;
          for ( int i = 0; i < 20; i ++ ) {
            vec3 q = occUv( o + reflectVec * t );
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
        if ( uOcclusion > 0.0 && uStudio < 1.0 && reflectVec.y < 0.0 && wp.y > 0.0 ) {
          float d = wp.y / max( -reflectVec.y, 1e-3 );
          vec2 h = wp.xz + reflectVec.xz * d;
          vec2 edge = min( h - uCounter.xy, uCounter.zw - h );
          float soft = 0.01 + d * ( 0.1 + roughness * 0.6 );
          onCounter = 0.45 * smoothstep( -soft, soft, min( edge.x, edge.y ) ) * ( 1.0 - uStudio );
          vec2 sh = textureLod( tShadow, ( h - uShadowRect.xy ) * uShadowRect.zw, 0.0 ).rg;
          vec3 albedo = textureLod( tTop, h / ${TOP_TILE.toFixed(2)}, 3.0 + log2( 1.0 + d * roughness * 400.0 ) ).rgb;
          top = mix( vec3( dot( albedo, vec3( 0.33 ) ) ), albedo, 0.45 ) * 1.6 * ${SHADOW};
        }
        // A nearby proxy sphere gives flat panels some parallax.
        vec3 rel = wp - ${vec(center.toArray())};
        reflectVec = normalize( reflectVec * ${f(radius * 1.6)} + rel * min( 1.0, ${f(radius)} / max( length( rel ), 1e-4 ) ) );`)
      .replace('return envMapColor.rgb * envMapIntensity;', `
        // shortcut: blocked rays bounce upward off an assumed horizontal surface, trace a real second bounce if recesses look flat.
        vec3 bounce = envAt( normalize( vec3( reflectVec.x, abs( reflectVec.y ) + 0.25, reflectVec.z ) ), roughnessToMip( max( roughness, 0.4 ) ) );
        return mix( mix( envMapColor, top, onCounter ), bounce * tone * 0.9, blocked * 0.8 * uOcclusion );`),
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
  const components = new Map();
  const pickable = [];
  (function walk(node, owner) {
    const id = idOf(node);
    if (id) {
      owner = components.get(id);
      if (!owner) {
        const data = byId.get(id) ?? normalizeComponent({ id, layer: node.userData.layer, system: node.userData.system });
        owner = { data, layer: data.layer, meshes: [], roots: [], box: new THREE.Box3(), shown: track(1), cur: { ghost: 0, glass: 0, glow: 0 }, to: { opacity: 1, ghost: 0, glass: 0, glow: 0 }, carry: 0, ground: false };
        components.set(id, owner);
      }
      if (!owner.roots.some((r) => r.node === node.parent)) owner.roots.push({ node, home: node.position.clone() });
    }
    if (node.isMesh) {
      node.castShadow = node.receiveShadow = true;
      if (!node.geometry.attributes.normal) node.geometry.computeVertexNormals();
      const crosses = hasBelow && meshBox.setFromObject(node).min.y < belowY;
      const tint = averageColor([node.material].flat()[0]).clone();
      const mats = [node.material].flat().map((src) => {
        const m = finish(src, !!node.geometry.attributes.uv).clone();
        m.forceSinglePass = true;
        if (crosses) Object.assign(m, { clippingPlanes: [clip], clipShadows: true });
        const u = patchMaterial(m, env);
        return { m, opacity: m.opacity, transparent: m.transparent, depthWrite: m.depthWrite, u, shared: m.blending === THREE.CustomBlending };
      });
      node.material = Array.isArray(node.material) ? mats.map((x) => x.m) : mats[0].m;
      if (owner) {
        node.userData.component = owner.data.id;
        // Shells keep a hint of their own color, lifted so dark plastics still read.
        tint.lerp(new THREE.Color(0.75, 0.78, 0.82), 0.45);
        node.userData.overlay = { ghost: 0, glass: 0, mark: 0, carry: 0, cut: -1e9, tint: tint.multiplyScalar(0.8 / Math.max(tint.r, tint.g, tint.b, 0.05)) };
        owner.meshes.push({ node, mats });
        owner.box.expandByObject(node);
        pickable.push(node);
      }
    }
    for (const child of node.children) walk(child, owner);
  })(model, null);
  for (const c of manifest) if (!components.has(c.id)) console.warn(`Component "${c.id}" is in the manifest but not in the model`);
  const shells = shellsOf([...components.values()].map((c) => c.data));
  for (const c of components.values()) {
    c.panel = shells.includes(c.layer);
    c.outer = c.layer === shells[0];
    // World offsets expressed in each root's parent space.
    for (const r of c.roots) r.toLocal = new THREE.Matrix3().setFromMatrix4(r.node.parent.matrixWorld).invert();
  }
  planMotion([...components.values()], bounds);

  scene.add(model);
  shadow.update();
  scene.add(setting.group);
  // A soft pool of light marks the counter plane while parts below it are shown.
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(radius * 6, radius * 6).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    uniforms: { uAlpha: { value: 0 }, uShade: { value: 1 }, tShadow: env.uniforms.tShadow, uShadowRect: env.uniforms.uShadowRect },
    ...OVER, side: THREE.DoubleSide,
    vertexShader: 'varying vec2 vP; varying vec2 vW; void main() { vP = uv * 2.0 - 1.0; vW = (modelMatrix * vec4(position, 1.0)).xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uAlpha, uShade; uniform sampler2D tShadow; uniform vec4 uShadowRect; varying vec2 vP; varying vec2 vW;
      void main() {
        float fall = exp(-dot(vP, vP) * 5.0) * (1.0 - smoothstep(0.7, 1.0, length(vP)));
        vec2 uv = (vW - uShadowRect.xy) * uShadowRect.zw;
        float sh = texture2D(tShadow, uv).r;
        sh = mix(1.0, sh * sh, uShade * (1.0 - smoothstep(0.3, 0.5, length(uv - 0.5))));
        float light = 0.1 * fall * sh * sh;
        gl_FragColor = vec4(light * vec3(1.0, 0.98, 0.96), 0.15 * fall + 0.6 * (1.0 - sh)) * uAlpha;
      }`,
  }));
  floor.position.set(center.x, 0, center.z);
  scene.add(floor);

  // Camera and controls
  const camera = new THREE.PerspectiveCamera(FOV.exterior, container.clientWidth / container.clientHeight, radius * 0.03, Math.max(radius * 40, 30));
  const controls = new OrbitControls(camera, renderer.domElement);
  Object.assign(controls, { enableDamping: true, dampingFactor: 0.08, rotateSpeed: 0.7, zoomSpeed: 0.8, minDistance: radius * 0.1, maxDistance: radius * 9, maxPolarAngle: Math.PI * 0.52, maxTargetRadius: radius * 1.2 });
  controls.cursor.copy(center);

  const post = createPipeline(renderer, scene, camera, { aoRadius: radius * 0.15, aoBox: full.clone().expandByScalar(radius * 0.4), setting: { group: setting.group, backdrop: studio } });
  let inset = { left: 0, right: 0, top: 0, bottom: 0 };
  const view = { ...inset }; // eases toward `inset`
  let needsRender = true;
  let scale = 1; // fraction of full resolution, lowered while motion is too slow
  // Shift the projection so the model sits centered in the area the panels leave free.
  function project() {
    const w = container.clientWidth, h = container.clientHeight;
    camera.setViewOffset(w, h, (view.right - view.left) / 2, (view.bottom - view.top) / 2, w, h);
  }
  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    // About 4 megapixels at most.
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2, Math.sqrt(4.2e6 / (w * h))) * scale);
    renderer.setSize(w, h);
    const buf = renderer.getDrawingBufferSize(new THREE.Vector2());
    post.setSize(buf.x, buf.y);
    camera.aspect = w / h;
    project();
    needsRender = true;
  }
  resize();
  addEventListener('resize', resize);

  const tanOf = (fov) => Math.tan(THREE.MathUtils.degToRad(fov / 2));
  const SHOT_TAN = tanOf(FOV.inspect);
  // `halfTan` is the lens being headed for; `lensTan` is the one in use while the two views blend.
  let halfTan = tanOf(camera.fov), lensTan = halfTan;
  function freeHalfTan() {
    const w = container.clientWidth, h = container.clientHeight;
    return halfTan * Math.max(0.3, Math.min(h - inset.top - inset.bottom, w - inset.left - inset.right) / h);
  }

  const corners = (box) => Array.from({ length: 8 }, (_, i) => new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z));
  function frame(box, margin = 1.25, dir = HOME_DIR) {
    return fit(corners(box), box.getCenter(new THREE.Vector3()), margin, dir, radius * 0.45);
  }
  // Closest camera along `dir` at which every point fits the free area.
  function fit(points, target, margin, dir, least) {
    const w = container.clientWidth, h = container.clientHeight;
    const tanY = halfTan * Math.max(0.3, (h - inset.top - inset.bottom) / h);
    const tanX = halfTan * Math.max(0.3 * w / h, (w - inset.left - inset.right) / h);
    const right = new THREE.Vector3().crossVectors(camera.up, dir).normalize(), up = new THREE.Vector3().crossVectors(dir, right);
    let dist = least / Math.sin(Math.atan(freeHalfTan()));
    const p = new THREE.Vector3();
    for (const q of points) {
      p.subVectors(q, target);
      dist = Math.max(dist, p.dot(dir) + margin * Math.max(Math.abs(p.dot(right)) / tanX, Math.abs(p.dot(up)) / tanY));
    }
    return { position: target.clone().addScaledVector(dir, dist), target };
  }

  let tween = null;
  function flyTo({ position, target }, instant = false) {
    if (instant || reducedMotion) {
      controls.target.copy(target);
      camera.position.subVectors(position, target).multiplyScalar(halfTan / lensTan).add(target);
      controls.update();
      tween = null;
      return;
    }
    const from = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
    from.radius *= lensTan / SHOT_TAN;
    const to = new THREE.Spherical().setFromVector3(position.clone().sub(target));
    to.radius *= halfTan / SHOT_TAN;
    to.theta = from.theta + THREE.MathUtils.euclideanModulo(to.theta - from.theta + Math.PI, Math.PI * 2) - Math.PI;
    // Longer trips take longer and pull back on the way, so the viewer keeps their bearings.
    const hop = controls.target.distanceTo(target) / Math.min(from.radius, to.radius);
    const turn = Math.abs(to.theta - from.theta) + Math.abs(to.phi - from.phi);
    tween = {
      t: 0, from, to, fromTarget: controls.target.clone(), toTarget: target.clone(),
      seconds: THREE.MathUtils.clamp(1.1 + hop * 0.25 + turn * 0.3, 1.2, 2),
      lift: Math.min(0.5, Math.max(0, hop - 0.5) * 0.25),
    };
  }
  controls.addEventListener('start', () => { tween = null; });

  const volume = (b) => { const d = b.getSize(new THREE.Vector3()).max(new THREE.Vector3().setScalar(radius * 0.01)); return d.x * d.y * d.z; };
  // Runs `fn` with a part's meshes back at rest, wherever its animation has carried them.
  function atRest(c, fn) {
    const now = c.roots.map((r) => r.node.position.clone());
    for (const r of c.roots) { r.node.position.copy(r.home); r.node.updateMatrixWorld(true); }
    const out = fn(c.meshes.map((x) => x.node));
    c.roots.forEach((r, i) => { r.node.position.copy(now[i]); r.node.updateMatrixWorld(true); });
    return out;
  }
  const surrounds = (outer, p, sides = 5) => walls((outer.tris ??= atRest(outer, triangles)), p) >= sides;
  // Whether `outer` wraps around `inner`, like a boiler around its heating element.
  const enclosed = new Map();
  function encloses(outer, inner) {
    const key = `${outer.data.id}>${inner.data.id}`;
    if (!enclosed.has(key)) enclosed.set(key, wraps(outer, inner));
    return enclosed.get(key);
  }
  function wraps(outer, inner) {
    const shared = outer.box.clone().intersect(inner.box);
    if (shared.isEmpty() || volume(outer.box) <= volume(inner.box) || volume(shared) < volume(inner.box) * 0.4) return false;
    if (surrounds(outer, shared.getCenter(new THREE.Vector3()))) return true;
    // Bent parts can have an empty box center, so also test a point on their surface.
    const p = samples(inner).find((q) => shared.containsPoint(q));
    return !!p && surrounds(outer, p);
  }
  // A sparse set of points on a part's surface.
  function samples(c) {
    return (c.samples ??= atRest(c, (meshes) => meshes.flatMap(({ geometry: { attributes: { position: pos } }, matrixWorld }) => {
      const out = [], stride = Math.max(1, Math.floor(pos.count / 48));
      for (let i = 0; i < pos.count; i += stride) out.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(matrixWorld));
      return out;
    })));
  }

  // Visibility and highlighting
  const state = { isVisible: () => true, step: null, highlight: new Set(), shells: new Set(), carriers: new Set(), cuts: new Map(), ground: new Set(), below: false, stepBelow: false, inspect: false };
  let selected = null;
  let reveal = 0, started = false, culling = false;
  function apply() {
    needsRender = true;
    for (const [id, c] of components) {
      const lit = state.highlight.has(id);
      c.to.opacity = lit || state.isVisible(c.data) ? 1 : 0;
      // Outer layers leave first and return last.
      const lag = c.panel ? (c.outer ? 0 : 0.25) + c.order * 0.3 : 0.1 + c.order * 0.25;
      aim(c.shown, c.to.opacity, c.to.opacity ? Math.max(0, 0.45 - lag) : lag);
      // In the café the assembled machine stays solid; highlights only get an outline.
      c.to.glass = state.inspect && state.shells.has(id) ? 1 : 0;
      c.to.ghost = state.inspect && state.highlight.size > 0 && !lit && id !== selected ? 1 : 0;
      c.to.glow = id === selected ? 1 : lit ? c.lit : 0;
      c.carry = state.carriers.has(id) ? 1 : 0;
      const cut = c.to.glass ? state.cuts.get(id) : null;
      // Only the mesh that holds the spout; handles beside it stay see-through.
      for (const x of c.meshes) x.cut = cut && (x.box ??= atRest(c, () => new THREE.Box3().setFromObject(x.node))).containsPoint(cut.at) ? cut.y : -1e9;
      c.ground = state.ground.has(id);
      // Parts arriving from nothing start in their final look.
      if (!started || c.shown.v === 0) Object.assign(c.cur, c.to);
      if (!started) c.shown.v = c.shown.to;
      c.painted = false;
    }
    started = true;
  }

  const shift = new THREE.Vector3();
  const bit = (on, layer) => (on ? 1 << layer : 0);
  function paint({ cur, shown, meshes, roots, offset, panel, carry, ground }) {
    const { away, opacity } = pose(shown.v, panel);
    for (const r of roots) r.node.position.copy(r.home).add(shift.copy(offset).multiplyScalar(away).applyMatrix3(r.toLocal));
    const solid = opacity * (1 - cur.ghost) * (1 - cur.glass);
    const veil = cur.ghost > 0 || cur.glass > 0;
    const mask = bit(solid > 0.01, 0) | bit(cur.ghost > 0.01, ground ? LAYER.ground : LAYER.ghost) | bit(cur.glass > 0.01, LAYER.glass) | bit(cur.glow > 0.01 || carry, LAYER.mark);
    for (const { node, mats, cut = -1e9 } of meshes) {
      const kept = cut > -1e8 && solid < 0.5;
      node.visible = opacity > 0.01;
      node.layers.mask = culling && node.userData.culled ? mask & ~1 : mask | bit(kept, 0);
      node.castShadow = solid > 0.5;
      Object.assign(node.userData.overlay, { cut: kept ? cut : -1e9, ghost: cur.ghost * opacity, glass: cur.glass * opacity * (1 - cur.ghost), mark: cur.glow * opacity * (1 - cur.glass), carry: carry * opacity });
      for (const { m, u, shared, ...base } of mats) {
        const transparent = base.transparent || (solid < 1 && !(kept && opacity === 1));
        if (m.transparent !== transparent) { m.transparent = transparent; if (!shared) m.needsUpdate = true; }
        // Fading parts keep hiding their own insides, unless their see-through stand-in is taking over.
        m.depthWrite = base.depthWrite && (!veil || kept) && opacity > 0.2;
        u.uCut.value = kept ? cut : -1e9;
        m.opacity = shared ? base.opacity : base.opacity * solid;
        u.uFade.value = solid;
      }
    }
  }
  function syncOverlay() {
    const a = post.overlay.active;
    a.flow = !!flows;
    let all = 0;
    for (const n of pickable) if (n.visible) all |= n.layers.mask;
    a.ghost = !!(all & (1 << LAYER.ghost)); a.glass = !!(all & (1 << LAYER.glass)); a.mark = !!(all & (1 << LAYER.mark)); a.ground = !!(all & (1 << LAYER.ground));
  }

  let flows = null, flowTime = 0;
  function setFlows(list) {
    flows?.dispose();
    // Glow copies each heater's placement, so take it at rest.
    const meshesOf = (id) => (components.has(id) ? atRest(components.get(id), (ms) => ms.map((m) => ({ geometry: m.geometry, matrixWorld: m.matrixWorld.clone() }))) : []);
    flows = list.length ? buildFlows(list, post.overlay.shared, meshesOf, (id) => state.shells.has(id), (id) => state.cuts.get(id)?.y ?? -1e9) : null;
    if (flows) scene.add(flows.group);
    // Let the camera get most of the way there first.
    flowTime = reducedMotion ? 30 : -0.7;
  }

  // The highest surface under `p` between heights `lo` and `hi`. Several rays, since one may slip through a grid;
  // `pad` also accepts surfaces that end a little short of `p`.
  function surfaceUnder(p, lo, hi, isVisible, pad = 0) {
    const down = new THREE.Vector3(0, -1, 0), probe = new THREE.Raycaster();
    probe.layers.enableAll();
    let best = null;
    for (const c of components.values()) {
      const { min, max } = c.box;
      if (p.x < min.x - pad || p.x > max.x + pad || p.z < min.z - pad || p.z > max.z + pad || max.y < lo || min.y > hi) continue;
      if (!state.highlight.has(c.data.id) && !isVisible(c.data)) continue;
      const x = THREE.MathUtils.clamp(p.x, min.x + pad / 2, max.x - pad / 2), z = THREE.MathUtils.clamp(p.z, min.z + pad / 2, max.z - pad / 2);
      atRest(c, (ms) => {
        for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
          probe.set(new THREE.Vector3(x + dx * 0.004, hi, z + dz * 0.004), down);
          probe.far = hi - (best?.y ?? lo);
          const hit = probe.intersectObjects(ms, false)[0];
          if (hit) { best = { c, y: hit.point.y, drift: new THREE.Vector3(x - p.x, 0, z - p.z).normalize() }; break; }
        }
      });
    }
    return best;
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
  const blend = track(0);
  let aperture = 0;
  function setLens(k) {
    const next = THREE.MathUtils.lerp(tanOf(FOV.exterior), SHOT_TAN, k);
    // Dolly with the lens change so the subject keeps its size on screen.
    camera.position.sub(controls.target).multiplyScalar(lensTan / next).add(controls.target);
    lensTan = next;
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(next));
    camera.updateProjectionMatrix();
    controls.maxDistance = (radius * 9 * SHOT_TAN) / lensTan;
    setting.group.visible = k === 0;
    post.dissolve(k);
    env.uniforms.uStudio.value = k;
    key.intensity = 1.2 + 0.6 * k;
    key.shadow.intensity = 0.6 + 0.2 * k;
    // f/2.8 on a 24 mm tall sensor, in units of the largest blur (2% of the frame height).
    const focal = 0.012 / lensTan;
    aperture = ((focal * focal) / 2.8 / 0.024 / 2 / 0.02) * (1 - k);
    post.uniforms.uAperture.value = aperture;
  }
  setLens(0);

  // Autofocus meters the selected part, else the step's subject, else whatever surface is mid-view.
  const corner = new THREE.Vector3(), rect = new THREE.Box2(), spot = new THREE.Vector2();
  let refocus = 0, snapFocus = true;
  function meter(box) {
    rect.makeEmpty();
    let near = Infinity, far = -Infinity;
    for (let i = 0; i < 8; i++) {
      corner.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).applyMatrix4(camera.matrixWorldInverse);
      near = Math.min(near, -corner.z); far = Math.max(far, -corner.z);
      corner.z = Math.min(corner.z, -camera.near);
      corner.applyMatrix4(camera.projectionMatrix);
      rect.expandByPoint(spot.set(corner.x * 0.5 + 0.5, corner.y * 0.5 + 0.5));
    }
    return { near: Math.max(near, camera.near), far };
  }
  const subject = new THREE.Box3();
  const body = bounds.clone();
  body.min.y = radius * 0.05;
  function aimFocus() {
    const { uMeter, uRange, uBand, uBody } = post.focus;
    camera.updateMatrixWorld();
    const dist = camera.position.distanceTo(controls.target);
    subject.makeEmpty();
    if (selected) subject.copy(components.get(selected).box);
    else for (const id of state.highlight) subject.union(components.get(id).box);
    uBand.value.set(radius * 0.16, 0.12);
    // Maps the volume that may hold focus onto the unit cube.
    const hold = (b) => {
      const c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3()).multiplyScalar(0.5).addScalar(radius * 0.02);
      uBody.value.makeScale(1 / s.x, 1 / s.y, 1 / s.z).multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z));
    };
    if (!subject.isEmpty()) {
      const { near, far } = meter(subject);
      rect.intersect(new THREE.Box2(new THREE.Vector2(0, 0), new THREE.Vector2(1, 1)));
      if (!rect.isEmpty() && far > camera.near) {
        const c = rect.getCenter(new THREE.Vector2()), s = rect.getSize(new THREE.Vector2());
        hold(subject);
        uMeter.value.set(c.x, c.y, s.x * 0.4, s.y * 0.4);
        // Keep all of a small subject sharp.
        const whole = 1 - THREE.MathUtils.smoothstep(far - near, radius * 0.5, radius * 1.2);
        uRange.value.set(near - radius * 0.02, far + radius * 0.02, (near + far) / 2, whole);
        return;
      }
    }
    const { near, far } = meter(bounds);
    hold(body);
    corner.copy(controls.target).project(camera);
    const aspect = camera.aspect;
    uMeter.value.set(corner.x * 0.5 + 0.5, corner.y * 0.5 + 0.5, 0.09 / aspect, 0.09);
    uRange.value.set(near, far, dist, 0);
    // From afar the whole body stays sharp.
    uBand.value.y = THREE.MathUtils.lerp(0.12, 0.2, THREE.MathUtils.smoothstep(dist / radius, 2, 5));
  }

  // Loop
  const timer = new THREE.Timer();
  const sph = new THREE.Spherical();
  const lastView = new THREE.Matrix4();
  let shadowDirty = true, castersDirty = false, slow = 0, still = 0, motionScale = 1, rendered = false, sinceShadow = 0;
  renderer.setAnimationLoop((now) => {
    timer.update(now);
    const raw = timer.getDelta(), dt = Math.min(raw, 0.5);
    // A long frame, such as the first after idling, must not skip the animation.
    const tick = reducedMotion ? 1e3 : rendered ? Math.min(raw, 1 / 20) : 1 / 60;
    const t = timer.getElapsed();
    let busy = false, settling = false;
    if (advance(blend, tick, 0.9)) { setLens(ease(blend.v)); busy = true; }
    for (const side in inset) {
      const d = inset[side] - view[side];
      if (d === 0) continue;
      view[side] = Math.abs(d) < 0.5 ? inset[side] : view[side] + d * (1 - Math.exp(-tick * 8));
      project(); busy = true;
    }
    if (tween) {
      tween.t = Math.min(1, tween.t + Math.min(dt, 0.1) / tween.seconds);
      const k = ease(tween.t), { from, to } = tween;
      // Zoom evenly in log space.
      const r = from.radius * (to.radius / from.radius) ** k * (1 + tween.lift * Math.sin(Math.PI * k));
      sph.set((r * SHOT_TAN) / lensTan, THREE.MathUtils.lerp(from.phi, to.phi, k), THREE.MathUtils.lerp(from.theta, to.theta, k));
      controls.target.lerpVectors(tween.fromTarget, tween.toTarget, k);
      camera.position.setFromSpherical(sph).add(controls.target);
      if (tween.t === 1) tween = null;
    }
    controls.update();
    camera.updateMatrixWorld();
    busy ||= !lastView.equals(camera.matrixWorld);
    lastView.copy(camera.matrixWorld);

    const k = reducedMotion ? 1 : 1 - Math.exp(-tick * 7);
    let repainted = false;
    for (const c of components.values()) {
      let dirty = !c.painted;
      if (advance(c.shown, tick, c.panel ? 0.9 : 0.6)) { dirty = settling = shadowDirty = castersDirty = true; }
      for (const key of ['ghost', 'glass', 'glow']) {
        const d = c.to[key] - c.cur[key];
        if (d === 0) continue;
        c.cur[key] = Math.abs(d) < 0.005 ? c.to[key] : c.cur[key] + d * k;
        dirty = settling = true;
        if (key !== 'glow') shadowDirty = true;
      }
      if (dirty) { paint(c); busy = repainted = true; }
      c.painted = true;
    }
    // Parts under the counter wait until the counter has mostly dissolved.
    const revealTo = state.below && blend.v > 0.6 ? 1 : 0;
    if (reveal !== revealTo) {
      reveal = Math.abs(revealTo - reveal) < 0.005 ? revealTo : reveal + (revealTo - reveal) * (revealTo ? k : Math.min(1, k * 2));
      settling = shadowDirty = busy = true;
    }
    if (repainted) syncOverlay();
    const flowing = !!flows && !reducedMotion;
    if (flowing) flowTime += Math.min(raw, 0.1);
    // Keep drawing until the focus has settled.
    if (busy || needsRender) refocus = aperture > 0 && !reducedMotion ? 1 : 0;
    else if (refocus > 0) { refocus -= tick; busy = true; }

    // Trade resolution for frame rate while things move; sharpen again at rest.
    if (busy) {
      still = 0;
      if (rendered) slow = raw > 1 / 40 ? slow + 1 : Math.max(0, slow - 0.5);
      if (slow > 30 && motionScale > 0.6) { motionScale = Math.max(0.6, motionScale * 0.8); slow = 0; }
    } else still += raw;
    const want = busy || still < 0.3 ? motionScale : 1;
    if (want !== scale) { scale = want; resize(); }
    rendered = busy || needsRender;
    if (!rendered) {
      if (flowing) flows.update(flowTime);
      if (post.settling) post.render(true);
      else if (flowing) post.refresh();
      return;
    }
    needsRender = false;

    // Shadows of a dense model are costly, so follow moving parts at a lower rate and settle when they stop.
    sinceShadow += raw;
    if (shadowDirty && (!settling || sinceShadow > 0.1)) { renderer.shadowMap.needsUpdate = true; shadowDirty = false; sinceShadow = 0; }
    if (castersDirty && !settling && !state.inspect) {
      for (const n of pickable) n.layers.enable(0);
      shadow.update(); castersDirty = false;
      for (const c of components.values()) paint(c);
    }
    clip.constant = radius * 0.002 - reveal * full.min.y * 1.05;
    post.overlay.shared.uDist.value = camera.position.distanceTo(controls.target);
    post.overlay.shared.uClipY.value = hasBelow ? -clip.constant : -1e9;
    floor.visible = reveal > 0.01;
    floor.material.uniforms.uAlpha.value = reveal;
    // Ghosted parts cast no shadow.
    floor.material.uniforms.uShade.value = state.highlight.size ? 0 : 1;
    if (aperture > 0) {
      aimFocus();
      post.focus.uEase.value = snapFocus || reducedMotion || blend.v !== blend.to ? 1 : 1 - Math.exp(-tick * 7);
      snapFocus = false;
    } else snapFocus = true;
    setting.update(camera.position);
    flows?.update(flowTime);
    post.render();
  });

  // Directions tried when a step names no camera, in order of preference.
  const ANGLES = [[0.5, 0.4, 1], [-0.5, 0.4, 1], [0.9, 0.35, 0.6], [-0.9, 0.35, 0.6], [0.15, 0.3, 1], [0.6, 0.8, 0.7], [-0.6, 0.8, 0.7]].map((d) => v3(d).normalize());
  function shotFor(step) {
    if (step.camera) {
      const target = v3(step.camera.target);
      // Authored shots assume a square view; back off when the free area or the lens is narrower.
      const position = v3(step.camera.position).sub(target).multiplyScalar(SHOT_TAN / freeHalfTan()).add(target);
      return { position, target };
    }
    const path = [];
    for (const f of step.flows) {
      const r = f.kind === 'fill' || f.kind === 'spread' ? f.diameter / 2 : 0;
      for (const p of f.points) path.push(...(r ? corners(new THREE.Box3().setFromCenterAndSize(v3(p), new THREE.Vector3(r, r, r).multiplyScalar(2))) : [v3(p)]));
    }
    // Long runs are framed by their flow, so the parts they lead off to may leave the frame.
    const reach = new THREE.Box3().setFromPoints(path);
    const parts = [...state.highlight].map((id) => components.get(id));
    const span = reach.isEmpty() ? 0 : reach.getSize(new THREE.Vector3()).length();
    const points = [...path];
    for (const c of parts) {
      const big = span > 0 && c.box.getSize(new THREE.Vector3()).length() > span * 1.3;
      if (!big) points.push(...samples(c));
    }
    if (!points.length) return frame(bounds, 1.15);
    const mid = new THREE.Box3().setFromPoints(points).getCenter(new THREE.Vector3());
    const shoot = (dir) => {
      // Recenter on what the camera sees, then fit again.
      const right = new THREE.Vector3().crossVectors(camera.up, dir).normalize(), up = new THREE.Vector3().crossVectors(dir, right);
      const seen = new THREE.Box2();
      for (const p of points) seen.expandByPoint(new THREE.Vector2(p.dot(right), p.dot(up)));
      const c = seen.getCenter(new THREE.Vector2());
      const target = new THREE.Vector3().addScaledVector(right, c.x).addScaledVector(up, c.y).addScaledVector(dir, mid.dot(dir));
      return fit(points, target, 1.15, dir, radius * 0.16);
    };
    // Prefer the side the subject sits on and a view that spreads the flow across the frame.
    const side = mid.clone().sub(center).setY(0);
    const lean = Math.min(1, side.length() / (radius * 0.5));
    side.normalize();
    let best, score = -Infinity;
    ANGLES.forEach((dir, i) => {
      let spread = 0, total = 0;
      for (const f of step.flows) for (let j = 1; j < f.points.length; j++) {
        const d = v3(f.points[j]).sub(v3(f.points[j - 1])), l = d.length();
        total += l; spread += l * Math.sqrt(Math.max(0, 1 - (d.dot(dir) / (l || 1)) ** 2));
      }
      const s = -i * 0.06 + 0.6 * lean * side.dot(dir) + (total ? 1.5 * (spread / total) : 0);
      if (s > score) { score = s; best = dir; }
    });
    return shoot(best);
  }

  function setBelow(below) {
    state.below = hasBelow && below;
    controls.cursor.copy(state.below ? full.getCenter(new THREE.Vector3()) : center);
    controls.maxTargetRadius = state.below ? full.getSize(new THREE.Vector3()).length() * 0.6 : radius * 1.2;
    controls.maxPolarAngle = Math.PI * (state.below ? 0.9 : 0.52);
  }

  // Work out in idle moments which parts the assembled model hides, and skip drawing them in the café.
  const search = findHidden(renderer, pickable, bounds);
  const idle = globalThis.requestIdleCallback ?? ((fn) => setTimeout(fn, 50));
  const seek = () => {
    if (rendered || tween) return setTimeout(() => idle(seek), 500);
    const { done, value } = search.next();
    if (!done) return idle(seek);
    // Only wholly hidden parts go; the rest of a partly seen one may peek through gaps the search missed.
    for (const c of components.values()) if (c.meshes.every(({ node }) => value.has(node))) {
      for (const { node } of c.meshes) node.userData.culled = true;
      paint(c);
    }
  };
  setTimeout(() => idle(seek), 1500);

  return {
    components: [...components.values()].map((c) => c.data),
    select,
    setInset(next) {
      inset = next;
      if (!started || reducedMotion) { Object.assign(view, inset); project(); }
      needsRender = true;
    },
    // `below` means the outer shell is off: it reveals parts under the floor and swaps the café for a plain backdrop.
    // A step reveals those parts when its subject reaches down there.
    setView({ isVisible, step = null, below = false, xray = [] }) {
      const list = step?.flows ?? [];
      const lit = [...new Set([...(step?.components ?? []), ...list.flatMap((f) => f.in)])].filter((id) => components.has(id)).map((id) => components.get(id));
      const entered = step !== state.step;
      if (entered) {
        state.step = step;
        state.highlight = new Set(lit.map((c) => c.data.id));
        state.shells = new Set(lit.filter((o) => lit.some((i) => i !== o && encloses(o, i))).map((c) => c.data.id));
        // Vessels turn translucent; tubes and valves stay solid with a window cut along the flow.
        state.carriers = new Set(); state.cuts = new Map(); state.ground = new Set();
        const vessels = new Set(list.filter((f) => f.kind === 'fill' || f.kind === 'heat').flatMap((f) => f.in));
        const gathered = new Set();
        list.forEach((f, i) => {
          if (f.kind === 'heat') { state.shells.delete(f.in[0]); f.in.slice(1).forEach((id) => state.shells.add(id)); }
          else if (f.kind === 'fill') f.in.forEach((id) => state.shells.add(id));
          else {
            // What gathers fluid from under a soaked disc stays see-through.
            const gathers = f.kind === 'pipe' && (list[f.after]?.kind === 'spread' || gathered.has(f.after));
            if (gathers) gathered.add(i);
            const current = f.in.some((id) => vessels.has(id));
            for (const id of f.in) { state.carriers.add(id); if (f.kind === 'pipe' && !gathers && !current) state.shells.delete(id); }
          }
          // Fluid running free inside a highlighted container, like a drain box, shows through its walls.
          if (!f.in.length && f.kind === 'pipe') for (const c of lit) {
            const p = v3(f.points[Math.floor(f.points.length / 2)]);
            if (c.box.containsPoint(p) && surrounds(c, p.setY(p.y + f.diameter), 4)) state.shells.add(c.data.id);
          }
        });
        const spots = [];
        let jets;
        for (const f of list) {
          if (f.kind !== 'stream' && f.kind !== 'jet') continue;
          const a = v3(f.points[0]), b = v3(f.points.at(-1)), len = a.distanceTo(b);
          // Spouts below a see-through part stay solid, so streams visibly leave from their outlets.
          const feed = list[f.after];
          if (f.kind === 'stream' && gathered.has(f.after)) for (const id of feed.in) {
            if (state.shells.has(id)) state.cuts.set(id, { y: feed.points[0][1] + (feed.points[0][1] - a.y) * 0.7, at: a });
          }
          const jet = f.kind === 'jet', at = jet ? a : b;
          // Neighboring jets share one probe.
          const under = jet ? (b.y < a.y && (jets ??= surfaceUnder(a, a.y - Math.max(len * 2, 0.08), a.y - 0.003, isVisible, 0.05)))
            : len > 0.02 && surfaceUnder(b, b.y - 0.01, b.y + 0.005, isVisible);
          if (jet) f.floor = under ? { y: under.y, drift: under.drift } : undefined;
          if (under && !state.highlight.has(under.c.data.id)) { state.ground.add(under.c.data.id); spots.push(at.setY(under.y)); }
        }
        if (spots.length) {
          const mid = new THREE.Box3().setFromPoints(spots).getCenter(new THREE.Vector3());
          post.overlay.shared.uSpot.value.set(mid.x, mid.y, mid.z, radius * 0.24 + Math.max(...spots.map((p) => p.distanceTo(mid))));
        }
        state.stepBelow = !!step && ((step.camera && Math.min(step.camera.position[1], step.camera.target[1]) < belowY) ||
          lit.some((c) => c.box.min.y < belowY) || step.flows.some((f) => f.points.some((p) => p[1] < belowY)));
      }
      if (!step) state.shells = new Set(xray);
      state.isVisible = isVisible;
      setBelow(step ? state.stepBelow : below && [...components.values()].some((c) => c.box.min.y < belowY && isVisible(c.data)));
      const inspect = below || state.below;
      if (inspect !== state.inspect) {
        state.inspect = inspect;
        halfTan = tanOf(inspect ? FOV.inspect : FOV.exterior);
        aim(blend, inspect ? 1 : 0);
        if (reducedMotion || !started) { blend.v = blend.to; setLens(blend.v); }
      }
      if (entered) {
        setFlows(list);
        if (step) {
          const shot = shotFor(step), dist = (shot.position.distanceTo(shot.target) * freeHalfTan()) / SHOT_TAN;
          // Small parts get a stronger outline so they stay findable; where fluid flows, it leads.
          const calm = list.length ? 0.55 : 1;
          for (const c of lit) c.lit = calm * THREE.MathUtils.lerp(0.9, 0.45, THREE.MathUtils.smoothstep(c.box.getSize(new THREE.Vector3()).length() / dist, 0.06, 0.25));
        }
      }
      // A part that leaves takes its selection with it.
      if (selected && !state.highlight.has(selected) && !isVisible(components.get(selected).data)) { selected = null; onSelect(null); }
      apply();
      // The occupancy grids describe the complete model, and the model without its outer shell.
      const all = [...components.values()].filter((c) => c.box.max.y >= 0);
      const whole = !state.inspect && all.every((c) => c.to.opacity);
      const open = state.inspect && !state.highlight.size && !state.shells.size && all.every((c) => c.outer || c.to.opacity);
      env.uniforms.uOcclusion.value = whole || open ? 1 : 0;
      if (whole || open) env.uniforms.tOcc.value = whole ? occ.texture : occ.inner;
      culling = whole;
    },
    hasBelow,
    home(instant) { flyTo(frame(bounds, 1.15), instant); },
    frameShown() {
      const box = new THREE.Box3();
      for (const c of components.values()) if (c.to.opacity) box.union(c.box);
      flyTo(frame(box.isEmpty() ? bounds : box, 1.15, new THREE.Vector3(0.5, 0.55, 1).normalize()));
    },
    showAll() { flyTo(frame(full, 1.3)); },
    focus(step) { flyTo(shotFor(step)); },
  };
}
