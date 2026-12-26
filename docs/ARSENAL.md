# Advanced Arsenal Reference

This document summarizes the data-driven weapon, ammunition, upgrade, defensive-structure and terrain systems. The single source of catalogue data is `src/sim/arsenal.ts`; authoritative runtime behaviour lives in `src/sim/simulation.ts`, with presentation in `src/engine/render/Renderer.ts` and configuration UI in `src/ui/Panels/Panels.tsx` / `src/ui/HudPanels/HudPanels.tsx`.

## Ammunition

- **22 types** across `conventional`, `experimental` and `fantasy` categories. Each entry defines `id`, `name`, `category`, `effect`, `description`, `damageMult`, `armorPenBonus`, optional splash/status/effect tunables, colours/glow visual metadata and `unlockCost`.
- **Sequential unlocks, one-time cost, no cost per shot, no wave gate.** For each weapon, compatible rounds form an unlock chain from Standard through increasingly advanced ammunition ordered by unlock cost (`ammoUnlockChain`, `ammoPrerequisite`, `ammoUnlockState`). Unlocking tier N requires tier N-1 to be unlocked first; skipping ahead is refused without charging. Every tier is available from wave 1. Unlocking is paid once per turret/wall mount (`TurretStructure.ammoUnlocked`); switching among unlocked compatible types is free. `setTurretAmmo` enforces compatibility from `WEAPON_AMMO` (core weapons) or family fallback for community weapons plus the sequential prerequisite.
- **Compatibility** is a data table (`WEAPON_AMMO`), not a chain of per-weapon conditionals. Add a row or family fallback for new content.
- **Limits & balance:** gravity wells share pull when overlapping (`1/√count`); Singularity Rounds swallow at most 2 non-boss enemies below 45% health before collapsing, while sturdier targets take one void burst per 0.65 s and are shoved clear. Chain Lightning jumps to 4 targets within 2.6 cells. Unlock costs: Tracer 25, Armour Piercing / Hollow Point 45, Incendiary 50, High Explosive 60, Fragmentation 65, AP-E 85, Cryo 120, Corrosive 130, EMP 140, Shock 150, Magnetic 150, Thermobaric 160, Plasma 240, Void 300, Quantum 340, Chain Lightning 340, Frost Nova 340, Reality Fracture 380, Singularity 560, Annihilation 800.
- **Effects implemented in simulation:** armour penetration, light-armour bonus, splash radius/damage, burning DoT, chilled/frozen status, stacking corrosive DoT (capped stacks), EMP lockout of enemy attacks/abilities, shock/chain arcs, fragmentation secondary hits, thermobaric blasts, magnetic pull/slow, plasma burn, void gravity wells, quantum multi-target penetration, singularity capture wells that swallow non-boss enemies, chain lightning, frost-nova fields, reality-fracture distortion fields, and annihilation blasts.
- **Visuals** use per-ammunition colour, glowing/swapped tracer colours, pooled trails, arcs, pulses and rings. Visual effects never apply damage.

## Upgrades

Turret upgrades are unlimited. Tower-type construction costs escalate by 3% compounding per existing tower (`TOWER_COST_ESCALATION` / `towerCostMultiplier`), affecting turrets, wall-mounted weapons and static defences but not walls, traps or Airbases. Build-panel and placement hints show the current multiplier. `UPGRADE_ORDER` / `UPGRADE_DEFS` define cost factor, exponential growth and effect per level (damage 16%/level, factor 0.4, growth 1.62; fire rate 8%, 0.45, 1.68; range 5.5%, 0.34, 1.58; crit 3.5pp, 0.45, 1.72; ammo potency 6%, 0.38, 1.62):

`nextCost = round(max(5, baseWeaponConstructionCost × baseFactor) × growth^currentLevel)`

Because cost grows exponentially, power scales while every purchase becomes more expensive. `linearUpgradeMult` clamps only arithmetic at safe finite bounds to prevent NaN/Infinity; no arbitrary upgrade-level rejection exists. Reload and Magazine Capacity apply only to weapons with a magazine profile (`weaponMagazineProfile`). Accuracy grants critical chance and turn rate; Ammunition Potency scales special ammunition effects.

## Tower visuals

Turret and defence artwork is generated procedurally with no image assets:

- `src/engine/render/artKit.ts` — shared canvas primitives (beveled armour plates, rivets, hazard stripes, gears, contact shadows, glows).
- `src/engine/render/towerArt.ts` — `drawTurretBase` (Sentry, Bastion, Aegis frames), `drawTurretHead` (autocannon, railcannon, pulse laser, plasma mortar, flamethrower, cryo emitter, saw blades, tesla coil, rocket battery, ray gun, tornado tower, lava coater; all drawn pointing right from the sprite centre) and `drawWallMount` (armoured pedestal under wall-mounted weapons).
- `src/engine/render/defenseArt.ts` — `drawDefenseBase`, `drawDefenseHead` and `drawDefenseOverlay` for Radiation, Blades, Push, Gate and Black Hole towers, plus `drawBladeArm` for the serrated rotating blade sprites.

