# Nucleus Engine 4.1 — Interactive Atomic & Molecular Sandbox

A browser-based 3D physics sandbox built with **React**, **Three.js** (WebGL) and the Web Audio
API, part of the Fhysics Atomic Engine project. In **Nuclear** mode you can spawn any of the 118
elements, choose an isotope and watch fusion, fission, radioactive decay, neutron moderation and
Coulomb repulsion happen in real time. The **Chemistry Workshop** lets you build and launch
**molecules**, follow **chemical reactions** step by step, explore **interactive demonstrations**
(photosynthesis, respiration, neutralisation and more), **states of matter** and **crystal
structures**.

There is no build step: the app is plain ES modules. React, htm and Three.js load from a CDN
through an import map, so it runs as is on GitHub Pages or any static server.

## What's new in 4.1 — the Chemistry Workshop

The top bar now has three modes: **Nuclear**, **Chemistry** and **Sandbox**. Molecular Physics is
no longer a separate mode: it is one of six Chemistry submodes, and no molecular feature was removed.

| Submode | What it is for | Left-panel tabs |
|---|---|---|
| ⌬ **Molecular Physics** | Launch molecules at each other: collisions, energy transfer, heat bath, measurements | Launch · Library · View & physics |
| ✎ **Compound Builder** | Build molecules atom by atom, check valence, save them, send them to Molecular Physics | Build · Library · View |
| ⚗ **Reaction Laboratory** | The ten balanced reactions, staged and explained | Reactions · View |
| 🌿 **Interactive Demonstrations** | Seven chemistry scenes in their own environments | Demonstrations · View |
| ❄ **States of Matter** | Solid, liquid, gas, phase changes, diffusion, Brownian motion | Matter · View |
| ◈ **Crystallography** | Cubic metals, salt, diamond, graphite; spacing and coordination | Crystals · View |

The submode tiles sit at the top of the left panel. Each submode shows only its own tools: the Atom,
Bond and Erase tools are in the Compound Builder, the launcher in Molecular Physics.

- **Each submode is its own workspace** (4.0.1 isolation, extended to eight workspaces). Switching
  pauses the one you leave and restores it exactly; nothing it scheduled runs while it is hidden.
- **Build → launch:** in the Compound Builder, select your molecule and press **Send to Molecular
  Physics & launch**. A copy arrives in Molecular Physics, selected, with the launcher set to fire
  *the molecule itself* at the nearest other molecule. The Workspaces panel can copy or move
  molecules between any two submodes and the Sandbox.
- **Reaction Laboratory:** every reaction plays in seven stages — meet the reactants, collision
  course, activation energy, bonds break, new bonds form, energy released / absorbed, products:
  - smooth motion and tumbling, bonds that vibrate, stretch and snap, new bonds that grow
  - glowing bonds and highlighted atoms, slow-motion stages, an automatic cinematic camera
  - its own energy source and effects for each reaction: spark ignition (H₂ + O₂), gas burner
    (methane), spirit lamp (ethanol), hot iron catalyst (ammonia), UV light (H₂ + Cl₂, ozone), an
    electron hopping from Na to Cl, electrolysis electrodes with bubbles, lightning (NO), sunlight
    (photosynthesis)
  - a step-by-step explanation, a **live balanced equation** (which molecules are still intact and
    which have formed), a **live atom-conservation table**, the bonds broken and formed, the energy
    profile, and reactant / product inspection
  - illustrative conditions: temperature, catalyst on/off, light intensity, electric current
- **Interactive Demonstrations:** photosynthesis in a chloroplast (light splits water, O₂ bubbles
  away, the Calvin cycle builds glucose), cellular respiration in a cell with a mitochondrion (ATP
  count), neutralisation with a universal-indicator or phenolphthalein colour and an illustrative pH,
  salt dissolving into hydrated ions, silver chloride precipitating and settling, crystallisation on a
  seed crystal, and evaporation from a liquid surface (with hydrogen bonds, energy spread and
  evaporative cooling). Each has its own controls (light, temperature, oxygen, drops of base,
  stirring, cooling rate, heater, air flow) and is clearly labelled as a simplified representation.
- **Demonstration controls** (bar at the bottom of the view): restart, previous / next stage
  (<kbd>←</kbd> / <kbd>→</kbd>), play / pause, a clickable progress bar, playback speed, automatic
  camera, cinematic mode with captions, optional sound effects and visual-effect intensity.
