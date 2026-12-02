// Three.js renderer: instanced nucleons & electrons, GPU point sprites for probability clouds,
// glows and radiation, line trails, electrostatic field lines, post-processing bloom,
// camera controls and atom picking / dragging.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Effects } from './effects.js';
import { MolRenderer } from './molRenderer.js';
import { ChemFx } from './chemFx.js';
import { ChemEnv } from './chemEnv.js';
import { BOX } from '../physics/simulation.js';
import { NUCLEON_R, shellOccupancy, shellRadius, RADIATION_STYLE, isRadiation } from '../physics/bodies.js';
import { orbitalsOf, sampleOrbital, ORBITAL_COLORS, L_LETTERS, filterMatches } from './orbitals.js';
import { nuclideLabel, ELEMENT_BY_Z, superscript } from '../data/elements.js';

export const GRAPHICS_PRESETS = {
  low: { label: 'Low', pixelRatio: 1, bloom: 0, sphereSeg: 8, maxNucleons: 6000, maxElectrons: 1500, electronsPerAtom: 8, cloudPoints: 36, maxCloud: 6000, maxTrailSeg: 3000, maxAtoms: 150, maxFree: 250, ribbons: false, env: false, msaa: 0, shadowMap: 0, qPoints: 90, qSelected: 700, maxTracks: 12000,
    molAtoms: 700, molMolecules: 300, molSeg: 10, molTrailSeg: 4000 },
  medium: { label: 'Medium', pixelRatio: 1.25, bloom: 0.7, sphereSeg: 12, maxNucleons: 12000, maxElectrons: 3000, electronsPerAtom: 18, cloudPoints: 90, maxCloud: 14000, maxTrailSeg: 8000, maxAtoms: 220, maxFree: 400, ribbons: true, env: true, msaa: 2, shadowMap: 1024, qPoints: 260, qSelected: 1800, maxTracks: 30000,
    molAtoms: 1200, molMolecules: 450, molSeg: 14, molTrailSeg: 8000 },
  high: { label: 'High', pixelRatio: 1.5, bloom: 0.9, sphereSeg: 16, maxNucleons: 22000, maxElectrons: 6000, electronsPerAtom: 36, cloudPoints: 160, maxCloud: 28000, maxTrailSeg: 16000, maxAtoms: 300, maxFree: 600, ribbons: true, env: true, msaa: 4, shadowMap: 2048, qPoints: 500, qSelected: 3500, maxTracks: 60000,
    molAtoms: 2000, molMolecules: 600, molSeg: 18, molTrailSeg: 14000 },
  ultra: { label: 'Ultra', pixelRatio: 2, bloom: 1.1, sphereSeg: 24, maxNucleons: 36000, maxElectrons: 12000, electronsPerAtom: 118, cloudPoints: 280, maxCloud: 50000, maxTrailSeg: 30000, maxAtoms: 400, maxFree: 900, ribbons: true, env: true, msaa: 8, shadowMap: 4096, qPoints: 800, qSelected: 6000, maxTracks: 100000,
    molAtoms: 3000, molMolecules: 800, molSeg: 24, molTrailSeg: 20000 },
};

/**
 * Sanitize pass (runs before bloom): replaces NaN / ±Infinity with 0 and clamps HDR values, so a
 * single invalid pixel can never be smeared over the screen by the bloom blur chain (the cause of the
 * 3.0.0 "black rectangle" bug). Comparisons are false for NaN, so `!(x < M && x > -M)` catches both
 * NaN and ±Inf on WebGL 1 and 2; isnan / isinf are used too where GLSL ES 3 provides them.
 */
