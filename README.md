# FRONTIER

A 2D top-down sci-fi tower-defence and battlefield-engineering game for the browser. Pick a base site in an endless, procedurally generated frontier, shape the grid with walls, design modular turrets, read live combat telemetry, and hold the command base against increasingly dangerous assault waves.

**Play online:** https://frontier-td.github.io/ (static build hosted on GitHub Pages)

The interface is battle-first: a calm dark graphite HUD, contextual panels that appear only when something is selected, a central field guide and tip library, and ordinary player-facing language. The redesigned main lobby opens with a horizontal Fortnite-inspired **PLAY / RESEARCH / MODS / SETTINGS** top navigation, a black/grey/MW2-inspired military-green design system, environmental backdrops, a compact DemoPlayer identity with level badge, Solo Arcade and Multiplayer mode selection, and a performance settings suite that changes the real renderer and simulation.

Core game content is defined in repository JSON and loaded through isolated entity managers. A built-in **Mod Manager** and visual **Mod Studio** let players inspect, install, update and remove community mods and modpacks, and create their own towers, enemies and research trees — all in the browser. See [docs/MODDING.md](docs/MODDING.md) for the modding and scripting guide.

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

The application opens on **Play → Solo → Arcade** with the **DemoPlayer** profile in the top bar. Use the persistent **Play / Research / Mods / Settings** navigation to move between destinations; lobby choices are kept while you visit other screens.

1. **Arcade** — pick a playable format in the lobby: **Quick Survival** (10 waves), **Endless**, or the seeded **Daily Challenge**. **Play Arcade** launches immediately with that format's rules. If a saved run exists, **Continue run** and **Discard** appear beside the saved-run summary.
2. **Multiplayer** — open the mode selector (click the large mode title) and choose **Multiplayer** to explore **Community** and **Official** server categories and the four planned game types (Team Survival, PvP, Team vs Team, PvE / Co-op). Networking, server browsing and matchmaking are not implemented yet, so **Find Match** is clearly marked unavailable rather than pretending to work. Community servers remain the default and do not require a premium account.
3. **Deployment** — hover to preview, then click any valid cell (or press **Establish base here**) to found the command base immediately. You can choose anywhere inside the 31×31 revealed starting area except the 2-cell edge inset; only hazards (lava/deep pools), natural formations and resource deposits block the footprint — rough ground is buildable. Dragging pans the view and never places the base.
4. Build defences and press **Start Wave**. **Starting and advancing waves is always free** — there are no wave fees or upkeep deductions. Credits only go on construction, upgrades, aircraft and repairs.


### Lobby destinations

- **Research** is the persistent procedural technology tree: core and installed-mod research stages radiate from a central hub, with pan/zoom, zoom-to-fit, node states, prerequisite details, costs and unlock actions. In-match weapon/upgrade research remains available during a deployment through the in-game Research panel.
- **Mods** is the embedded Mod Manager (Installed, Add content, History, Diagnostics) with the same pre-install inspection, security acknowledgement, checksum verification and Mod Studio entry as before.
- **Settings** has Graphics, Performance, Audio and Interface categories with **Low / Balanced / High / Custom** performance profiles, live device suggestions (never forced), persistence in `localStorage` (`frontier-settings-v1`) and a confirmed **Restore defaults** action.

### Persistent progression and procedural research

- **Player profile** — `DemoPlayer` starts at **level 0** with 0 XP, 0 research points and no unlocked research. The central profile service persists the profile, research unlocks and a research-point transaction ledger in IndexedDB (`frontier-profile`, with a localStorage fallback), validates/migrates stored data and queues writes in order so progress survives refreshes and restarts. Schema v2 derives level/XP/available points from earned progression; legacy v1 development records migrate to a clean level-0 state rather than preserving startup-awarded progression. Startup never grants XP: historical lifetime achievements are baselined without rewards, and only new qualifying events award progress.
- **Experience and levelling** — level-zero curve `XP(L) = 100 + 50 × L` (L0→L1 needs 100, L1→L2 needs 150, …) configurable in `src/Game/Progression/progressionConfig.ts`. Every level gained processes individually, awards exactly one research point, records an earned transaction and emits a level-up notice. Multi-level rewards are aggregated into one notice.
- **Reward sources** — Gameplay events (enemy defeats, bosses, wave clears, match completion, first-time enemy discoveries), achievement completions (configured XP per achievement, claimed once) and research unlocks all pass through the central `awardExperience` / `awardAchievement` service with validation, per-award limits and idempotency keys. Mods cannot mint XP or alter protected profile fields.
- **Research stages** — A new `stage` kind in the existing `research` content domain. Core ships 22 stages across General, Towers, Weapons & Projectiles, Walls, Traps, Resources, Vehicles, Terrain, Environmental Systems and Abilities. Stages have a mandatory icon, category, research-point cost, prerequisites and declarative effects; mods and Mod Studio can contribute stages through the normal loader/export pipeline with trusted origin stamping. Research points are never purchasable.
- **Effects** — `src/Game/Progression/researchEffects.ts` resolves applicable modifiers by domain/target, stacking additive percentages/flats and multipliers deterministically. Tower damage/range/fire rate/armour penetration/cost, wall and trap durability/cost feed into construction and `computeTurretStats`; other domains expose the same query API for future systems.
- **Procedural radial layout** — `generateResearchLayout` is a pure, deterministic radial layout: the central hub connects root stages, prerequisites flow outwards, core categories occupy suggested directional regions, and each installed mod with research receives its own sized region. Layout hints only nudge order; collision resolution and spacing are owned by the generator. Layouts are cached until the content set changes. The same generator powers both the live tree and the Mod Studio preview.
- **Procedural tree UI** — SVG tree with generous radial spacing, committed-view viewport culling, three LOD tiers (full/simplified/marker-only), imperative transform panning at display rate, native non-passive wheel zoom, pinch-to-zoom, debounced React commits during gestures, centre/fit/zoom controls and selection focus. Layouts are cached until content changes and selection/unlock updates never rebuild the graph or layout. Nodes show icon, state glyph and RP cost; the contextual details panel shows icon, description, origin/mod attribution, effects, prerequisite links and an atomic Unlock action. Level, XP bar and available research points stay visible in the lobby, Research screen and Mod Studio.
- **Level-up feedback** — In-game toast (`LEVEL UP — Level X → Y · +N research points`) and a lobby banner with **Open Research** / Dismiss actions; a level-up notice never blocks gameplay.
- **Mod integration** — `frontier.player.getInfo()` exposes a read-only public progression snapshot; mod research registers as `stage` definitions with namespaced IDs and optional icon assets. Progression events `player:level-up`, `player:experience`, `player:achievement` and `research:unlocked` are delivered through the existing script event bus. Mod research unlocks still require the normal `research` permission and point validation.
- **Achievements** — Existing lifetime achievements now award configured experience once through the central reward service while keeping their lifetime progress state. Mod/custom achievement definitions use the same reward path when registered.

