# Nucleus Engine 3.0 — Interactive Atomic Sandbox

A browser-based 3D nuclear physics sandbox built with **React**, **Three.js** (WebGL) and the
Web Audio API. You can spawn any of the 118 elements, choose an isotope and watch fusion,
fission, radioactive decay, neutron moderation and Coulomb repulsion happen in real time.

There is no build step: the app is plain ES modules. React, htm and Three.js load from a CDN
through an import map.

## What's new in 3.0

| Feature | Where |
|---|---|
| **Quantum view**: electron clouds sampled from real s, p, d and f orbitals. Shows each atom's electron configuration (including the known ground-state exceptions) and lets you filter by orbital type, subshell or a single orbital | <kbd>Q</kbd>; Inspector → Electron configuration |
| **Microscope camera**: smooth zoom from the chamber to one atom and into its nucleus. A scale panel quotes real sizes | <kbd>Z</kbd>; Inspector → Microscope |
| **Cloud chamber**: charged particles leave persistent condensation tracks, dense for α particles and faint for β particles. Neutral particles leave none. There is also a Cloud chamber preset | <kbd>K</kbd>; Presets |
| **Stellar evolution**: a guided six-stage tour from the pp chain to neutron capture, showing how stars burn hydrogen, helium and carbon and why fusion stops at iron | Presets → Stellar evolution |
| **Experiment editor**: title, author, description and objectives with automatic checks. Export as JSON, or as a share link where the whole experiment travels in the URL | <kbd>E</kbd>; 📝 button |
| **Labels** above atoms (element, or isotope with charge) | <kbd>T</kbd> |
| **Automatic camera framing**: newly spawned atoms are brought into view and marked with a ring | Environment → Labels & size |
| **Visual particle size** (0.5–3×). Only the drawing changes; collision radii and physics do not | <kbd>+</kbd> / <kbd>−</kbd> |
| **Rendering**: MSAA in the post-processing pipeline (2×/4×/8×), soft PCF shadows, half-float bloom without banding, recovery from a GPU reset | Graphics preset; Environment → Rendering |
| **Screenshots** with optional transparent background and 2×/3× supersampling | 📷 button, <kbd>Shift+S</kbd> |
| **Guided tutorial**: ten steps; "try it" steps continue when you have done them | <kbd>H</kbd>; shown on first visit |
| **Deterministic replay**: seeded random numbers plus recorded inputs. Replaying a run reproduces it bit for bit and verifies the result with a state hash | Timeline → ⟲ REPLAY; Environment → Deterministic replay |
| **Accessibility**: interface scaling (75–160%), larger text, high contrast, reduced motion, ARIA roles, screen-reader announcements of reactions, visible keyboard focus | Environment → Interface & accessibility |
| **Automated tests**: 7 suites, about 170 checks | `python tests/run_tests.py` |

Everything from 2.0 is still here:

- atom builder
- particle inspector
- force vectors
- speed / energy colouring
- timeline with rewind
- reaction library
- save / load
- cinematic mode
- performance monitor

## Run it

Requirements:

- A modern desktop browser with WebGL (Chrome, Edge, Firefox, or Safari 16.4+).
- An internet connection on first load, for the CDN libraries.
- Any static web server. ES modules don't work from `file://`.

**Option A — Python (recommended, no install):**

```bash
python serve.py          # opens http://127.0.0.1:8000
python serve.py 9000     # custom port
```

`serve.py` also forces the correct `text/javascript` MIME type. On some Windows setups,
`python -m http.server` serves `.js` as `text/plain`, and the browser then refuses to load
the modules.

**Option B — Node:**

```bash
npx serve .
```

**URL parameters** (optional), for example `index.html?preset=chamber&play=1&gfx=ultra&seed=42`:

| Parameter | Values | Effect |
|---|---|---|
| `preset` | `fusion`, `fission`, `decay`, `stellar`, `collisions`, `chamber`, `empty` | Scene to load at startup |
| `play` | `1` | Start running immediately (by default it waits for Play) |
| `gfx` | `low`, `medium`, `high`, `ultra` | Graphics preset |
| `seed` | integer | Random seed (the same seed builds the same scene) |
| `table` | `1` | Start with the periodic table open |
| `tutorial` | `0` / `1` | Suppress / force the guided tutorial |
| `#exp=…` | share token | Opens a shared experiment (created in the experiment editor) |

