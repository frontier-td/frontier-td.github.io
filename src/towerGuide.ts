// Data builder for the in-menu Tower Guide: every tower, trap and defence with
// live-computed base stats, usage tips, quick tutorials and mutation counter-glows.

import {
  TRAP_DEFS,
  TRAP_ORDER,
  WEAPONS,
  computeTurretStats,
  emptyUpgrades,
  turretCost,
  FRAMES,
  MODIFIERS,
} from './sim/content';
import { DEFENSE_DEFS, DEFENSE_ORDER } from './sim/arsenal';
import { MUTATION_DEFS, MUTATION_ORDER, mutationForDefenseType, mutationForWeaponFamily } from './sim/mutations';
import type { MutationId, WeaponDef } from './sim/types';

export type TowerGuideKind = 'turret' | 'defense' | 'trap';

export interface TowerGuideMutation {
  id: MutationId;
  name: string;
  color: string;
  description: string;
  immunityLabel: string;
}

export interface TowerGuideEntry {
  id: string;
  name: string;
  kind: TowerGuideKind;
  role: string;
  cost: number;
  hp: number | null;
  color: string;
  family: string;
  description: string;
  stats: Array<{ label: string; value: string }>;
  usage: string[];
  tutorial: string[];
  tips: string[];
  placement: string;
  mutation: TowerGuideMutation;
  tags: string[];
}

export interface TowerGuideSection {
  id: 'turrets' | 'defences' | 'traps';
  label: string;
  blurb: string;
  entries: TowerGuideEntry[];
}

export interface GuideMechanicBlock {
  id: string;
  title: string;
  summary: string;
  lines: string[];
  glows?: TowerGuideMutation[];
}

export interface TowerGuideData {
  sections: TowerGuideSection[];
  mechanics: GuideMechanicBlock[];
}

function mutationInfo(id: MutationId): TowerGuideMutation {
  const def = MUTATION_DEFS[id];
  return {
    id,
    name: def.name,
    color: def.color,
    description: def.description,
    immunityLabel: def.immunityLabel,
  };
}

const pct = (v: number): string => `${Math.round(v * 100)}%`;

interface WeaponGuideNote {
  role: string;
  usage: string[];
  tutorial: string[];
  tips: string[];
  placement?: string;
}

