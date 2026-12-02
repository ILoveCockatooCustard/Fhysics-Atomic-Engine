// Environments of the Chemistry Workshop demonstrations (4.1): the chloroplast, the cell with its
// mitochondrion, the beaker (with burette, divider, seed thread, hot plate, stirrer), the liquid
// surface for evaporation, and the energy source of each Reaction Laboratory demonstration (burner,
// spirit lamp, spark igniter, iron catalyst, UV lamp, sunlight, electrodes, storm cloud, sodium glow).
// Also draws a demonstration's extra links (lattice attractions, ion pairs, hydrogen bonds) and its
// text labels. Everything is illustrative scenery; sizes are not to scale.
//
// All materials use fixed, finite colours with opacity ≤ 1, so nothing here can feed NaN / Infinity
// into the bloom chain.

import * as THREE from 'three';

const MAX_LINK_SEG = 1400;
const c01 = (v) => (Number.isFinite(v) ? (v > 0 ? (v < 1 ? v : 1) : 0) : 0);
const ok3 = (p) => Array.isArray(p) && p.length === 3 && Number.isFinite(p[0] + p[1] + p[2]);

function glass(opacity = 0.07, color = 0x9fe8ff) {
  return new THREE.MeshStandardMaterial({ color, transparent: true, opacity, roughness: 0.4, metalness: 0, side: THREE.DoubleSide, depthWrite: false });
}
function additive(color, opacity) {
  return new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
}

export class ChemEnv {
  constructor(host) {
    this.host = host;
    this.group = new THREE.Group();
    this.group.visible = false;
    host.scene.add(this.group);
    this.props = {};
    this.labelPool = [];
    this.t = 0;
    const lg = new THREE.BufferGeometry();
    this.lpos = new Float32Array(MAX_LINK_SEG * 6); this.lcol = new Float32Array(MAX_LINK_SEG * 6);
    lg.setAttribute('position', new THREE.BufferAttribute(this.lpos, 3).setUsage(THREE.DynamicDrawUsage));
    lg.setAttribute('color', new THREE.BufferAttribute(this.lcol, 3).setUsage(THREE.DynamicDrawUsage));
    this.links = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    this.links.frustumCulled = false;
    this.links.renderOrder = 6;
    host.scene.add(this.links);
  }

  /** Build (once) the prop group for an environment type. */
  prop(type) {
    if (this.props[type] !== undefined) return this.props[type];
    const b = BUILDERS[type];
    const p = b ? b() : null;
    if (p) { p.group.visible = false; this.group.add(p.group); }
    this.props[type] = p;
    return p;
  }

  update(demo, visible, dt) {
    this.t += dt;
    const show = visible && !!demo && !!demo.env;
    this.group.visible = show;
    if (!show) { for (const p of Object.values(this.props)) if (p) p.group.visible = false; this.links.visible = false; this.hideLabels(); return; }
    const env = demo.env;
    for (const [k, p] of Object.entries(this.props)) if (p) p.group.visible = k === env.type;
    const p = this.prop(env.type);
    if (p) {
      p.group.visible = true;
      const c = ok3(env.center) ? env.center : [0, 0, 0];
      p.group.position.set(c[0], c[1], c[2]);
      p.update(env.params || {}, this.t, c);
    }
    this.updateLinks(env.links || []);
    this.updateLabels(env.labels || []);
  }

  updateLinks(list) {
    let si = 0;
    const P = this.lpos, C = this.lcol;
    for (const l of list) {
      const a = l.a, b = l.b;
      if (!a || !b || !Number.isFinite(a.x + a.y + a.z + b.x + b.y + b.z)) continue;
      const g = c01(l.glow ?? 0.5), col = l.color || [1, 0.8, 0.4];
      const pieces = l.dashed ? [[0.1, 0.3], [0.42, 0.58], [0.7, 0.9]] : [[0, 1]];
      for (const [u, v] of pieces) {
        if (si >= MAX_LINK_SEG) break;
        P.set([a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u, a.z + (b.z - a.z) * u, a.x + (b.x - a.x) * v, a.y + (b.y - a.y) * v, a.z + (b.z - a.z) * v], si * 6);
        C.set([col[0] * g, col[1] * g, col[2] * g, col[0] * g, col[1] * g, col[2] * g].map(c01), si * 6);
        si++;
      }
    }
    const geo = this.links.geometry;
    geo.setDrawRange(0, si * 2);
    geo.attributes.position.needsUpdate = true; geo.attributes.color.needsUpdate = true;
    this.links.visible = si > 0;
  }