`textures.ts` bakes these into 256px textures (`defenseBases`, `defenseHeads`, `defenseOverlays`, `bladeArm`, `wallMount`). In `Renderer.ts`, each defence view layers its gantry base, superstructure, optional animated overlay (rotating radiation vanes, additive black-hole accretion swirl, flickering gate arcs), a subtle range aura and a pulse ripple triggered by the simulation's `pulse` events. Blade arms rotate with the authoritative `spin` value. Placement ghosts reuse the real base/head art for defences, and wall-mounted turrets receive a pedestal beneath the weapon head.

## Defensive structures

`DEFENSE_DEFS` defines Radiation, Rotating Blade, Push, Electrical Gate and Black Hole towers with base cost/health, radius, damage, interval, tags, routing behaviour and per-stat upgrade curves. `defenseStats(type, levels)` derives runtime values. `DefenseStructure` stores purchased levels, total cost, cooldown and per-enemy blade hit timers. Current base values: Radiation £150 / 260 HP / 2.5 radius / 10 dmg / 0.6 s (fields saturate: strongest covering tower deals full damage, other overlapping towers deal 30%); Blades £150 / 280 HP / 1.75 radius / 24 dmg / 0.38 s; Push £160 / 260 HP / 3.0 radius / 1.45 force / 2.4 s; Gate £100 / 220 HP / 0.95 radius / 6 dmg / 0.4 s; Black Hole £680 / 520 HP / 3.7 radius / 0.8 pull / 2.2 s / 0.8 capture radius. Radiation also emits pulse rings on hit and the gate/defences drive their overlay FX from the same pulse events.

- Radiation pulses damage all enemies within radius at a controlled interval.
- Blades rotate continuously and only apply damage when a blade geometrically overlaps a target, with a per-target collision interval.
- Push pulses displace ground enemies away using mass from `enemyDisplacementMass`; displacement may enter hazard cells.
- Gates do not block routing; enemies in contact receive repeated small shocks.
- Black holes pulse pulling enemies toward the core; non-boss enemies reaching capture radius are swallowed, bosses take damage and are pushed back. Nearby turrets receive reduced range/fire rate; `blackholeInfluenceAt()` supplies placement-warning data.

## Walls and mounted weapons

Walls gain unlimited `level`, damage-resistance `armor`, health multipliers via `wallUpgradeQuote(level, baseCost)`, and optional `mount: TurretStructure`. Fortify to at least level 1, then install a compatible weapon from `WALL_MOUNTABLE_WEAPONS`. Mounted weapons use the same simulation update, ammunition, upgrades, targeting and telemetry as free turrets. Destroying the wall removes its mount.

## Engineered terrain

`Simulation.terrainBlocks` maps cell keys to `water` or `lava`. Placement is validated like walls: explored, clear of structures/obstacles/deposits/enemies, affordable, and never sealing the last base route. Terrain blocks normal enemy routing. The renderer draws full-cell seamless animated textures (shared tiling maps) with banks only on boundaries against open ground or other terrain, so adjacent cells read as continuous channels. Ground enemies entering either hazard are destroyed by `consumeHazard`; displacement effects stop inside hazardous cells so push/pull combos resolve correctly.

## Persistence

`SerializedSim` adds optional `terrain` entries, while structures serialize all new fields. `Simulation.fromSerialized` normalizes legacy saves: default ammo/standard unlocks, wall fortification defaults, defence upgrade maps, and terrain cells. Legacy version-2 saves remain valid.

## Enemy scaling & run summaries

`waveScaling(wave, rules)` in `src/sim/content.ts` uses compounding growth: regular HP `1.08^(wave-1)`, boss HP `1.07^(wave-1)`, damage `1.055^(wave-1)` and reward `1 + 0.04*(wave-1)`, all multiplied by `rules.enemyScaling` (reward not scaled). Wave-clear bonus is `60 + 16 * wave`. `Simulation.runSummary()` exposes challenge/tactical counters (`peakCombatTowers`, build counts, distinct `ammoUsed`, `killsByCategory` for hazard/shock/blade/void/radiation, base health/damage) and the session folds it into `src/challenges.ts` on every wave clear and game over. Exploration is never automatic: `Simulation.exploreFurther()` sells survey rings via `exploreCostForTier(tier)` (`120 * 1.6^tier`) and only expands once paid.

## Teleporter network (`teleporter` / `receiver` structures)