const WEAPON_NOTES: Record<string, WeaponGuideNote> = {
  autocannon: {
    role: 'Rapid all-rounder',
    usage: ['Reliable early backbone against scouts, swarms and aircraft.', 'Cheap damage upgrades scale well; pair with a slowing tower for dense packs.'],
    tutorial: ['Place near the base on a straight lane.', 'Select it and buy Damage once you have spare credits.', 'Use Closest or Fastest to catch fast leak units.'],
    tips: ['Requires line of sight — keep walls from covering its firing lane.', 'Can hit air when the aircraft rule is enabled.'],
  },
  railcannon: {
    role: 'Long-range armour piercer',
    usage: ['Excellent against siege vehicles, tanks and boss components.', 'Its long range lets it cover multiple approach lanes from behind the front line.'],
    tutorial: ['Place behind your walls so enemies queue in its long sightline.', 'Focus Target a Colossus component to strip it from safety.', 'Upgrade Damage for the biggest single-hit gains.'],
    tips: ['Cannot target aircraft.', 'Requires line of sight; avoid deep mazes that hide the lane.'],
  },
  flamethrower: {
    role: 'Short-range fire cone',
    usage: ['Melts tight columns and inflicts burning damage over time.', 'Best just behind a choke or tar pit where vehicles bunch up.'],
    tutorial: ['Pick a corner or gap enemies must cross.', 'Let enemies enter the short cone, then upgrade Damage.', 'Build a choke with walls if enemies walk past it.'],
    tips: ['Ground only — keep another anti-air tower if needed.', 'Flame-immune mutations ignore both its impact and burn.'],
  },
  lava_coater: {
    role: 'Lava splash / burning coat',
    usage: ['Splashes groups and coats vehicles in burning lava over time.', 'Devastating against dense columns and high-health targets.'],
    tutorial: ['Build or attach a lava channel or stand beside a natural lava pool.', 'Place the Lava Coater directly alongside that lava block.', 'Upgrade Damage or Rate to spread the coat faster.'],
    tips: ['Ground only and arcs over walls (no line of sight needed).', 'Placement rule: must touch a lava channel or natural volcanic lava pool (6–8 directions).'],
    placement: 'Must be placed next to a lava channel or natural volcanic lava pool.',
  },
  cryo_emitter: {
    role: 'Control / slow beam',
    usage: ['Chills targets to slow them so guns and walls finish them.', 'Low damage — treat it as a force multiplier, not a solo killer.'],
    tutorial: ['Place where most enemies pass through its beam.', 'Follow up with Autocannons or a damage tower nearby.', 'Upgrade Rate or Range before Damage.'],
    tips: ['Can track aircraft.', 'Cryo-immune mutations ignore both its damage and slow.'],
  },
  pulse_laser: {
    role: 'Anti-armour beam / anti-air',
    usage: ['Strong vs light armour and shields; excellent anti-air.', 'Quick fire rate makes it reliable against fliers when aircraft are enabled.'],
    tutorial: ['Place near the core or a common flight lane.', 'Upgrade Rate for sustained beam pressure.', 'Use against Colossus shield components.'],
    tips: ['Requires line of sight.', 'Laser-immune mutations ignore it completely.'],
  },
  ray_gun: {
    role: 'Piercing line beam',
    usage: ['Hits every enemy along a straight line, 75% damage after the first.', 'Great on long corridors and columns of vehicles.'],
    tutorial: ['Find a long open firing lane toward the base.', 'Place at the lane end so the ray crosses the whole column.', 'Upgrade Damage or Range to extend the sweep.'],
    tips: ['Can sweep aircraft.', 'Needs line of sight at the first target.'],
  },
  tesla_coil: {
    role: 'Chain lightning',
    usage: ['Arcs from the primary target to up to three nearby enemies.', 'Shines in dense clusters and against air groups.'],
    tutorial: ['Place beside a chokepoint so enemies clump within 2.8 cells.', 'Set policy to Strongest or Closest.', 'Upgrade Damage to raise every jump.'],
    tips: ['Laser-immune mutations ignore its arc damage.', 'Requires line of sight to the primary target.'],
  },
  plasma_mortar: {
    role: 'Long-range splash artillery',
    usage: ['Lobs over walls and explodes in an area — ideal behind mazes.', 'Strong against groups and armoured columns.'],
    tutorial: ['Place safely behind your walls with clear range to the choke.', 'Use Siege first or Strongest policy.', 'Upgrade Damage and Rate for larger salvos.'],
    tips: ['Ground only.', 'Arcs over walls; does not require line of sight.'],
  },
  rocket_battery: {
    role: 'Homing explosive support',
    usage: ['Homing rockets burst on clustered ground targets and arc over walls.', 'Reliable reach against fast movers and groups.'],
    tutorial: ['Place behind walls or beside a lane junction.', 'Use Closest or Fastest policy depending on leaks.', 'Upgrade Damage for stronger blasts.'],
    tips: ['Ground only.', 'Plasma-immune mutations ignore its rockets.'],
  },
  saw_blades: {
    role: 'Piercing lane slicer',
    usage: ['Spins a blade through every ground enemy in a straight lane.', 'Strong on long corridors; damage upgrades improve teeth and armour penetration.'],
    tutorial: ['Line it up down a long straight corridor.', 'Place at the corridor mouth so the blade crosses many cells.', 'Upgrade Damage for hardened / diamond-tipped teeth.'],
    tips: ['Ground only.', 'Requires line of sight; Blades/ Saw-immune mutations ignore it.'],
  },
  tornado_tower: {
    role: 'Area wind / knockback',
    usage: ['Lifts and pushes nearby ground vehicles back away from the base.', 'Combine with walls, hazards or turrets to buy time.'],
    tutorial: ['Place where enemies bunch up near a choke.', 'Upgrade Damage to strengthen winds and push further.', 'Use hazards or long-range towers to exploit the delay.'],
    tips: ['Bosses and Wind-immune enemies resist or ignore pushes.', 'Repeated pushes have diminishing returns on the same vehicle.'],
  },
};