export const SanitizeShader = {
  name: 'SanitizeShader',
  uniforms: { tDiffuse: { value: null }, uMax: { value: 512 } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uMax;
    varying vec2 vUv;
    float fix1(float x) {
      #if __VERSION__ >= 300
      if (isnan(x)) return 0.0;
      #endif
      if (x > uMax) return uMax;      // +Inf and huge values: clamp
      if (x < -uMax) return 0.0;      // -Inf
      if (!(x <= uMax)) return 0.0;   // NaN (every comparison with NaN is false)
      return x;
    }
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      c = vec4(fix1(c.r), fix1(c.g), fix1(c.b), fix1(c.a));
      gl_FragColor = vec4(clamp(c.rgb, 0.0, uMax), clamp(c.a, 0.0, 1.0));
    }`,
};

// Sequential colour ramp for speed / kinetic-energy colouring (dark indigo → violet → orange → pale yellow).
const HEAT_STOPS = [[0.13, 0.2, 0.62], [0.55, 0.24, 0.78], [1.0, 0.45, 0.18], [1.0, 0.93, 0.62]];
export const HEAT_CSS = 'linear-gradient(90deg, rgb(33,51,158), rgb(140,61,199), rgb(255,115,46), rgb(255,237,158))';
function heat(t, out) {
  t = Math.max(0, Math.min(1, t)) * (HEAT_STOPS.length - 1);
  const i = Math.min(HEAT_STOPS.length - 2, Math.floor(t)), f = t - i;
  const a = HEAT_STOPS[i], b = HEAT_STOPS[i + 1];
  out[0] = a[0] + (b[0] - a[0]) * f; out[1] = a[1] + (b[1] - a[1]) * f; out[2] = a[2] + (b[2] - a[2]) * f;
  return out;
}
const VEL_COLOR = [0.25, 1.0, 0.62];
const FORCE_COLOR = [1.0, 0.62, 0.22];
const VEC_CAP = 6000; // line segments for vectors

const PROTON_COLOR = [1.0, 0.2, 0.18];
const NEUTRON_COLOR = [0.22, 0.45, 1.0];
const ELECTRON_HEX = 0x6ff4ff;
const EXTRA_POINTS = 8000;
const FIELD_CAP = 3000;

// ---------------------------------------------------------------- helpers
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const packCache = new Map();
/** Nucleon positions packed in concentric Fibonacci shells (cached per mass number). */
function packing(A) {
  if (packCache.has(A)) return packCache.get(A);
  const out = new Float32Array(A * 3);
  if (A > 1) {
    const d = NUCLEON_R * 1.62;
    let placed = 0;
    let shell = 0;
    const golden = Math.PI * (3 - Math.sqrt(5));
    if (A > 4 && A % 2 === 1) placed = 1; // one nucleon in the centre
    while (placed < A) {
      const r = A <= 4 ? d * 0.55 : d * (shell + 1) * 0.92;
      const cap = Math.max(4, Math.floor((4 * Math.PI * r * r) / (d * d * 0.95)));
      const count = Math.min(cap, A - placed);
      const twist = shell * 1.7;
      for (let i = 0; i < count; i++) {
        const y = 1 - (2 * (i + 0.5)) / count;
        const rad = Math.sqrt(1 - y * y);
        const th = golden * i + twist;
        const k = (placed + i) * 3;
        out[k] = Math.cos(th) * rad * r; out[k + 1] = y * r; out[k + 2] = Math.sin(th) * rad * r;
      }
      placed += count;
      shell++;
    }
  }
  packCache.set(A, out);
  return out;
}

const POINTS_VERT = /* glsl */ `
attribute float aSize;
attribute vec4 aColor;
uniform float uScale;
varying vec4 vColor;
void main() {
  vColor = aColor;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = clamp(aSize * uScale / -mv.z, 1.0, 300.0);
  gl_Position = projectionMatrix * mv;
}`;

const POINTS_FRAG = /* glsl */ `
varying vec4 vColor;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c) * 2.0;
  if (d > 1.0) discard;
  float a = pow(1.0 - d, 2.0);
  gl_FragColor = vec4(vColor.rgb, vColor.a * a);
  #include <colorspace_fragment>
}`;

// Cloud-chamber droplets: they condense (grow) quickly, then slowly diffuse and fade.
const TRACK_VERT = /* glsl */ `
attribute float aBirth;
attribute float aSize;
attribute vec3 aCol;
uniform float uTime;
uniform float uLife;
uniform float uScale;
varying vec4 vColor;
void main() {
  float age = uTime - aBirth;
  float k = clamp(age / uLife, 0.0, 1.0);
  float grow = smoothstep(0.0, 0.25, age);
  float a = age < 0.0 || age > uLife ? 0.0 : grow * (1.0 - k) * (1.0 - k);
  vColor = vec4(aCol, a * 0.55);
  vec4 mv = modelViewMatrix * vec4(position + vec3(0.0, k * 0.6, 0.0), 1.0); // slight upward drift
  gl_PointSize = a <= 0.0 ? 0.0 : clamp(aSize * (0.5 + 0.5 * grow + k * 1.6) * uScale / -mv.z, 1.0, 64.0);
  gl_Position = projectionMatrix * mv;
}`;
const TRACK_FRAG = /* glsl */ `
varying vec4 vColor;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c) * 2.0;
  if (d > 1.0 || vColor.a <= 0.0) discard;
  gl_FragColor = vec4(vColor.rgb, vColor.a * (1.0 - d * d));
  #include <colorspace_fragment>
}`;

function glowMaterial(glowUniform, opts) {
  const mat = new THREE.MeshStandardMaterial(opts);
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uGlow = glowUniform;
    shader.fragmentShader = 'uniform float uGlow;\n' + shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * uGlow;',
    );
  };
  return mat;
}

// ---------------------------------------------------------------- renderer
export class SceneRenderer {
  constructor(container, controller) {
    this.container = container;
    this.ctrl = controller;
    this.sim = controller.sim;
    this.labelEl = null;
    this.visualTime = 0;

    // Ask the browser for the discrete / high-performance GPU where one exists.
    // alpha: true lets screenshots be captured with a transparent background.
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance', stencil: false });
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.info.autoReset = false; // reset once per frame so bloom passes are counted too
    renderer.shadowMap.enabled = false;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.className = 'scene-canvas';
    container.appendChild(renderer.domElement);
    this.renderer = renderer;
    this.gpu = this.detectGPU();
    this.resScale = 1;
    this.adapt = { acc: 0, n: 0, t: 0 };
    this.colorScale = 10;
    this.colorValues = new Float32Array(1024);
    this.cinematic = false;
    this.reducedMotion = false;
    this.frameInfo = { calls: 0, triangles: 0, points: 0, lines: 0 };
    this.labelLayer = null;
    this.labelPool = [];
    this.camAnim = null; // microscope / auto-framing camera transition
    this.focusFade = { id: null, k: 0 }; // electron-cloud fade when the camera dives into an atom

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x02050b);
    scene.fog = new THREE.FogExp2(0x02050b, 0.0085);
    this.scene = scene;

    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 600);
    camera.position.set(34, 26, 58);
    this.camera = camera;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 3;
    controls.maxDistance = 180;
    controls.screenSpacePanning = true;
    controls.target.set(0, 0, 0);
    this.controls = controls;

    this.ambient = new THREE.AmbientLight(0x6b86b0, 0.45);
    scene.add(this.ambient);
    this.hemi = new THREE.HemisphereLight(0x9cc8ff, 0x101020, 0.5);
    scene.add(this.hemi);
    const key = new THREE.DirectionalLight(0xffffff, 1.7);
    key.position.set(30, 50, 40);
    // soft shadows: nucleons shadow each other and the chamber floor
    key.shadow.camera.left = -BOX * 1.3; key.shadow.camera.right = BOX * 1.3;
    key.shadow.camera.top = BOX * 1.3; key.shadow.camera.bottom = -BOX * 1.3;
    key.shadow.camera.near = 10; key.shadow.camera.far = 160;
    key.shadow.bias = -0.0004; key.shadow.normalBias = 0.03; key.shadow.radius = 3;
    scene.add(key);
    scene.add(key.target);
    this.keyLight = key;
    this.shadowFloor = new THREE.Mesh(new THREE.PlaneGeometry(BOX * 2, BOX * 2), new THREE.ShadowMaterial({ opacity: 0.42, color: 0x000814 }));
    this.shadowFloor.rotation.x = -Math.PI / 2;
    this.shadowFloor.position.y = -BOX + 0.02;
    this.shadowFloor.receiveShadow = true;
    this.shadowFloor.visible = false;
    scene.add(this.shadowFloor);
    const rim = new THREE.DirectionalLight(0x58b4ff, 1.0);
    rim.position.set(-40, -10, -30);
    scene.add(rim);
    // Image-based lighting: a dim studio environment gives nucleons soft specular highlights.
    const pmrem = new THREE.PMREMGenerator(renderer);
    this.envMap = pmrem.fromScene(new RoomEnvironment(renderer), 0.04).texture;
    pmrem.dispose();

    this.buildEnvironment();
    this.effects = new Effects(scene);
    this.mol = new MolRenderer(this); // molecular modes (shares scene, camera and post-processing)
    this.chemFx = new ChemFx(this); // demonstration particle effects (4.1)
    this.chemEnv = new ChemEnv(this); // demonstration environments (4.1)
    this.directorGoal = null; // smoothed goal of the demonstrations' automatic camera
    // dragging the view while a demonstration steers the camera hands control back to the user
    controls.addEventListener('start', () => {
      const lab = this.ctrl.molOnly && this.ctrl.molOnly() ? this.ctrl.mol : null;
      if (lab && lab.demo && lab.demoOpts.autoCamera) {
        lab.setDemoOpt('autoCamera', false);
        this.ctrl.showToast('Automatic camera off — you are steering. Turn it back on in the demonstration controls.');
      }
    });

    // Selection marker
    const selGeo = new THREE.WireframeGeometry(new THREE.IcosahedronGeometry(1, 2));
    this.selMarker = new THREE.LineSegments(selGeo, new THREE.LineBasicMaterial({ color: 0x5ef0ff, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    this.selMarker.visible = false;
    scene.add(this.selMarker);

    this.glowUniform = { value: 0.35 };
    this.dynamic = null;
    this.raycaster = new THREE.Raycaster();
    this.tmpV = new THREE.Vector3();
    this.drag = null;
    this.focusAnim = null;

    // GPU driver resets / lost WebGL contexts: pause rendering and rebuild GPU resources on restore
    this.contextLost = false;
    renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.contextLost = true;
      this.ctrl.showToast('The graphics context was lost (GPU reset). Waiting for it to come back…', 'warn');
    });
    renderer.domElement.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
      this.setGraphics(this.presetName);
      this.ctrl.showToast('Graphics restored.');
    });

    this.bindPointer();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.setGraphics('high');
    this.resize();
  }

  detectGPU() {
    const gl = this.renderer.getContext();
    let name = '', vendor = '';
    try {
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      name = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
      vendor = ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR);
    } catch { /* blocked by privacy settings */ }
    const caps = this.renderer.capabilities;
    return {
      renderer: String(name || 'unknown'),
      vendor: String(vendor || ''),
      webgl2: caps.isWebGL2,
      instancing: caps.isWebGL2 || !!gl.getExtension('ANGLE_instanced_arrays'),
      maxTexture: caps.maxTextureSize,
      software: /swiftshader|llvmpipe|softpipe|software|basic render|microsoft basic/i.test(String(name)),
    };
  }

  buildEnvironment() {
    const scene = new THREE.Group(); // chamber decoration (hidden for transparent screenshots)
    this.scene.add(scene);
    this.chamber = scene;
    const grid = new THREE.GridHelper(BOX * 2, 24, 0x2a6fa8, 0x123049);
    grid.position.y = -BOX;
    grid.material.transparent = true; grid.material.opacity = 0.55;
    scene.add(grid);
    const far = new THREE.GridHelper(480, 96, 0x0f2a44, 0x0a1a2c);
    far.position.y = -BOX - 0.05;
    far.material.transparent = true; far.material.opacity = 0.5;
    scene.add(far);
    const box = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(BOX * 2, BOX * 2, BOX * 2)),
      new THREE.LineBasicMaterial({ color: 0x2a7bc0, transparent: true, opacity: 0.35 }),
    );
    scene.add(box);
    // corner brackets for a "lab chamber" look
    const pts = [];
    const c = BOX, l = 3;
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
      const x = sx * c, y = sy * c, z = sz * c;
      pts.push(x, y, z, x - sx * l, y, z, x, y, z, x, y - sy * l, z, x, y, z, x, y, z - sz * l);
    }
    const bg = new THREE.BufferGeometry();
    bg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    scene.add(new THREE.LineSegments(bg, new THREE.LineBasicMaterial({ color: 0x6fd8ff, toneMapped: false })));
    // faint dust far away
    const dust = new Float32Array(1500 * 3);
    for (let i = 0; i < 1500; i++) {
      const r = 140 + Math.random() * 200, t = Math.random() * Math.PI * 2, p = Math.acos(Math.random() * 2 - 1);
      dust[i * 3] = r * Math.sin(p) * Math.cos(t); dust[i * 3 + 1] = r * Math.cos(p); dust[i * 3 + 2] = r * Math.sin(p) * Math.sin(t);
    }
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.BufferAttribute(dust, 3));
    scene.add(new THREE.Points(dg, new THREE.PointsMaterial({ color: 0x3a6a9a, size: 0.9, sizeAttenuation: true, fog: false })));
  }

  // ---------------------------------------------------------------- graphics presets
  setGraphics(name) {
    const p = GRAPHICS_PRESETS[name] || GRAPHICS_PRESETS.high;
    this.preset = p;
    this.presetName = name;
    this.resScale = 1;
    this.renderer.setPixelRatio(this.basePixelRatio());
    this.disposeDynamic();
    const scene = this.scene;
    const d = {};
    // environment lighting replaces part of the flat ambient light
    scene.environment = p.env ? this.envMap : null;
    this.ambient.intensity = p.env ? 0.38 : 0.45;
    this.hemi.intensity = p.env ? 0.42 : 0.5;

    const seg = p.sphereSeg;
    const nucGeo = new THREE.SphereGeometry(NUCLEON_R, seg, Math.max(6, Math.round(seg * 0.75)));
    const nucMat = glowMaterial(this.glowUniform, { roughness: 0.3, metalness: 0.15, envMapIntensity: 0.1 });
    d.nucleons = new THREE.InstancedMesh(nucGeo, nucMat, p.maxNucleons);
    d.nucleons.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    d.nucleons.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(p.maxNucleons * 3), 3);
    d.nucleons.instanceColor.setUsage(THREE.DynamicDrawUsage);
    d.nucleons.frustumCulled = false;
    d.nucleons.count = 0;
    d.nucleons.castShadow = true;
    d.nucleons.receiveShadow = true;
    scene.add(d.nucleons);

    const lodGeo = new THREE.SphereGeometry(1, Math.max(12, seg + 8), Math.max(10, seg + 4));
    d.lod = new THREE.InstancedMesh(lodGeo, glowMaterial(this.glowUniform, { roughness: 0.45, metalness: 0.12, envMapIntensity: 0.1 }), 500);
    d.lod.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    d.lod.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(500 * 3), 3);
    d.lod.frustumCulled = false;
    d.lod.count = 0;
    d.lod.castShadow = true;
    d.lod.receiveShadow = true;
    scene.add(d.lod);

    const eGeo = new THREE.SphereGeometry(0.075, 8, 6);
    d.electrons = new THREE.InstancedMesh(eGeo, new THREE.MeshBasicMaterial({ color: ELECTRON_HEX, toneMapped: false }), p.maxElectrons);
    d.electrons.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    d.electrons.frustumCulled = false;
    d.electrons.count = 0;
    scene.add(d.electrons);

    const pCap = p.maxCloud + EXTRA_POINTS;
    const pg = new THREE.BufferGeometry();
    d.pPos = new Float32Array(pCap * 3); d.pCol = new Float32Array(pCap * 4); d.pSize = new Float32Array(pCap);
    pg.setAttribute('position', new THREE.BufferAttribute(d.pPos, 3).setUsage(THREE.DynamicDrawUsage));
    pg.setAttribute('aColor', new THREE.BufferAttribute(d.pCol, 4).setUsage(THREE.DynamicDrawUsage));
    pg.setAttribute('aSize', new THREE.BufferAttribute(d.pSize, 1).setUsage(THREE.DynamicDrawUsage));
    d.pointsUniforms = { uScale: { value: 500 } };
    d.points = new THREE.Points(pg, new THREE.ShaderMaterial({
      uniforms: d.pointsUniforms, vertexShader: POINTS_VERT, fragmentShader: POINTS_FRAG,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    d.points.frustumCulled = false;
    d.pCap = pCap;
    scene.add(d.points);

    const tg = new THREE.BufferGeometry();
    d.tPos = new Float32Array(p.maxTrailSeg * 6); d.tCol = new Float32Array(p.maxTrailSeg * 6);
    tg.setAttribute('position', new THREE.BufferAttribute(d.tPos, 3).setUsage(THREE.DynamicDrawUsage));
    tg.setAttribute('color', new THREE.BufferAttribute(d.tCol, 3).setUsage(THREE.DynamicDrawUsage));
    d.trails = new THREE.LineSegments(tg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    d.trails.frustumCulled = false;
    scene.add(d.trails);

    // Glow ribbons: camera-facing, tapered quads (WebGL lines are always 1 px wide).
    if (p.ribbons) {
      const rg = new THREE.BufferGeometry();
      d.rPos = new Float32Array(p.maxTrailSeg * 18); d.rCol = new Float32Array(p.maxTrailSeg * 18);
      rg.setAttribute('position', new THREE.BufferAttribute(d.rPos, 3).setUsage(THREE.DynamicDrawUsage));
      rg.setAttribute('color', new THREE.BufferAttribute(d.rCol, 3).setUsage(THREE.DynamicDrawUsage));
      d.ribbons = new THREE.Mesh(rg, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
      d.ribbons.frustumCulled = false;
      scene.add(d.ribbons);
    }

    // Velocity / force vectors (drawn on top so they stay readable inside electron clouds)
    const vg = new THREE.BufferGeometry();
    d.vPos = new Float32Array(VEC_CAP * 6); d.vCol = new Float32Array(VEC_CAP * 6);
    vg.setAttribute('position', new THREE.BufferAttribute(d.vPos, 3).setUsage(THREE.DynamicDrawUsage));
    vg.setAttribute('color', new THREE.BufferAttribute(d.vCol, 3).setUsage(THREE.DynamicDrawUsage));
    d.vectors = new THREE.LineSegments(vg, new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false, depthWrite: false, transparent: true, toneMapped: false }));
    d.vectors.frustumCulled = false;
    d.vectors.renderOrder = 10;
    scene.add(d.vectors);

    const fg = new THREE.BufferGeometry();
    d.fPos = new Float32Array(FIELD_CAP * 6); d.fCol = new Float32Array(FIELD_CAP * 6);
    fg.setAttribute('position', new THREE.BufferAttribute(d.fPos, 3).setUsage(THREE.DynamicDrawUsage));
    fg.setAttribute('color', new THREE.BufferAttribute(d.fCol, 3).setUsage(THREE.DynamicDrawUsage));
    d.field = new THREE.LineSegments(fg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    d.field.frustumCulled = false;
    scene.add(d.field);

    // Cloud-chamber tracks: a ring buffer of condensation droplets. Each droplet stores its birth
    // time; growth and fading are computed on the GPU, so old tracks cost nothing on the CPU.
    const kg = new THREE.BufferGeometry();
    d.kCap = p.maxTracks;
    d.kPos = new Float32Array(d.kCap * 3); d.kBirth = new Float32Array(d.kCap).fill(-1e6); d.kSize = new Float32Array(d.kCap); d.kCol = new Float32Array(d.kCap * 3);
    kg.setAttribute('position', new THREE.BufferAttribute(d.kPos, 3).setUsage(THREE.DynamicDrawUsage));
    kg.setAttribute('aBirth', new THREE.BufferAttribute(d.kBirth, 1).setUsage(THREE.DynamicDrawUsage));
    kg.setAttribute('aSize', new THREE.BufferAttribute(d.kSize, 1).setUsage(THREE.DynamicDrawUsage));
    kg.setAttribute('aCol', new THREE.BufferAttribute(d.kCol, 3).setUsage(THREE.DynamicDrawUsage));
    d.trackUniforms = { uTime: { value: 0 }, uLife: { value: 8 }, uScale: { value: 500 } };
    d.tracks = new THREE.Points(kg, new THREE.ShaderMaterial({
      uniforms: d.trackUniforms, vertexShader: TRACK_VERT, fragmentShader: TRACK_FRAG,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    d.tracks.frustumCulled = false;
    d.tracks.visible = false;
    d.kHead = 0;
    scene.add(d.tracks);

    // Post-processing. The composer renders into a multisampled (MSAA) half-float target: without
    // it, post-processing would lose the canvas's native anti-aliasing and band in dark gradients.
    if (p.bloom > 0) {
      const size = this.renderer.getSize(new THREE.Vector2());
      const samples = this.gpu.webgl2 ? Math.min(p.msaa, this.renderer.capabilities.maxSamples || 4) : 0;
      const rt = new THREE.WebGLRenderTarget(size.x || 1, size.y || 1, { type: THREE.HalfFloatType, samples });
      d.msaa = samples;
      d.composer = new EffectComposer(this.renderer, rt);
      d.composer.addPass(new RenderPass(scene, this.camera));
      d.sanitize = new ShaderPass(SanitizeShader);
      d.composer.addPass(d.sanitize); // no NaN / Inf may reach the bloom buffers
      d.bloom = new UnrealBloomPass(new THREE.Vector2(size.x || 1, size.y || 1), p.bloom, 0.55, 0.6);
      d.composer.addPass(d.bloom);
      d.composer.addPass(new OutputPass());
    }
    this.dynamic = d;
    this.sim.limits.maxAtoms = p.maxAtoms;
    this.sim.limits.maxFree = p.maxFree;
    this.mol.setGraphics(p);
    if (this.ctrl.mol) {
      this.ctrl.mol.sim.limits.maxAtoms = p.molAtoms;
      this.ctrl.mol.sim.limits.maxMolecules = p.molMolecules;
    }
    // drop per-atom visual caches (cloud sizes depend on the preset)
    for (const b of this.sim.bodies) b.visual = undefined;
    this.applyShadows();
    this.resize();
  }

  /** Shadows: soft PCF shadow map from the key light (Medium preset and above). */
  applyShadows() {
    const size = this.preset.shadowMap;
    const on = !!(size && this.sim.settings.shadows);
    if (this.keyLight.shadow.mapSize.x !== size && size) {
      this.keyLight.shadow.mapSize.set(size, size);
      if (this.keyLight.shadow.map) { this.keyLight.shadow.map.dispose(); this.keyLight.shadow.map = null; }
    }
    this.renderer.shadowMap.enabled = on;
    this.keyLight.castShadow = on;
    this.shadowFloor.visible = on;
    // materials must recompile when shadows are toggled
    if (this.dynamic) for (const m of [this.dynamic.nucleons.material, this.dynamic.lod.material]) m.needsUpdate = true;
  }

  disposeDynamic() {
    const d = this.dynamic;
    if (!d) return;
    for (const obj of [d.nucleons, d.lod, d.electrons, d.points, d.trails, d.field, d.ribbons, d.vectors, d.tracks]) {
      if (!obj) continue;
      this.scene.remove(obj);
      obj.geometry.dispose();
      obj.material.dispose();
      if (obj.dispose) obj.dispose();
    }
    if (d.composer) d.composer.dispose?.();
    this.dynamic = null;
  }

  basePixelRatio() { return Math.min(window.devicePixelRatio || 1, this.preset.pixelRatio); }

  /**
   * Adaptive resolution: if frames take too long, render fewer pixels (down to 55%); raise the
   * resolution again when there is headroom. Evaluated once per second to avoid oscillation.
   */
  adaptResolution(frameMs) {
    const a = this.adapt;
    a.acc += Math.min(frameMs, 100); a.n++;
    a.t += frameMs;
    if (a.t < 1000) return;
    const avg = a.acc / a.n;
    a.acc = 0; a.n = 0; a.t = 0;
    let s = this.resScale;
    if (avg > 21 && s > 0.55) s = Math.max(0.55, s - 0.1);
    else if (avg < 14.5 && s < 1) s = Math.min(1, s + 0.05);
    if (s !== this.resScale) {
      this.resScale = s;
      this.renderer.setPixelRatio(this.basePixelRatio() * s);
      this.resize();
    }
  }

  resetResolution() {
    this.resScale = 1;
    this.renderer.setPixelRatio(this.basePixelRatio());
    this.resize();
  }

  resize() {
    const w = this.container.clientWidth || 1, h = this.container.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const d = this.dynamic;
    if (!d) return;
    if (d.composer) {
      d.composer.setPixelRatio(this.renderer.getPixelRatio());
      d.composer.setSize(w, h);
    }
    const bufH = h * this.renderer.getPixelRatio();
    d.pointsUniforms.uScale.value = bufH / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
    d.trackUniforms.uScale.value = d.pointsUniforms.uScale.value;
  }

  // ---------------------------------------------------------------- per-atom visual cache
  visualFor(b, quantum = false, selected = false, filter = 'all') {
    let v = b.visual;
    if (v && v.version === b.version && v.quantum === quantum && v.qSel === (quantum && selected) && (!quantum || v.qFilter === filter)) return v;
    if (quantum && v && v.version === b.version && v.order) return this.quantumCloud(b, v, selected, filter);
    const rnd = mulberry32(Math.floor(b.seed * 1000) + b.Z * 131 + b.N * 7);
    v = { version: b.version };
    // proton / neutron arrangement
    const A = b.A;
    const order = new Uint8Array(A);
    for (let i = 0; i < b.Z; i++) order[i] = 1;
    for (let i = A - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = order[i]; order[i] = order[j]; order[j] = t; }
    v.order = order;
    // rotation axis
    const ax = new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize();
    v.axis = ax;
    v.spin = 0.15 + rnd() * 0.3;
    // electrons
    const shells = shellOccupancy(b.e);
    const cap = this.preset.electronsPerAtom;
    const stride = b.e > cap ? b.e / cap : 1;
    const els = [];
    let idx = 0;
    shells.forEach((count, s) => {
      const r = shellRadius(s + 1, b.rN);
      for (let j = 0; j < count; j++, idx++) {
        if (stride > 1 && Math.floor(idx / stride) === Math.floor((idx - 1) / stride) && idx !== 0) continue;
        const nrm = new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize();
        const u = new THREE.Vector3().crossVectors(nrm, Math.abs(nrm.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)).normalize();
        const w = new THREE.Vector3().crossVectors(nrm, u);
        els.push({ r, ux: u.x, uy: u.y, uz: u.z, wx: w.x, wy: w.y, wz: w.z, phase: (j / count) * Math.PI * 2 + rnd(), omega: 2.6 / Math.pow(s + 1, 1.2) });
      }
    });
    v.els = els;
    // probability cloud samples
    const K = b.e > 0 ? Math.min(this.preset.cloudPoints, 20 + b.e * 5) : 0;
    v.cloud = new Float32Array(K * 3);
    v.cloudShell = new Uint8Array(K);
    v.shells = shells;
    v.cloudRnd = rnd;
    for (let i = 0; i < K; i++) this.sampleCloud(b, v, i);
    v.quantum = false;
    v.qSel = false;
    b.visual = v;
    if (quantum) return this.quantumCloud(b, v, selected, filter);
    return v;
  }

  /**
   * Quantum mode: replace the shell-model cloud by samples of the occupied orbitals (s, p, d, f
   * shapes). Points are allotted to orbitals in proportion to their electron count; each point
   * remembers its orbital so it can be coloured by l and filtered (e.g. show only 3d).
   */
  quantumCloud(b, v, selected, filter = 'all') {
    // with a filter, the whole point budget goes to the chosen orbitals so their shape is crisp
    const orbs = orbitalsOf(b.Z, b.e).filter((o) => filterMatches(filter, o));
    const K = b.e > 0 && orbs.length ? (selected ? this.preset.qSelected : this.preset.qPoints) : 0;
    v.qFilter = filter;
    v.orbs = orbs;
    v.qCloud = new Float32Array(K * 3);
    v.qOrb = new Uint8Array(K);
    const total = orbs.reduce((s, o) => s + o.occ, 0) || 1;
    let i = 0;
    orbs.forEach((o, oi) => {
      const k = oi === orbs.length - 1 ? K - i : Math.round((K * o.occ) / total);
      for (let j = 0; j < k && i < K; j++, i++) v.qOrb[i] = oi;
    });
    const tmp = [0, 0, 0];
    for (let j = 0; j < K; j++) this.sampleQuantum(b, v, j, tmp);
    v.quantum = true;
    v.qSel = selected;
    b.visual = v;
    return v;
  }

  sampleQuantum(b, v, i, tmp) {
    const o = v.orbs[v.qOrb[i]];
    if (!o) return;
    sampleOrbital(o.n, o.l, o.m, Math.random, tmp);
    // scale: an orbital's mean radius is drawn at its shell radius (not to scale with the nucleus)
    const R = shellRadius(o.n, b.rN) * 0.9;
    v.qCloud[i * 3] = tmp[0] * R; v.qCloud[i * 3 + 1] = tmp[1] * R; v.qCloud[i * 3 + 2] = tmp[2] * R;
  }

  sampleCloud(b, v, i) {
    const rnd = Math.random;
    const shells = v.shells;
    let pick = rnd() * b.e, s = 0;
    for (; s < shells.length - 1; s++) { if (pick < shells[s]) break; pick -= shells[s]; }
    const count = shells[s];
    const r0 = shellRadius(s + 1, b.rN);
    const r = r0 * (0.45 + 0.55 * (-Math.log(rnd() + 1e-6) - Math.log(rnd() + 1e-6)) / 2);
    let dx, dy, dz;
    const isS = rnd() < Math.min(2, count) / count;
    for (let tries = 0; tries < 12; tries++) {
      const z = rnd() * 2 - 1, t = rnd() * Math.PI * 2, q = Math.sqrt(1 - z * z);
      dx = q * Math.cos(t); dy = q * Math.sin(t); dz = z;
      if (isS) break;
      const axis = i % 3;
      const c = axis === 0 ? dx : axis === 1 ? dy : dz;
      if (rnd() < c * c) break; // p-orbital lobes: density ∝ cos²θ
    }
    v.cloud[i * 3] = dx * r; v.cloud[i * 3 + 1] = dy * r; v.cloud[i * 3 + 2] = dz * r;
    v.cloudShell[i] = s;
  }

  // ---------------------------------------------------------------- frame
  render(realDt, effectsDt, camDt = realDt) {
    const d = this.dynamic;
    if (!d || this.contextLost) return;
    this.visualTime += realDt;
    const t = this.visualTime;
    const sim = this.sim;
    const s = sim.settings;

    if (this.focusAnim) {
      const f = this.focusAnim;
      f.t += camDt;
      const k = Math.min(1, f.t / (this.reducedMotion ? 0.15 : 0.6));
      const e = k * k * (3 - 2 * k);
      this.controls.target.lerpVectors(f.from, f.to, e);
      if (k >= 1) this.focusAnim = null;
    }
    const sel = this.ctrl.selectedBody();
    if (this.camAnim) this.stepCamAnim(camDt, sel); // camera transitions follow wall-clock time
    else if (sel && this.ctrl.follow && !this.focusAnim) {
      // follow: move target and camera together, so the view keeps its distance (needed at nuclear scale)
      const k = Math.min(1, realDt * 6);
      const dx = (sel.x - this.controls.target.x) * k, dy = (sel.y - this.controls.target.y) * k, dz = (sel.z - this.controls.target.z) * k;
      this.controls.target.x += dx; this.controls.target.y += dy; this.controls.target.z += dz;
      this.camera.position.x += dx; this.camera.position.y += dy; this.camera.position.z += dz;
    }
    this.controls.update();

    this.glowUniform.value = 0.06 + 0.1 * s.fxIntensity;
    // molecules are lit solids, not glowing plasma: much less bloom keeps close-ups crisp
    const molView = this.ctrl.mode === 'chemistry';
    const demoView = molView && this.ctrl.mol && this.ctrl.mol.demo;
    if (d.bloom) d.bloom.strength = this.preset.bloom * Math.min(1.6, 0.4 + 0.6 * s.fxIntensity) * s.bloom * (this.cinematic ? 1.25 : 1) * (demoView ? 0.6 : molView ? 0.35 : 1);
    this.effects.intensity = s.fxIntensity;
    this.effects.update(effectsDt, this.camera);

    // simulation modes: the nuclear world is drawn in Nuclear and Sandbox, the molecular one elsewhere
    const mode = this.ctrl.mode || 'nuclear';
    const showNuc = mode === 'nuclear' || mode === 'sandbox';
    const showMol = mode !== 'nuclear';
    if (!this.capturing) this.chamber.visible = showNuc;
    this.updateBodies(t, showNuc);
    if (showNuc) {
      this.updateTrails();
      this.updateField();
      this.updateVectors(sel);
      this.updateTracks();
      this.updateLabels(sel);
    } else {
      for (const k of ['trails', 'field', 'vectors']) d[k].geometry.setDrawRange(0, 0);
      if (d.ribbons) d.ribbons.geometry.setDrawRange(0, 0);
      d.tracks.visible = false;
      for (const el of this.labelPool) if (el.style.display !== 'none') el.style.display = 'none';
    }
    if (this.ctrl.mol) this.mol.update(this.ctrl.mol, showMol);
    const demo = molView && this.ctrl.mol ? this.ctrl.mol.demo : null;
    this.chemEnv.update(demo, !!demo && !this.capturing, realDt);
    this.chemFx.update(effectsDt, showMol);
    const directed = !!demo && this.ctrl.mol.demoOpts.autoCamera;
    this.controls.autoRotate = (this.cinematic || (showMol && this.ctrl.mol && this.ctrl.mol.view.autoRotate)) && !this.reducedMotion && !directed;
    if (!this.cinematic) this.controls.autoRotateSpeed = 1.2;

    // selection marker & label (hidden in cinematic mode)
    if (sel && !this.cinematic && showNuc) {
      const vs = s.visualScale || 1;
      const nucView = this.ctrl.viewScale === 'nuclear';
      const r = sel.kind === 'atom' ? (sel.e > 0 && !nucView ? Math.max(sel.rC * 1.08, sel.rN * vs * 1.6) : sel.rN * vs * 1.8 + 0.4 * vs) : 0.6 * vs;
      // the wireframe marker would clutter microscope close-ups (the label stays)
      this.selMarker.visible = this.ctrl.viewScale === 'chamber';
      this.selMarker.position.set(sel.x, sel.y, sel.z);
      this.selMarker.scale.setScalar(r * (1 + 0.03 * Math.sin(t * 4)));
      this.selMarker.rotation.y = t * 0.4;
      this.selMarker.rotation.x = t * 0.17;
      if (this.labelEl) {
        this.tmpV.set(sel.x, sel.y + r, sel.z).project(this.camera);
        const w = this.container.clientWidth, h = this.container.clientHeight;
        if (this.tmpV.z < 1) {
          this.labelEl.style.display = 'block';
          this.labelEl.style.transform = `translate(${((this.tmpV.x + 1) / 2) * w}px, ${((1 - this.tmpV.y) / 2) * h}px) translate(-50%, -120%)`;
        } else this.labelEl.style.display = 'none';
      }
    } else {
      this.selMarker.visible = false;
      if (this.labelEl) this.labelEl.style.display = 'none';
    }

    // camera shake for big reactions: offset only for this frame's render, so the orbit state is untouched
    const shake = this.reducedMotion ? 0 : this.effects.shake;
    let saved = null;
    if (shake > 0.001) {
      saved = this.camera.position.clone();
      const k = shake * shake * 0.9;
      this.camera.position.x += (Math.random() - 0.5) * k;
      this.camera.position.y += (Math.random() - 0.5) * k;
      this.camera.position.z += (Math.random() - 0.5) * k;
    }
    this.renderer.info.reset();
    if (d.composer) d.composer.render();
    else this.renderer.render(this.scene, this.camera);
    if (saved) this.camera.position.copy(saved);
    const ri = this.renderer.info.render;
    this.frameInfo = { calls: ri.calls, triangles: ri.triangles, points: ri.points, lines: ri.lines };
  }

  updateBodies(t, showNuclear = true) {
    const d = this.dynamic;
    const p = this.preset;
    const sim = this.sim;
    const s = sim.settings;
    const nArr = d.nucleons.instanceMatrix.array, nCol = d.nucleons.instanceColor.array;
    const lArr = d.lod.instanceMatrix.array, lCol = d.lod.instanceColor.array;
    const eArr = d.electrons.instanceMatrix.array;
    let ni = 0, li = 0, ei = 0, pi = 0;
    const pPos = d.pPos, pCol = d.pCol, pSize = d.pSize, pCap = d.pCap;
    const cloudCap = p.maxCloud;
    let cloudUsed = 0;
    const chamber = s.cloudChamber;
    const quantum = s.quantumMode;
    const showClouds = s.showClouds && !chamber;
    const showElectrons = s.showElectrons && !quantum && !chamber; // orbiting dots are a classical picture
    const vs = s.visualScale || 1; // drawn size only — collision radii are untouched
    const selId = this.ctrl.selectedId;
    const filter = s.orbitalFilter;
    const cam = this.camera.position;
    const jig = 0.012 + Math.min(0.05, s.temperature * 0.0004);
    // speed / kinetic-energy colouring: auto-scaled to the 95th percentile, smoothed over time
    const cmode = s.colorMode === 'speed' ? 1 : s.colorMode === 'energy' ? 2 : 0;
    const vals = this.colorValues;
    let nv = 0;
    const hc = [0, 0, 0];
    const heatOf = (b) => {
      const v2 = b.vx * b.vx + b.vy * b.vy + b.vz * b.vz;
      const val = cmode === 1 ? Math.sqrt(v2) : 0.5 * b.m * v2;
      if (nv < vals.length) vals[nv++] = val;
      return heat(cmode === 1 ? val / this.colorScale : Math.sqrt(val / this.colorScale), hc);
    };

    const addPoint = (x, y, z, size, r, g, b, a) => {
      if (pi >= pCap) return;
      if (!Number.isFinite(x + y + z + size + r + g + b + a)) return; // never upload NaN / Inf
      pPos[pi * 3] = x; pPos[pi * 3 + 1] = y; pPos[pi * 3 + 2] = z;
      pCol[pi * 4] = r; pCol[pi * 4 + 1] = g; pCol[pi * 4 + 2] = b; pCol[pi * 4 + 3] = a;
      pSize[pi] = size;
      pi++;
    };
    const writeMat = (arr, i, x, y, z, sc) => {
      const o = i * 16;
      arr[o] = sc; arr[o + 1] = 0; arr[o + 2] = 0; arr[o + 3] = 0;
      arr[o + 4] = 0; arr[o + 5] = sc; arr[o + 6] = 0; arr[o + 7] = 0;
      arr[o + 8] = 0; arr[o + 9] = 0; arr[o + 10] = sc; arr[o + 11] = 0;
      arr[o + 12] = x; arr[o + 13] = y; arr[o + 14] = z; arr[o + 15] = 1;
    };

    for (const b of showNuclear ? sim.bodies : []) {
      if (b.dead) continue;
      if (b.kind === 'atom') {
        const v = this.visualFor(b, quantum, b.id === selId, filter);
        const A = b.A;
        const ex = b.excite;
        const hcol = cmode ? heatOf(b) : null;
        // microscope: fade the electron cloud as the camera dives inside it to reveal the nucleus
        const camD = Math.hypot(cam.x - b.x, cam.y - b.y, cam.z - b.z);
        const inner = b.rN * 3 * vs + 0.6, outer = Math.max(inner + 0.5, b.rC * 2.2);
        const cloudFade = camD >= outer ? 1 : Math.max(0.04, (camD - inner) / (outer - inner));
        // nucleus
        if (ni + A <= p.maxNucleons) {
          const pack = packing(A);
          // rotation matrix around v.axis
          const ang = t * v.spin + b.seed;
          const c = Math.cos(ang), sn = Math.sin(ang), C = 1 - c;
          const x = v.axis.x, y = v.axis.y, z = v.axis.z;
          const m00 = c + x * x * C, m01 = x * y * C - z * sn, m02 = x * z * C + y * sn;
          const m10 = y * x * C + z * sn, m11 = c + y * y * C, m12 = y * z * C - x * sn;
          const m20 = z * x * C - y * sn, m21 = z * y * C + x * sn, m22 = c + z * z * C;
          const amp = jig + ex * 0.06;
          for (let k = 0; k < A; k++) {
            const ox = pack[k * 3] * vs, oy = pack[k * 3 + 1] * vs, oz = pack[k * 3 + 2] * vs;
            const w = t * 23 + k * 1.7 + b.seed;
            const jx = Math.sin(w) * amp, jy = Math.sin(w * 1.3 + 1) * amp, jz = Math.sin(w * 0.7 + 2) * amp;
            writeMat(nArr, ni, b.x + m00 * ox + m01 * oy + m02 * oz + jx, b.y + m10 * ox + m11 * oy + m12 * oz + jy, b.z + m20 * ox + m21 * oy + m22 * oz + jz, vs);
            const col = hcol || (v.order[k] ? PROTON_COLOR : NEUTRON_COLOR);
            const o = ni * 3;
            nCol[o] = col[0] + (1 - col[0]) * ex * 0.6; nCol[o + 1] = col[1] + (1 - col[1]) * ex * 0.6; nCol[o + 2] = col[2] + (1 - col[2]) * ex * 0.6;
            ni++;
          }
        } else if (li < 500) {
          writeMat(lArr, li, b.x, b.y, b.z, b.rN * vs);
          const f = b.Z / A;
          const o = li * 3;
          if (hcol) { lCol[o] = hcol[0] + ex * 0.5; lCol[o + 1] = hcol[1] + ex * 0.5; lCol[o + 2] = hcol[2] + ex * 0.5; }
          else {
            lCol[o] = PROTON_COLOR[0] * f + NEUTRON_COLOR[0] * (1 - f) + ex * 0.5;
            lCol[o + 1] = PROTON_COLOR[1] * f + NEUTRON_COLOR[1] * (1 - f) + ex * 0.5;
            lCol[o + 2] = PROTON_COLOR[2] * f + NEUTRON_COLOR[2] * (1 - f) + ex * 0.5;
          }
          li++;
        }
        // nucleus glow halo
        const f = b.Z / Math.max(1, A);
        const ion = b.q > 0 ? 1 : 0;
        // (the halo fades with the cloud in microscope close-ups, where it would cover the nucleus)
        if (hcol) addPoint(b.x, b.y, b.z, (b.rN * 2.6 + 1.2) * vs + ex * 4, hcol[0] + ex, hcol[1] + ex * 0.6, hcol[2] + ex * 0.6, (0.18 + ex * 0.7) * cloudFade);
        else addPoint(b.x, b.y, b.z, (b.rN * 2.6 + 0.9) * vs + ex * 4, 1.0 * f + 0.4 * (1 - f) + ex, 0.35 + ex * 0.6, 0.3 * f + 0.9 * (1 - f) + ex * 0.6, (0.06 + ion * 0.14 + ex * 0.7) * (chamber ? 2 : 1) * cloudFade);
        // quantum mode: orbital clouds coloured by subshell type (s, p, d, f)
        if (quantum && showClouds && v.qCloud && v.qCloud.length) {
          const K = v.qCloud.length / 3;
          const tmp = [0, 0, 0];
          const resample = Math.max(1, Math.round(K * 0.04)); // gentle flicker: the cloud is a probability density
          for (let r = 0; r < resample; r++) this.sampleQuantum(b, v, Math.floor(Math.random() * K), tmp);
          if (cloudUsed + K <= cloudCap) {
            const alpha = Math.min(0.5, 0.22 * Math.sqrt(160 / K) + 0.04) * cloudFade;
            const size = b.id === selId ? 0.26 : 0.32;
            for (let i = 0; i < K; i++) {
              const o = v.orbs[v.qOrb[i]];
              if (!o || !filterMatches(filter, o)) continue;
              const c = ORBITAL_COLORS[L_LETTERS[o.l]];
              addPoint(b.x + v.qCloud[i * 3], b.y + v.qCloud[i * 3 + 1], b.z + v.qCloud[i * 3 + 2], size, c[0], c[1], c[2], alpha);
            }
            cloudUsed += K;
          }
        }
        // electrons
        if (showElectrons) {
          for (const el of v.els) {
            if (ei >= p.maxElectrons) break;
            const a = el.phase + t * el.omega;
            const ca = Math.cos(a) * el.r, sa = Math.sin(a) * el.r;
            writeMat(eArr, ei, b.x + ca * el.ux + sa * el.wx, b.y + ca * el.uy + sa * el.wy, b.z + ca * el.uz + sa * el.wz, vs);
            ei++;
          }
        }
        // probability cloud
        if (showClouds && !quantum && v.cloud.length) {
          const K = v.cloud.length / 3;
          const resample = Math.max(1, Math.round(K * 0.05));
          for (let r = 0; r < resample; r++) this.sampleCloud(b, v, Math.floor(Math.random() * K));
          if (cloudUsed + K <= cloudCap) {
            const nShell = v.shells.length;
            const alpha = 0.2 * Math.min(1, Math.sqrt(40 / K)) * cloudFade;
            for (let i = 0; i < K; i++) {
              const sh = v.cloudShell[i];
              const outer = nShell > 1 ? sh / (nShell - 1) : 0;
              addPoint(b.x + v.cloud[i * 3], b.y + v.cloud[i * 3 + 1], b.z + v.cloud[i * 3 + 2], 0.3 + outer * 0.22, 0.12 + 0.1 * (1 - outer), 0.6 + 0.25 * (1 - outer), 1.0, alpha);
            }
            cloudUsed += K;
          }
        }
      } else if (b.kind === 'neutron') {
        if (ni < p.maxNucleons) {
          writeMat(nArr, ni, b.x, b.y, b.z, vs);
          const o = ni * 3;
          if (cmode) { const h = heatOf(b); nCol[o] = h[0]; nCol[o + 1] = h[1]; nCol[o + 2] = h[2]; }
          else { nCol[o] = NEUTRON_COLOR[0] + 0.25; nCol[o + 1] = NEUTRON_COLOR[1] + 0.25; nCol[o + 2] = NEUTRON_COLOR[2]; }
          ni++;
        }
        addPoint(b.x, b.y, b.z, 1.6 * vs, 0.35, 0.55, 1.0, 0.45);
      } else if (isRadiation(b)) {
        const st = RADIATION_STYLE[b.kind];
        const fade = Math.min(1, (b.life - b.age) * 3) * (chamber ? 0.35 : 1);
        addPoint(b.x, b.y, b.z, st.size * 2.2 * vs, st.color[0], st.color[1], st.color[2], 0.9 * fade);
        addPoint(b.x, b.y, b.z, st.size * 0.8 * vs, 1, 1, 1, 0.8 * fade);
      }
    }
    // reaction flashes & sparks
    for (const fl of this.effects.flashes) addPoint(fl.x, fl.y, fl.z, fl.size, fl.color.r, fl.color.g, fl.color.b, fl.alpha);
    // update the colour scale from the 95th percentile of this frame's values
    if (cmode && nv > 0) {
      const arr = Array.from(vals.subarray(0, nv)).sort((x, y) => x - y);
      const p95 = Math.max(1, arr[Math.min(nv - 1, Math.floor(nv * 0.95))]);
      if (this.colorMode !== cmode) { this.colorScale = p95; this.colorMode = cmode; }
      else this.colorScale += (p95 - this.colorScale) * 0.04;
    }

    d.nucleons.count = ni;
    d.nucleons.instanceMatrix.needsUpdate = true;
    d.nucleons.instanceColor.needsUpdate = true;
    d.lod.count = li;
    d.lod.instanceMatrix.needsUpdate = true;
    d.lod.instanceColor.needsUpdate = true;
    d.electrons.count = ei;
    d.electrons.instanceMatrix.needsUpdate = true;
    const g = d.points.geometry;
    g.setDrawRange(0, pi);
    g.attributes.position.needsUpdate = true;
    g.attributes.aColor.needsUpdate = true;
    g.attributes.aSize.needsUpdate = true;
    this.renderStats = { nucleons: ni, lod: li, electrons: ei, points: pi };
  }

  updateTrails() {
    const d = this.dynamic;
    const cap = this.preset.maxTrailSeg;
    const ribbons = !!d.ribbons && this.sim.settings.ribbonTrails;
    const P = d.tPos, C = d.tCol, RP = d.rPos, RC = d.rCol;
    const cam = this.camera.position;
    const cmode = this.sim.settings.colorMode;
    const hc = [0, 0, 0];
    let si = 0;
    const len = Math.round(this.sim.settings.trailLength);
    if (len > 1) {
      for (const b of this.sim.bodies) {
        if (b.dead || !b.trail || b.trailCount < 2) continue;
        let r, g, bl, strength, width;
        if (b.kind === 'atom') {
          if (b.q > 0) { r = 1.0; g = 0.5; bl = 0.25; strength = 0.55; } else { r = 0.3; g = 0.6; bl = 1.0; strength = 0.4; }
          width = Math.min(0.32, 0.1 + b.rN * 0.12);
          if (cmode !== 'natural') {
            const v = Math.hypot(b.vx, b.vy, b.vz);
            heat(cmode === 'speed' ? v / this.colorScale : Math.sqrt((0.5 * b.m * v * v) / this.colorScale), hc);
            r = hc[0]; g = hc[1]; bl = hc[2]; strength = 0.6;
          }
        } else if (b.kind === 'neutron') { r = 0.4; g = 0.6; bl = 1.0; strength = 0.8; width = 0.1; }
        else { const st = RADIATION_STYLE[b.kind]; r = st.color[0]; g = st.color[1]; bl = st.color[2]; strength = b.kind === 'neutrino' ? 0.25 : 0.9; width = b.kind === 'neutrino' ? 0.03 : 0.07; }
        const n = b.trailCount, L = b.trail.length / 3;
        let px = 0, py = 0, pz = 0, pk = 0, pw = 0;
        for (let j = 0; j <= n; j++) {
          let x, y, z;
          if (j < n) {
            const idx = ((b.trailHead - n + j + L * 2) % L) * 3;
            x = b.trail[idx]; y = b.trail[idx + 1]; z = b.trail[idx + 2];
          } else { x = b.x; y = b.y; z = b.z; }
          const u = j / n;
          const k = u * strength;
          if (j > 0) {
            if (si >= cap) break;
            if (ribbons) {
              // side vector ⟂ to the segment and to the view direction
              const dx = x - px, dy = y - py, dz = z - pz;
              const vx = (px + x) * 0.5 - cam.x, vy = (py + y) * 0.5 - cam.y, vz = (pz + z) * 0.5 - cam.z;
              let sx = dy * vz - dz * vy, sy = dz * vx - dx * vz, sz = dx * vy - dy * vx;
              const sl = Math.hypot(sx, sy, sz);
              if (sl < 1e-9) { px = x; py = y; pz = z; pk = k; pw = width * u; continue; }
              const w1 = width * u, w0 = pw;
              sx /= sl; sy /= sl; sz /= sl;
              const o = si * 18;
              // two triangles: (p0-s0, p0+s0, p1+s1) and (p0-s0, p1+s1, p1-s1)
              RP[o] = px - sx * w0; RP[o + 1] = py - sy * w0; RP[o + 2] = pz - sz * w0;
              RP[o + 3] = px + sx * w0; RP[o + 4] = py + sy * w0; RP[o + 5] = pz + sz * w0;
              RP[o + 6] = x + sx * w1; RP[o + 7] = y + sy * w1; RP[o + 8] = z + sz * w1;
              RP[o + 9] = RP[o]; RP[o + 10] = RP[o + 1]; RP[o + 11] = RP[o + 2];
              RP[o + 12] = RP[o + 6]; RP[o + 13] = RP[o + 7]; RP[o + 14] = RP[o + 8];
              RP[o + 15] = x - sx * w1; RP[o + 16] = y - sy * w1; RP[o + 17] = z - sz * w1;
              // colour: fades toward the tail, white-hot near the head
              const h0 = pk * pk * pk * 0.5, h1 = k * k * k * 0.5;
              const c0r = r * pk + h0, c0g = g * pk + h0, c0b = bl * pk + h0;
              const c1r = r * k + h1, c1g = g * k + h1, c1b = bl * k + h1;
              RC[o] = c0r; RC[o + 1] = c0g; RC[o + 2] = c0b; RC[o + 3] = c0r; RC[o + 4] = c0g; RC[o + 5] = c0b;
              RC[o + 6] = c1r; RC[o + 7] = c1g; RC[o + 8] = c1b; RC[o + 9] = c0r; RC[o + 10] = c0g; RC[o + 11] = c0b;
              RC[o + 12] = c1r; RC[o + 13] = c1g; RC[o + 14] = c1b; RC[o + 15] = c1r; RC[o + 16] = c1g; RC[o + 17] = c1b;
            } else {
              const o = si * 6;
              P[o] = px; P[o + 1] = py; P[o + 2] = pz; P[o + 3] = x; P[o + 4] = y; P[o + 5] = z;
              C[o] = r * pk; C[o + 1] = g * pk; C[o + 2] = bl * pk; C[o + 3] = r * k; C[o + 4] = g * k; C[o + 5] = bl * k;
            }
            si++;
          }
          px = x; py = y; pz = z; pk = k; pw = width * u;
        }
        if (si >= cap) break;
      }
    }
    const geo = d.trails.geometry;
    geo.setDrawRange(0, ribbons ? 0 : si * 2);
    geo.attributes.position.needsUpdate = !ribbons;
    geo.attributes.color.needsUpdate = !ribbons;
    if (d.ribbons) {
      const rg = d.ribbons.geometry;
      rg.setDrawRange(0, ribbons ? si * 6 : 0);
      rg.attributes.position.needsUpdate = ribbons;
      rg.attributes.color.needsUpdate = ribbons;
    }
  }

  /** Velocity (green) and net-force (orange) arrows for the selected particle or for all of them. */
  updateVectors(sel) {
    const d = this.dynamic;
    const s = this.sim.settings;
    const P = d.vPos, C = d.vCol;
    let si = 0;
    const cam = this.camera.position;
    const seg = (x0, y0, z0, x1, y1, z1, c) => {
      if (si >= VEC_CAP) return;
      const o = si * 6;
      P[o] = x0; P[o + 1] = y0; P[o + 2] = z0; P[o + 3] = x1; P[o + 4] = y1; P[o + 5] = z1;
      C[o] = c[0]; C[o + 1] = c[1]; C[o + 2] = c[2]; C[o + 3] = c[0]; C[o + 4] = c[1]; C[o + 5] = c[2];
      si++;
    };
    const arrow = (b, dx, dy, dz, len, c, r0) => {
      if (len < 0.05) return;
      const l = Math.hypot(dx, dy, dz) || 1;
      dx /= l; dy /= l; dz /= l;
      const x0 = b.x + dx * r0, y0 = b.y + dy * r0, z0 = b.z + dz * r0;
      const x1 = x0 + dx * len, y1 = y0 + dy * len, z1 = z0 + dz * len;
      seg(x0, y0, z0, x1, y1, z1, c);
      // arrowhead in the plane facing the camera
      const vx = x1 - cam.x, vy = y1 - cam.y, vz = z1 - cam.z;
      let sx = dy * vz - dz * vy, sy = dz * vx - dx * vz, sz = dx * vy - dy * vx;
      const sl = Math.hypot(sx, sy, sz) || 1;
      const h = Math.min(0.7, 0.25 + len * 0.18);
      sx = (sx / sl) * h * 0.5; sy = (sy / sl) * h * 0.5; sz = (sz / sl) * h * 0.5;
      seg(x1, y1, z1, x1 - dx * h + sx, y1 - dy * h + sy, z1 - dz * h + sz, c);
      seg(x1, y1, z1, x1 - dx * h - sx, y1 - dy * h - sy, z1 - dz * h - sz, c);
    };
    if (s.vectorScope !== 'off') {
      const list = s.vectorScope === 'all' ? this.sim.bodies : sel ? [sel] : [];
      for (const b of list) {
        if (b.dead || si >= VEC_CAP) continue;
        const isAtom = b.kind === 'atom';
        if (!isAtom && b.kind !== 'neutron' && s.vectorScope === 'all') continue;
        const r0 = isAtom ? b.rN + 0.15 : 0.3;
        if (s.showVelocity) {
          const v = Math.hypot(b.vx, b.vy, b.vz);
          // length ∝ speed (0.4 units per u/s), capped so fast radiation does not span the box
          arrow(b, b.vx, b.vy, b.vz, Math.min(12, v * 0.4), VEL_COLOR, r0);
        }
        if (s.showForce && (isAtom || b.kind === 'neutron') && b.m > 0) {
          const a = Math.hypot(b.fx, b.fy, b.fz) / b.m;
          // length ∝ log(1 + acceleration): forces span orders of magnitude
          arrow(b, b.fx, b.fy, b.fz, Math.min(10, 2.2 * Math.log10(1 + a)), FORCE_COLOR, r0);
        }
      }
    }
    const geo = d.vectors.geometry;
    geo.setDrawRange(0, si * 2);
    geo.attributes.position.needsUpdate = true;
    geo.attributes.color.needsUpdate = true;
  }

  updateField() {
    const d = this.dynamic;
    const s = this.sim.settings;
    let si = 0;
    if (s.showField && s.electroStrength > 0) {
      const charged = this.sim.bodies.filter((b) => b.kind === 'atom' && !b.dead && b.q !== 0);
      const P = d.fPos, C = d.fCol;
      const k = 40 * s.electroStrength;
      outer: for (let i = 0; i < charged.length; i++) {
        const a = charged[i];
        for (let j = i + 1; j < charged.length; j++) {
          const b = charged[j];
          const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
          const r2 = dx * dx + dy * dy + dz * dz;
          if (r2 > 196) continue;
          const F = (k * Math.abs(a.q * b.q)) / (r2 + 1.44);
          const inten = Math.min(1, F / 10) * s.fieldOpacity;
          if (inten < 0.02) continue;
          if (si >= FIELD_CAP) break outer;
          const rep = a.q * b.q > 0;
          const cr = rep ? 1.0 : 0.3, cg = rep ? 0.42 : 0.6, cb = rep ? 0.2 : 1.0;
          const o = si * 6;
          P[o] = a.x; P[o + 1] = a.y; P[o + 2] = a.z; P[o + 3] = b.x; P[o + 4] = b.y; P[o + 5] = b.z;
          C[o] = cr * inten; C[o + 1] = cg * inten; C[o + 2] = cb * inten; C[o + 3] = cr * inten; C[o + 4] = cg * inten; C[o + 5] = cb * inten;
          si++;
        }
      }
    }
    const geo = d.field.geometry;
    geo.setDrawRange(0, si * 2);
    geo.attributes.position.needsUpdate = true;
    geo.attributes.color.needsUpdate = true;
  }

  // ---------------------------------------------------------------- camera transitions
  /** Smoothly move camera position and orbit target (ease-in-out); `follow` keeps tracking a body. */
  startCamAnim(toPos, toTarget, { duration = 1.2, near = null, minDistance = null, body = null } = {}) {
    this.focusAnim = null;
    this.camAnim = {
      t: 0, dur: this.reducedMotion ? 0.2 : duration,
      fromPos: this.camera.position.clone(), fromTarget: this.controls.target.clone(),
      toPos: toPos.clone(), toTarget: toTarget.clone(),
      fromNear: this.camera.near, toNear: near ?? this.camera.near, body,
      offset: body ? toPos.clone().sub(toTarget) : null,
    };
    if (minDistance != null) this.controls.minDistance = minDistance;
  }

  stepCamAnim(dt) {
    const a = this.camAnim;
    a.t += dt;
    const k = Math.min(1, a.t / a.dur);
    const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2; // ease in-out cubic
    let toT = a.toTarget, toP = a.toPos;
    if (a.body && !a.body.dead) { // the atom may move during the transition
      toT = this.tmpV.set(a.body.x, a.body.y, a.body.z).clone();
      toP = toT.clone().add(a.offset);
    }
    // interpolate the distance logarithmically so zooming across scales feels uniform
    const d0 = a.fromPos.distanceTo(a.fromTarget), d1 = toP.distanceTo(toT);
    const dist = Math.exp(Math.log(Math.max(d0, 1e-3)) * (1 - e) + Math.log(Math.max(d1, 1e-3)) * e);
    const target = a.fromTarget.clone().lerp(toT, e);
    const dir0 = a.fromPos.clone().sub(a.fromTarget).normalize(), dir1 = toP.clone().sub(toT).normalize();
    const dir = dir0.lerp(dir1, e).normalize();
    this.controls.target.copy(target);
    this.camera.position.copy(target).addScaledVector(dir, dist);
    const near = a.fromNear * (1 - e) + a.toNear * e;
    if (Math.abs(near - this.camera.near) > 1e-6) { this.camera.near = near; this.camera.updateProjectionMatrix(); }
    if (k >= 1) this.camAnim = null;
  }

  /** Microscope: 'chamber' (whole box), 'atomic' (one atom with its cloud), 'nuclear' (the nucleus). */
  zoomToScale(level, b) {
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    const vs = this.sim.settings.visualScale || 1;
    if (level === 'chamber' || !b) {
      this.startCamAnim(new THREE.Vector3(34, 26, 58), new THREE.Vector3(0, 0, 0), { duration: 1.4, near: 0.1, minDistance: 3 });
      return;
    }
    const center = new THREE.Vector3(b.x, b.y, b.z);
    if (level === 'atomic') {
      const dist = Math.max(4, (b.e > 0 ? b.rC : b.rN * vs * 3) * 3.4);
      this.startCamAnim(center.clone().addScaledVector(dir, dist), center, { duration: 1.4, near: 0.05, minDistance: 1, body: b });
    } else {
      const dist = b.rN * vs * 3.0 + 0.3; // nucleus fills most of the view
      this.startCamAnim(center.clone().addScaledVector(dir, dist), center, { duration: 1.6, near: 0.01, minDistance: 0.2, body: b });
    }
  }

  /** Auto-framing: bring newly spawned atoms into view (and mark them with a brief ring). */
  ensureVisible(bodies) {
    const cam = this.camera;
    cam.updateMatrixWorld();
    const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    const center = new THREE.Vector3();
    let rMax = 0;
    for (const b of bodies) center.add(this.tmpV.set(b.x, b.y, b.z));
    center.divideScalar(bodies.length);
    let allVisible = true;
    for (const b of bodies) {
      const p = new THREE.Vector3(b.x, b.y, b.z);
      rMax = Math.max(rMax, p.distanceTo(center) + (b.rC || b.rN || 1));
      const dist = p.distanceTo(cam.position);
      // visible = inside the view and not so far / small that it is hard to see
      if (!frustum.containsPoint(p) || dist > 70 || dist < (b.rC || 1) * 1.2) allVisible = false;
      this.effects.spawn({ type: 'launch', x: b.x, y: b.y, z: b.z, color: [0.4, 1, 1], magnitude: Math.max(0.8, (b.rC || 1) * 0.6) });
    }
    if (allVisible) return false;
    const dir = cam.position.clone().sub(this.controls.target).normalize();
    const fit = Math.max(14, (rMax / Math.sin((cam.fov * Math.PI) / 360)) * 1.4);
    const cur = cam.position.distanceTo(this.controls.target);
    const dist = Math.min(70, Math.max(fit, Math.min(cur, 45)));
    this.startCamAnim(center.clone().addScaledVector(dir, dist), center, { duration: 0.9, near: 0.1, minDistance: 3 });
    return true;
  }

  // ---------------------------------------------------------------- cloud chamber
  /**
   * Charged particles ionise the supersaturated vapour and droplets condense along their path.
   * Droplet density follows the Bethe-formula trend (energy loss ∝ z²/v²): α particles and slow
   * ions leave short, dense tracks; fast electrons leave faint ones. Neutral particles (γ, ν, n,
   * neutral atoms) leave no track of their own. Densities and wobble are illustrative.
   */
  updateTracks() {
    const d = this.dynamic;
    const s = this.sim.settings;
    d.tracks.visible = s.cloudChamber;
    d.trackUniforms.uTime.value = this.visualTime;
    d.trackUniforms.uLife.value = s.trackPersistence;
    if (!s.cloudChamber) { this.trackLast = null; return; }
    if (!this.trackLast) this.trackLast = new Map();
    const last = this.trackLast;
    const seen = new Set();
    let first = -1, written = 0;
    const budget = 2500; // droplets per frame
    for (const b of this.sim.bodies) {
      if (b.dead) continue;
      let q = 0, col;
      if (b.kind === 'atom') { q = b.q; col = b.Z === 2 ? [1, 0.93, 0.8] : [1, 0.85, 0.75]; }
      else if (b.kind === 'electron') { q = 1; col = [0.8, 0.94, 1]; }
      else if (b.kind === 'positron') { q = 1; col = [1, 0.82, 0.95]; }
      if (!q) continue;
      seen.add(b.id);
      const prev = last.get(b.id);
      last.set(b.id, { x: b.x, y: b.y, z: b.z });
      if (!prev) continue;
      const dx = b.x - prev.x, dy = b.y - prev.y, dz = b.z - prev.z;
      const len = Math.hypot(dx, dy, dz);
      if (len < 1e-4 || len > 6) continue; // paused, or a jump (rewind / drag)
      const v = Math.max(1, Math.hypot(b.vx, b.vy, b.vz));
      const dens = Math.min(14, Math.max(0.6, (q * q * 900) / (v * v))); // droplets per unit length
      const light = b.kind !== 'atom';
      let n = Math.min(60, Math.round(len * dens + Math.random()));
      const size = light ? 0.2 : 0.22 + 0.06 * Math.min(4, q);
      for (let i = 0; i < n && written < budget; i++) {
        const u = Math.random();
        const wob = light ? 0.12 : 0.04; // electrons scatter more (multiple scattering, drawn illustratively)
        const j = d.kHead;
        if (first < 0) first = j;
        d.kPos[j * 3] = prev.x + dx * u + (Math.random() - 0.5) * wob;
        d.kPos[j * 3 + 1] = prev.y + dy * u + (Math.random() - 0.5) * wob;
        d.kPos[j * 3 + 2] = prev.z + dz * u + (Math.random() - 0.5) * wob;
        d.kBirth[j] = this.visualTime - (1 - u) * 0.016;
        d.kSize[j] = size * (0.7 + Math.random() * 0.6);
        d.kCol[j * 3] = col[0]; d.kCol[j * 3 + 1] = col[1]; d.kCol[j * 3 + 2] = col[2];
        d.kHead = (j + 1) % d.kCap;
        written++;
      }
    }
    for (const id of last.keys()) if (!seen.has(id)) last.delete(id);
    if (written) {
      const g = d.tracks.geometry;
      for (const name of ['position', 'aBirth', 'aSize', 'aCol']) g.attributes[name].needsUpdate = true;
    }
    this.trackDroplets = (this.trackDroplets || 0) + written;
  }

  clearTracks() {
    const d = this.dynamic;
    if (!d) return;
    d.kBirth.fill(-1e6);
    d.tracks.geometry.attributes.aBirth.needsUpdate = true;
    this.trackLast = null;
  }

  // ---------------------------------------------------------------- labels
  updateLabels(sel) {
    const layer = this.labelLayer;
    if (!layer) return;
    const mode = this.sim.settings.labels;
    const pool = this.labelPool;
    let used = 0;
    if (mode !== 'off' && !this.cinematic) {
      const cam = this.camera.position;
      const vs = this.sim.settings.visualScale || 1;
      const cands = [];
      for (const b of this.sim.bodies) {
        if (b.dead || b.kind !== 'atom') continue;
        const d2 = (b.x - cam.x) ** 2 + (b.y - cam.y) ** 2 + (b.z - cam.z) ** 2;
        if (d2 > 90 * 90) continue;
        cands.push([d2, b]);
      }
      cands.sort((a, b) => a[0] - b[0]);
      const w = this.container.clientWidth, h = this.container.clientHeight;
      for (const [d2, b] of cands) {
        if (used >= 70) break;
        if (sel && b.id === sel.id) continue; // the selected atom already has its own label
        this.tmpV.set(b.x, b.y + b.rN * vs + 0.35, b.z).project(this.camera);
        if (this.tmpV.z >= 1 || Math.abs(this.tmpV.x) > 1.05 || Math.abs(this.tmpV.y) > 1.05) continue;
        let el = pool[used];
        if (!el) { el = document.createElement('span'); el.className = 'p-label'; layer.appendChild(el); pool.push(el); }
        const el2 = ELEMENT_BY_Z[b.Z];
        const text = mode === 'element' ? (el2 ? el2.symbol : '?') : nuclideLabel(b.Z, b.A, b.isomer) + (b.q > 0 ? superscript(`${b.q > 1 ? b.q : ''}+`) : '');
        if (el.textContent !== text) el.textContent = text;
        const op = Math.max(0.35, Math.min(1, 1.25 - Math.sqrt(d2) / 80));
        el.style.opacity = String(op);
        el.style.transform = `translate(${((this.tmpV.x + 1) / 2) * w}px, ${((1 - this.tmpV.y) / 2) * h}px) translate(-50%, -100%)`;
        el.style.display = 'block';
        used++;
      }
    }
    for (let i = used; i < pool.length; i++) if (pool[i].style.display !== 'none') pool[i].style.display = 'none';
    this.labelCount = used;
  }

  // ---------------------------------------------------------------- screenshots
  /**
   * Render one frame and return it as a PNG data URL.
   * transparent: no background, fog or chamber decoration (alpha channel kept; bloom is skipped
   * because the bloom pass does not preserve alpha). scale: supersampling factor (1–3).
   */
  captureImage({ transparent = false, scale = 1, hideChamber = transparent } = {}) {
    const r = this.renderer, d = this.dynamic, scene = this.scene;
    const prevPR = r.getPixelRatio();
    const prevBg = scene.background, prevFog = scene.fog;
    const prevChamber = this.chamber.visible, prevFloor = this.shadowFloor.visible, prevSel = this.selMarker.visible;
    scale = Math.max(1, Math.min(3, scale));
    if (scale !== 1) { r.setPixelRatio(prevPR * scale); this.resize(); }
    if (transparent) {
      scene.background = null;
      scene.fog = null;
      r.setClearColor(0x000000, 0);
    }
    if (hideChamber) { this.chamber.visible = false; this.shadowFloor.visible = false; }
    this.selMarker.visible = false;
    if (transparent || !d.composer) r.render(scene, this.camera);
    else d.composer.render();
    const url = r.domElement.toDataURL('image/png');
    scene.background = prevBg; scene.fog = prevFog;
    this.chamber.visible = prevChamber; this.shadowFloor.visible = prevFloor; this.selMarker.visible = prevSel;
    r.setClearColor(0x000000, 0);
    if (scale !== 1) { r.setPixelRatio(prevPR); this.resize(); }
    this.lastCapture = { width: r.domElement.width * scale, height: r.domElement.height * scale, transparent };
    return url;
  }

  spawnEffect(ev) { this.effects.spawn(ev); }

  clearEffects() { this.effects.clear(); }

  // ---------------------------------------------------------------- picking & dragging
  ndc(ev) {
    const r = this.renderer.domElement.getBoundingClientRect();
    return new THREE.Vector2(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  }

  pick(ndc) {
    this.raycaster.setFromCamera(ndc, this.camera);
    const ray = this.raycaster.ray;
    let best = null, bestT = Infinity;
    const oc = new THREE.Vector3();
    const vs = this.sim.settings.visualScale || 1; // picking follows the drawn size
    for (const b of this.sim.bodies) {
      if (b.dead) continue;
      const R = b.kind === 'atom' ? Math.max(b.rN * vs + 0.35, b.e > 0 ? b.rC * 0.7 : 0) : (b.kind === 'neutron' ? 0.6 : 0.55) * vs;
      oc.set(b.x, b.y, b.z).sub(ray.origin);
      const tca = oc.dot(ray.direction);
      if (tca < 0) continue;
      const d2 = oc.lengthSq() - tca * tca;
      if (d2 > R * R) continue;
      const tt = tca - Math.sqrt(R * R - d2);
      if (tt < bestT) { bestT = tt; best = b; }
    }
    return best;
  }

  planePoint(ndc, through) {
    this.raycaster.setFromCamera(ndc, this.camera);
    const normal = new THREE.Vector3();
    this.camera.getWorldDirection(normal);
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, through);
    const out = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(plane, out) ? out : null;
  }

  bindPointer() {
    const el = this.renderer.domElement;
    const molMode = () => this.ctrl.mode && this.ctrl.mode !== 'nuclear' && this.ctrl.mol;
    const molOnly = () => this.ctrl.mode === 'chemistry';
    el.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0) return;
      const ndc = this.ndc(ev);
      if (molMode()) {
        // molecular tools first; in Sandbox mode a miss falls through to the nuclear handlers
        if (this.mol.onPointerDown(ev, ndc, this.ctrl.mol)) {
          this.down = null;
          try { el.setPointerCapture(ev.pointerId); } catch { /* ignore */ }
          return;
        }
        if (molOnly()) { this.down = null; return; }
      }
      this.down = { x: ev.clientX, y: ev.clientY, shift: ev.shiftKey };
      let hit = ev.shiftKey ? null : this.pick(ndc);
      if (hit && hit.kind !== 'atom' && hit.kind !== 'neutron') {
        // radiation: select for inspection, but it cannot be dragged
        this.ctrl.select(hit.id);
        this.down.handled = true;
        return;
      }
      if (hit && this.ctrl.timeline.reviewing) {
        // grabbing an atom while reviewing the past continues the simulation from this frame
        const id = hit.id;
        this.ctrl.ensureLive();
        hit = this.sim.bodies.find((b) => b.id === id) || null;
      }
      if (hit) {
        this.ctrl.select(hit.id);
        this.controls.enabled = false;
        const through = new THREE.Vector3(hit.x, hit.y, hit.z);
        const pp = this.planePoint(ndc, through);
        this.drag = { body: hit, through, offset: pp ? through.clone().sub(pp) : new THREE.Vector3(), last: through.clone(), lastT: performance.now(), vel: new THREE.Vector3(), moved: false };
        this.ctrl.dragStart(hit.id); // recorded for deterministic replay
        try { el.setPointerCapture(ev.pointerId); } catch { /* pointer already released */ }
      }
    });
    el.addEventListener('pointermove', (ev) => {
      if (molMode() && this.mol.onPointerMove(ev, this.ndc(ev), this.ctrl.mol)) return;
      const dr = this.drag;
      if (!dr) return;
      if (dr.body.dead) { this.endDrag(); return; }
      const ndc = this.ndc(ev);
      const pp = this.planePoint(ndc, dr.through);
      if (!pp) return;
      pp.add(dr.offset);
      const r = dr.body.kind === 'atom' ? dr.body.rA : 0.3;
      pp.x = Math.max(-BOX + r, Math.min(BOX - r, pp.x));
      pp.y = Math.max(-BOX + r, Math.min(BOX - r, pp.y));
      pp.z = Math.max(-BOX + r, Math.min(BOX - r, pp.z));
      const now = performance.now();
      const dt = Math.max(0.001, (now - dr.lastT) / 1000);
      const inst = pp.clone().sub(dr.last).divideScalar(dt);
      dr.vel.lerp(inst, 0.35);
      dr.last.copy(pp); dr.lastT = now; dr.moved = true;
      this.ctrl.dragMove(dr.body.id, pp.x, pp.y, pp.z);
    });
    const up = (ev) => {
      if (molMode() && ev.button === 0) {
        const used = this.mol.onPointerUp(ev, this.ndc(ev), this.ctrl.mol);
        if (used || molOnly()) { this.down = null; return; }
      }
      const down = this.down;
      this.down = null;
      if (this.drag) { this.endDrag(); return; }
      if (!down || ev.button !== 0 || down.handled) return;
      const moved = Math.hypot(ev.clientX - down.x, ev.clientY - down.y);
      if (moved > 5) return;
      const ndc = this.ndc(ev);
      if (down.shift) {
        const pp = this.planePoint(ndc, this.controls.target.clone());
        if (pp) this.ctrl.spawnSelectedAt([pp.x, pp.y, pp.z]);
      } else {
        this.ctrl.select(null);
      }
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', () => this.endDrag());
    el.addEventListener('dblclick', (ev) => {
      if (molMode() && (this.mol.focusAt(this.ndc(ev), this.ctrl.mol) || molOnly())) return;
      const hit = this.pick(this.ndc(ev));
      if (hit) this.focusOn(hit);
    });
    el.addEventListener('pointerleave', () => { if (this.mol) this.mol.hover = null; });
  }

  endDrag() {
    const dr = this.drag;
    if (!dr) return;
    this.drag = null;
    this.controls.enabled = true;
    const b = dr.body;
    let vel = null;
    if (dr.moved && performance.now() - dr.lastT < 120) {
      const v = dr.vel;
      const sp = v.length();
      const max = 35;
      if (sp > max) v.multiplyScalar(max / sp);
      vel = [v.x, v.y, v.z];
    }
    this.ctrl.dragEnd(b.id, vel);
  }

  focusOn(b) {
    this.focusAnim = { t: 0, from: this.controls.target.clone(), to: new THREE.Vector3(b.x, b.y, b.z) };
  }

  /** Cancel any camera transition and restore the default clipping / zoom limits. */
  cancelCamAnim() {
    this.camAnim = null;
    this.controls.minDistance = 3;
    if (this.camera.near !== 0.1) { this.camera.near = 0.1; this.camera.updateProjectionMatrix(); }
  }

  resetCamera() {
    this.cancelCamAnim();
    this.camera.position.set(34, 26, 58);
    this.focusAnim = { t: 0, from: this.controls.target.clone(), to: new THREE.Vector3(0, 0, 0) };
  }

  /** Close-up framing for reaction-library demos. */
  frameDemo(distance = 26) {
    this.cancelCamAnim();
    const d = distance / 26;
    this.camera.position.set(4 * d, 7 * d, distance);
    this.focusAnim = { t: 0, from: this.controls.target.clone(), to: new THREE.Vector3(0, 0, 0) };
  }

  cameraState() {
    const p = this.camera.position, t = this.controls.target;
    const r = (v) => Math.round(v * 1000) / 1000;
    return { position: [r(p.x), r(p.y), r(p.z)], target: [r(t.x), r(t.y), r(t.z)] };
  }

  setCameraState(c) {
    this.focusAnim = null;
    this.cancelCamAnim();
    this.camera.position.set(c.position[0], c.position[1], c.position[2]);
    this.controls.target.set(c.target[0], c.target[1], c.target[2]);
    this.controls.update();
  }

  /**
   * Automatic camera of the demonstrations: glide (critically damped) towards a goal given as
   * { target, dist, az, el }. Skipped while another camera transition runs.
   */
  directCamera(goal, dt) {
    if (!goal || this.camAnim || this.drag || !(dt > 0)) return;
    const t = goal.target;
    if (!t || !Number.isFinite(t[0] + t[1] + t[2] + goal.dist + goal.az + goal.el)) return;
    const dist = Math.max(4, Math.min(170, goal.dist));
    const el = Math.max(-1.2, Math.min(1.35, goal.el));
    const pos = new THREE.Vector3(t[0] + Math.cos(el) * Math.sin(goal.az) * dist, t[1] + Math.sin(el) * dist, t[2] + Math.cos(el) * Math.cos(goal.az) * dist);
    const tgt = new THREE.Vector3(t[0], t[1], t[2]);
    if (!this.directorGoal) {
      this.directorGoal = true;
      if (this.camera.near > 0.05) { this.camera.near = 0.05; this.camera.updateProjectionMatrix(); }
      this.controls.minDistance = 1;
    }
    const k = 1 - Math.exp(-dt * (this.reducedMotion ? 6 : 1.5));
    this.camera.position.lerp(pos, k);
    this.controls.target.lerp(tgt, k);
    this.focusAnim = null;
  }

  /** Cinematic mode: slow automatic orbit and stronger bloom. */
  setCinematic(on) {
    this.cinematic = on;
    this.controls.autoRotate = on && !this.reducedMotion;
    this.controls.autoRotateSpeed = 0.45;
  }

  /** Camera framing for the molecular chamber (box half-sizes in Å). */
  frameMolecular(box, { animate = true } = {}) {
    const r = Math.max(box.x, box.y, box.z);
    const dist = r * 3.1 + 6;
    const dir = new THREE.Vector3(0.45, 0.42, 1).normalize();
    const pos = dir.multiplyScalar(dist);
    if (animate) this.startCamAnim(pos, new THREE.Vector3(0, 0, 0), { duration: 1.0, near: 0.05, minDistance: 1 });
    else { this.cancelCamAnim(); this.camera.position.copy(pos); this.controls.target.set(0, 0, 0); this.controls.minDistance = 1; this.controls.update(); }
  }

  /** Fly to `center` and zoom so a sphere of `radius` fills the view. */
  frameAt(center, radius = 4) {
    const c = new THREE.Vector3(center[0], center[1], center[2]);
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    const dist = Math.max(4, radius / Math.sin((this.camera.fov * Math.PI) / 360) * 1.3 + 2);
    this.startCamAnim(c.clone().addScaledVector(dir, dist), c, { duration: 0.8, near: 0.05, minDistance: 1 });
  }

  /** Fixed views: 'front' | 'top' | 'side' looking at `center` from `dist`. */
  axisView(which, center = [0, 0, 0], dist = 40) {
    const c = new THREE.Vector3(...center);
    const off = which === 'top' ? new THREE.Vector3(0, dist, 0.001) : which === 'side' ? new THREE.Vector3(dist, 0, 0) : new THREE.Vector3(0, 0, dist);
    this.startCamAnim(c.clone().add(off), c, { duration: 0.8 });
  }

  dispose() {
    this.resizeObserver.disconnect();
    if (this.mol) this.mol.dispose();
    if (this.chemFx) this.chemFx.dispose();
    if (this.chemEnv) this.chemEnv.dispose();
    this.disposeDynamic();
    this.envMap.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