### Graphics and performance settings

Every exposed control changes a real system; unsupported browser-owned options (VSync, MSAA) are documented rather than shown as fake toggles.

| Setting | Effect |
|---|---|
| Performance profile | Low / Balanced / High copy a complete starting profile; editing any individual render setting switches the profile to Custom. |
| Rendering resolution | 100 / 90 / 75 / 50% scales the renderer's internal pixel ratio independently of browser zoom. |
| Texture quality | Low skips mipmaps, Medium uses standard mipmapped filtering, High adds anisotropic filtering for procedural and mod textures. |
| Shadow quality | Off / Low (structures and bosses) / Medium (+ enemies) / High (+ aircraft) pooled instanced contact shadows. |
| Environmental effects | Off / Low (slow) / High controls ground shimmer, hazard pulses and deposit glow. |
| Effects and particles | Off / Low / Medium / High scales explosion, impact and shot particles and shockwave rings; projectiles stay visible. |
| Enemy rendering | Low updates enemy visuals every other frame and steadies status animation, Medium updates every frame with simplified status animation, High adds full animated detail. Simulation speed and damage are never reduced. |
| Background animation | Toggles lobby atmosphere/drift; Off uses still artwork. Also supports the reduced-motion preference. |
| Frame rate limit | 30 / 60 / 120 FPS or Unlimited; skips display frames without changing simulation speed. |
| Maximum active enemies | 50 / 100 / 200 / 300 or Unlimited; extra wave enemies wait in the existing spawn queue (deferred spawning). No enemy is deleted and waves still end only after every queued enemy is resolved. |
| Sound, damage numbers, tutorial tips, reduce motion | Shared central preferences used by the audio layer, renderer, tutorial system and interface. |

Settings load before the lobby renders and are shared with an active match through a central store; in-game Settings and pause-menu toggles stay in sync.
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

**Community content** is available from the **Mods** destination (embedded Mod Manager with **Open Mod Studio**) and from the in-game Pause menu (**M** while paused). In-game, registered mod towers appear in **Build → Mod towers**.

## What is in the game