function weaponGuideEntry(weapon: WeaponDef): TowerGuideEntry {
  const id = String(weapon.id);
  const local = id.replace(/^core:/, '');
  const note = WEAPON_NOTES[local] ?? {
    role: 'Turret weapon',
    usage: [weapon.description],
    tutorial: ['Place the turret on a clear cell with good lane coverage.', 'Select it to upgrade damage, rate and range.'],
    tips: [weapon.techBand ? `${weapon.techBand}: ${weapon.description}` : 'Check the selected-tower panel for live performance.'],
  };
  const config = { frameId: 'sentry' as const, weaponId: local, modifierId: 'none' as const, policy: 'closest' as const };
  const stats = computeTurretStats(config, emptyUpgrades());
  const cost = turretCost(config);
  const mutationId = mutationForWeaponFamily(weapon.family);
  return {
    id: `weapon:${local}`,
    name: weapon.name,
    kind: 'turret',
    role: note.role,
    cost,
    hp: FRAMES.sentry?.hp ?? null,
    color: weapon.color || '#ffd166',
    family: String(weapon.family),
    description: weapon.description,
    stats: [
      { label: 'Cost (Sentry)', value: `£${cost}` },
      { label: 'Damage', value: `${stats.damage.toFixed(1)} / shot` },
      { label: 'DPS', value: stats.dps.toFixed(1) },
      { label: 'Fire rate', value: `${stats.fireRate.toFixed(2)} /s` },
      { label: 'Range', value: `${stats.range.toFixed(1)} cells` },
      { label: 'Armour pen', value: pct(stats.armorPen) },
      { label: 'Crit', value: `${pct(stats.critChance)} ×${stats.critMult.toFixed(1)}` },
      { label: 'Splash', value: stats.splash > 0 ? `${stats.splash.toFixed(2)} cells` : 'None' },
      { label: 'Projectile', value: stats.projectileSpeed > 0 ? stats.projectileSpeed.toFixed(1) : 'Instant beam' },
      { label: 'Can hit air', value: stats.canHitAir ? 'Yes' : 'No' },
      { label: 'Line of sight', value: stats.requiresLos ? 'Required' : 'Arcs / ignores walls' },
    ],
    usage: note.usage,
    tutorial: note.tutorial,
    tips: note.tips,
    placement: note.placement ?? 'Place on any clear explored ground cell.',
    mutation: mutationInfo(mutationId),
    tags: [String(weapon.family), weapon.techBand].filter(Boolean),
  };
}

const DEFENSE_NOTES: Record<string, { usage: string[]; tutorial: string[]; tips: string[] }> = {
  radiation: {
    usage: ['Persistent area denial that ticks every enemy inside its radius.', 'Overlapping fields do not stack: strongest deals full damage, extras deal 30%.'],
    tutorial: ['Place at a corner where paths cluster.', 'Upgrade Range to widen the field.', 'Avoid overlapping duplicate Radiation Towers unless covering separate lanes.'],
    tips: ['Radiation-immune enemies take no field damage.', 'Field reaches through walls — no line of sight required.'],
  },
  blades: {
    usage: ['Chews through ground enemies in melee radius; strong against swarms and light vehicles.', 'Only damages when a rotating blade physically sweeps the enemy.'],
    tutorial: ['Place beside a wall gap or base approach.', 'Upgrade Blade Count and Damage to turn it into a shredder.', 'Pair with a slow/tar trap so enemies linger.'],
    tips: ['Ground only.', 'Saw/Blade-immune enemies are unaffected.'],
  },
  push: {
    usage: ['Pulses force outward, pushing ground enemies away from the tower.', 'Light units fly far; heavy armour resists. Push enemies into water or lava to destroy them.'],
    tutorial: ['Place near the base or beside a hazard channel.', 'Upgrade Range and Damage to shove harder.', 'Use walls to funnel enemies into the pulse.'],
    tips: ['Wind-immune enemies ignore displacement.', 'Bosses resist pushes heavily.'],
  },
  gate: {
    usage: ['Pass-through electric frame: enemies walk through and take repeated small shocks.', 'Combine with walls and turrets to make a lethal choke.'],
    tutorial: ['Do not block the cell — the gate is drivable terrain.', 'Place on the narrowest choke you have.', 'Upgrade Frequency and Damage for stronger shocks.'],
    tips: ['Shock-immune enemies ignore it.', 'Adaptive enemies ground themselves near the gate and take far less shock damage.'],
  },
  blackhole: {
    usage: ['Drags enemies toward its core; light enemies reaching the core are swallowed.', 'Nearby towers lose 15% range and fire rate — keep it away from your main battery.'],
    tutorial: ['Read the interference preview before placing.', 'Place away from high-value turrets.', 'Upgrade Range and Pull Strength to capture heavy units.'],
    tips: ['Void-immune enemies ignore the pull and capture.', 'Adaptive fast enemies fire rockets at Black Hole Towers to knock out their field.'],
  },
};

