# FRONTIER

A 2D top-down sci-fi tower-defence and battlefield-engineering game for the browser. Pick a base site in an endless, procedurally generated frontier, shape the grid with walls, design modular turrets, read live combat telemetry, and hold the command base against increasingly dangerous assault waves.

The interface is battle-first: a calm dark graphite HUD, contextual panels that appear only when something is selected, a central field guide and tip library, and ordinary player-facing language.

## Run it

```bash
npm install
npm run dev        # start Vite dev server
npm run build      # type-check and produce a production bundle in dist/
npm run preview    # preview the production build
npm test           # run the simulation test suite (Vitest)
```

Requires a browser with **WebGL2** and IndexedDB for local saves. WebGPU is not required.

## Starting a game

1. Choose **Recruit**, **Commander**, **Veteran** or **Custom** rules and select **Start game**.
2. **Deployment** — hover to preview, then click any valid cell (or press **Establish base here**) to found the command base immediately. You can choose anywhere inside the 31×31 revealed starting area except the 2-cell edge inset; only hazards (lava/deep pools), natural formations and resource deposits block the footprint — rough ground is buildable. Dragging pans the view and never places the base.
3. Build defences and press **Start Wave**. **Starting and advancing waves is always free** — there are no wave fees and no upkeep deductions. Credits only go on construction, upgrades, aircraft and repairs.

Custom rules let you set starting credits, base health, wave count (or Endless), enemy scaling, and whether the opt-in **aircraft system** is enabled.

## Controls

| Input | Action |
|---|---|
| Click / tap | Deployment: found the base on a valid cell. Gameplay: select enemy, boss component, structure, deposit or obstacle; place structures |
| Drag | Pan the battlefield (never places the base) |
| Wheel / pinch | Zoom |
| Right-click / Esc | Cancel placement, clear selection or close a panel |
| `B` | Build panel (turrets, Airbase, Explore surroundings) |
| `Q` | Walls (click or drag to paint; right-click/Esc to cancel) |
| `R` | Research panel (upgrades and payloads) |
| `C` | Base panel |
| `E` | Turret Workshop (modular chassis, weapon and payload) |
| `F` / `X` | Issue global Focus Target (Priority) / cancel focus order |
| `Space` | Pause / resume |
| `Enter` | Start the next wave (free) |
| `1` / `2` / `3` | Simulation speed |
| `WASD` / arrows | Pan camera |
| `+` / `-` | Zoom |
| `M` | Pause menu (save, settings, back to menu) |

Top-bar buttons open the **Combat Report** (chart icon), the **Field Guide** (info icon) and **Settings**. Settings includes a toggle for floating damage numbers and the tutorial. All controls are native buttons and selects, reachable by keyboard with visible focus states.

## What is in the game