- **Endless chunked world** — chunks are 32×32 cells generated lazily and deterministically from the run seed. Coordinates are global integers; camera and simulation are independent. Only visible chunks are drawn (data-texture ground shader), with pooled props and instanced rocks, crystals and glow meshes.
- **Exploration** — the starting area is revealed around the origin; once the base is founded you can expand the explored square at no cost from **Build → Explore surroundings**, in every direction, without a cap. Each cleared wave also auto-expands the revealed area by two cells.
- **Seven biomes** — Grassland, Desert, Ice, Moon, Rocky Highlands, Volcanic and Swamp form coherent warped-Voronoi regions. Each has its own ground look, hazards (lava, deep swamp pools), rough terrain and enemy movement modifiers.
- **Terrain rules** — rough terrain (dunes, mud, ice, scree, ash) is **buildable**: structures can be placed on it and the rough ground stays underneath, so enemies passing through still pay its higher movement cost. Rough terrain is slower for most ground units; lava and deep pools are impassable hazards and the only terrain that forbids construction. Different enemy classes react differently: swarms hover over mud, scouts handle desert sand well, tanks bog down in swamp mud, and so on (`ENEMY_MOVEMENT`).
- **Natural formations** — irregular multi-cell rock, ice, crater-rock, obsidian and thicket formations. Some are indestructible; some are destructible and release their cells when destroyed. Destructible formations can be breached by Siege vehicles and Colossi; formations also block construction, block line of sight and temporarily obstruct routes.
- **Resource deposits** — colour-coded crystal clusters with a glow matching a consistent per-resource colour identity (see the Field Guide → Resources legend and deployment panel). Selecting a deposit shows its resource, quantity, cells and intended use. Deposits block construction. **Mining and extraction are not implemented in this slice** — deposits are honest world features with a selection panel, not active income sources.
- **Economy** — credits from the configured starting amount, model-specific kill bounties, and wave-clear bonuses. Waves are free and there is no upkeep. Starting credits, bounties and wave bonuses were raised (wave bonus `70 + 18 × wave`, bounties scaling `+5%` per wave) and regular enemy HP/damage scaling was softened (`+10%` HP / `+4.5%` damage per wave) so players can build up defences and savings between pushes.
- **Walls** — £25 each (cheaper early-game crutch), aligned to grid cells. Walls can only be damaged by **Null Saboteurs** and, when aircraft are enabled, **enemy bombers**; they visually show wear as their health drops.
- **Saboteur targets** — Null Saboteurs breach walls **and** sabotage long-range emplacements that fire into the battle — Rocket Batteries, Plasma Mortars and Rail Cannons — plus Airbases. Short-range point-defence towers are not valid sabotage targets; a Saboteur committed to a target stays on it until it breaks.
- **Independent, always-on, congestion-aware enemy routing** — every ground enemy re-evaluates its own A* route on every simulation tick over the unbounded map, using terrain costs for its unit class, a small per-unit route preference and live traffic congestion. A newly placed wall, formation or closing lane is avoided on the very next tick; units switch lanes when a route becomes meaningfully cheaper. A progress guard re-routes and frees any unit that stops making headway, so enemies cannot sit stuck. Queueing behind allies in narrow lanes still slows units down. Larger ground chassis (tanks, siege engines, the Siege Colossus) use the same route-following movement as small vehicles: they must reach the base perimeter through the same gaps and never bombard it from weapon range while still outside a wall or hazard ring.
- **No building on enemies** — wall, turret and Airbase placement is refused if any ground or air enemy overlaps the footprint (including when only the edge of an enemy body overlaps the cell), with an "Enemy in the way" message.
- **Tower arsenal** — 12 weapon systems: Autocannon, Flamethrower, Lava Coater, Cryo Emitter (Ice Tower), Pulse Laser (Laser Tower), Ray Gun, Saw Blade Launcher, Tesla Coil, Rocket Battery, Tornado Tower, Rail Cannon and Plasma Mortar. Special behaviours: Flamethrower sprays splash + built-in burn; Lava Coater lobs a glob that splashes and coats vehicles in lava for 16 damage/s over 5s; Cryo Emitter beams + built-in 55% chill; Laser Tower single-target beam; Ray Gun pierces a straight lane with 75% falloff after the first hit; Saw Blade Launcher sends a spinning blade through every enemy in its lane (Damage upgrades: Serrated Teeth → Hardened Blades → Diamond-Tipped Blades, each +10 percentage points of armour penetration); Tesla Coil chains to up to 4 targets with 25% falloff per jump; Rocket Battery fires homing splash rockets over walls; Tornado Tower lifts nearby ground vehicles (bosses resist) and carries them back away from the base, further per Damage upgrade; Rail Cannon and Plasma Mortar keep their long-range / arcing-splash roles.
- **Tower demand pricing** — every built tower (free turret, wall-mounted weapon or static defence tower) increases the price of the next tower-type structure by 3% compounding (`towerCostMultiplier`), while walls, traps and Airbases keep their normal price. The Build panel and placement hints show the current surcharge; selling a tower lowers future prices again.
- **Turret art polish** — higher-resolution 256px procedural turret bases and weapon heads, animated additive upgrade halos (brighter/faster with investment, turning gold at high tiers), firing recoil, colour-matched muzzle flashes tied to authoritative shot events, and animated static-defence field rings.
- **Advanced Arsenal & ammunition** — every turret now opens a dedicated configuration panel with a 10-stat performance overview (damage/shot, DPS, fire rate, range, projectile velocity, crit, armour pen, accuracy, magazine/reload and total investment), unlimited progressive upgrades and ammunition selection. **22 data-driven ammunition types** are playable across three categories: 8 conventional (Standard, Armour Piercing, High Explosive, Incendiary, Hollow Point, Fragmentation, Tracer, AP-E), 6 experimental (Cryogenic, Corrosive, EMP, Shock, Thermobaric, Magnetic) and 8 fantasy (Plasma, Void, Quantum, Singularity, Chain Lightning, Frost Nova, Reality Fracture, Annihilation). Compatibility is data-driven per weapon/family; unlocking an ammunition type is a **one-time credit cost** for that weapon (no cost per shot) and switching between unlocked types is free. Each type has real behaviours: armour-pierce and light-armour bonuses, splash, burning, stacking corrosion, freezes/slow, EMP attack lockout, chain arcs, fragmentation, gravity wells, capture singularities, quantum pass-through, frost fields and distortion fields, with distinctive colors/glow/trails and critical/damage-type overlays. Projectile fusion plasma and ammo colours are authoritative-visual only: visuals never determine damage.
- **Unlimited upgrade progression** — the old 3-level cap is removed from turret upgrades. Nine upgrade tracks (Damage, Fire Rate, Range, Projectile Velocity, Accuracy, Critical Hit, Ammunition Potency, plus Reload Speed and Magazine Capacity for magazine-fed platforms such as the Autocannon) scale from base costs with configurable exponential growth (`BaseCost × (1 + GrowthRate)^n`); no arbitrary maximum level exists. Stats are numerically bounded so extreme levels stay finite; reload/magazine upgrades are shown only where applicable. Cost and projected effect are shown before purchase.
- **Static defensive structures** — five new engineering structures with placement previews, range previews, upgrades and sell values: **Radiation Tower** (persistent pulsed area damage), **Rotating Blade Tower** (visibly spinning blades that deal collision damage with a controlled per-target hit interval), **Push Tower** (mass-sensitive force pulses that fling light units further; can push enemies into lethal terrain), **Electrical Gate** (pass-through frame that applies repeated small shocks while enemies remain in contact), and **Black Hole Tower** (expensive gravitational structure that pulls enemies into a capture core; bosses resist capture, nearby turrets suffer −15% range/fire rate, and placement shows a prominent warning listing affected structures and distances).
- **Fortified walls & mounted weapons** — walls gain unlimited fortification levels (progressively more health, damage resistance and investment value, with visible wear as HP drops) and support mounting compatible weapons once fortified (Autocannon, Cryo Emitter, Pulse Laser, Rocket Battery). Mounted weapons reuse the complete weapon pipeline: ammunition, unlimited upgrades, targeting, reload, telemetry and destruction alongside the wall. Saboteurs can target walls, mounted emplacements and static defensive structures.
- **Terrain engineering** — Build → Terrain engineering places connected **water** and **lava channels** using the normal placement preview/validation flow. Engineered cells block enemy routing but can never seal the last route to the base. Full-grid seamless animated textures make adjacent cells read as one river or lava flow, with dark shoreline banks drawn only on edges bordering other terrain or open ground. Any ground vehicle forced into water or lava is destroyed (push towers, gravity pulls and other displacement effects can create environmental kill zones). Terrain is persisted with the world save.
- **Combined defensive engineering** — systems share the same simulation primitives, so combinations emerge naturally: push tower + lava channel, electrical gate + turrets, black hole + area weapons, fortified wall + mounted gun, and gravity-well ammunition + splash weapons. No combination is hardcoded.
- **Upgrade markers** — upgraded towers show a 3×3 pip grid beneath them on the battlefield: top row Damage (amber), middle row Fire Rate (cyan), bottom row Range (green), one pip lit per level. The tower panel explains the layout and the Saw Blade tier names.
- **Aircraft-only menu filtering** — anti-air specialist weapons (Laser Tower, Ice Tower, Tesla Coil) are hidden from Build, Research and the Workshop when the aircraft system is off; core dual-role towers such as the Autocannon and Ray Gun stay available. The Airbase is hidden when aircraft are off.
- **Drivable traps** — laid from Build → Traps on any open cell; vehicles cross them and they never block routes. The **Vanishing Roadway** (£40) snaps every 5th vehicle at wave 1, needing one more vehicle every two waves up to every 10th from wave 11; upgrades (£20/£40/£60, max level 3) offset the late-wave slowdown by one vehicle per level (never below 5). It comes with a chain tax over the surrounding 3×3 grid (+1 vehicle and +1s re-arm per neighbouring roadway, cap +6, 4s base re-arm). **Tar Pit** (£30) passively slows ground vehicles to 50% for 2.6s. **Spike Strip** (£35) punctures the next vehicle for 38 armour-piercing damage and slows it, re-arming in 6s. **Magnet Mine** (£55) blasts nearby ground vehicles for 42 damage and throws survivors away from the base, re-arming in 9s. Aircraft ignore traps.
- **Modular towers** — predefined presets from the Build panel plus the **Turret Workshop** (Sentry/Bastion/Aegis × 12 weapons × Standard/Incendiary/Cryogenic). Damage, Fire Rate and Range upgrades; targeting policies; elemental burn and slow payloads.
- **Enemies and bosses** — Jackal Scouts, Mite Drones, Bulwark Tanks, Manticore Siege artillery, Null Saboteurs, Vulture Bombers (aircraft rules only), and the **Siege Colossus** boss with four independently targetable components (Drive Engine, Shield Generator, Siege Cannon, Reactor Core). Bosses arrive every fifth wave but were rebalanced: lower hull/component health with gentler boss-only scaling (`+7.5%` HP per wave), 22% armour, a 25% shield, lower cannon damage, a reduced escort (70% of a normal wave's support units), a 4-second arrival pause after the escort, and a larger £700 bounty. Siege and Colossus units can destroy destructible formations blocking their path.
- **Global Focus Target** — select an enemy (or a boss component), then issue Priority or Exclusive orders to every turret. Each turret reports whether it is engaging, preparing, out of range, blocked, incompatible or missing its target.
- **Live combat telemetry** — per-tower wave damage, kills, shots, accuracy and total damage; per-wave damage by weapon and by enemy type. A compact strip in tower panels shows current-wave performance.
- **Underperformance warnings** — an amber/red warning triangle floats above a turret that has had real opportunities but is underperforming. Hovering it explains the actual cause (armour mitigation, blocked line of sight, incompatible targets, low damage vs. its potential) and suggests a concrete action. No warning is raised for idle towers or short successful engagements; upgrading clears the warning.
- **Info and guidance** — info icons beside panel headings open the relevant Field Guide topic; the guide holds contextual topics, a central tips library, a biome reference (terrain costs per unit class) and the full resource colour legend. Deployment, base, deposit and obstacle panels include plain-language notes. Floating damage numbers can be toggled in Settings.
- **Aircraft (opt-in)** — Airbase and up to three autonomous interceptors; enemy bombers attack walls and the base.
- **Saves** — IndexedDB autosaves after every cleared wave plus manual saves from the pause menu. Save schema version 2 stores the world seed, base position, exploration radius, obstacle modifications, structures, wave state/telemetry and combat stats; version 1 saves are rejected cleanly.
- **After-action report** — victory/defeat summary with damage by source, wave log, wall breaches, boss component kills and a plain-language diagnosis.
- **Data-driven entity architecture** — all core content (tower weapons/frames/modifiers, enemies including the boss, walls/airbase, research techs and tree, resources, aircraft, traps, placeables, projectiles, terrain/biomes, environment, abilities, effects) lives as JSON under `src/Game/Content/core/` and is registered through isolated domain managers with namespaced ids (`core:…`), per-domain schema validation, cross-domain reference checks and structured diagnostics. Core content is bundled with the game build and never downloaded.
- **Mod Manager** — inspect a mod or modpack before installing: metadata and author, source URL/provider, version, game compatibility, complete entity definitions, custom assets (with previews, formats, sizes, dimensions and hashes), scripts, requested permissions, dependencies/incompatibilities, individual asset sizes, total download size and checksum verification. Installing requires explicit acknowledgement of the security notice; version/script changes require fresh acknowledgement. Installed mods and modpacks can be updated, removed (with dependency, modpack and saved-game warnings), and reviewed in an installation history. A diagnostics tab shows validation/registration/script/network errors per mod, domain, entity and file.
- **Modpacks** — JSON modpacks reference external mod sources pinned by version and SHA-256 manifest checksum. Inspection resolves every mod and the resulting content fingerprint; installation is transactional and reproducible (canonical JSON checksum verification, per-file and per-asset hashes, rollback on failure).
- **Browser-native assets & caching** — PNG, JPEG and SVG icons/textures for towers, walls, traps, enemies and other placeable content. Assets are validated (size, dimensions, format, decode sanity, SVG sanitisation that rejects scripts/embedded content and strips event handlers/external references), content-addressed by SHA-256, deduplicated and cached in IndexedDB/Cache API with eviction/quota handling and recovery from retained package bytes. Installed content loads from local cache without contacting its source.
- **Scriptable mods** — mods can ship JavaScript behaviours executed in a Web Worker through a documented, permissioned `frontier` API (`events`, `state.read`, `combat`, `enemy-control`, `resources`, `research`, `spawning`) with argument clamping, async lifecycle, error diagnostics and disposal. An inline fallback exists for environments without Workers and is explicitly reported as non-isolated.
- **Mod Studio** — visual creation of towers (name, description, icon/texture, damage, range, attack speed, cost, targeting, projectile, upgrade path, research requirement, special abilities), enemies (health, speed, armour, bounty, attacks, size, threat, air/saboteur), research technologies and a drag-and-drop visual research tree editor (costs, prerequisites, branches, preview), plus validated PNG/JPEG/SVG asset import. Creations export as standard mod packages and install through the normal mod loader as `custom:` content; installed custom towers are playable from Build → Mod towers.
- **Custom tower achievements** — First Custom Tower, Field Test, Custom Calibration, Bespoke Firepower, Home-Grown Defence, Tower Architect and Community Defender are tracked through the existing lifetime profile. Creating a tower in the Mod Studio is tracked separately from installing community content, and unique ids are never double-counted.

### Design and architecture

- `src/Game/Content/` is the data-driven content layer: per-domain entity managers, schema validation, diagnostics, the shared loader/registry, and all core content as repository JSON (`src/Game/Content/core/`). `src/sim/content.ts` and `src/sim/world.ts` remain compatibility facades so simulation, UI and renderers read core and registered mod content through the same lookups.
- `src/Game/Assets/`, `src/Game/Security/`, `src/Game/Storage/` provide PNG/JPEG/SVG validation and SVG sanitisation, content-addressed asset caching (IndexedDB + Cache API), canonical JSON, SHA-256 hashing and deterministic fingerprints.
- `src/Game/Mods/` implements mod manifests, HTTP and GitHub providers, pre-install inspection, dependency/conflict resolution, transactional install/update/remove, offline hydration, modpacks with checksum/fingerprint verification, installation history and saved-game reference checks.
- `src/Game/ModRuntime/` implements the permissioned `GameApi`, Web Worker script transport, inline fallback, and script diagnostics. `src/Game/ModStudio/` holds the draft/editor model, standard package export/import, and `src/Game/Achievements/` bridges custom tower events into the existing lifetime profile.
- `src/sim/` is a pure TypeScript simulation with no React or Three.js imports: fixed timestep (1/60 s), seeded RNG, deterministic chunks, biomes, obstacles, deposits, unbounded A*, congestion routing, combat telemetry and serialization. `src/sim/arsenal.ts` is the data-only Advanced Arsenal catalogue (ammunition, compatible loadouts, upgrade formulas, static defence definitions, wall/tower quotes, disengagement masses and terrain definitions); `src/sim/simulation.ts` owns runtime effects, gravity wells, terrain cells, magazines, status effects, defensive pulses and persisted configurations. `src/sim/arsenal.test.ts` covers ammunition behaviours, unlimited upgrades, every static defence, wall mounting/fortification, terrain channels, hazard kills, black-hole interference and save round-trips.
- `src/engine/render/` owns Three.js rendering: orthographic camera, chunk ground shader (biomes/terrain/exploration grid), instanced formation rocks and deposit crystals/glows, structure and enemy views, pooled effects, damage-number overlay and warning tooltip. Turret art uses 256px procedural sprites plus animated upgrade halos, firing recoil, muzzle flashes and pulsing static-defence fields.
- `src/Game/Progression/` holds the persistent player profile service, pure progression state/reward rules, configurable curve, research manager/graph validation, declarative effect resolver, radial layout generator and achievement bridge. `src/lobby.ts` and `src/settings.ts` hold pure lobby/identity/game-mode catalogues and the central settings store (presets, sanitising, persistence, device recommendation, renderer profile derivation, frame limiter check). Every UI component lives in its own directory under `src/ui/<Component>/` with a colocated `<Component>.css` file; `src/ui/common/` holds shared icons, guides and hooks. `src/ui/MainMenu/` is the persistent application shell; `LobbyPlay`, `ModePopout`, `ResearchScreen`, `ModsScreen`, `SettingsScreen`, `GameScreen`, `HudPanels`, `Panels`, `InfoPanels`, `InfoButton`, `Modals`, `ModManager`, `ModStudio`, `ServiceRecord` and `ServiceRecordDialog` are separate component modules. Lobby artwork lives as lightweight SVG scenes in `src/assets/lobby/` and is loaded through the lazy Mods/Mod Studio chunks where appropriate. `src/styles.css` is now a short ordered manifest importing `src/styles/base.css`, `src/styles/theme.css` and each component's CSS.
- `src/ui/` also owns the deployment screen, battle HUD, contextual panels (tower, build, research, base, credits, wave, settings, combat, field guide), modals, tutorial prompts, the Mod Manager (embeddable without modal chrome) and Mod Studio. The Renderer applies registered custom entity textures and the Build panel lists registered mod towers.
- `src/session.ts` glues simulation, renderer, input, audio and UI snapshots together; UI panels never touch simulation internals directly. It subscribes to the central settings store and pushes changes into `Renderer.applySettings`, `Simulation.setMaxActiveEnemies` and the frame limiter live.
- `src/engine/` separates reusable engine/platform code from game logic: `engine/render`, `engine/audio`, `engine/save`, `engine/input` (touch/mouse placement helpers), `engine/math` (seeded RNG), `engine/navigation` (A*) and `engine/format` (number/credit formatting). `src/sim/`, `src/Game/`, `src/session.ts` and `src/ui/` hold game-specific simulation, content/progression and presentation.
- `src/engine/audio/` synthesises all sounds at runtime with WebAudio; no audio assets are shipped.

### Performance

Late waves stay smooth under heavy mazes and dozens of enemies:

- Ground units only run full congestion-aware A* on their unit-profile cadence (`evaluatePeriod`, 1.25–3.0s) or immediately when the grid changes (new wall, destroyed obstacle), a next cell is blocked, or the stuck watchdog fires. Route validity is still checked every tick.
- A* searches are time-sliced with a per-tick budget (2 route searches) so periodic re-planning never produces a frame spike; stuck recovery, sabotage targets and spawn routes bypass or consume that budget as needed.
- Pathfinding uses numeric cell ids, numeric occupancy lookups, cached chunk references and typed-array-free flat structures instead of per-neighbour string keys.
- Benchmark at wave 15 with 80-cell exploration radius: empty defence ≈ **13.5 ms → 0.25 ms** per simulation tick; wall maze + 8 turrets ≈ **28 ms → 0.55 ms** per tick.
- Rendering batches chunk ground into a data-texture shader, uses instanced props/rocks/crystals and pooled effects/meshes; UI snapshots are throttled and leave panel/DOM work out of the simulation loop.

### Deployment (GitHub Pages)

The site is a fully static single-page build served at **https://frontier-td.github.io/** from the `frontier-td/frontier-td.github.io` repository.

- `vite.config.ts` uses `base: './'`, so built assets resolve from the root (or any subpath) without a server.
- `.github/workflows/deploy.yml` installs dependencies with `npm ci`, runs `npm test`, builds `dist/`, and deploys it with GitHub Pages Actions on every push to `main`.
- `public/.nojekyll` is copied to `dist/` so Pages serves the build verbatim.
- Saves use browser IndexedDB and all game data is bundled locally — no backend required.

### Mobile & PWA

FRONTIER is installable as a standalone app on Android/iOS and tuned for phones:

- `public/manifest.webmanifest` + `public/sw.js` (service worker): standalone display, themed status bar, app icons (192/512/maskable/apple-touch) and an offline app shell. Navigation is network-first; hashed assets are cache-first, so repeat launches are instant and offline play works after the first visit.
- Native-style mobile shell: compact floating status bar (credits, pause, speed, combat, settings), safe-area-aware top and bottom insets, bottom tab bar for Build/Walls/Research/Base, a floating wave launcher, grabber-style bottom sheets for panels and selection details, and a full-height Field Guide/Combat sheet.
- Mobile performance profile: canvas pixel ratio capped at 1.5 (instead of 2), MSAA disabled on coarse-pointer devices, reduced explosion particle counts, camera reframed to 19.5 world units tall and zoomed to 1.12× on portrait phones, touch hover/ghost recomputation skipped while dragging, and React HUD snapshots throttled to 160 ms. On a 390×844 DPR-2 emulated phone with 255 structures, 29+ enemies at 3× speed, frame time held 16.7 ms (60 fps) with the simulation averaging ~0.55 ms/update.
- Touch ergonomics: 44–56 px touch targets, light haptic feedback where supported, no pinch/double-tap page zoom, and touch-specific placement controls. Keyboard shortcuts are hidden on phones (Settings and Pause field manuals show only touch gestures; tutorial copy is device-neutral).
- **Draggable deployment**: on touch, press and drag the base preview itself to reposition it (its green/red footprint updates live); release on a valid cell to found the base. Two-finger gestures still pan and pinch-zoom the camera during deployment.
- **Move-then-confirm placement (towers, Airbase, traps and walls)**: picking any buildable structure on a touch device immediately renders a translucent, colour-tinted ghost preview of that actual item (tower base + rotating head, wall panel, trap tile) plus the turret range circle on a valid cell beside the base. Drag the ghost (keeping the grabbed point under the finger, including 4×3 Airbase footprints) or tap any cell to move it. Dragging empty ground pans the camera without moving the ghost. A placement bar above the wave button shows round **✕ Cancel** and **✓ Place** buttons (✓ is disabled and the ghost turns red with a reason when the site is invalid). Nothing is placed until ✓ is tapped; ✕ cancels; tapping cells or dragging empty ground never places anything on touch. Confirming ends placement mode. Desktop keeps hover preview + click placement and drag-painted walls.
- **Real grabber handles**: every bottom sheet (Build, Research, Base, Credits, Wave, Settings, Field Guide, Combat and selected-tower/trap/deposit panels) has an explicit grabber handle; drag it down 84 px or flick it (≥ 24 px quickly) to dismiss, with a spring-back animation on small drags.
- Keyboard shortcuts are hidden on phones: Settings and Pause field manuals show only touch gestures, build hints and the deployment hint use touch wording, and tutorial copy is device-neutral.
- **Lifelong service record**: kills by enemy type, bosses destroyed, highest wave reached, waves cleared, campaigns won/lost, credits earned, damage dealt and play time persist in `localStorage` (`frontier-lifetime-v1`). Kills/waves/bosses/wins are folded in as they happen; damage, credits and play time sync every 4 seconds, on wave clear, on game over and when leaving a game. The lobby player badge (**DemoPlayer**) opens a live **Service record** dialog with totals, per-type kill counts and 16 progress-tracked achievements (First Blood, Pest Control, Exterminator, Hold the Line, Double Digits, Colossus Slayer, Know Your Enemy, Campaigner, Marathon and more).

## Tests

`npm test` runs deterministic simulation tests covering:

- deployment validation across the starting bounds and the 2-cell inset, plus the guaranteed-clearing rules
- deterministic lazy chunk generation far outside any fixed board and coherent seven-biome coverage
- multi-cell natural formations, construction blocking, destruction, cell release and persisted modifications
- biome terrain rules and unit-specific movement costs (including impassable hazards), and construction allowed on rough terrain while hazards/deposits/obstacles still block building
- boss-wave balance: fifth-wave bosses, reduced escort, slower boss HP scaling, toned-down Colossus stats and shield, raised wave bonuses/starting credits
- colour-coded deposits, starter deposits blocking construction and discovery rules
- free wave start/advance (zero fees and no upkeep deductions), kill bounties, bonuses and victory
- independent unit route choices, congestion avoidance, dynamic rerouting, immediate wall reroutes, wall-line gap finding, stuck recovery and the per-tick route search budget
- placement refused when any enemy overlaps the footprint (including partial body overlap), including air enemies
- Saboteur wall breaching vs. other ground units, sabotage of long-range emplacements (Rocket Batteries, Rail Cannons etc.) and Airbases, Siege breaching destructible formations, aircraft opt-in
- expanded arsenal behaviours: Flamethrower burn/splash, Lava Coater splash + lava coating (16 dps for 5s), Cryo Emitter chill vs aircraft, Saw Blade lane piercing + Diamond-Tipped Blades armour penetration, Tesla chain, Rocket Battery splash, Ray Gun piercing, Tornado Tower push-back with boss resistance, and air-specialist menu flags
- drivable traps: Vanishing Roadway drivable routing, 5→10 wave slowdown, 3×3 chain tax, level-up offset, upgrades (max 3) and boss snaps; Tar Pit slow, Spike Strip puncture/re-arm, Magnet Mine blast/knockback
- global Focus Target eligibility/lifecycle, bosses with destructible components
- per-tower/wave combat telemetry, damage events, warnings for armour, line of sight and incompatible weapons, no false warnings
- free unlimited exploration in every direction
- modular turret stats, upgrades/caps, sell refunds, payloads, rule preset sanitisation
- save round-trip (version 2) and schema validation
- mobile gesture helpers (ghost footprint hit-testing, offset-preserving ghost drag cells including centered 4×3 Airbase footprints and float-boundary robustness, touch cell conversion, sheet-drag dismiss thresholds) and lifelong profile/achievement logic (batch folding, per-type kills, normalisation, unlock progress)
- data-driven core content loading through every domain manager with namespaced ids, origin stamping, schema/reference/duplicate validation and diagnostics
- asset validation (PNG/JPEG/SVG magic, dimensions, size limits, SVG rejection/sanitisation) plus content-addressed cache dedupe, eviction, missing-asset recovery and invalid-asset diagnostics
- canonical JSON determinism, SHA-256 vectors (Web Crypto + fallback), manifest checksum verification, tamper detection and order-independent content fingerprints
- mod inspection and transactional install/update/remove: security acknowledgement, dependency resolution, duplicate/core-overwrite rejection, origin spoofing, invalid-content isolation, rollback on failure, offline launch hydration, saved-game removal blockers, install history, modpack checksum/fingerprint/reproducibility/rollback, and Mod Studio local package installs
- script runtime: permission enforcement (main-thread and worker), argument bounds, load/runtime diagnostics, worker message transport, generated worker bootstrap, inline fallback and disposal
- Mod Studio: asset import/sanitisation, standard JSON generation for towers/enemies/research, validation errors, package round-trip export/decode and install through the normal loader
- custom tower achievement tracking: creation vs installation, de-duplication, placement/upgrade/kill/match events, community tower usage and new achievement definitions
- persistent progression: new-profile defaults, configurable XP curve, multi-level-up accounting, invalid/duplicate/negative reward rejection, achievement single-claim XP, atomic research-point spending, no deduction on failed unlocks, profile migration/repair, declarative effect stacking and integration into tower cost/stats; deterministic radial layout (overlap-free, multi-mod regions, mod attribution, missing/cyclic prerequisites); mod stage schema/icon/effect validation, Mod Studio stage export/install, read-only mod player API
- settings presets, Custom switching, sanitisation/migration, renderer profile mapping, device recommendation, frame limiter, lobby mode/identity/daily-seed helpers, and the maximum-active-enemies cap (deferred spawning preserves every queued enemy and wave completion, lowering the cap never deletes existing enemies, and 0 restores unlimited spawning)

Optional browser checks live in `scripts/` and use Playwright locally:

```bash
npm install --no-save playwright
npx playwright install chromium
npm run dev -- --port 5199 --strictPort &
node scripts/smoke.mjs http://localhost:5199
```

## Scope of this slice

FRONTIER is built incrementally. The current build includes the endless chunked world, seven biomes with buildable rough terrain, multi-cell formations, player-chosen base deployment, colour-coded deposits, free waves and upkeep removal, independent always-on enemy routing, 12 weapon systems, upgrade markers, four drivable traps, saboteur sabotage targets, rebalanced bosses and economy, live combat telemetry, warning triangles with explanations, damage numbers, info buttons and the field-guide/tips library.

Modding is implemented in this slice: repository-JSON core content, the Mod Manager, Mod Studio, modpacks with checksum/fingerprint verification, browser-native asset caching, the permissioned script runtime and custom tower achievements. Multiplayer networking and community server registries are intentionally out of scope for now.

Systems that are **not** implemented in this slice (their UI hooks are intentionally absent rather than faked):

- colony management, extraction facilities, haulers, rail/pipelines/quantum logistics, industrial supply chains and any resource-income use for deposits
- research effects for gameplay domains that are not yet simulated (resources, vehicles, terrain, environment and ability effects are declaratively registered and queryable through `getResearchModifiers`, while towers, walls and traps consume them in gameplay today)
- power infrastructure and energy budgets
- enemy factions beyond the shared roster, or game modes beyond wave-survival/Endless (Speedrun, Boss Rush and modifier Challenges are labelled in development rather than shown as playable)
- replay/combat-history viewers beyond the after-action report and live combat panel
- multiplayer networking, community server browsers, official matchmaking or a hosted server registry (the Multiplayer lobby keeps selections in state and clearly marks Find Match unavailable)
- user accounts, custom online profiles, character models, 3D avatars, party slots, in-game music and volume channels (DemoPlayer is a compact local default identity)

No monetisation, microtransactions or paid upgrades exist or are planned.