  hideLabels() { for (const el of this.labelPool) if (el.style.display !== 'none') el.style.display = 'none'; }

  updateLabels(list) {
    const layer = this.host.labelLayer;
    if (!layer) return;
    const cam = this.host.camera;
    const w = this.host.container.clientWidth, h = this.host.container.clientHeight;
    const v = new THREE.Vector3();
    let used = 0;
    for (const it of list.slice(0, 12)) {
      if (!ok3(it.at)) continue;
      v.set(it.at[0], it.at[1], it.at[2]).project(cam);
      if (v.z >= 1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05) continue;
      let el = this.labelPool[used];
      if (!el) { el = document.createElement('span'); el.className = 'env-label'; layer.appendChild(el); this.labelPool.push(el); }
      const text = String(it.text).slice(0, 60);
      if (el.textContent !== text) el.textContent = text;
      el.style.transform = `translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px) translate(-50%, -50%)`;
      el.style.display = 'block';
      used++;
    }
    for (let i = used; i < this.labelPool.length; i++) if (this.labelPool[i].style.display !== 'none') this.labelPool[i].style.display = 'none';
  }

  dispose() {
    this.host.scene.remove(this.group);
    this.host.scene.remove(this.links);
    this.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
    this.links.geometry.dispose(); this.links.material.dispose();
    for (const el of this.labelPool) el.remove();
  }
}

// ---------------------------------------------------------------- prop builders
const flick = (t, s = 1) => 0.85 + 0.15 * Math.sin(t * 13 * s) * Math.sin(t * 7.3 * s + 1.3);

function flameProp(spirit = false) {
  const group = new THREE.Group();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(spirit ? 2.2 : 0.8, spirit ? 2.4 : 1.1, spirit ? 2.2 : 4, 24), new THREE.MeshStandardMaterial({ color: spirit ? 0x88aacc : 0x6d7380, metalness: spirit ? 0.1 : 0.7, roughness: 0.35, transparent: spirit, opacity: spirit ? 0.55 : 1 }));
  base.position.y = spirit ? -8.2 : -9.2;
  const outer = new THREE.Mesh(new THREE.ConeGeometry(1.5, 4.8, 28, 1, true), additive(spirit ? 0xffb040 : 0x3f7bff, 0.3));
  const inner = new THREE.Mesh(new THREE.ConeGeometry(0.7, 2.4, 24, 1, true), additive(spirit ? 0xffe9a0 : 0x9fe8ff, 0.45));
  outer.position.y = -4.9; inner.position.y = -5.9;
  group.add(base, outer, inner);
  return {
    group,
    update(P, t) {
      const f = (P.flame ?? 1) * flick(t);
      outer.scale.set(f, 0.9 + 0.25 * f, f); inner.scale.set(f, 0.8 + 0.3 * f, f);
      outer.material.opacity = 0.18 + 0.18 * f; inner.material.opacity = 0.28 + 0.2 * f;
    },
  };
}