function defenseEntry(type: string): TowerGuideEntry {
  const def = DEFENSE_DEFS[type as keyof typeof DEFENSE_DEFS];
  const note = DEFENSE_NOTES[type] ?? { usage: [def.description], tutorial: ['Place on a clear cell with good coverage.'], tips: [] };
  const mutationId = mutationForDefenseType(type);
  return {
    id: `defense:${type}`,
    name: def.name,
    kind: 'defense',
    role: def.category,
    cost: def.cost,
    hp: def.hp,
    color: MUTATION_DEFS[mutationId].color,
    family: def.category,
    description: def.description,
    stats: [
      { label: 'Cost', value: `£${def.cost}` },
      { label: 'Health', value: `${def.hp} HP` },
      { label: 'Radius', value: `${def.baseRadius.toFixed(2)} cells` },
      { label: 'Pulse / hit', value: `${def.baseDamage.toFixed(1)}` },
      { label: 'Interval', value: `${def.baseInterval.toFixed(2)}s` },
      { label: 'Routing', value: def.blocksRouting ? 'Blocks ground paths' : 'Pass-through' },
    ],
    usage: note.usage,
    tutorial: note.tutorial,
    tips: note.tips,
    placement: def.blocksRouting ? 'Place on a clear explored cell; cannot seal the last route to the base.' : 'Pass-through pad; place on a clear explored cell.',
    mutation: mutationInfo(mutationId),
    tags: def.tags,
  };
}

const TRAP_NOTES: Record<string, { usage: string[]; tutorial: string[]; tips: string[] }> = {
  roadway: {
    usage: ['Snaps every 5th vehicle early, slowing to every 10th by late waves.', 'Great on narrow choke paths to delete dangerous units.'],
    tutorial: ['Place on a narrow corridor, not open ground.', 'Select it to upgrade when the late-wave rate slows.'],
    tips: ['Every vehicle counts, bosses included.', 'Neighbouring roadways tax each other: chain them sparsely.'],
  },
  tar_pit: {
    usage: ['Passive 50% slow (bosses 75%) on every ground vehicle crossing it.'],
    tutorial: ['Place at the front of a kill zone so enemies linger under towers.', 'No cooldown — stack value by covering more of the path.'],
    tips: ['Aircraft fly over it.', 'Pairs well with Spike Strip or Magnet Mine behind it.'],
  },
  caltrops: {
    usage: ['Punctures the next ground vehicle for heavy damage and slows it.', 'Re-arms after 6 seconds.'],
    tutorial: ['Place behind a tar pit so the slowed target is hit cleanly.', 'Best on narrow approaches where vehicles pass one by one.'],
    tips: ['Aircraft fly over it.', 'Re-arms on a timer — the tile dims while recharging.'],
  },
  magnet_mine: {
    usage: ['Detonates when a ground vehicle passes, blasting nearby vehicles and throwing survivors back.', 'Re-arms after 9 seconds.'],
    tutorial: ['Place where columns bunch up for the best area hit.', 'Combine with walls or hazards to throw survivors into trouble.'],
    tips: ['Bosses resist the throw.', 'Aircraft fly over it.'],
  },
  spring_trap: {
    usage: ['Launches a ground vehicle in the direction of an active spring side: N = up, E = right, S = down, W = left.', '40% random trigger chance per vehicle, with a guaranteed launch by the 5th crossing since the last launch.'],
    tutorial: ['Select Spring Trap in Build → Traps.', 'Toggle the N/E/S/W buttons in the placement hint so only wanted spring sides are active.', 'Place it beside a hazard or away from your base, and aim springs toward lava/water or open ground.', 'Check the placed trap panel to see active sides and how many more crossings until the guaranteed launch.'],
    tips: ['Launches scale with enemy mass: light vehicles fly far, tanks less, bosses least.', 'Aircraft fly over it.', 'Aim springs toward hazards or off choke exits to buy time.'],
  },
};