- **Exact and saveable:** demonstrations use seeded randomness and fixed ticks, so stepping back,
  jumping to a stage or saving half-way reproduces every atom position exactly.
- **Save files** are format version 6. 4.0.0 and 4.0.1 files are migrated into the matching submodes
  (see *Experiment files*).

## What's new in 4.0.1 — independent workspaces

Each of the four modes now has its **own workspace**. Before 4.0.1 the modes shared one molecular
world, so a Chemistry demonstration kept running after switching to Molecular mode.

- **What a workspace keeps:**
  - its particles, molecules, demonstrations and settings, including its speed
  - its run state (playing, paused or stopped)
  - its event log, panel tabs and camera
  - the Sandbox has its own nuclear world, separate from Nuclear mode's
- **Switching modes** pauses the workspace you leave. Coming back restores its exact state:
  - a reaction stays half-way through its bond rearrangement
  - a scheduled decay is still pending
  - the timeline position is kept
- **Play** runs only the current workspace. Inactive workspaces never advance, react, or fire
  timers or scheduled events. Slow motion, visual effects and camera moves end at the switch.
- **Clear Scene** clears only the current workspace.
- **Workspaces panel** (grid icon next to the mode switch) shows the status of every workspace and
  offers two actions:
  - **Clear all workspaces** (asks for confirmation first)
  - **copy or move molecules** between the Molecular, Chemistry and Sandbox workspaces. This is
    the only way molecules ever cross between workspaces.
- **Session files** are format version 5 and save all four workspaces. Automatic recovery uses
  the same format.

My molecules and challenge progress belong to the browser, so they are shared by all workspaces.

## What's new in 4.0 — the Molecular Update

**Simulation modes** (top bar): **Nuclear Physics** (everything from 3.x), **Molecular Physics**,
**Chemistry Laboratory**, and a **Free Sandbox** that shows a nuclear and a molecular world side
by side. The nuclear and molecular physics are separate models: in the Sandbox they share the
view but do not interact. Only the active mode's workspace is stepped, so inactive ones cost
nothing.

| Feature | Where |
|---|---|
| **Molecule builder**: place atoms of any element in 3D, bond them with single, double, triple or ionic bonds, move atoms and molecules, rotate them, Auto-arrange into realistic shapes (VSEPR bond angles, covalent bond lengths), delete atoms or bonds, duplicate, copy / paste, multi-select, undo / redo. Formula and molecular mass update live | Molecular mode → Build tab; tool bar <kbd>1</kbd>–<kbd>6</kbd> |
| **Valence checks**: warnings for over-bonded atoms, unfilled valences (radicals), H with double bonds, noble-gas bonds, implausible ionic / covalent choices, overlapping atoms. They teach the usual rules and never claim a structure is stable | Build tab; Inspect tab |
| **Molecular library** (searchable, 20 structures): water, O₂, H₂, N₂, CO₂, CH₄, NH₃, O₃, ethanol, glucose, caffeine, NaCl as a formula unit and as an ionic lattice, and more. It is a data file, [src/data/molecules.js](src/data/molecules.js) | Library tab |
| **My molecules**: name and save custom molecules in the browser; export / import them as JSON | Build and Library tabs |
| **Molecular launcher**: pick a projectile (library, your collection or a copy of the selection), aim with the mouse, see the trajectory preview with wall bounces, set speed / count / spread, aim at a target molecule, slow-motion impacts, elasticity control, collision log with energy transfer | Launch tab; Aim tool <kbd>6</kbd> |
| **Chemistry Laboratory**: ten predefined, balanced reactions (hydrogen and methane combustion, ammonia synthesis, Na + Cl₂, ozone decomposition, splitting water, photosynthesis, …). Bonds break and form while every atom is kept; energy profile with literature ΔH; conservation table; chemical reaction history kept separate from nuclear reactions | Chemistry mode |
| **States of matter**: solid, liquid, gas, melting, freezing, evaporation, condensation, diffusion and Brownian motion, with temperature, chamber-volume and density controls and a live phase readout | Matter tab |
| **Crystal structures**: simple cubic, body-centred cubic, face-centred cubic, sodium chloride, diamond and graphite, with real lattice constants, adjustable size, coordination numbers | Crystals tab |
| **Molecular rendering**: ball-and-stick, space-filling, wireframe, electron-cloud illustration, element / bond-length / bond-angle labels, temperature colouring, velocity vectors, trails, CPK colours | View tab |
| **Instruments**: distance and bond-angle tool, molecular mass, particle velocity, illustrative temperature and pressure (with the ideal-gas comparison), collision counter and rate, energy and temperature graphs, recorded measurements, **CSV export** | Measure tab; Measure tool <kbd>5</kbd> |
| **Also**: adjustable chamber dimensions, experiment challenges, molecular tutorial, automatic session recovery, camera controls (zoom to molecule, front / top / side views, auto-rotate) | Goals tab, View tab |
| **Rendering reliability**: a sanitize pass removes NaN / Infinity before the bloom chain, every value uploaded by the molecular renderer is checked, and the 3.0.1 shader clamp stays. Tested on all four graphics presets | — |
| **Save format v4** stores the mode and the molecular scene; version 2 and 3 files still load (in Nuclear mode) | 💾 button |
| **Version Status page** ([versions.html](versions.html)) with a button in the top bar | tag icon |
| **Automated tests**: 9 suites, 287 checks (4.0.1: 10 suites, 326 checks; 4.1: 11 suites, 392 checks) | `python tests/run_tests.py` |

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
| `mode` | `nuclear`, `molecular`, `chemistry`, `sandbox` | Simulation mode at startup |
| `preset` | `fusion`, `fission`, `decay`, `stellar`, `collisions`, `chamber`, `empty` | Nuclear scene to load at startup |
| `recover` | `0` | Do not offer to restore the automatically saved session |
| `play` | `1` | Start running immediately (by default it waits for Play) |
| `gfx` | `low`, `medium`, `high`, `ultra` | Graphics preset |
| `seed` | integer | Random seed (the same seed builds the same scene) |
| `table` | `1` | Start with the periodic table open |
| `tutorial` | `0` / `1` | Suppress / force the guided tutorial |
| `#exp=…` | share token | Opens a shared experiment (created in the experiment editor) |

