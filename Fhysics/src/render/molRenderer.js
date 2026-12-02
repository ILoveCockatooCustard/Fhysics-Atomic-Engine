// Molecular renderer (Molecular / Chemistry / Sandbox modes). Shares the main scene, camera,
// controls and post-processing of SceneRenderer; draws the molecular simulation with instanced
// meshes and handles the molecular pointer tools (select, place, bond, erase, measure, aim).
//
// Reliability: every value written to a GPU buffer is checked with isFinite first, colours are
// clamped to [0, 1], and the sprite shader clamps its output — so no NaN / Infinity can reach the
// HDR target or the bloom chain (see also the sanitize pass in renderer.js).

import * as THREE from 'three';
import { cpkRGB, symbolOf, superscriptCharge } from '../molecular/chem.js';
import { KB } from '../molecular/molSim.js';
import { angleDeg, distance, centerOfMass } from '../molecular/molecule.js';

const HEAT = [[0.13, 0.2, 0.62], [0.55, 0.24, 0.78], [1.0, 0.45, 0.18], [1.0, 0.93, 0.62]];
function heat(t, out) {
  t = Math.max(0, Math.min(1, t)) * (HEAT.length - 1);
  const i = Math.min(HEAT.length - 2, Math.floor(t)), f = t - i;
  for (let k = 0; k < 3; k++) out[k] = HEAT[i][k] + (HEAT[i + 1][k] - HEAT[i][k]) * f;
  return out;
}
const fin = (v) => (Number.isFinite(v) ? v : 0);
const c01 = (v) => (v > 0 ? (v < 1 ? v : 1) : 0);

const CLOUD_VERT = /* glsl */ `
attribute float aSize;
attribute vec4 aColor;
uniform float uScale;
varying vec4 vColor;
void main() {
  vColor = aColor;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = clamp(aSize * uScale / max(-mv.z, 0.05), 1.0, 256.0);
  gl_Position = projectionMatrix * mv;
}`;
const CLOUD_FRAG = /* glsl */ `
varying vec4 vColor;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = clamp(length(c) * 2.0, 0.0, 1.0);
  if (d >= 1.0) discard;
  float a = (1.0 - d) * (1.0 - d);
  gl_FragColor = vec4(clamp(vColor.rgb, 0.0, 1.0), clamp(vColor.a * a, 0.0, 1.0));
  #include <colorspace_fragment>
}`;

const Y = new THREE.Vector3(0, 1, 0);

export class MolRenderer {
  constructor(host) {
    this.host = host;
    this.group = new THREE.Group();
    this.group.visible = false;
    host.scene.add(this.group);
    this.tmpM = new THREE.Matrix4();
    this.tmpQ = new THREE.Quaternion();
    this.tmpV = new THREE.Vector3();
    this.tmpS = new THREE.Vector3();
    this.tmpC = new THREE.Color();
    this.labelPool = [];
    this.trails = new Map();
    this.trailT = -1;
    this.lastBoxKey = '';
    this.hover = null;
    this.drag = null;
    this.press = null;
    this.buildStatic();
  }