function trapEntry(trapType: string): TowerGuideEntry {
  const def = TRAP_DEFS[trapType];
  const note = TRAP_NOTES[trapType] ?? { usage: [def.description], tutorial: ['Place on any open cell.'], tips: [] };
  const isSpring = trapType === 'spring_trap';
  const mutationId = isSpring ? 'wind' : 'kinetic';
  return {
    id: `trap:${trapType}`,
    name: def.name,
    kind: 'trap',
    role: 'Trap',
    cost: def.cost,
    hp: def.hp,
    color: isSpring ? '#ffd166' : '#9ff5e3',
    family: 'trap',
    description: def.description,
    stats: [
      { label: 'Cost', value: `£${def.cost}` },
      { label: 'Health', value: `${def.hp} HP` },
      { label: 'Trigger', value: isSpring ? '40% · guaranteed 5th' : def.behaviour === 'slow' ? 'On crossing' : 'On crossing' },
      { label: 'Re-arm', value: trapType === 'tar_pit' ? 'Passive' : isSpring ? '1.4s after launch' : trapType === 'caltrops' ? '6s' : trapType === 'magnet_mine' ? '9s' : '4s (+chain)' },
      ...(isSpring ? [{ label: 'Default sides', value: 'N + E + S + W (configurable)' }] : []),
    ],
    usage: note.usage,
    tutorial: note.tutorial,
    tips: note.tips,
    placement: 'Pick any open explored cell. Traps never block routing.',
    mutation: mutationInfo(mutationId),
    tags: def.tags ?? [],
  };
}

