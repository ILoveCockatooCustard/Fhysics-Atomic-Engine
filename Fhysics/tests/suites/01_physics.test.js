// v1 physics regression: conservation laws, settling, fission and Chadwick's reaction.
async (T, n) => {
  const sim = n.sim;
  const P = () => {
    let px = 0, py = 0, pz = 0, ke = 0;
    for (const b of sim.bodies) if (b.kind === 'atom' || b.kind === 'neutron') {
      px += b.m * b.vx; py += b.m * b.vy; pz += b.m * b.vz; ke += 0.5 * b.m * (b.vx ** 2 + b.vy ** 2 + b.vz ** 2);
    }
    return { px, py, pz, ke };
  };
  const fresh = () => { n.loadPreset('empty'); n.state = 'stopped'; Object.assign(sim.settings, { electroStrength: 0, naturalDecay: false, temperature: 0 }); };

  // elastic collision
  fresh();
  sim.settings.restitution = 1;
  sim.spawnAtom(26, 56, { pos: [-6, 0, 0], vel: [3, 0, 0] });
  sim.spawnAtom(2, 4, { pos: [6, 0.5, 0], vel: [-5, 0, 0] });
  let a = P();
  for (let i = 0; i < 240; i++) sim.stepFixed(1 / 120);
  let b = P();
  T.ok('elastic collision happened', sim.counters.collisions >= 1, sim.counters.collisions);
  T.near('elastic: momentum x conserved', b.px, a.px, 1e-9);
  T.near('elastic: momentum y conserved', b.py, a.py, 1e-9);
  T.near('elastic: kinetic energy conserved', b.ke, a.ke, 1e-6);

  // inelastic collision: heat = KE lost
  fresh();
  sim.settings.restitution = 0.5;
  sim.spawnAtom(26, 56, { pos: [-6, 0, 0], vel: [3, 0, 0] });
  sim.spawnAtom(2, 4, { pos: [6, 0.5, 0], vel: [-5, 0, 0] });
  a = P();
  for (let i = 0; i < 240; i++) sim.stepFixed(1 / 120);
  b = P();
  T.near('inelastic: momentum conserved', b.px, a.px, 1e-9);
  T.ok('inelastic: kinetic energy decreased', b.ke < a.ke - 1, `${a.ke} → ${b.ke}`);
  T.near('inelastic: heat equals kinetic energy lost', sim.energy.heat, a.ke - b.ke, 1e-6);

  // gravity pile settles without overlaps or NaNs
  fresh();
  Object.assign(sim.settings, { gravity: true, restitution: 0.6, temperature: 10 });
  for (let i = 0; i < 40; i++) sim.spawnAtom(18, 40, {});
  for (let i = 0; i < 600; i++) sim.stepFixed(1 / 120); // falling: potential energy turns into kinetic energy
  const ke0 = P().ke;
  for (let i = 0; i < 3000; i++) sim.stepFixed(1 / 120);
  const atoms = sim.bodies.filter((x) => x.kind === 'atom');
  let worst = 0;
  for (let i = 0; i < atoms.length; i++) for (let j = i + 1; j < atoms.length; j++) {
    const d = Math.hypot(atoms[i].x - atoms[j].x, atoms[i].y - atoms[j].y, atoms[i].z - atoms[j].z);
    worst = Math.max(worst, (atoms[i].rA + atoms[j].rA - d) / (atoms[i].rA + atoms[j].rA));
  }
  T.ok('gravity: no NaN positions', atoms.every((x) => isFinite(x.x) && isFinite(x.vy)));
  T.ok('gravity: overlaps below 5%', worst < 0.05, worst.toFixed(3));
  T.ok('gravity: pile loses energy (settles)', P().ke < ke0 * 0.1, `${ke0.toFixed(0)} → ${P().ke.toFixed(0)}`);

  // fission of U-235 by a slow neutron
  fresh();
  const u = sim.spawnAtom(92, 235, { pos: [0, 0, 0], atRest: true });
  for (let k = 0; k < 20 && !sim.counters.fission; k++) {
    sim.fireProjectile('slowNeutron', u.dead ? null : u, [1, 0, 0]);
    for (let i = 0; i < 600 && !sim.counters.fission; i++) sim.stepFixed(1 / 120);
  }
  T.ok('U-235 fissions with slow neutrons', sim.counters.fission >= 1);
  const st = sim.stats();
  T.eq('fission conserves protons (92)', st.protons, 92);
  const r = sim.reactions.find((x) => x.type === 'fission');
  T.ok('fission Q ≈ 150–200 MeV', r && r.q > 150 && r.q < 200, r && r.q);

  // Chadwick: α + ⁹Be → ¹²C + n
  fresh();
  const be = sim.spawnAtom(4, 9, { pos: [0, 0, 0], atRest: true, ionized: true });
  const chadwick = () => sim.reactions.find((x) => x.type === 'fusion' && /⁹Be|¹²C \+ n/.test(x.equation));
  for (let k = 0; k < 40 && !chadwick() && !be.dead; k++) {
    sim.fireProjectile('alpha', be, [0, 0, 1]);
    for (let i = 0; i < 400 && !chadwick(); i++) sim.stepFixed(1 / 120);
    for (const b of sim.bodies) if (b !== be && b.kind === 'atom' && b.Z === 2) b.dead = true; // remove spent α particles
    sim.cleanup();
  }
  const ch = chadwick();
  T.ok('Chadwick reaction produces ¹²C + n', ch && /¹²C \+ n/.test(ch.equation), ch && ch.equation);
  T.near('Chadwick Q = 5.70 MeV (tabulated)', ch ? ch.q : 0, 5.70, 0.005);
}
