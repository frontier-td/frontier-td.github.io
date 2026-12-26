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