## Run the tests

```bash
pip install websockets
python tests/run_tests.py            # all suites (~2 minutes)
python tests/run_tests.py quantum    # only suites whose file name contains "quantum"
```

The runner works like this:

- It starts `serve.py` on a free port and opens the app in headless Edge or Chrome via the
  DevTools protocol. Set `NUCLEUS_BROWSER` to the browser executable if it isn't found.
- It runs every `tests/suites/*.test.js` inside the page, each in a fresh page load.
- Any uncaught page exception counts as a failure.
- If the app doesn't boot (the browser's software GPU process occasionally crashes at
  start-up), it retries once and says so in the output.

| Suite | Covers |
|---|---|
| `01_physics` | Momentum/energy conservation (elastic and inelastic), gravity settling, U-235 fission, Chadwick's reaction |
| `02_v2_features` | All 25 library demos; exact timeline keyframes, interpolation, branching; save/load; rejection and cleaning of malformed or malicious files; atom builder; display modes; Stop |
| `03_input` | Every keyboard shortcut; picking, dragging and throwing atoms; Shift+click placement; selecting radiation |
| `04_determinism` | Same seed gives the same scene; a recorded run with spawning, firing, dragging and setting changes replays bit-identically; fixed-step mode is frame-rate independent; resuming from a rewound frame repeats the original future; the random state survives save/load |
| `05_quantum` | Electron configurations (Fe, Cr, Cu, Pd, Au, U, Og); Pauli and Hund; orbital shapes checked statistically (1s, 2p_z, 3d_xy nodal planes, 2s radial node, f_z³, rendered 3d_z²); filters |
| `06_v3_features` | Microscope; auto-framing; visual size leaves physics unchanged; labels; cloud-chamber tracks (α yes, γ no); screenshots (alpha, 2×); all six stellar stages; objectives; share links; v2 file compatibility; tutorial; accessibility; MSAA and shadows |
| `07_smoke` | 7 presets × 4 graphics levels with all overlays; every tab renders; version number |

## Version status page

[versions.html](versions.html) lists every release with its status, release date, changelog,
known issues and a download link to GitHub Releases. Open it from the tag button in the top bar.
It is a static page, so it works on GitHub Pages as is.

To update it, edit [versions.json](versions.json); the page itself never needs changing. Each
entry in `versions` (newest first) has:

| Field | Meaning |
|---|---|
| `version` | Version number, e.g. `"3.0.1"` |
| `status` | `recommended` (green), `outdated` (orange), `known-bugs` (red) or `upcoming` (blue) |
| `date` | Release date as `YYYY-MM-DD`, or `null` if unknown / not yet released |
| `tag` | Git tag of the GitHub release (the download button links to it), or `null` |
| `name`, `summary` | Short title and one-sentence description |
| `changelog` | List of changes |
| `knownIssues` | List of `{ title, detail, workaround, fixedIn }` (all but `title` optional) |
| `launchUrl` | Optional link to run that version |

When you publish a release: add its tag and date, set its status, and move the previous
recommended version to `outdated`. The smoke test checks that the file stays valid.

## Controls