  buildStatic() {
    const g = this.group;
    // chamber: box edges + floor grid (scaled to the box each frame)
    this.boxLines = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(2, 2, 2)), new THREE.LineBasicMaterial({ color: 0x2a7bc0, transparent: true, opacity: 0.45 }));
    g.add(this.boxLines);
    this.floor = new THREE.GridHelper(2, 20, 0x2a6fa8, 0x123049);
    this.floor.material.transparent = true; this.floor.material.opacity = 0.4;
    g.add(this.floor);
    // diffusion partition
    this.partition = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0x5ef0ff, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false }));
    this.partition.rotation.y = Math.PI / 2;
    this.partition.visible = false;
    g.add(this.partition);
    // measurement overlay
    const mg = new THREE.BufferGeometry();
    mg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
    this.measureLine = new THREE.Line(mg, new THREE.LineBasicMaterial({ color: 0xffd166, depthTest: false, transparent: true }));
    this.measureLine.renderOrder = 12;
    g.add(this.measureLine);
    // launcher trajectory + markers
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(100 * 3), 3));
    this.traj = new THREE.Line(tg, new THREE.LineDashedMaterial({ color: 0x7aff8c, dashSize: 0.6, gapSize: 0.4, transparent: true, opacity: 0.85 }));
    this.traj.frustumCulled = false;
    g.add(this.traj);
    this.originMark = new THREE.Mesh(new THREE.RingGeometry(0.6, 0.8, 32), new THREE.MeshBasicMaterial({ color: 0x7aff8c, side: THREE.DoubleSide, transparent: true, opacity: 0.9, depthWrite: false }));
    this.targetMark = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.1, 32), new THREE.MeshBasicMaterial({ color: 0xffd166, side: THREE.DoubleSide, transparent: true, opacity: 0.9, depthWrite: false }));
    g.add(this.originMark, this.targetMark);
  }

  /** (Re)create the instanced buffers for a graphics preset. */
  setGraphics(p) {
    this.dispose(true);
    const g = this.group;
    const cap = p.molAtoms;
    this.cap = cap;
    const seg = p.molSeg;
    const atomMat = new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.05, envMapIntensity: 0.35 });
    this.atoms = new THREE.InstancedMesh(new THREE.SphereGeometry(1, seg, Math.max(8, Math.round(seg * 0.7))), atomMat, cap);
    this.atoms.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    this.atoms.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.atoms.frustumCulled = false;
    this.atoms.castShadow = true;
    this.atoms.count = 0;
    const bondCap = cap * 6;
    this.bondCap = bondCap;
    this.bonds = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, Math.max(6, Math.round(seg * 0.6)), 1, true), new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.05, envMapIntensity: 0.3 }), bondCap);
    this.bonds.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(bondCap * 3), 3);
    this.bonds.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.bonds.frustumCulled = false;
    this.bonds.count = 0;
    this.links = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 6, 1, true), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.4, depthWrite: false, toneMapped: false }), cap * 6);
    this.links.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 6 * 3), 3);
    this.links.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.links.frustumCulled = false;
    this.links.count = 0;
    this.halos = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.22, side: THREE.BackSide, depthWrite: false, toneMapped: false }), 512);
    this.halos.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(512 * 3), 3);
    this.halos.frustumCulled = false;
    this.halos.count = 0;
    // wireframe lines
    const wg = new THREE.BufferGeometry();
    this.wPos = new Float32Array(bondCap * 6); this.wCol = new Float32Array(bondCap * 6);
    wg.setAttribute('position', new THREE.BufferAttribute(this.wPos, 3).setUsage(THREE.DynamicDrawUsage));
    wg.setAttribute('color', new THREE.BufferAttribute(this.wCol, 3).setUsage(THREE.DynamicDrawUsage));
    this.wire = new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ vertexColors: true, toneMapped: false }));
    this.wire.frustumCulled = false;
    // electron cloud sprites
    const cg = new THREE.BufferGeometry();
    this.cPos = new Float32Array(cap * 3); this.cCol = new Float32Array(cap * 4); this.cSize = new Float32Array(cap);
    cg.setAttribute('position', new THREE.BufferAttribute(this.cPos, 3).setUsage(THREE.DynamicDrawUsage));
    cg.setAttribute('aColor', new THREE.BufferAttribute(this.cCol, 4).setUsage(THREE.DynamicDrawUsage));
    cg.setAttribute('aSize', new THREE.BufferAttribute(this.cSize, 1).setUsage(THREE.DynamicDrawUsage));
    this.cloudUniforms = { uScale: { value: 500 } };
    this.clouds = new THREE.Points(cg, new THREE.ShaderMaterial({ uniforms: this.cloudUniforms, vertexShader: CLOUD_VERT, fragmentShader: CLOUD_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.clouds.frustumCulled = false;
    // velocity vectors and trails
    const vg = new THREE.BufferGeometry();
    this.vPos = new Float32Array(cap * 6);
    vg.setAttribute('position', new THREE.BufferAttribute(this.vPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.vectors = new THREE.LineSegments(vg, new THREE.LineBasicMaterial({ color: 0x40ff9e, depthTest: false, transparent: true, toneMapped: false }));
    this.vectors.renderOrder = 10;
    this.vectors.frustumCulled = false;
    this.trailCap = p.molTrailSeg;
    const trg = new THREE.BufferGeometry();
    this.tPos = new Float32Array(this.trailCap * 6); this.tCol = new Float32Array(this.trailCap * 6);
    trg.setAttribute('position', new THREE.BufferAttribute(this.tPos, 3).setUsage(THREE.DynamicDrawUsage));
    trg.setAttribute('color', new THREE.BufferAttribute(this.tCol, 3).setUsage(THREE.DynamicDrawUsage));
    this.trailLines = new THREE.LineSegments(trg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    this.trailLines.frustumCulled = false;
    // demonstration highlights (4.1): glowing atoms and bonds, additive, colours clamped to [0, 1]
    const GLOW_ATOMS = 700, GLOW_BONDS = 1400;
    this.glowAtomCap = GLOW_ATOMS; this.glowBondCap = GLOW_BONDS;
    this.glowAtoms = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), GLOW_ATOMS);
    this.glowAtoms.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(GLOW_ATOMS * 3), 3);
    this.glowAtoms.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.glowAtoms.frustumCulled = false;
    this.glowAtoms.count = 0;
    this.glowBonds = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 10, 1, true), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), GLOW_BONDS);
    this.glowBonds.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(GLOW_BONDS * 3), 3);
    this.glowBonds.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.glowBonds.frustumCulled = false;
    this.glowBonds.count = 0;
    g.add(this.atoms, this.bonds, this.links, this.halos, this.wire, this.clouds, this.vectors, this.trailLines, this.glowAtoms, this.glowBonds);
    this.trails.clear();
  }

  dispose(keepStatic = false) {
    for (const k of ['atoms', 'bonds', 'links', 'halos', 'wire', 'clouds', 'vectors', 'trailLines', 'glowAtoms', 'glowBonds']) {
      const o = this[k];
      if (!o) continue;
      this.group.remove(o);
      o.geometry.dispose();
      o.material.dispose();
      if (o.dispose) o.dispose();
      this[k] = null;
    }
    if (!keepStatic) for (const el of this.labelPool) el.remove();
  }

  // ---------------------------------------------------------------- per-frame drawing
  radiusOf(a, view) {
    const s = view.atomScale || 1;
    if (a.mol.kind === 'lj') return a.rv * 0.8 * s;
    if (view.style === 'spacefill') return a.rv * 0.95 * s;
    if (view.style === 'wireframe') return 0.12 * s;
    if (a.mol.kind === 'crystal') return Math.min(0.5, a.rv * 0.26) * s;
    return a.rv * 0.23 * s; // classic ball-and-stick proportions: bonds stay visible
  }

  update(lab, visible) {
    this.group.visible = visible;
    if (!visible || !this.atoms) { this.hideLabels(); return; }
    const sim = lab.sim, view = lab.view;
    if (sim.dirty) sim.rebuild(); // edits made while paused: keep the flat atom list (picking, labels) current
    const camera = this.host.camera;
    const b = sim.box;
    // chamber (the Interactive Demonstrations draw their own environment instead)
    const demo = lab.demo;
    const chamber = !(demo && demo.hideChamber);
    this.boxLines.visible = chamber; this.floor.visible = chamber;
    this.boxLines.scale.set(b.x, b.y, b.z);
    this.floor.scale.set(b.x, 1, b.z);
    this.floor.position.y = -b.y;
    const gaArr = this.glowAtoms.instanceColor.array, gbArr = this.glowBonds.instanceColor.array;
    let gai = 0, gbi = 0;
    const fxK = demo ? Math.max(0, Math.min(2, lab.demoOpts.fx ?? 1)) : 1;
    const glowBond = (bd, a, c, len, rad, vis) => {
      const g = (bd.glow || 0) * fxK;
      if (!(g > 0.02) || gbi >= this.glowBondCap || !(len > 1e-4)) return;
      const col = bd.glowColor || [1, 0.7, 0.35];
      const r = rad * 2.1 + 0.06;
      P.set((a.x + c.x) / 2, (a.y + c.y) / 2, (a.z + c.z) / 2);
      S.set(r, len * Math.max(0.05, vis), r);
      M.compose(P, Q, S);
      this.glowBonds.setMatrixAt(gbi, M);
      const k = Math.min(1, g) * 0.55;
      gbArr[gbi * 3] = c01(col[0] * k); gbArr[gbi * 3 + 1] = c01(col[1] * k); gbArr[gbi * 3 + 2] = c01(col[2] * k);
      gbi++;
    };
    const part = sim.partition;
    this.partition.visible = !!part;
    if (part) { this.partition.position.set(part.x, 0, 0); this.partition.scale.set(2 * b.z, 2 * b.y, 1); }

    const style = view.style;
    const sel = lab.selection;
    const measureIds = new Set(lab.measure.atoms);
    const pending = lab.pendingBond;
    const hoverId = this.hover ? this.hover.id : null;
    const T = Math.max(30, sim.targetTemperature());
    const kRef = 3 * 1.5 * KB * T;
    const hc = [0, 0, 0];
    const M = this.tmpM, Q = this.tmpQ, P = this.tmpV, S = this.tmpS;
    const aArr = this.atoms.instanceColor.array, bArr = this.bonds.instanceColor.array, lArr = this.links.instanceColor.array, hArr = this.halos.instanceColor.array;
    let ai = 0, bi = 0, li = 0, hi = 0, wi = 0, ci = 0, vi = 0;
    const showBonds = style !== 'spacefill';
    const camPos = camera.position;
    const tempColor = view.colorMode === 'temperature';

    const atomColor = (a) => {
      if (tempColor && !a.mol.frozen) {
        const ke = 0.5 * a.m * (a.vx * a.vx + a.vy * a.vy + a.vz * a.vz);
        return heat(ke / kRef, hc);
      }
      return cpkRGB(a.Z);
    };

    for (const mol of sim.molecules) {
      for (const a of mol.atoms) {
        if (ai >= this.cap) break;
        if (!Number.isFinite(a.x + a.y + a.z)) continue;
        const r = this.radiusOf(a, view);
        P.set(a.x, a.y, a.z); S.set(r, r, r); Q.identity();
        M.compose(P, Q, S);
        this.atoms.setMatrixAt(ai, M);
        const c = atomColor(a);
        aArr[ai * 3] = c01(c[0]); aArr[ai * 3 + 1] = c01(c[1]); aArr[ai * 3 + 2] = c01(c[2]);
        ai++;
        // halos: selection (cyan), measured / pending (yellow), hover (white)
        let hcol = null;
        if (measureIds.has(a.id) || pending === a.id) hcol = [1, 0.82, 0.3];
        else if (sel.has(mol.id) && mol.kind === 'molecule' && mol.atoms.length <= 80) hcol = [0.37, 0.94, 1];
        else if (hoverId === a.id) hcol = [0.7, 0.7, 0.7];
        else if (lab.selAtom === a.id) hcol = [0.6, 1, 0.75];
        if (hcol && hi < 512) {
          const hr = (style === 'wireframe' ? 0.3 : r * 1.35 + 0.08);
          S.set(hr, hr, hr);
          M.compose(P, Q, S);
          this.halos.setMatrixAt(hi, M);
          hArr[hi * 3] = hcol[0]; hArr[hi * 3 + 1] = hcol[1]; hArr[hi * 3 + 2] = hcol[2];
          hi++;
        }
        // demonstration highlight: a soft additive glow around participating atoms
        const ag = (a.glow || 0) * fxK;
        if (ag > 0.02 && gai < this.glowAtomCap) {
          const gr = (style === 'wireframe' ? 0.35 : r * 1.45 + 0.12);
          S.set(gr, gr, gr);
          M.compose(P, Q, S);
          this.glowAtoms.setMatrixAt(gai, M);
          const gc = a.glowColor || [0.4, 1, 1], k = Math.min(1, ag) * 0.3;
          gaArr[gai * 3] = c01(gc[0] * k); gaArr[gai * 3 + 1] = c01(gc[1] * k); gaArr[gai * 3 + 2] = c01(gc[2] * k);
          gai++;
        }
        if (view.clouds && ci < this.cap && mol.kind !== 'lj') {
          const col = cpkRGB(a.Z);
          this.cPos[ci * 3] = a.x; this.cPos[ci * 3 + 1] = a.y; this.cPos[ci * 3 + 2] = a.z;
          this.cCol[ci * 4] = 0.25 + col[0] * 0.5; this.cCol[ci * 4 + 1] = 0.35 + col[1] * 0.45; this.cCol[ci * 4 + 2] = 0.55 + col[2] * 0.45; this.cCol[ci * 4 + 3] = 0.22;
          this.cSize[ci] = a.rv * 2.6;
          ci++;
        }
        if (view.vectors && !a.mol.frozen && vi < this.cap) {
          const k = 0.08;
          const ex = a.x + a.vx * k, ey = a.y + a.vy * k, ez = a.z + a.vz * k;
          if (Number.isFinite(ex + ey + ez)) {
            const o = vi * 6;
            this.vPos[o] = a.x; this.vPos[o + 1] = a.y; this.vPos[o + 2] = a.z; this.vPos[o + 3] = ex; this.vPos[o + 4] = ey; this.vPos[o + 5] = ez;
            vi++;
          }
        }
      }
      // bonds (half-bonds coloured by atom) — plus bonds still forming in a reaction demo
      const drawBond = (bd) => {
        const vis = bd.vis ?? 1;
        if (vis <= 0.01) return;
        const a = bd.a, c = bd.b;
        const dx = c.x - a.x, dy = c.y - a.y, dz = c.z - a.z;
        const len = Math.hypot(dx, dy, dz);
        if (!(len > 1e-4) || !Number.isFinite(len)) return;
        if (bd.type !== 'covalent') {
          if (li >= this.cap * 6) return;
          const rad = (bd.type === 'ionic' ? 0.06 : 0.045) * vis;
          P.set((a.x + c.x) / 2, (a.y + c.y) / 2, (a.z + c.z) / 2);
          this.tmpV2 = this.tmpV2 || new THREE.Vector3();
          Q.setFromUnitVectors(Y, this.tmpV2.set(dx / len, dy / len, dz / len));
          S.set(rad, len, rad);
          M.compose(P, Q, S);
          this.links.setMatrixAt(li, M);
          const col = bd.type === 'ionic' ? [1, 0.82, 0.4] : [0.37, 0.94, 1];
          lArr[li * 3] = col[0]; lArr[li * 3 + 1] = col[1]; lArr[li * 3 + 2] = col[2];
          li++;
          glowBond(bd, a, c, len, rad, 1);
          if (style === 'wireframe' && wi < this.bondCap) {
            const o = wi * 6;
            this.wPos.set([a.x, a.y, a.z, c.x, c.y, c.z], o);
            this.wCol.set([col[0] * 0.6, col[1] * 0.6, col[2] * 0.6, col[0] * 0.6, col[1] * 0.6, col[2] * 0.6], o);
            wi++;
          }
          return;
        }
        if (!showBonds) return;
        const ca = atomColor(a).slice(), cc = atomColor(c).slice();
        if (style === 'wireframe') {
          if (wi + 2 > this.bondCap) return;
          const mx = (a.x + c.x) / 2, my = (a.y + c.y) / 2, mz = (a.z + c.z) / 2;
          let o = wi * 6;
          this.wPos.set([a.x, a.y, a.z, mx, my, mz], o); this.wCol.set([ca[0], ca[1], ca[2], ca[0], ca[1], ca[2]], o); wi++;
          o = wi * 6;
          this.wPos.set([mx, my, mz, c.x, c.y, c.z], o); this.wCol.set([cc[0], cc[1], cc[2], cc[0], cc[1], cc[2]], o); wi++;
          return;
        }
        const ux = dx / len, uy = dy / len, uz = dz / len;
        // perpendicular offset for double / triple bonds, facing the camera
        const vx = camPos.x - a.x, vy = camPos.y - a.y, vz = camPos.z - a.z;
        let px = uy * vz - uz * vy, py = uz * vx - ux * vz, pz = ux * vy - uy * vx;
        const pl = Math.hypot(px, py, pz) || 1; px /= pl; py /= pl; pz /= pl;
        const order = bd.order;
        const rad = (order === 1 ? 0.11 : order === 2 ? 0.075 : 0.062) * vis * (view.atomScale || 1) * (a.mol.kind === 'crystal' ? 0.7 : 1);
        const offs = order === 1 ? [0] : order === 2 ? [-0.11, 0.11] : [-0.16, 0, 0.16];
        this.tmpV2 = this.tmpV2 || new THREE.Vector3();
        Q.setFromUnitVectors(Y, this.tmpV2.set(ux, uy, uz));
        // a forming / breaking bond (reaction demo) is drawn shorter, growing from its midpoint
        const half = (len * vis) / 2;
        const mx = (a.x + c.x) / 2, my = (a.y + c.y) / 2, mz = (a.z + c.z) / 2;
        glowBond(bd, a, c, len, order === 1 ? 0.11 : 0.13, vis);
        for (const off of offs) {
          if (bi + 2 > this.bondCap) return;
          const ox = px * off, oy = py * off, oz = pz * off;
          // half towards atom a, coloured like a
          P.set(mx - ux * half / 2 + ox, my - uy * half / 2 + oy, mz - uz * half / 2 + oz);
          S.set(rad, Math.max(0.01, half), rad);
          M.compose(P, Q, S);
          this.bonds.setMatrixAt(bi, M);
          bArr[bi * 3] = c01(ca[0]); bArr[bi * 3 + 1] = c01(ca[1]); bArr[bi * 3 + 2] = c01(ca[2]);
          bi++;
          // half towards atom c, coloured like c
          P.set(mx + ux * half / 2 + ox, my + uy * half / 2 + oy, mz + uz * half / 2 + oz);
          M.compose(P, Q, S);
          this.bonds.setMatrixAt(bi, M);
          bArr[bi * 3] = c01(cc[0]); bArr[bi * 3 + 1] = c01(cc[1]); bArr[bi * 3 + 2] = c01(cc[2]);
          bi++;
        }
      };
      for (const bd of mol.bonds) drawBond(bd);
      // product bonds still forming in a reaction demo (their atoms still belong to the reactants)
      if (mol === sim.molecules[sim.molecules.length - 1] && lab.chem && lab.chem.extraBonds.length) {
        for (const bd of lab.chem.extraBonds) if (bd.a && bd.b) drawBond(bd);
      }
    }
    this.atoms.count = ai;
    this.atoms.instanceMatrix.needsUpdate = true;
    this.atoms.instanceColor.needsUpdate = true;
    this.bonds.count = style === 'wireframe' ? 0 : bi;
    this.bonds.instanceMatrix.needsUpdate = true;
    this.bonds.instanceColor.needsUpdate = true;
    this.links.count = style === 'wireframe' ? 0 : li;
    this.links.instanceMatrix.needsUpdate = true;
    this.links.instanceColor.needsUpdate = true;
    this.halos.count = hi;
    this.halos.instanceMatrix.needsUpdate = true;
    this.halos.instanceColor.needsUpdate = true;
    this.glowAtoms.count = gai;
    this.glowAtoms.instanceMatrix.needsUpdate = true;
    this.glowAtoms.instanceColor.needsUpdate = true;
    this.glowBonds.count = gbi;
    this.glowBonds.instanceMatrix.needsUpdate = true;
    this.glowBonds.instanceColor.needsUpdate = true;
    const wg = this.wire.geometry;
    this.wire.visible = style === 'wireframe';
    wg.setDrawRange(0, wi * 2);
    wg.attributes.position.needsUpdate = true;
    wg.attributes.color.needsUpdate = true;
    this.clouds.visible = view.clouds && ci > 0;
    const cg = this.clouds.geometry;
    cg.setDrawRange(0, ci);
    cg.attributes.position.needsUpdate = true; cg.attributes.aColor.needsUpdate = true; cg.attributes.aSize.needsUpdate = true;
    if (this.host.dynamic) this.cloudUniforms.uScale.value = this.host.dynamic.pointsUniforms.uScale.value;
    this.vectors.visible = view.vectors && vi > 0;
    this.vectors.geometry.setDrawRange(0, vi * 2);
    this.vectors.geometry.attributes.position.needsUpdate = true;

    this.updateTrails(lab);
    this.updateMeasure(lab);
    this.updateAim(lab);
    this.updateLabels(lab);
  }

  updateTrails(lab) {
    const sim = lab.sim, len = lab.view.trails | 0;
    if (lab.trailReset !== this.trailResetSeen) { this.trails.clear(); this.trailResetSeen = lab.trailReset; }
    if (len < 2) { this.trailLines.visible = false; return; }
    const mobile = sim.atoms.filter((a) => !a.mol.frozen);
    let list = mobile;
    if (mobile.length > 250) list = mobile.filter((a) => lab.selection.has(a.mol.id) || a.mol.launched || a.mol.tag === 'brownian').slice(0, 300);
    const advanced = sim.time !== this.trailT;
    this.trailT = sim.time;
    const live = new Set();
    let si = 0;
    const P = this.tPos, C = this.tCol, cap = this.trailCap;
    for (const a of list) {
      live.add(a.id);
      let tr = this.trails.get(a.id);
      if (!tr || tr.buf.length !== len * 3) { tr = { buf: new Float32Array(len * 3), head: 0, n: 0 }; this.trails.set(a.id, tr); }
      if (advanced && Number.isFinite(a.x + a.y + a.z)) {
        tr.buf[tr.head * 3] = a.x; tr.buf[tr.head * 3 + 1] = a.y; tr.buf[tr.head * 3 + 2] = a.z;
        tr.head = (tr.head + 1) % len; tr.n = Math.min(len, tr.n + 1);
      }
      const col = a.mol.tag === 'brownian' ? [1, 0.8, 0.3] : cpkRGB(a.Z);
      for (let j = 1; j < tr.n && si < cap; j++) {
        const i0 = (tr.head - tr.n + j - 1 + len * 2) % len, i1 = (tr.head - tr.n + j + len * 2) % len;
        const k0 = (j - 1) / tr.n, k1 = j / tr.n;
        const o = si * 6;
        P[o] = tr.buf[i0 * 3]; P[o + 1] = tr.buf[i0 * 3 + 1]; P[o + 2] = tr.buf[i0 * 3 + 2];
        P[o + 3] = tr.buf[i1 * 3]; P[o + 4] = tr.buf[i1 * 3 + 1]; P[o + 5] = tr.buf[i1 * 3 + 2];
        C[o] = col[0] * k0 * 0.8; C[o + 1] = col[1] * k0 * 0.8; C[o + 2] = col[2] * k0 * 0.8;
        C[o + 3] = col[0] * k1 * 0.8; C[o + 4] = col[1] * k1 * 0.8; C[o + 5] = col[2] * k1 * 0.8;
        si++;
      }
    }
    if (this.trails.size > live.size * 2 + 50) for (const id of [...this.trails.keys()]) if (!live.has(id)) this.trails.delete(id);
    this.trailLines.visible = si > 0;
    const g = this.trailLines.geometry;
    g.setDrawRange(0, si * 2);
    g.attributes.position.needsUpdate = true;
    g.attributes.color.needsUpdate = true;
  }

  updateMeasure(lab) {
    const info = lab.measureInfo();
    const line = this.measureLine;
    if (!info || info.atoms.length < 2) { line.visible = false; return; }
    const arr = line.geometry.attributes.position.array;
    info.atoms.forEach((a, i) => { arr[i * 3] = fin(a.x); arr[i * 3 + 1] = fin(a.y); arr[i * 3 + 2] = fin(a.z); });
    line.geometry.setDrawRange(0, info.atoms.length);
    line.geometry.attributes.position.needsUpdate = true;
    line.visible = true;
  }

  updateAim(lab) {
    const show = lab.tool === 'aim' || lab.launcher.aimMode === 'target' && lab.tool === 'aim';
    this.traj.visible = show; this.originMark.visible = show; this.targetMark.visible = show && lab.aim.valid;
    if (!show) return;
    if (!lab.aim.camPos) { const c = this.host.camera.position; lab.setAimPoint(lab.aim.point, [c.x, c.y, c.z]); }
    const pts = lab.trajectory(90);
    const arr = this.traj.geometry.attributes.position.array;
    let n = 0;
    for (const p of pts) { if (n >= 100) break; arr[n * 3] = fin(p[0]); arr[n * 3 + 1] = fin(p[1]); arr[n * 3 + 2] = fin(p[2]); n++; }
    this.traj.geometry.setDrawRange(0, n);
    this.traj.geometry.attributes.position.needsUpdate = true;
    this.traj.computeLineDistances();
    const o = lab.aim.origin;
    this.originMark.position.set(fin(o[0]), fin(o[1]), fin(o[2]));
    this.originMark.quaternion.copy(this.host.camera.quaternion);
    let t = lab.aim.point;
    if (lab.launcher.aimMode === 'target') { const m = lab.sim.findMolecule(lab.launcher.targetId); if (m) t = centerOfMass(m.atoms); }
    this.targetMark.position.set(fin(t[0]), fin(t[1]), fin(t[2]));
    this.targetMark.quaternion.copy(this.host.camera.quaternion);
  }

  // ---------------------------------------------------------------- labels (element, bond length, bond angle, measurement)
  hideLabels(from = 0) { for (let i = from; i < this.labelPool.length; i++) if (this.labelPool[i].style.display !== 'none') this.labelPool[i].style.display = 'none'; }

  updateLabels(lab) {
    const layer = this.host.labelLayer;
    if (!layer) return;
    const view = lab.view, sim = lab.sim;
    const cam = this.host.camera;
    const w = this.host.container.clientWidth, h = this.host.container.clientHeight;
    const items = [];
    const cp = cam.position;
    const d2 = (x, y, z) => (x - cp.x) ** 2 + (y - cp.y) ** 2 + (z - cp.z) ** 2;
    if (view.labels) {
      const cands = [];
      for (const a of sim.atoms) cands.push([d2(a.x, a.y, a.z), a]);
      cands.sort((p, q) => p[0] - q[0]);
      for (const [, a] of cands.slice(0, 90)) items.push({ x: a.x, y: a.y + this.radiusOf(a, view) + 0.25, z: a.z, text: symbolOf(a.Z) + superscriptCharge(a.charge), cls: 'mol-label' });
    }
    const focus = lab.selection.size ? sim.molecules.filter((m) => lab.selection.has(m.id)) : sim.molecules.length <= 12 ? sim.molecules : [];
    if (view.lengthLabels) {
      const cands = [];
      for (const m of focus) for (const b of m.bonds) if (b.type !== 'lattice' || focus.length === 1) cands.push([d2((b.a.x + b.b.x) / 2, (b.a.y + b.b.y) / 2, (b.a.z + b.b.z) / 2), b]);
      cands.sort((p, q) => p[0] - q[0]);
      for (const [, b] of cands.slice(0, 60)) items.push({ x: (b.a.x + b.b.x) / 2, y: (b.a.y + b.b.y) / 2, z: (b.a.z + b.b.z) / 2, text: `${distance(b.a, b.b).toFixed(2)} Å`, cls: 'mol-label len' });
    }
    if (view.angleLabels) {
      const cands = [];
      for (const m of focus) for (const g of m.angles) cands.push([d2(g.b.x, g.b.y, g.b.z), g]);
      cands.sort((p, q) => p[0] - q[0]);
      for (const [, g] of cands.slice(0, 40)) {
        const mx = (g.a.x + g.c.x) / 2 * 0.35 + g.b.x * 0.65, my = (g.a.y + g.c.y) / 2 * 0.35 + g.b.y * 0.65, mz = (g.a.z + g.c.z) / 2 * 0.35 + g.b.z * 0.65;
        items.push({ x: mx, y: my, z: mz, text: `${angleDeg(g.a, g.b, g.c).toFixed(1)}°`, cls: 'mol-label ang' });
      }
    }
    const info = lab.measureInfo();
    if (info && info.atoms.length >= 2) {
      const at = info.kind === 'angle' ? info.atoms[1] : { x: (info.atoms[0].x + info.atoms[1].x) / 2, y: (info.atoms[0].y + info.atoms[1].y) / 2, z: (info.atoms[0].z + info.atoms[1].z) / 2 };
      items.push({ x: at.x, y: at.y + 0.6, z: at.z, text: info.kind === 'angle' ? `∠ ${info.value.toFixed(1)}°` : `${info.value.toFixed(3)} Å`, cls: 'mol-label measure' });
    }
    let used = 0;
    const v = this.tmpV;
    for (const it of items) {
      if (!Number.isFinite(it.x + it.y + it.z)) continue;
      v.set(it.x, it.y, it.z).project(cam);
      if (v.z >= 1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05) continue;
      let el = this.labelPool[used];
      if (!el) { el = document.createElement('span'); layer.appendChild(el); this.labelPool.push(el); }
      if (el.className !== it.cls) el.className = it.cls;
      if (el.textContent !== it.text) el.textContent = it.text;
      el.style.transform = `translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px) translate(-50%, -100%)`;
      el.style.display = 'block';
      used++;
    }
    this.hideLabels(used);
    this.labelCount = used;
  }

  // ---------------------------------------------------------------- picking
  pickAtom(ndc, lab) {
    const host = this.host;
    host.raycaster.setFromCamera(ndc, host.camera);
    const ray = host.raycaster.ray;
    const o = ray.origin, d = ray.direction;
    let best = null, bestT = Infinity;
    for (const a of lab.sim.atoms) {
      const R = Math.max(0.3, this.radiusOf(a, lab.view));
      const ox = a.x - o.x, oy = a.y - o.y, oz = a.z - o.z;
      const tca = ox * d.x + oy * d.y + oz * d.z;
      if (tca < 0) continue;
      const d2 = ox * ox + oy * oy + oz * oz - tca * tca;
      if (d2 > R * R) continue;
      const t = tca - Math.sqrt(R * R - d2);
      if (t < bestT) { bestT = t; best = a; }
    }
    return best;
  }

  pickBond(ndc, lab) {
    const host = this.host;
    host.raycaster.setFromCamera(ndc, host.camera);
    const ray = host.raycaster.ray;
    const v0 = new THREE.Vector3(), v1 = new THREE.Vector3(), onRay = new THREE.Vector3();
    let best = null, bestD = 0.09;
    for (const m of lab.sim.molecules) {
      for (const b of m.bonds) {
        v0.set(b.a.x, b.a.y, b.a.z); v1.set(b.b.x, b.b.y, b.b.z);
        const d2 = ray.distanceSqToSegment(v0, v1, onRay);
        if (d2 < bestD) { bestD = d2; best = b; }
      }
    }
    return best;
  }

  planePoint(ndc, through) {
    const host = this.host;
    host.raycaster.setFromCamera(ndc, host.camera);
    const n = new THREE.Vector3();
    host.camera.getWorldDirection(n);
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(n, through);
    const out = new THREE.Vector3();
    return host.raycaster.ray.intersectPlane(plane, out) ? out : null;
  }

  // ---------------------------------------------------------------- pointer tools (return true when the event was used)
  onPointerDown(ev, ndc, lab) {
    const hit = this.pickAtom(ndc, lab);
    this.press = { x: ev.clientX, y: ev.clientY, hit, shift: ev.shiftKey, alt: ev.altKey, ndc };
    const tool = lab.tool;
    if (tool === 'select' && hit && !(hit.mol.kind === 'crystal')) {
      if (!lab.selection.has(hit.mol.id)) { if (ev.shiftKey) lab.selection.add(hit.mol.id); else { lab.selection.clear(); lab.selection.add(hit.mol.id); } this.press.justSelected = true; }
      const mols = lab.selected().filter((m) => m.kind !== 'crystal');
      const through = new THREE.Vector3(hit.x, hit.y, hit.z);
      this.drag = { mode: ev.altKey ? 'rotate' : 'move', mols, through, last: this.planePoint(ndc, through), moved: false, undo: false, px: ev.clientX, py: ev.clientY };
      this.host.controls.enabled = false;
      lab.inspectAtom(hit);
      lab.notify();
      return true;
    }
    if (tool === 'atom' && hit && !hit.mol.frozen) {
      const through = new THREE.Vector3(hit.x, hit.y, hit.z);
      const p = this.planePoint(ndc, through);
      this.drag = { mode: 'atom', atom: hit, through, offset: p ? through.clone().sub(p) : new THREE.Vector3(), moved: false, undo: false, px: ev.clientX, py: ev.clientY };
      this.host.controls.enabled = false;
      return true;
    }
    return false;
  }

  onPointerMove(ev, ndc, lab) {
    const dr = this.drag;
    if (dr) {
      if (!dr.moved && Math.hypot(ev.clientX - dr.px, ev.clientY - dr.py) < 4) return true;
      if (!dr.undo) { lab.pushUndo(); dr.undo = true; }
      dr.moved = true;
      if (dr.mode === 'move') {
        const p = this.planePoint(ndc, dr.through);
        if (p && dr.last) { lab.translateMolecules(dr.mols, [p.x - dr.last.x, p.y - dr.last.y, p.z - dr.last.z]); dr.through.add(p.clone().sub(dr.last)); dr.last = p; }
      } else if (dr.mode === 'rotate') {
        const cam = this.host.camera;
        const up = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion);
        const right = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion);
        const dx = ev.clientX - dr.px, dy = ev.clientY - dr.py;
        dr.px = ev.clientX; dr.py = ev.clientY;
        lab.rotateMolecules(dr.mols, [up.x, up.y, up.z], dx * 0.012);
        lab.rotateMolecules(dr.mols, [right.x, right.y, right.z], dy * 0.012);
      } else if (dr.mode === 'atom') {
        const p = this.planePoint(ndc, dr.through);
        if (p) { p.add(dr.offset); lab.moveAtom(dr.atom, [p.x, p.y, p.z]); }
      }
      return true;
    }
    if (ev.buttons === 0) {
      const h = this.pickAtom(ndc, lab);
      this.hover = h;
      if (lab.tool === 'aim') {
        const target = this.host.controls.target;
        const p = h ? new THREE.Vector3(h.x, h.y, h.z) : this.planePoint(ndc, target);
        if (p) { const c = this.host.camera.position; lab.setAimPoint([p.x, p.y, p.z], [c.x, c.y, c.z]); }
      }
      this.host.renderer.domElement.style.cursor = lab.tool === 'aim' ? 'crosshair' : h ? 'pointer' : lab.tool === 'atom' ? 'copy' : '';
    }
    return false;
  }

  onPointerUp(ev, ndc, lab) {
    const pr = this.press;
    this.press = null;
    const dr = this.drag;
    if (dr) {
      this.drag = null;
      this.host.controls.enabled = true;
      if (dr.moved) { lab.notify(); return true; }
      if (pr) this.click(pr, ndc, lab, dr);
      return true;
    }
    if (!pr) return false;
    if (Math.hypot(ev.clientX - pr.x, ev.clientY - pr.y) > 5) return false; // that was an orbit drag
    return this.click(pr, ndc, lab, null);
  }

  click(pr, ndc, lab, dr) {
    const hit = pr.hit;
    switch (lab.tool) {
      case 'select':
        if (hit) {
          if (pr.shift && !pr.justSelected) lab.toggleSelect(hit.mol.id);
          else if (!pr.shift && !pr.justSelected) { lab.selection.clear(); lab.selection.add(hit.mol.id); lab.notify(); }
          if (hit.mol.kind === 'crystal') { lab.select(hit.mol.id); }
          lab.inspectAtom(hit);
          lab.notify();
          return true;
        }
        if (!pr.shift && lab.selection.size) { lab.clearSelection(); return true; }
        return false;
      case 'atom': {
        if (hit && !hit.mol.frozen) { lab.growFrom(hit); return true; }
        const p = this.planePoint(pr.ndc, this.host.controls.target);
        if (p) { lab.placeAtom([p.x, p.y, p.z]); return true; }
        return false;
      }
      case 'bond': lab.bondClick(hit); return true;
      case 'erase': {
        if (hit) { lab.eraseAtom(hit); return true; }
        const b = this.pickBond(pr.ndc, lab);
        if (b) { lab.eraseBond(b); return true; }
        return false;
      }
      case 'measure': lab.measureClick(hit); return true;
      case 'aim': lab.launch(); return true;
      default: return false;
    }
  }

  /** Double-click: fly the camera to a molecule. */
  focusAt(ndc, lab) {
    const hit = this.pickAtom(ndc, lab);
    if (!hit) return false;
    let r = 1;
    const c = centerOfMass(hit.mol.atoms);
    for (const a of hit.mol.atoms) r = Math.max(r, Math.hypot(a.x - c[0], a.y - c[1], a.z - c[2]) + a.rv * 0.5);
    this.host.frameAt(c, r);
    return true;
  }
}
