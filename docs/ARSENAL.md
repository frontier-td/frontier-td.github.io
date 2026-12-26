# Advanced Arsenal Reference

This document summarizes the data-driven weapon, ammunition, upgrade, defensive-structure and terrain systems. The single source of catalogue data is `src/sim/arsenal.ts`; authoritative runtime behaviour lives in `src/sim/simulation.ts`, with presentation in `src/engine/render/Renderer.ts` and configuration UI in `src/ui/Panels/Panels.tsx` / `src/ui/HudPanels/HudPanels.tsx`.

## Ammunition

- **22 types** across `conventional`, `experimental` and `fantasy` categories. Each entry defines `id`, `name`, `category`, `effect`, `description`, `damageMult`, `armorPenBonus`, optional splash/status/effect tunables, colours/glow visual metadata and `unlockCost`.
- **One-time unlock cost, no cost per shot.** Unlocking an ammunition type is paid once for that weapon (`TurretStructure.ammoUnlocked`); switching among unlocked compatible types is free. `setTurretAmmo` enforces compatibility from `WEAPON_AMMO` (core weapons) or family fallback for community weapons.
- **Compatibility** is a data table (`WEAPON_AMMO`), not a chain of per-weapon conditionals. Add a row or family fallback for new content.
- **Effects implemented in simulation:** armour penetration, light-armour bonus, splash radius/damage, burning DoT, chilled/frozen status, stacking corrosive DoT (capped stacks), EMP lockout of enemy attacks/abilities, shock/chain arcs, fragmentation secondary hits, thermobaric blasts, magnetic pull/slow, plasma burn, void gravity wells, quantum multi-target penetration, singularity capture wells that swallow non-boss enemies, chain lightning, frost-nova fields, reality-fracture distortion fields, and annihilation blasts.
- **Visuals** use per-ammunition colour, glowing/swapped tracer colours, pooled trails, arcs, pulses and rings. Visual effects never apply damage.

## Upgrades

Turret upgrades are unlimited. Tower-type construction costs escalate by 3% compounding per existing tower (`TOWER_COST_ESCALATION` / `towerCostMultiplier`), affecting turrets, wall-mounted weapons and static defences but not walls, traps or Airbases. Build-panel and placement hints show the current multiplier. `UPGRADE_ORDER` / `UPGRADE_DEFS` define cost factor, exponential growth and effect per level:

`nextCost = round(max(5, baseWeaponConstructionCost × baseFactor) × growth^currentLevel)`

Because cost grows exponentially, power scales while every purchase becomes more expensive. `linearUpgradeMult` clamps only arithmetic at safe finite bounds to prevent NaN/Infinity; no arbitrary upgrade-level rejection exists. Reload and Magazine Capacity apply only to weapons with a magazine profile (`weaponMagazineProfile`). Accuracy grants critical chance and turn rate; Ammunition Potency scales special ammunition effects.

## Tower visuals

Turret and defence artwork is generated procedurally with no image assets:

- `src/engine/render/artKit.ts` — shared canvas primitives (beveled armour plates, rivets, hazard stripes, gears, contact shadows, glows).
- `src/engine/render/towerArt.ts` — `drawTurretBase` (Sentry, Bastion, Aegis frames), `drawTurretHead` (autocannon, railcannon, pulse laser, plasma mortar, flamethrower, cryo emitter, saw blades, tesla coil, rocket battery, ray gun, tornado tower, lava coater; all drawn pointing right from the sprite centre) and `drawWallMount` (armoured pedestal under wall-mounted weapons).
- `src/engine/render/defenseArt.ts` — `drawDefenseBase`, `drawDefenseHead` and `drawDefenseOverlay` for Radiation, Blades, Push, Gate and Black Hole towers, plus `drawBladeArm` for the serrated rotating blade sprites.

`textures.ts` bakes these into 256px textures (`defenseBases`, `defenseHeads`, `defenseOverlays`, `bladeArm`, `wallMount`). In `Renderer.ts`, each defence view layers its gantry base, superstructure, optional animated overlay (rotating radiation vanes, additive black-hole accretion swirl, flickering gate arcs), a subtle range aura and a pulse ripple triggered by the simulation's `pulse` events. Blade arms rotate with the authoritative `spin` value. Placement ghosts reuse the real base/head art for defences, and wall-mounted turrets receive a pedestal beneath the weapon head.

## Defensive structures

`DEFENSE_DEFS` defines Radiation, Rotating Blade, Push, Electrical Gate and Black Hole towers with base cost/health, radius, damage, interval, tags, routing behaviour and per-stat upgrade curves. `defenseStats(type, levels)` derives runtime values. `DefenseStructure` stores purchased levels, total cost, cooldown and per-enemy blade hit timers.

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