| Action | Input |
|---|---|
| Orbit / pan / zoom | Left-drag / right-drag / mouse wheel |
| Select a particle (atom, neutron or radiation) | Click, or `Tab` / `Shift+Tab` |
| Move or throw atom | Drag it |
| Focus camera on an atom | Double-click it |
| Place the selected isotope (or the builder's atom) | Shift + click |
| Play / pause | Space |
| Step one frame forward / back | `.` / `,` (or `→` / `←`) |
| Jump 1 s back / forward | `Shift+←` / `Shift+→` |
| Rewind playback · back to live · oldest frame | `B` · `L` · `Home` |
| Slower / faster | `[` / `]` |
| Vectors (off → selected → all) · colour mode | `V` · `M` |
| Quantum orbital view | `Q` |
| Microscope: chamber → atom → nucleus | `Z` |
| Cloud-chamber tracks | `K` |
| Labels (off → element → isotope) | `T` |
| Visual particle size | `+` / `−` |
| Fire a slow neutron at the selection | `N` |
| Gravity | `G` |
| Cinematic fullscreen | `C` |
| Performance monitor | `F2` |
| Save / load experiment | `Ctrl+S` / `Ctrl+O` |
| Experiment editor · screenshot · tutorial | `E` · `Shift+S` · `H` |
| Reset preset | `R` |
| Toggle periodic table | `P` |
| Follow selected particle | `F` |
| Delete selected | Del |
| Deselect / close / leave cinematic | Esc |
| All shortcuts | `?` |

What the transport buttons do:

- **Stop** halts the simulation and returns the scene to how it was when you pressed Play.
- **Reset** reloads the current preset (or stellar stage) and clears all statistics.
- **Pause** and **Step** keep the current state.

### Timeline, rewind and deterministic replay

**Recording.** While the simulation runs, a keyframe is recorded every 0.1 s of simulated time.
Up to 600 frames are kept, with a memory budget of 80,000 particle copies. That covers about
60 s for small scenes and about 20 s at 400 atoms.

**Review mode.** Stepping, rewinding and scrubbing show the exact recorded state. Positions
between keyframes are interpolated for smooth playback; this interpolation is visual only.

**Resuming from the past.** Pressing Play, or editing the scene, while reviewing continues from
that frame and discards the recorded future. Each keyframe stores the random-number state, so an
unchanged continuation repeats the original exactly.

**What makes it deterministic.**

- All physics randomness (thermal motion, reaction and decay chances, emission directions) comes
  from a seeded generator, [src/physics/random.js](src/physics/random.js). Purely visual
  randomness (cloud sampling, sparks) uses the browser's generator, so rendering never changes
  the physics.
- Every change to the scene goes through one code path and is recorded with the exact physics
  step at which it happened. That includes spawning, deleting, dragging, firing, setting changes
  and the automatic demo inputs.
- **⟲ REPLAY** restores the start of the run and re-applies the recorded steps and actions. At
  the end it compares a state hash with the original and reports whether they match.
- **Fixed time step** (Environment → Deterministic replay) makes every physics step exactly the
  chosen time step. The same seed and inputs then give the same run on any machine, at any frame
  rate. Motion can look steppy at very low speeds.

### Experiment files and sharing

**Save** writes a `.json` file (format `nucleus-engine-experiment`, version 3). It contains:

- every particle's state, with exact values
- all settings
- the seed and random-number state
- counters and the energy tally
- the graph and reaction history
- the camera position and the selected particle
- the experiment's title, author, description and objectives

**Version 2 files still load.**

**Load** validates the file field by field before using it:

- Unknown fields are ignored.
- Numbers are clamped to their allowed ranges.
- Invalid particles are skipped.
- Particle counts are capped at the current graphics preset's limits.
- Strings are length-limited, and unknown objective checks fall back to "tick by hand".

**Share links** compress the experiment (deflate) into the URL fragment, `#exp=…`. Browsers
never send the fragment to a server; opening the link loads the experiment locally. For large
scenes, share the JSON file instead.

**Objectives** can check:

- an event count, such as fusions or decays
- the number of atoms of a nuclide that are present
- the nuclear energy released
- the simulated time
- or nothing, if they are ticked by hand

Progress is shown live in the viewport.

## Project structure

```
index.html            import map + root element
versions.html         Version Status page (releases, changelogs, known issues)
versions.json         version data shown on versions.html — edit this to update the page
styles.css            UI styling (dark cyan lab theme, UI scaling, high contrast, reduced motion)
serve.py              tiny static server
tests/
  run_tests.py        headless-browser test runner (DevTools protocol)
  suites/*.test.js    test suites (run inside the page)
src/
  main.js             entry point
  app/
    controller.js     main loop; actions, replay, demos, stellar stages, objectives, preferences
    timeline.js       keyframe recording, rewind, scrubbing, branching
    replay.js         run log + state hash for deterministic replay
    experiment.js     JSON save / load with validation, metadata, share links
  data/
    elements.js       118 elements, isotopes, half-lives, decay modes
    reactions.js      fusion table, fission channels, special neutron reactions
    library.js        educational reaction library (equations and Q-values from the tables above)
    stellar.js        stellar-evolution stages (approximate literature data + showcase reactions)
    presets.js        scene presets
  physics/
    simulation.js     integrator, Coulomb forces, collisions, reactions, decay, stats
    nuclear.js        binding energies (measured + SEMF), Q-values, stability heuristics
    bodies.js         particle definitions (atoms, neutrons, radiation)
    random.js         seeded random-number generator (physics only)
    spatialGrid.js    broad-phase collision grid
  render/
    renderer.js       Three.js scene: instancing, point clouds, trails, tracks, labels, shadows, bloom,
                      microscope camera, screenshots, picking
    orbitals.js       electron configurations, real spherical harmonics, hydrogen-like radial sampling
    effects.js        shockwaves, flash rings, sparks, reaction lights
  audio/sound.js      procedural sound effects
  ui/                 React components (htm templates)
    App.js            layout, keyboard shortcuts, drag-and-drop loading, live region
    TopBar.js         transport, speed, toggles, graphics preset, files, screenshot, cinematic
    LeftPanel.js      Spawn · Build · Presets · Environment tabs
    AtomBuilder.js    custom nuclide builder
    RightPanel.js     Inspect · Statistics · Reactions · Log tabs
    Quantum.js        orbital explorer, microscope scale panel
    Stellar.js        stellar-evolution stage list and guide card
    ExperimentEditor.js  experiment editor and objectives tracker
    Tutorial.js       guided tutorial
    Timeline.js       rewind / scrub / replay bar
    Overlays.js       performance monitor, legends, cinematic HUD, shortcut sheet
    Charts.js         line, Segrè, binding-energy, energy-histogram and frame-time charts
```

### Extending

- **New fusion reaction:** add an entry to `FUSION_REACTIONS` in
  [src/data/reactions.js](src/data/reactions.js).
- **New fissile nucleus:** add it to `FISSION` in the same file.
- **New isotope:** append a token such as `A:mode:halfLife` to the element's row in
  [src/data/elements.js](src/data/elements.js).
- **New force:** add it in `Simulation.stepFixed` next to `applyCoulomb`. Draw any random numbers
  from `rng()` so that replays stay deterministic.
- **New scene preset:** add an object with `settings` and a `build(sim)` function to
  [src/data/presets.js](src/data/presets.js).
- **New library demo:** add a `fusionEntry`, `fissionEntry`, `neutronEntry` or `decayEntry` to
  [src/data/library.js](src/data/library.js). The equation and Q-value are filled in from the
  data tables.
- **New stellar stage:** add an entry to `STAGES` in [src/data/stellar.js](src/data/stellar.js).
- **New user action:** add a case to `Controller.applyAction` and call it through `perform()`, so
  it is recorded for replay.

## Scientific model: what is real and what is illustrative

The UI tags every number with its source:

- **data:** literature values.
- **estimate:** semi-empirical mass formula (SEMF) or a heuristic.
- **approx. literature:** rounded values from models or reviews.
- **illustrative:** a visual model only.

Quantitative calculations (Q-values, binding energies, conservation laws, half-life data) are
kept separate from the illustrative demonstrations.

**Quantitative:**

- Element data, isotope half-lives and decay modes.
- Tabulated Q-values for fusion reactions and for the featured decays.
- Binding energies: measured values for light nuclei, SEMF elsewhere.
- Fission Q-values from SEMF.
- Exact momentum conservation in collisions, with an adjustable coefficient of restitution.
- **Electron configurations:** Madelung filling, plus the documented ground-state exceptions
  of neutral atoms (Cr, Cu, Nb, Mo, Ru, Rh, Pd, Ag, La, Ce, Gd, Pt, Au, Ac, Th, Pa, U, Np, Cm).
- **Orbital angular shapes:** real spherical harmonics. They are exact for any central
  potential, including their nodal planes.
- **Nuclear radius:** in the microscope panel, R ≈ 1.2 fm × A^⅓.

**Approximate (labelled):**

- **Radial parts of orbitals:** hydrogen-like. In many-electron atoms screening changes them.
- **Ions:** they are filled in Madelung order. Real transition-metal ions lose their 4s
  electrons first.
- **Stellar data:** core temperatures and stage durations are rounded literature values. For
  massive stars they come from the 25-solar-mass model of Woosley, Heger & Weaver, Rev. Mod.
  Phys. 74, 1015 (2002).

**Illustrative:**

- **Scale:** nuclei are drawn hugely enlarged relative to their atoms, by about 10⁴–10⁵
  times. The microscope panel says so.
- **Electrons:** cloud points are samples of where an electron could be found, not paths. The
  orbiting dots of the shell view are a visual aid; they are hidden in quantum view.
- **Decay clock:** half-lives are log-compressed into seconds, with order preserved.
- **Simulation units:** temperature and particle speeds are in sim units, and reaction energies are compressed so products stay on screen.
- **Fusion probability:** a simplified Gamow tunnelling factor.
- **Plasma confinement:** a central restoring force standing in for a magnetic bottle or stellar gravity.
- **Library demos and stellar showcase reactions:**
  - The reactants are aimed head-on and react for certain on contact.
  - A showcase pair feels only its mutual Coulomb force on the way.
  - Such reactions are tagged "demo".
  - In real matter, almost every encounter just scatters.
- **Cloud chamber:**
  - Droplet density follows the z²/v² trend of ionisation (Bethe formula).
  - The droplet look, β-track wobble and persistence are illustrative.
  - As in a real chamber, γ rays, neutrinos and neutrons leave no track of their own.
- **Force vectors:** they show the sum of the model forces (softened Coulomb, confinement and
  gravity). Arrow length grows with the logarithm of the acceleration. Contact impulses are not
  drawn.
- **Speed and energy colours and the energy histogram:** these use sim units. The
  Maxwell–Boltzmann curve is the equilibrium reference for the set temperature.
- **Radiation speeds:** real photons and neutrinos move at (almost) the speed of light.
- **Visual particle size:** it changes only the drawing. A test verifies that the physics is
  bit-identical at 1× and 3×.

## Accessibility

- **Interface scale (75–160%) and larger text.** These scale panels, overlays and text; the 3D
  view keeps its full resolution.
- **High contrast** strengthens text and borders.
- **Reduce motion** turns off camera shake and auto-orbit, shortens camera transitions and stops
  pulsing indicators. It is on by default when the operating system asks for reduced motion.
- **Keyboard:** everything is reachable by keyboard, with visible focus rings and ARIA tab
  roles. `Tab` cycles through particles while the 3D view has focus.
- **Screen readers:** reactions, completed objectives and notifications are announced through a
  polite live region.
- **Storage:** preferences are stored in this browser only (`localStorage`).

## Performance

The renderer is built to keep up with large scenes:

- **Instanced meshes:** nucleons and electrons are each drawn with a single instanced mesh.
- **Point-sprite buffer:** probability clouds, glows and radiation share one GPU point buffer.
- **Cloud-chamber droplets:** these are a GPU ring buffer; fading and growth are computed in
  the vertex shader.
- **Trails and field lines:** each is a single buffer.
- **Orbital sampling:** the radial distributions are precomputed inverse-CDF tables.

The simulation uses fixed sub-steps (at most 16 per frame, or a fixed step in deterministic
mode), a spatial-hash broad phase, speed limits and overlap correction.

Particle counts are capped per graphics preset (Low 150 atoms … Ultra 400 atoms) so a
chain reaction can never run away.

**GPU features and graphics presets:**

- The renderer asks the browser for the high-performance GPU.
- It uses WebGL 2 instancing.
- **MSAA through post-processing:** Medium 2×, High 4×, Ultra 8×.
- **Soft shadows:** shadow maps of 1024 / 2048 / 4096 px.
- **Adaptive resolution** lowers the render resolution (down to 55%) when frames take longer
  than about 21 ms, and raises it again when there is headroom.
- If only a software renderer is available (SwiftShader, llvmpipe or Microsoft Basic Render),
  the app starts on the Low preset and says so in the log.

The **performance monitor** (`F2`) shows:

- frame times and 1% lows
- physics and render-submit CPU time
- draw calls and triangle counts
- the adaptive resolution scale
- the GPU in use

At 400 atoms, one physics frame takes about 0.5 ms. Recording a timeline keyframe costs about
0.01 ms.