const BUILDERS = {
  burner: () => flameProp(false),
  lamp: () => flameProp(true),
  spark: () => {
    const group = new THREE.Group();
    const m = new THREE.MeshStandardMaterial({ color: 0x9aa3b0, metalness: 0.8, roughness: 0.3 });
    const a = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 3.5, 10), m), b = a.clone();
    a.rotation.z = Math.PI / 2; b.rotation.z = Math.PI / 2;
    a.position.set(-8.6, -1.5, 0); b.position.set(-4.4, -1.5, 0);
    const glow = new THREE.Mesh(new THREE.SphereGeometry(0.6, 16, 12), additive(0xbfe0ff, 0));
    glow.position.set(-6.5, -1.5, 0);
    group.add(a, b, glow);
    return { group, update(P, t) { glow.material.opacity = c01((P.flash ?? 0) * 0.9 + (P.active ? 0.15 * (0.5 + 0.5 * Math.sin(t * 40)) : 0)); } };
  },
  catalyst: () => {
    const group = new THREE.Group();
    const plate = new THREE.Mesh(new THREE.BoxGeometry(18, 0.7, 14), new THREE.MeshStandardMaterial({ color: 0x7c828c, metalness: 0.85, roughness: 0.35, emissive: 0xff5a1a, emissiveIntensity: 0 }));
    plate.position.y = -3.4;
    const grid = new THREE.GridHelper(17, 17, 0xffa060, 0xff7a30);
    grid.material.transparent = true; grid.material.opacity = 0.2; grid.material.toneMapped = false;
    grid.position.y = -3.0;
    group.add(plate, grid);
    return {
      group,
      update(P) {
        const on = P.catalyst !== false;
        plate.visible = on; grid.visible = on;
        const g = c01(P.glow ?? 0.3);
        plate.material.emissiveIntensity = 0.12 + 0.35 * g;
        grid.material.opacity = 0.12 + 0.4 * g;
      },
    };
  },
  uv: () => {
    const group = new THREE.Group();
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(8, 0.8, 2.2), new THREE.MeshStandardMaterial({ color: 0x4a4f63, metalness: 0.5, roughness: 0.4, emissive: 0x8a5cff, emissiveIntensity: 0.4 }));
    lamp.position.y = 8.4;
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 9, 14, 32, 1, true), additive(0x9a70ff, 0.06));
    beam.position.y = 1.2;
    group.add(lamp, beam);
    return { group, update(P, t) { const b = c01((P.beam ?? 0) / 2); beam.material.opacity = 0.02 + 0.09 * b * flick(t, 0.3); lamp.material.emissiveIntensity = 0.2 + 1.2 * b; } };
  },
  sunlight: () => {
    const group = new THREE.Group();
    const sun = new THREE.Mesh(new THREE.SphereGeometry(1.4, 24, 16), new THREE.MeshBasicMaterial({ color: 0xfff0a0, toneMapped: false }));
    sun.position.set(7, 8.5, 4);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 7, 12, 32, 1, true), additive(0xffd060, 0.07));
    beam.position.set(3.5, 3.6, 2);
    beam.lookAt(new THREE.Vector3(0, 0, 0)); beam.rotateX(Math.PI / 2);
    group.add(sun, beam);
    return { group, update(P, t) { const b = c01((P.beam ?? 0.5) / 2); beam.material.opacity = 0.02 + 0.1 * b * flick(t, 0.2); sun.scale.setScalar(0.8 + 0.4 * b); } };
  },
  electrodes: () => {
    const group = new THREE.Group();
    const mk = (x, color) => { const r = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 12, 16), new THREE.MeshStandardMaterial({ color: 0x9098a6, metalness: 0.8, roughness: 0.3, emissive: color, emissiveIntensity: 0.1 })); r.position.set(x, -2.5, 0); return r; };
    const neg = mk(-8.6, 0x3a7bff), pos = mk(8.6, 0xff4a3a);
    const wire = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-8.6, 3.5, 0), new THREE.Vector3(-8.6, 7.5, 0), new THREE.Vector3(8.6, 7.5, 0), new THREE.Vector3(8.6, 3.5, 0)]), new THREE.LineBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.5, toneMapped: false }));
    const battery = new THREE.Mesh(new THREE.BoxGeometry(3, 1.4, 1.4), new THREE.MeshStandardMaterial({ color: 0x30363f, metalness: 0.4, roughness: 0.5 }));
    battery.position.set(0, 7.5, 0);
    group.add(neg, pos, wire, battery);
    return { group, update(P, t) { const c = c01((P.current ?? 0) / 2); neg.material.emissiveIntensity = 0.1 + 0.9 * c; pos.material.emissiveIntensity = 0.1 + 0.9 * c; wire.material.opacity = 0.25 + 0.6 * c * (0.7 + 0.3 * Math.sin(t * 9)); } };
  },
  lightning: () => {
    const group = new THREE.Group();
    const cloudMat = new THREE.MeshStandardMaterial({ color: 0x3a4152, roughness: 1, transparent: true, opacity: 0.85, emissive: 0xc8d0ff, emissiveIntensity: 0 });
    for (const [x, y, z, r] of [[0, 9.5, -1, 2.6], [2.6, 9.2, 0.2, 2.1], [-2.4, 9.3, 0.4, 2.2], [1, 10.2, 1, 1.9], [4.4, 9.6, -0.6, 1.7]]) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(r, 18, 12), cloudMat); s.position.set(x, y, z); s.scale.y = 0.6; group.add(s);
    }
    return { group, update(P) { cloudMat.emissiveIntensity = 1.4 * c01(P.flash ?? 0); } };
  },
  sodium: () => {
    const group = new THREE.Group();
    const glow = new THREE.Mesh(new THREE.SphereGeometry(6, 32, 20), additive(0xffc24a, 0));
    group.add(glow);
    return { group, update(P, t) { glow.material.opacity = 0.16 * c01(P.glow ?? 0) * flick(t, 0.5); } };
  },
  none: () => null,

  chloroplast: () => {
    const group = new THREE.Group();
    const outer = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 28), glass(0.09, 0x6fe08a));
    const inner = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 24), glass(0.05, 0x9cff9c));
    const grana = [];
    const granaMat = new THREE.MeshStandardMaterial({ color: 0x1f8a3a, roughness: 0.55, emissive: 0x2bd14f, emissiveIntensity: 0.15 });
    const disc = new THREE.CylinderGeometry(2.1, 2.1, 0.3, 30);
    for (let g = 0; g < 3; g++) {
      const st = new THREE.Group();
      for (let i = 0; i < 6; i++) { const d = new THREE.Mesh(disc, granaMat); d.position.y = -1.05 + i * 0.42; st.add(d); }
      grana.push(st); group.add(st);
    }
    const lamella = new THREE.Mesh(new THREE.BoxGeometry(1, 0.12, 1.2), granaMat);
    const lam2 = lamella.clone();
    group.add(lamella, lam2);
    const sun = new THREE.Mesh(new THREE.SphereGeometry(1.6, 24, 16), new THREE.MeshBasicMaterial({ color: 0xfff0a0, toneMapped: false }));
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 10, 1, 32, 1, true), additive(0xffd860, 0.06));
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(4.4, 0.09, 8, 64), additive(0xffd166, 0));
    const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.9, 12), additive(0xffd166, 0));
    group.add(outer, inner, sun, beam, wheel, arrow);
    return {
      group,
      update(P, t, c) {
        const sh = P.shell || { c: [0, -1.5, 0], r: [15.5, 8.5, 10] };
        outer.position.set(sh.c[0] - c[0], sh.c[1] - c[1], sh.c[2] - c[2]); outer.scale.set(sh.r[0], sh.r[1], sh.r[2]);
        inner.position.copy(outer.position); inner.scale.set(sh.r[0] * 0.94, sh.r[1] * 0.92, sh.r[2] * 0.93);
        (P.grana || []).forEach((g, i) => { if (grana[i]) grana[i].position.set(g[0] - c[0], g[1] - c[1], g[2] - c[2]); });
        if (P.grana && P.grana.length >= 3) {
          const [g0, g1, g2] = P.grana;
          const place = (m, a, b) => { m.position.set((a[0] + b[0]) / 2 - c[0], (a[1] + b[1]) / 2 - c[1], (a[2] + b[2]) / 2 - c[2]); const d = Math.hypot(b[0] - a[0], b[2] - a[2]); m.scale.set(d, 1, 1); m.rotation.y = -Math.atan2(b[2] - a[2], b[0] - a[0]); };
          place(lamella, g0, g1); place(lam2, g1, g2);
        }
        const a = c01((P.absorb ?? 0.5) / 2);
        granaMat.emissiveIntensity = 0.1 + 0.6 * a * (0.8 + 0.2 * Math.sin(t * 6));
        const S = P.sun || [10, 15, 8];
        sun.position.set(S[0] - c[0], S[1] - c[1], S[2] - c[2]);
        const L = c01((P.light ?? 1) / 2);
        sun.scale.setScalar(0.6 + 0.6 * L);
        const mid = new THREE.Vector3((S[0]) / 2 - c[0], (S[1] - 3) / 2 - c[1], S[2] / 2 - c[2]);
        beam.position.copy(mid);
        const len = Math.hypot(S[0], S[1] + 3, S[2]);
        beam.scale.set(1, len, 1);
        beam.lookAt(new THREE.Vector3(S[0] - c[0], S[1] - c[1], S[2] - c[2])); beam.rotateX(Math.PI / 2);
        beam.material.opacity = 0.015 + 0.08 * L * flick(t, 0.2);
        const A = P.assembly || [0, 2, -1];
        wheel.position.set(A[0] - c[0], A[1] - c[1], A[2] - c[2]); wheel.rotation.x = Math.PI / 2;
        wheel.material.opacity = 0.35 * c01(P.cycle ?? 0);
        const ang = t * 1.6;
        arrow.position.set(A[0] - c[0] + Math.cos(ang) * 4.4, A[1] - c[1], A[2] - c[2] + Math.sin(ang) * 4.4);
        arrow.rotation.set(0, -ang, Math.PI / 2);
        arrow.material.opacity = 0.6 * c01(P.cycle ?? 0);
      },
    };
  },

  cell: () => {
    const group = new THREE.Group();
    const membrane = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 28), glass(0.06, 0xffb3a0));
    const heads = new THREE.BufferGeometry();
    const N = 900, hp = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) { const z = 1 - (2 * (i + 0.5)) / N, r = Math.sqrt(1 - z * z), th = i * 2.39996; hp.set([r * Math.cos(th), z, r * Math.sin(th)], i * 3); }
    heads.setAttribute('position', new THREE.BufferAttribute(hp, 3));
    const dots = new THREE.Points(heads, new THREE.PointsMaterial({ color: 0xffc08a, size: 0.15, transparent: true, opacity: 0.5, depthWrite: false }));
    const transporter = new THREE.Mesh(new THREE.TorusGeometry(1.4, 0.35, 12, 28), new THREE.MeshStandardMaterial({ color: 0x55c3ff, roughness: 0.4, emissive: 0x2277cc, emissiveIntensity: 0.3 }));
    transporter.rotation.y = Math.PI / 2;
    const mito = new THREE.Group();
    const shell = new THREE.Mesh(new THREE.CapsuleGeometry(2.4, 6.2, 10, 28), new THREE.MeshStandardMaterial({ color: 0xff8a4a, transparent: true, opacity: 0.18, roughness: 0.4, side: THREE.DoubleSide, depthWrite: false }));
    shell.rotation.z = Math.PI / 2; shell.scale.set(1, 1, 0.7);
    const cristaeMat = new THREE.MeshStandardMaterial({ color: 0xffa060, roughness: 0.5, emissive: 0xff7a30, emissiveIntensity: 0.1, transparent: true, opacity: 0.7 });
    for (let i = 0; i < 6; i++) { const c = new THREE.Mesh(new THREE.BoxGeometry(0.16, 3.2, 2.2), cristaeMat); c.position.set(-3.6 + i * 1.45, i % 2 ? 0.55 : -0.55, 0); mito.add(c); }
    mito.add(shell);
    group.add(membrane, dots, transporter, mito);
    return {
      group,
      update(P, t, c) {
        const R = P.cell || [16, 10.5, 11];
        membrane.scale.set(R[0], R[1], R[2]); dots.scale.set(R[0], R[1], R[2]);
        membrane.position.set(-c[0], -c[1], -c[2]); dots.position.copy(membrane.position);
        const M = P.mito || [5, -2.5, 0];
        mito.position.set(M[0] - c[0], M[1] - c[1], M[2] - c[2]);
        cristaeMat.emissiveIntensity = 0.08 + 0.7 * c01((P.etc ?? 0) / 1.5) * (0.75 + 0.25 * Math.sin(t * 8)) + 0.25 * c01(P.krebs ?? 0);
        const T = P.transporter || [-15.2, 2, 0];
        transporter.position.set(T[0] - c[0], T[1] - c[1], T[2] - c[2]);
      },
    };
  },

  beaker: () => {
    const group = new THREE.Group();
    const H = 21;
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 56, 1, true), glass(0.08));
    const rim = new THREE.Mesh(new THREE.TorusGeometry(1, 0.012, 8, 64), new THREE.MeshBasicMaterial({ color: 0xbff4ff, transparent: true, opacity: 0.55, toneMapped: false }));
    rim.rotation.x = Math.PI / 2;
    const floor = new THREE.Mesh(new THREE.CircleGeometry(1, 56), glass(0.12));
    floor.rotation.x = -Math.PI / 2;
    const liquidMat = new THREE.MeshStandardMaterial({ color: 0x7fc8ff, transparent: true, opacity: 0.18, roughness: 0.15, depthWrite: false, side: THREE.DoubleSide });
    const liquid = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 56, 1, false), liquidMat);
    const surfMat = new THREE.MeshBasicMaterial({ color: 0xbfeaff, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false, toneMapped: false });
    const surface = new THREE.Mesh(new THREE.CircleGeometry(1, 56), surfMat);
    surface.rotation.x = -Math.PI / 2;
    const burette = new THREE.Group();
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 9, 20, 1, true), glass(0.2));
    const tubeLiquid = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 6, 20), new THREE.MeshStandardMaterial({ color: 0x9ab8ff, transparent: true, opacity: 0.4, depthWrite: false }));
    tubeLiquid.position.y = -0.8;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.4, 20, 1, true), glass(0.25));
    tip.rotation.x = Math.PI; tip.position.y = -5.2;
    burette.add(tube, tubeLiquid, tip);
    const divider = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ color: 0xd8f6ff, transparent: true, opacity: 0.25, side: THREE.DoubleSide, depthWrite: false }));
    divider.rotation.y = Math.PI / 2;
    const thread = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0)]), new THREE.LineBasicMaterial({ color: 0xe8e0c8, transparent: true, opacity: 0.7 }));
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(1, 1.05, 0.8, 48), new THREE.MeshStandardMaterial({ color: 0x3a3f48, metalness: 0.6, roughness: 0.4, emissive: 0xff5a1a, emissiveIntensity: 0 }));
    const coldMat = additive(0x6fb8ff, 0);
    const cold = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 48, 1, true), coldMat);
    const stir = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 2.2, 6, 12), new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.3 }));
    stir.rotation.z = Math.PI / 2;
    const sediment = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 48), new THREE.MeshStandardMaterial({ color: 0xf4f4f0, roughness: 0.9, transparent: true, opacity: 0 }));
    group.add(wall, rim, floor, liquid, surface, burette, divider, thread, plate, cold, stir, sediment);
    return {
      group,
      update(P, t, c) {
        const R = P.R ?? 10, bottom = P.bottom ?? -10, level = P.level ?? 3;
        const top = bottom + H;
        wall.scale.set(R, H, R); wall.position.set(-c[0], (bottom + top) / 2 - c[1], -c[2]);
        rim.scale.set(R, R, R); rim.position.set(-c[0], top - c[1], -c[2]);
        floor.scale.set(R, R, R); floor.position.set(-c[0], bottom - c[1] + 0.01, -c[2]);
        const depth = Math.max(0.1, level - bottom);
        liquid.scale.set(R - 0.12, depth, R - 0.12); liquid.position.set(-c[0], bottom + depth / 2 - c[1], -c[2]);
        const col = P.color || [0.5, 0.78, 1];
        liquidMat.color.setRGB(c01(col[0]), c01(col[1]), c01(col[2]));
        liquidMat.opacity = c01(P.opacity ?? 0.18);
        surface.scale.set(R - 0.12, R - 0.12, 1); surface.position.set(-c[0], level - c[1], -c[2]);
        surfMat.color.setRGB(c01(col[0] * 0.6 + 0.4), c01(col[1] * 0.6 + 0.4), c01(col[2] * 0.6 + 0.4));
        surfMat.opacity = 0.12 + 0.08 * Math.sin(t * 1.7);
        burette.visible = !!P.burette; burette.position.set(-c[0], level + 10 - c[1], -c[2]);
        divider.visible = (P.divider ?? 0) > 0.01; divider.scale.set(2 * R - 0.4, depth, 1); divider.position.set(-c[0], bottom + depth / 2 - c[1], -c[2]);
        thread.visible = !!P.thread;
        if (P.thread && ok3(P.thread)) { const pa = thread.geometry.attributes.position; pa.setXYZ(0, P.thread[0] - c[0], P.thread[1] - c[1], P.thread[2] - c[2]); pa.setXYZ(1, P.thread[0] - c[0], top + 2 - c[1], P.thread[2] - c[2]); pa.needsUpdate = true; thread.geometry.computeBoundingSphere(); }
        plate.scale.set(R * 1.1, 1, R * 1.1); plate.position.set(-c[0], bottom - 0.5 - c[1], -c[2]);
        plate.material.emissiveIntensity = 0.7 * c01(P.heat ?? 0);
        cold.scale.set(R + 0.25, depth, R + 0.25); cold.position.copy(liquid.position);
        coldMat.opacity = 0.05 * c01(P.cold ?? 0);
        stir.visible = !!P.stir; stir.position.set(-c[0], bottom + 0.45 - c[1], -c[2]); stir.rotation.y = t * 6;
        const sd = c01(P.sediment ?? 0);
        sediment.visible = sd > 0.01; sediment.scale.set(R * 0.45, 0.6 * sd + 0.05, R * 0.45); sediment.position.set(-c[0], bottom + 0.35 - c[1], -c[2]);
        sediment.material.opacity = 0.8 * sd;
      },
    };
  },

  surface: () => {
    const group = new THREE.Group();
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), new THREE.LineBasicMaterial({ color: 0x5fb8e6, transparent: true, opacity: 0.4 }));
    const liquidMat = new THREE.MeshStandardMaterial({ color: 0x3d8cd8, transparent: true, opacity: 0.2, roughness: 0.15, depthWrite: false, side: THREE.DoubleSide });
    const liquid = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), liquidMat);
    const surfMat = new THREE.MeshBasicMaterial({ color: 0xbfeaff, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false, toneMapped: false });
    const surface = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 1, 1), surfMat);
    surface.rotation.x = -Math.PI / 2;
    const heater = new THREE.Mesh(new THREE.BoxGeometry(1, 0.8, 1), new THREE.MeshStandardMaterial({ color: 0x3a3f48, metalness: 0.6, roughness: 0.4, emissive: 0xff5a1a, emissiveIntensity: 0 }));
    const streaks = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xcfe8ff, transparent: true, opacity: 0, toneMapped: false }));
    const SP = new Float32Array(14 * 6);
    streaks.geometry.setAttribute('position', new THREE.BufferAttribute(SP, 3).setUsage(THREE.DynamicDrawUsage));
    streaks.frustumCulled = false;
    group.add(edges, liquid, surface, heater, streaks);
    return {
      group,
      update(P, t, c) {
        const B = P.box || { x: 14, y: 12, z: 10 };
        const bottom = P.bottom ?? -11, level = P.level ?? -3;
        edges.scale.set(2 * B.x, 2 * B.y, 2 * B.z); edges.position.set(-c[0], -c[1], -c[2]);
        const depth = Math.max(0.1, level - bottom);
        liquid.scale.set(2 * B.x - 0.2, depth, 2 * B.z - 0.2); liquid.position.set(-c[0], bottom + depth / 2 - c[1], -c[2]);
        surface.scale.set(2 * B.x - 0.2, 2 * B.z - 0.2, 1); surface.position.set(-c[0], level - c[1], -c[2]);
        surfMat.opacity = 0.12 + 0.07 * Math.sin(t * 2.1);
        heater.scale.set(2 * B.x, 1, 2 * B.z); heater.position.set(-c[0], bottom - 0.9 - c[1], -c[2]);
        heater.material.emissiveIntensity = 0.9 * c01(P.heat ?? 0) * (0.85 + 0.15 * Math.sin(t * 3));
        const air = c01(P.air ?? 0);
        streaks.material.opacity = 0.35 * air;
        for (let i = 0; i < 14; i++) {
          const y = level + 1.5 + (i % 7) * ((B.y - level - 2) / 7), z = -B.z + 1 + ((i * 5) % 14) * (2 * B.z - 2) / 14;
          const x0 = -B.x + (((t * (4 + air * 6) + i * 3.7) % (2 * B.x)) + 2 * B.x) % (2 * B.x);
          SP.set([x0 - c[0], y - c[1], z - c[2], Math.min(B.x, x0 + 2.5) - c[0], y - c[1], z - c[2]], i * 6);
        }
        streaks.geometry.attributes.position.needsUpdate = true;
      },
    };
  },
};