export function buildTowerGuide(): TowerGuideData {
  const turretEntries = Object.keys(WEAPONS)
    .filter((key) => WEAPONS[key])
    .map((key) => weaponGuideEntry(WEAPONS[key] as WeaponDef));
  const defenseEntries = DEFENSE_ORDER.map((type) => defenseEntry(String(type)));
  const trapEntries = TRAP_ORDER.map((trap) => trapEntry(trap));

  const glows = MUTATION_ORDER.map((id) => mutationInfo(id));
  const frameLines = Object.values(FRAMES)
    .filter((f) => f)
    .map((f) => `${f!.name} (£${f!.cost}, ${f!.hp} HP): ${f!.description}`);
  const modifierLines = Object.values(MODIFIERS)
    .filter((m) => m)
    .map((m) => `${m!.name} (£${m!.cost}): ${m!.description}`);

  const mechanics: GuideMechanicBlock[] = [
    {
      id: 'intelligence',
      title: 'Wave-scaled enemy intelligence',
      summary: 'Enemy coordination grows with the wave number across five tiers: Basic, Coordinated, Tactical, Predictive and Relentless.',
      lines: [
        'Tier 1 (waves 1–4): basic routes; no smart overtaking or cover tucking; low adaptive chance; slow rocket reloads; long barricade cooldown.',
        'Tier 2 (waves 5–9): fast vehicles start overtaking slower non-armoured traffic; adaptive chance rises; barricades appear.',
        'Tier 3 (waves 10–19): fast vehicles tuck behind tanks for cover; rockets hit harder and reload faster; barricades become Tier 2.',
        'Tier 4 (waves 20–34): near-always maneuvering, wider rocket range, stronger escapes and faster barricade deployment.',
        'Tier 5 (waves 35+): always overtakes, maximal rocket damage, widest grounding radius and shortest barricade cooldown.',
        'The Wave panel shows the current tier and exact scaling percentages for the upcoming wave.',
      ],
    },
    {
      id: 'mutations',
      title: 'Mutation glows & immunities',
      summary: 'Coloured glows around an enemy mean it is immune to the matching tower family.',
      lines: [
        'Every tower family has a matching glow colour: build a different damage type to hurt that enemy.',
        'From wave 10 onward, enemies gain one guaranteed baseline glow every 10 waves (wave 10 → 1, wave 20 → 2 …), with rare extra chained glows.',
        'Enemies can chain up to 5 glows — never all types — so a counter tower family always exists.',
        'Wyrm/aura colours on the battlefield match this legend; the enemy panel names each immunity.',
      ],
      glows,
    },
    {
      id: 'adaptive',
      title: 'Adaptive enemies',
      summary: 'Some enemies (and every boss, and every boss wave) adapt countermeasures to your defences — more often at higher intelligence tiers.',
      lines: [
        'Adaptive fast vehicles launch rockets at nearby Black Hole Towers to knock out their gravity field; later waves engage from further away and deal more rocket damage.',
        'Any vehicle trapped in a Black Hole field fires escape rockets: light chassis (Swarms, Scouts, Saboteurs) escape much farther and more often than tanks, siege engines and bosses.',
        'Adaptive enemies near an Electrical Gate brace with voltage grounding — the first shock triggers grounding and later shocks deal only ~15% damage. Higher tiers ground from further away and for longer.',
        'Rocket reload speed, grounding radius/duration, rocket damage and escape distance all scale with the wave intelligence tier.',
        'Watch for Adaptive, Grounded and Rocket-escape feedback; the selected enemy panel shows these tags.',
      ],
    },
    {
      id: 'barricades',
      title: 'Enemy barricades & cover',
      summary: 'Enemies deploy occasional cover barricades at critical moments — limited count and a deploy cooldown prevent spam.',
      lines: [
        'When a ground cluster is pressured near your towers or base, enemies place a barricade between themselves and the threat.',
        'Barricades are passable to enemies, block direct-fire turret line of sight (LOS), block Black Hole pull/capture, and cannot be built on.',
        'Conventional ground towers, radiation, blades, push and hazards cannot destroy them.',
        'Only player aircraft (Runway jets / Airbase interceptors) or ground missile towers (Rocket Battery, Plasma Mortar) can break a barricade.',
        'Barricades harden and deploy faster as waves rise: Tier 1 at wave 2+, Tier 2 from wave 6, Tier 3 from wave 11 … with more health, resistance, a shorter cooldown and a higher active cap.',
      ],
    },
    {
      id: 'bosses',
      title: 'Boss archetypes & milestone waves',
      summary: 'Four bosses and every-25-wave high-end swarms.',
      lines: [
        'Every 5th wave is a Colossus boss wave with trimmed escorts.',
        'From wave 10, every 10th wave adds a rotating boss: Glacier Warden (innate Cryo immunity), Dune Tyrant (innate Flame immunity) or Skybreaker Carrier (airborne, innate Plasma immunity).',
        'Every 25th wave is a milestone: multiple bosses of every archetype arrive together, scaling up each 25-wave tier.',
        'Bosses are always adaptive and drop a breather gap after the escort is cleared.',
      ],
    },
    {
      id: 'terrain',
      title: 'Connected water & lava channels',
      summary: 'Engineered hazards must grow outward from a natural source.',
      lines: [
        'Lava and Water channels can be placed up, down, left, right or diagonally from a matching natural pool or existing connected channel.',
        'Volcanic biomes contain natural lava pools; swamp biomes contain natural deep-pool water sources.',
        'Lava Coater towers must be placed directly alongside a lava channel or natural lava pool.',
        'Connected tiles hide banks and share animated flow; channels never need to seal the base route and kill ground enemies forced onto them.',
      ],
    },
    {
      id: 'frames',
      title: 'Turret frames & loadouts',
      summary: 'Frames trade cost and durability for range, damage, rate or tracking.',
      lines: frameLines,
    },
    {
      id: 'modifiers',
      title: 'Payload modifiers',
      summary: 'Optional built-in modifiers add control at a small impact damage cost.',
      lines: modifierLines,
    },
    {
      id: 'spring',
      title: 'Spring Trap directions',
      summary: 'Springs launch in the selected side direction.',
      lines: [
        'N = up (increasing grid y), E = right (increasing x), S = down (−y), W = left (−x).',
        'Toggle sides in the placement hint before placing. At least one side must stay active.',
        'Each crossing has a 40% chance to launch; the 5th crossing since the last launch is always guaranteed.',
      ],
    },
  ];

  return {
    sections: [
      { id: 'turrets', label: 'Turrets', blurb: 'All twelve weapon platforms with live base stats, usage and tutorials.', entries: turretEntries },
      { id: 'defences', label: 'Static defences', blurb: 'Area denial, melee blades, force pushes, shock gates and gravity wells.', entries: defenseEntries },
      { id: 'traps', label: 'Traps', blurb: 'Drivable trap tiles including the configurable Spring Trap.', entries: trapEntries },
    ],
    mechanics,
  };
}

export const TOWER_GUIDE_DATA: TowerGuideData = buildTowerGuide();