- **Teleporter Gate** (`TeleporterStructure`, kind `teleporter`, 1×1, 260 HP, £320 base) and **Receiver** (`ReceiverStructure`, kind `receiver`, 1×1, 200 HP, £180) are drivable pass-through pads: they occupy a cell for construction but are treated as passable by routing, `cellRouteCost`, `isCellHardBlockedFor` and pathfinding, so they never block enemy movement.
- **Escalating cost & cap:** `teleporterCost(count)` in `src/sim/content.ts` = `round(320 × 1.5^count)` → £320, £480, £720, £1080, £1620; `canPlace` refuses a sixth gate (`TELEPORT_MAX = 5`). Receivers are flat £180 and unlimited. Both sell for 50% of `totalCost`.
- **Base-access rule:** `canPlace('receiver')` requires `cellReachesBase(x, y)` — a BFS from the receiver cell to a base-adjacent cell over `passableForRoute`. Every blocking placement (`placeStructure` for walls/turrets/etc., `placeDefense` with `blocksRouting`, and `placeTerrain`) additionally runs `receiversAccessible(footprint)`, which temporarily treats the new footprint as solid and re-checks every placed receiver. Construction that would cut a receiver off from the base is rejected. `removeStructure` re-links gates to another receiver if one remains and clears rules pointing at the removed receiver.
- **Linking & smart rules:** gates store `receiverId`, `smartRouting`, `rules: Record<EnemyType, receiverId>` and `teleports`. New gates auto-link to the nearest existing receiver; new receivers auto-link unlinked gates. `setTeleportReceiver(gateId, receiverId | null)` changes the default destination. `upgradeTeleporter(gateId)` purchases the expensive one-time **Smart Routing** upgrade (`TELEPORT_SMART_COST = 800`); `setTeleportRule(gateId, enemyType, receiverId | null)` then maps individual ground enemy types to any receiver (null falls back to default). Rules require Smart Routing first; unknown vehicles/receivers are refused.
- **Runtime:** `updateTeleporters` runs after enemy movement each tick. Any living ground enemy (bosses included; aircraft skipped) on a gate cell whose `teleportReadyAt` has elapsed is moved to its resolved receiver's centre (smart rule override → default receiver → fallback), gets `teleportReadyAt = time + 2.2`, clears its route (`path`, `pathIndex`, `pathVersion`, `thinkTimer`, stuck watch) so it re-plans from the receiver, increments `gate.teleports` and emits `{ type: 'teleport', enemyId, enemyType, teleporterId, receiverId, fromX, fromY, toX, toY }`. The renderer draws a beam, violet/amber rings, particles and pulses the pad overlays; `Renderer.handleEvent` maps the event.
- **Serialization:** all gate/receiver fields persist through `structuredClone`; `fromSerialized` defaults legacy/partial fields (`receiverId: null`, `smartRouting: false`, `rules: {}`, `teleports: 0`, `totalCost`).

## Stackable Runways & jets

- `BuildableKind 'runway'` (`RunwayStructure`, kind `runway`, 4×2 centred footprint, £220, 360 HP) is always placeable regardless of `rules.aircraftEnabled`, and multiple runways may coexist.
- `placeStructure` calls `launchRunwayJets`, adding two `PlayerAircraft` with `kind: 'jet'`, `airbaseId = runway.id`. `aircraftCount()` counts only Airbase interceptors (capacity 3 still applies to the Airbase); `jetsFor(runwayId)` reports a runway's jets. Airbase construction/`buildAircraft` remain gated by the optional aircraft rule.
- Jet behaviour in `updatePlayerAircraft`: `JET_SPEED` 7.4, `JET_DAMAGE` 14, `JET_ATTACK_INTERVAL` 0.18 s, `JET_RANGE` 3.9, `JET_SCAN_RANGE` 15, `JET_STANDOFF` 2.6, orbiting their own runway centre when idle. They engage ground and air enemies; interceptors keep their original stats and hover around the base. Selling/destroying a runway removes only its jets. Legacy saves default missing `kind` to `'interceptor'`.

## Resource Miners