## Run the tests

```bash
pip install websockets
python tests/run_tests.py            # all suites (~6 minutes)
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
| `07_smoke` | 7 presets × 4 graphics levels with all overlays; every tab renders; version number; version status page |
| `08_molecular` | Molecular construction (place, grow, bond, cycle bond order, ionic transfer, erase, split, duplicate, copy / paste, rotate, undo / redo); library formulas, bond lengths and VSEPR angles (H₂O, CH₄, NH₃, CO₂, O₃), flat benzene and caffeine; JSON round-trip and hostile files; collection storage; bond and angle constraints under thermal motion; NaN repair, speed caps and atom limits; elastic and inelastic collisions with momentum conservation; launcher; save / load v4, v3 compatibility, hostile molecular sections, recovery; every chemistry demo balanced and conserving atoms; crystal coordination numbers; states of matter (solid, gas, thermostat, diffusion, density, volume); distance / angle tools and CSV |
| `11_chemistry_workshop` | Three modes and six submodes with their own labs and tabs; a running reaction never continues in another submode; 60 submode switches (running and paused) where only the active submode advances; build → send → launch the molecule itself; copying (not moving) demonstration molecules; all 10 reactions through 7 stages with constant live atom totals and a complete live equation; seek / restart / previous / next reproduce continuous play exactly; light, catalyst and NaCl charge checks; all 7 interactive demonstrations to the end with every atom accounted for and their scientific outcomes (glucose + 6 O₂, 6 CO₂ + 12 H₂O and 30 ATP, pH 7 at the end point, full dissolution, AgCl solid, crystal growth, evaporative cooling); replayed manual drops; every control of the demonstration bar and Explain tab; cinematic captions; finite glow / particle buffers; v6 save / load of demonstrations half-way; hostile demonstration states; migration of v5 and v4 files into the matching submodes; recovery |
| `10_workspaces` | The reported 4.0.0 bug (a running reaction demo must not continue in Molecular Physics); separate nuclear worlds for Nuclear and Sandbox; a pending decay does not fire in an inactive workspace; all 12 mode switches while running and while paused, checking that only the active workspace advances; per-workspace settings and speed; Clear Scene; copy / move transfer; v5 save / load of every workspace; v4 and v3 files; Clear All with confirmation; the renderer shows only the active workspace |
| `09_molecular_ui_render` | 4 graphics presets × 4 scenes × 3 view styles render finite HDR values and a visible image; an injected NaN shader cannot black out the frame (sanitize pass); the 3.0.1 shader clamp is present; every molecular / chemistry tab and button; Sandbox layout; keyboard shortcuts; pointer tools (place, grow, select, aim, launch) |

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

**Molecular and Chemistry modes**

| Action | Input |
|---|---|
| Tools: select · atom · bond · erase · measure · aim | `1` – `6` (or the tool bar at the bottom of the view) |
| Select a molecule / add to the selection | Click / Shift + click (Select tool) |
| Move / rotate the selection | Drag / Alt + drag (Select tool) |
| Place an atom / grow a bonded atom / move an atom | Click empty space / click an atom / drag an atom (Atom tool) |
| Bond two atoms (again: cycle 1 → 2 → 3) | Click both atoms (Bond tool) |
| Undo / redo | `Ctrl+Z` / `Ctrl+Y` (or `Ctrl+Shift+Z`) |
| Copy / paste / duplicate / select all | `Ctrl+C` / `Ctrl+V` / `Ctrl+D` / `Ctrl+A` |
| Delete the selected molecules | Del |
| Measure tool · element labels · gravity | `M` · `T` · `G` |
| Launch (Aim tool) | Click in the view, or Enter |
| Periodic table → element for the Atom tool | `P` |
| Zoom to a molecule | Double-click it |

In the molecular modes, **Play / Pause / Step / Stop / Reset** act on the molecular simulation:
Stop returns the chamber to how it was before Play, and Reset reloads the current scene or
demonstration. Rewind and deterministic replay record the nuclear simulation (Nuclear and Sandbox
modes); molecular edits have undo / redo instead.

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

**Save** writes a `.json` file (format `nucleus-engine-experiment`, version 6). The top level is
the Nuclear workspace (the same layout as older files), plus every other workspace. It contains:

- every particle's state, with exact values
- all settings
- the seed and random-number state
- counters and the energy tally
- the graph and reaction history
- the camera position and the selected particle
- the experiment's title, author, description and objectives
- the simulation mode and each molecular workspace's scene: molecules with positions and
  velocities, chamber size, molecular settings, speed, view options and the chemical reaction history
- a `workspaces` section: one entry per Chemistry submode (`molecular`, `builder`, `reactions`,
  `demos`, `matter`, `crystal`) with its scene and camera, and the Sandbox's own nuclear world and
  molecular scene; `mode` and `sub` say which one was open
- (version 6) a running demonstration's state — which one, its seed, options, recorded inputs and
  time — so it is rebuilt exactly where it was

**Older files still load:**

- **Versions 2 and 3** restore the Nuclear workspace and leave the others as they are.
- **Version 4** (4.0.0) files also restore their molecular scene, into the Chemistry submode that
  fits it: a reaction → Reaction Laboratory, states of matter → States of Matter, a crystal →
  Crystallography, anything else → Molecular Physics.
- **Version 5** (4.0.1) files: the Molecular and the Chemistry workspace are placed the same way; if
  both want the same submode, the second goes to the next free one, so nothing is lost. The event
  log says where each went. A 4.0.1 reaction scene comes back as its molecules (4.0.1 did not save
  the demonstration's progress).

**Molecule files** (format `nucleus-engine-molecules`, version 1) hold one or more molecules:
name, atoms (element symbol, position in Å, optional charge) and bonds (`[i, j, 1|2|3|"ionic"]`).
They come from Export in the Build or Library tab; dropping one on the view imports it. Imports are
validated atom by atom: unknown elements, oversized molecules and bad bonds are rejected or
skipped, and numbers are clamped.

**Automatic recovery**: every few seconds after a change, the whole session (both worlds) is
saved in this browser. After a reload or crash, a banner offers to restore it.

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
src/molecular/        4.0 molecular modes (independent of the nuclear physics)
  chem.js             CPK colours, covalent / van der Waals radii, electronegativity, valences, formulas
  molecule.js         molecule model, geometry arranger, valence checks, JSON import / export
  molSim.js           molecular physics engine (integrator, bonds, contacts, collisions, heat bath)
  molLab.js           molecular laboratory: editor, undo, clipboard, scenes, launcher, instruments
  choreo.js           4.1 demonstration engine: seeded fixed-tick stages, seek, templates, rigid bodies
  chemDemo.js         Reaction Laboratory: one predefined reaction in seven stages
  envDemos.js         Interactive Demonstrations (photosynthesis … evaporation)
  crystals.js         crystal structure generator
  matter.js           states-of-matter scenes and phase readout
src/data/molecules.js       molecular library (data file)
src/data/chemReactions.js   chemical reaction demonstrations and their visual identity (data file)
src/data/molChallenges.js   experiment challenges
src/render/molRenderer.js   molecular rendering (incl. glowing bonds / atoms) and pointer tools
src/render/chemFx.js        demonstration particle effects (energy, photons, electrons, bubbles …)
src/render/chemEnv.js       demonstration environments (chloroplast, cell, beaker, burner …)
src/ui/MolPanels.js, MolInspector.js, MolOverlays.js   molecular UI
src/ui/ChemWorkshop.js      submode selector, demonstration bar, Reaction / Demonstrations panels, Explain tab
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
- **New library molecule:** add an entry to [src/data/molecules.js](src/data/molecules.js) with
  element symbols and bonds; coordinates are generated by the arranger.
- **New chemical reaction:** add an entry to [src/data/chemReactions.js](src/data/chemReactions.js)
  using library molecule ids. The test suite checks that it balances and runs.
- **New challenge:** add an entry with a `check(lab)` function to
  [src/data/molChallenges.js](src/data/molChallenges.js).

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

### Molecular model (4.0)

**Real data:**

- Element masses (standard atomic weights), CPK colours, covalent radii (Cordero 2008), van der
  Waals radii (Bondi / Alvarez) and Pauling electronegativities, rounded.
- Bond lengths come from covalent radii, shortened for double (×0.87) and triple (×0.78) bonds:
  O–H 0.97 Å, C–H 1.07 Å, C=O 1.23 Å, N≡N 1.11 Å.
- Bond angles come from VSEPR, with lone pairs compressing them: H₂O 104.5°, NH₃ 107°, CH₄ 109.5°,
  CO₂ 180°, O₃ 117°. Conjugated systems (benzene, caffeine) are kept planar.
- Crystal lattice constants and coordination numbers; reaction ΔH values (rounded standard
  enthalpies, kJ per equation as written).

**Simplified / illustrative:**

- **Time scale:** time is slowed by roughly 10¹² (a real bond vibrates in ~10 fs). Speeds (Å per
  sim second), energies, pressures and forces are simulation units.
- **Temperature** is in illustrative kelvin (K*, with k<sub>B</sub> = 1 sim energy unit). The
  argon-like particles of the states-of-matter demos melt near 200 K*; real argon melts at 84 K.
- **Bonds and angles** are harmonic springs. Bonds vibrate but cannot break outside the reaction
  demonstrations, and stretching is capped at 1.8× the rest length.
- **Atoms of different molecules** interact through a softened Lennard-Jones potential (adjustable
  attraction) and momentum-conserving contact impulses whose elasticity you choose. Ions also feel
  a softened Coulomb force. There are no hydrogen bonds, polarisation or quantum effects.
- **The heat bath** (Langevin thermostat) gives the Brownian jiggling.
- **Phase labels** in the states-of-matter demos are estimated from structure (neighbour counts)
  and mobility (a measured diffusion coefficient).
- **Geometry arranger:** it models bond lengths, angles and planarity, but not general torsion
  angles. Puckered rings such as glucose are only approximate.
- **Valence checks** apply the usual main-group bonding rules. They do not predict stability:
  passing them does not mean a molecule exists, and d-block elements are not checked.
- **Chemical reactions** are predefined, balanced textbook equations played as a choreographed
  animation in which all bonds rearrange at once. Real reactions go through intermediate steps
  and need suitable conditions. The engine does not predict reactions and gives no procedures.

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

**Molecular modes:**

- **Instanced meshes:** atoms, half-bonds, ionic / lattice links and selection halos are each a
  single instanced mesh. Electron clouds, vectors and trails are single buffers. Labels are pooled
  DOM elements, limited to the nearest ones.
- **Pair search:** non-bonded pairs are found with a counting-sort spatial grid and a half-shell
  neighbour search, so each pair is visited once.
- **Work budget:** each frame runs at most ~70,000 atom-sub-steps. A very large scene runs slower
  than real time (the status badge says so) instead of becoming unstable.
- **Limits per graphics preset:** Low 700 atoms / 300 molecules, Medium 1,200 / 450, High 2,000 /
  600, Ultra 3,000 / 800. One launch is capped at 12 molecules. Undo keeps 60 steps, and My
  molecules holds up to 100.
- **Safeguards:** forces and speeds are capped and interactions are softened at short range.
  Invalid coordinates are repaired before they reach the renderer.
- **Inactive modes cost nothing:** the nuclear simulation is not stepped in the Molecular and
  Chemistry modes, and the molecular one is not stepped in Nuclear mode.