- **Endless chunked world** — chunks are 32×32 cells generated lazily and deterministically from the run seed. Coordinates are global integers; camera and simulation are independent. Only visible chunks are drawn (data-texture ground shader), with pooled props and instanced rocks, crystals and glow meshes.
- **Exploration** — the starting area is revealed around the origin; once the base is founded you can expand the explored square at no cost from **Build → Explore surroundings**, in every direction, without a cap. Each cleared wave also auto-expands the revealed area by two cells.
- **Seven biomes** — Grassland, Desert, Ice, Moon, Rocky Highlands, Volcanic and Swamp form coherent warped-Voronoi regions. Each has its own ground look, hazards (lava, deep swamp pools), rough terrain and enemy movement modifiers.
- **Terrain rules** — rough terrain (dunes, mud, ice, scree, ash) is **buildable**: structures can be placed on it and the rough ground stays underneath, so enemies passing through still pay its higher movement cost. Rough terrain is slower for most ground units; lava and deep pools are impassable hazards and the only terrain that forbids construction. Different enemy classes react differently: swarms hover over mud, scouts handle desert sand well, tanks bog down in swamp mud, and so on (`ENEMY_MOVEMENT`).
- **Natural formations** — irregular multi-cell rock, ice, crater-rock, obsidian and thicket formations. Some are indestructible; some are destructible and release their cells when destroyed. Destructible formations can be breached by Siege vehicles and Colossi; formations also block construction, block line of sight and temporarily obstruct routes.
- **Resource deposits** — colour-coded crystal clusters with a glow matching a consistent per-resource colour identity (see the Field Guide → Resources legend and deployment panel). Selecting a deposit shows its resource, quantity, cells and intended use. Deposits block construction. **Mining and extraction are not implemented in this slice** — deposits are honest world features with a selection panel, not active income sources.
- **Economy** — credits from the configured starting amount, model-specific kill bounties, and wave-clear bonuses. Waves are free and there is no upkeep. Starting credits, bounties and wave bonuses were raised (wave bonus `70 + 18 × wave`, bounties scaling `+5%` per wave) and regular enemy HP/damage scaling was softened (`+10%` HP / `+4.5%` damage per wave) so players can build up defences and savings between pushes.
- **Walls** — £50 each, aligned to grid cells. Walls can only be damaged by **Null Saboteurs** and, when aircraft are enabled, **enemy bombers**; they visually show wear as their health drops.
- **Independent, always-on, congestion-aware enemy routing** — every ground enemy re-evaluates its own A* route on every simulation tick over the unbounded map, using terrain costs for its unit class, a small per-unit route preference and live traffic congestion. A newly placed wall, formation or closing lane is avoided on the very next tick; units switch lanes when a route becomes meaningfully cheaper. A progress guard re-routes and frees any unit that stops making headway, so enemies cannot sit stuck. Queueing behind allies in narrow lanes still slows units down.
- **No building on enemies** — wall, turret and Airbase placement is refused if any ground or air enemy overlaps the footprint (including when only the edge of an enemy body overlaps the cell), with an "Enemy in the way" message.
- **Modular towers** — predefined turret presets from the Build panel plus the **Turret Workshop** (Sentry/Bastion/Aegis × Autocannon/Rail Cannon/Pulse Laser/Plasma Mortar × Standard/Incendiary/Cryogenic). Damage, Fire Rate and Range upgrades; targeting policies; elemental burn and slow payloads.
- **Enemies and bosses** — Jackal Scouts, Mite Drones, Bulwark Tanks, Manticore Siege artillery, Null Saboteurs, Vulture Bombers (aircraft rules only), and the **Siege Colossus** boss with four independently targetable components (Drive Engine, Shield Generator, Siege Cannon, Reactor Core). Bosses arrive every fifth wave but were rebalanced: lower hull/component health with gentler boss-only scaling (`+7.5%` HP per wave), 22% armour, a 25% shield, lower cannon damage, a reduced escort (70% of a normal wave's support units), a 4-second arrival pause after the escort, and a larger £700 bounty. Siege and Colossus units can destroy destructible formations blocking their path.
- **Global Focus Target** — select an enemy (or a boss component), then issue Priority or Exclusive orders to every turret. Each turret reports whether it is engaging, preparing, out of range, blocked, incompatible or missing its target.
- **Live combat telemetry** — per-tower wave damage, kills, shots, accuracy and total damage; per-wave damage by weapon and by enemy type. A compact strip in tower panels shows current-wave performance.
- **Underperformance warnings** — an amber/red warning triangle floats above a turret that has had real opportunities but is underperforming. Hovering it explains the actual cause (armour mitigation, blocked line of sight, incompatible targets, low damage vs. its potential) and suggests a concrete action. No warning is raised for idle towers or short successful engagements; upgrading clears the warning.
- **Info and guidance** — info icons beside panel headings open the relevant Field Guide topic; the guide holds contextual topics, a central tips library, a biome reference (terrain costs per unit class) and the full resource colour legend. Deployment, base, deposit and obstacle panels include plain-language notes. Floating damage numbers can be toggled in Settings.
- **Aircraft (opt-in)** — Airbase and up to three autonomous interceptors; enemy bombers attack walls and the base.
- **Saves** — IndexedDB autosaves after every cleared wave plus manual saves from the pause menu. Save schema version 2 stores the world seed, base position, exploration radius, obstacle modifications, structures, wave state/telemetry and combat stats; version 1 saves are rejected cleanly.
- **After-action report** — victory/defeat summary with damage by source, wave log, wall breaches, boss component kills and a plain-language diagnosis.

### Design and architecture

- `src/sim/` is a pure TypeScript simulation with no React or Three.js imports: fixed timestep (1/60 s), seeded RNG, deterministic chunks, biomes, obstacles, deposits, unbounded A*, congestion routing, combat telemetry and serialization.
- `src/render/` owns Three.js rendering: orthographic camera, chunk ground shader (biomes/terrain/exploration grid), instanced formation rocks and deposit crystals/glows, structure and enemy views, pooled effects, damage-number overlay and warning tooltip.
- `src/ui/` owns React components: main menu, deployment screen, battle HUD, contextual panels (tower, build, research, base, credits, wave, settings, combat, field guide), modals and tutorial prompts.
- `src/session.ts` glues simulation, renderer, input, audio and UI snapshots together; UI panels never touch simulation internals directly.
- `src/save/` provides IndexedDB persistence with a versioned migration entry point (`migrateSave`).
- `src/audio/` synthesises all sounds at runtime with WebAudio; no audio assets are shipped.

## Tests

`npm test` runs deterministic simulation tests covering:

- deployment validation across the starting bounds and the 2-cell inset, plus the guaranteed-clearing rules
- deterministic lazy chunk generation far outside any fixed board and coherent seven-biome coverage
- multi-cell natural formations, construction blocking, destruction, cell release and persisted modifications
- biome terrain rules and unit-specific movement costs (including impassable hazards), and construction allowed on rough terrain while hazards/deposits/obstacles still block building
- boss-wave balance: fifth-wave bosses, reduced escort, slower boss HP scaling, toned-down Colossus stats and shield, raised wave bonuses/starting credits
- colour-coded deposits, starter deposits blocking construction and discovery rules
- free wave start/advance (zero fees and no upkeep deductions), kill bounties, bonuses and victory
- independent unit route choices, congestion avoidance, dynamic rerouting, every-tick re-evaluation, wall-line gap finding and stuck recovery
- placement refused when any enemy overlaps the footprint (including partial body overlap), including air enemies
- Saboteur wall breaching vs. other ground units, Siege breaching destructible formations, aircraft opt-in
- global Focus Target eligibility/lifecycle, bosses with destructible components
- per-tower/wave combat telemetry, damage events, warnings for armour, line of sight and incompatible weapons, no false warnings
- free unlimited exploration in every direction
- modular turret stats, upgrades/caps, sell refunds, payloads, rule preset sanitisation
- save round-trip (version 2) and schema validation

Optional browser checks live in `scripts/` and use Playwright locally:

```bash
npm install --no-save playwright
npx playwright install chromium
npm run dev -- --port 5199 --strictPort &
node scripts/smoke.mjs http://localhost:5199
```

## Scope of this slice

FRONTIER is built incrementally. This iteration implements the endless chunked world, seven biomes with terrain rules, multi-cell destructible/indestructible formations, player-chosen base deployment, colour-coded resource deposits with consistent identity and a selection panel, free waves and upkeep removal, independent congestion-aware routing, live combat telemetry, warning triangles with explanations, damage numbers, info buttons and the field-guide/tips library.

Systems that are **not** implemented in this slice (their UI hooks are intentionally absent rather than faked):

- mining/extraction facilities, haulers, rail/pipelines/quantum logistics, and any resource-income use for deposits
- a research/unlock tech tree beyond the four weapon systems and payloads
- power infrastructure and energy budgets
- enemy factions beyond the shared roster, or game modes beyond wave-survival/Endless
- replay/combat-history viewers beyond the after-action report and live combat panel

No monetisation, microtransactions or paid upgrades exist or are planned.