- `BuildableKind 'miner'` (`MinerStructure`, kind `miner`, 1×1, £200, 220 HP) can **only** be placed on a resource deposit cell (`canPlace` checks `world.depositAt`; deposit cells are exempt from the normal "deposit in the way" rejection only for miners). Deposits are already impassable in routing, so miners do not affect base routes. They are not counted as combat towers in tower-demand pricing or the Lone Sentry challenge.
- **Income:** `minerYieldPerSec(level)` = `2 + 0.8 × level` credits/sec (levels 0–4: £2.0, £2.8, £3.6, £4.4, £5.2/s). `updateMiners(dt)` runs every simulation tick while the mission is playing, accumulates fractional credits in `MinerStructure.buffer`, banks whole credits into `sim.credits` and `stats.creditsEarned`, and tracks lifetime `extracted`. `upgradeMiner(id)` costs `MINER_UPGRADE_COSTS = [160, 280, 480, 800]`, raises `level` and grants +10% base health per level; upgrading at max level or without funds is refused. Repair works through the normal structure repair path; selling refunds 50% of `totalCost` and leaves the deposit cell buildable.
- **Enemy targeting (5-cell rule):** `targetMinerFor(e)` selects the nearest alive miner whose cell is within `MINER_AGGRO_RANGE = 5` (Chebyshev) of the enemy's cell. Ground enemies in `updateGroundEnemy` first run `updateMinerAggro`: it uses `computeApproachRoute` (A* to an orthogonally adjacent cell, respecting sabotage/obstacle-breaking rules, time-sliced by `routeBudget`) cached per enemy in `minerRoutes` and invalidated on grid changes. Enemies within `MINER_ATTACK_RANGE = 1.25` of the miner centre strike it with `baseDamage` at their normal attack interval (honouring EMP), calling `damageStructure`. If no route exists (e.g. walls block the approach) the enemy falls back to its normal base route, so walls protect miners from ground units. Air enemies in `updateAirEnemy` strafe a miner within 5 cells instead of the base. Destroying/selling a miner clears its approach routes and resets affected enemies' base routes. The panel lists the duty cycle, extracted credits and live threat count within range; the battlefield shows the 5-cell aggro radius when selected.
- **Serialization:** `level`, `depositId`, `buffer` and `extracted` persist; `fromSerialized` clamps/defaults them for older saves.

## Tornado Tower diminishing returns

`pushEnemyAway` (used by the Tornado Tower and Magnet Mine) now applies per-enemy knockback resistance stored on `Enemy.knockbackResist` / `knockbackLastAt`: push distance is `distance × weight × 1 / (1 + 0.85 × stacks)`, stacks cap at 6, decay by 1 when more than 2 s pass without a wind push and reset completely after 5 s. Stacks are gained only when a push actually moves the vehicle. Tornado base push is `2.2 + 0.3 × damage upgrade level`. Colossi remain immune to displacement. This preserves the tornado's delay role while guaranteeing that repeated hits (or a wall of tornado towers) cannot permanently deny enemies access to the base.

## Source & presentation additions

- `src/engine/render/towerArt.ts` + `textures.ts`: `drawRunway`, `drawJetFighter`, `drawTeleporterPad`, `drawReceiverPad`, `drawMiner`, `drawMinerDrill` baked into sprite textures and registered in `SpriteTextures.all`. `Renderer.createStructureView` renders pads with spinning additive energy rings, runways with the 512×256 strip texture, jets at 1.5× scale, and miners with an animated drill overlay plus amber aura. Ghost previews and shadows cover all new kinds; low-health markers apply automatically.
- Selected-structure range overlay: `Renderer` keeps a pooled 128-segment `selectionRange` line loop and `selectionRangeFill` disc; `syncOverlays` computes the effective radius from `sim.getTurretStats` (turrets and wall mounts, including Black Hole interference), `defenseStats` (static defences) or `MINER_AGGRO_RANGE` (miners) and shows it in the matching accent colour while a structure is selected.
- Enemy sprite render cap: `enemyDrawLimit()` returns 90 (lite/mobile), 110 (low enemy detail), 180 (medium) or 240 (high); `drawableEnemies(sim)` prioritises bosses/focused target, then on-screen enemies closest to the camera, then off-screen neighbours. `syncEnemies` creates/updates only that subset and removes views for the rest, while all enemies remain in the simulation. Wave planning (`planWave` / `buildSpawnQueue`) no longer caps per-type counts, so total wave size grows with the wave; preview totals and queues remain identical.

## Multiplayer controller boundary

`src/multiplayer/actions.ts` defines the single `PlayerAction` union (including the new `upgradeMiner`, `upgradeTeleporter`, `setTeleportReceiver`, `setTeleportRule` and `placeStructure` kinds `teleporter`, `receiver`, `miner`, `runway`), `applyAction` shared by local play and the authoritative server, and `sanitizeAction` for strict network-boundary validation. `src/multiplayer/controller.ts` exposes `GameController` with `LocalController` (delegates directly to `Simulation`) and `RemoteController` (WebSocket transport, shadow prediction, server snapshot reconciliation, rejection callbacks, no local saves/advance). `src/multiplayer/authority.ts` implements `GameRoom`/`RoomManager`; `server/index.ts` + `server/ws.ts` provide the zero-dependency HTTP `/health` + WebSocket `/ws` server built by `scripts/build-server.mjs` (`npm run server:build`, `npm run server`).
