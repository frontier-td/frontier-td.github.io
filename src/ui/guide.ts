export const GUIDE_CATEGORIES = ['Getting Started', 'Construction', 'Combat', 'Weapons', 'Terrain', 'Resources', 'Logistics', 'Enemies', 'Advanced'] as const;
export type GuideCategory = (typeof GUIDE_CATEGORIES)[number];

export interface GuideTopic {
  id: string;
  category: GuideCategory;
  title: string;
  summary: string;
  what: string;
  why: string;
  how: string[];
  tips?: string[];
}

export const GUIDE_TOPICS: GuideTopic[] = [
  {
    id: 'getting-started',
    category: 'Getting Started',
    title: 'Your first deployment',
    summary: 'Choose a base site, build a defence and clear the first wave.',
    what: 'FRONTIER is a top-down tower defence and battlefield engineering game. You command a base on an endless, chunk-generated world of biomes and natural formations.',
    why: 'A strong opening — a well-placed base and a turret that covers several approach lanes — makes every later wave easier.',
    how: [
      'Pick a base location in the deployment zone. Check nearby resource deposits and open ground.',
      'Open Build (B) and place an Autocannon near the base. It covers one approach lane.',
      'Add two or three more turrets so every side of the base is covered, and use Walls (Q) to steer enemies into kill zones.',
      'Press Start Wave (Enter) when ready. Starting waves is always free.',
      'Destroy enemies for bounties, then upgrade turrets or expand with Explore.',
    ],
    tips: ['Bosses arrive every fifth wave and have targetable components.', 'Terrain matters: swamps slow tanks, ice reduces traction, lava is impassable.'],
  },
  {
    id: 'deployment',
    category: 'Getting Started',
    title: 'Choosing a base location',
    summary: 'How deployment validation works and what to look for.',
    what: 'Before wave 1 you place the 4×4 command base anywhere inside the deployment zone. A preview shows its footprint and whether the site is valid.',
    why: 'The base site determines your starting terrain, nearby deposits and how easily you can route walls and turrets around it.',
    how: [
      'Move the pointer or tap a cell to preview the base. Green means valid, red means the site is blocked.',
      'A valid site needs solid ground, no obstacles or deposits in the footprint, a clear one-cell ring and enough open construction space nearby.',
      'The deployment panel lists deposits within reach and explains any placement problem.',
      'Press Establish Base (or Enter) once the site looks right.',
    ],
    tips: ['The green clearing around the map origin is always safe, but nearby deposits can make other spots more valuable.'],
  },
  {
    id: 'waves',
    category: 'Getting Started',
    title: 'Waves, bounties and territory',
    summary: 'Waves are free to start. Bounties and bonuses fund your defence.',
    what: 'Hostiles spawn just beyond the explored edge in four directions and make their own way to your base. Every model pays its own bounty when destroyed; clearing a wave pays a bonus.',
    why: 'There are no wave fees or mandatory upkeep charges. Your income is entirely driven by how well your defences perform.',
    how: [
      'Start Wave is always free — launch the next assault whenever you are ready.',
      'Each cleared wave expands the explored territory automatically by a small ring.',
      'Use the Explore button in Build → Infrastructure to reveal a larger ring for free, in every direction.',
      'Open the wave panel by clicking the wave indicator in the HUD to inspect the next roster before launching.',
    ],
    tips: ['Bosses lead every fifth wave. The Siege Colossus has four destructible components.', 'Cleared waves autosave your installation.'],
  },
  {
    id: 'build',
    category: 'Construction',
    title: 'Building defences',
    summary: 'Predefined turrets, the advanced Turret Workshop, and placement rules.',
    what: 'Build (B) opens the construction panel: Defence turrets, Support (Airbase when aircraft are enabled) and Infrastructure (Explore). The Turret Workshop is an optional advanced designer.',
    why: 'The basic turrets cover standard roles. Specialised loadouts let you handle a specific enemy mix later.',
    how: [
      'Pick a turret, then click or tap a clear explored cell. A ghost preview shows green when valid, red with the reason when not.',
      'Turrets and walls can be built on any solid or rough ground cell (dirt, sand, ice, scree, mud, ash). Only hazards (lava, deep pools), natural formations and resource deposits block construction.',
      'Rough terrain stays underneath your structures and continues to slow enemy movement, so building on it can help shape enemy routes.',
      'Right-click or press Esc to cancel placement.',
      'Use Custom turret in the Build panel to open the Turret Workshop.',
    ],
    tips: ['Walls are placed from the separate Walls action and can be painted by dragging.', 'Open the Base panel (C) for base health and repairs.'],
  },
  {
    id: 'base',
    category: 'Construction',
    title: 'Base health and repairs',
    summary: 'If the base falls, the mission ends.',
    what: 'The command base is the target of every assault wave. It can be repaired for credits at any time from the Base panel or by selecting the base.',
    why: 'Repairs cost less than losing the installation. A damaged base is a warning that a route is under-defended.',
    how: [
      'Click the Base health indicator in the HUD or press C to see base health and repair cost.',
      'Repair restores the base to full health instantly; the cost depends on missing health.',
      'Use the Base panel overview to check credits, defences and explored area.',
    ],
  },
  {
    id: 'walls',
    category: 'Construction',
    title: 'Walls and route preservation',
    summary: 'Walls cost £25 and shape enemy movement. They never block every route.',
    what: 'Walls are grid-aligned barricades. Conventional ground enemies cannot damage them, but they must path around them or queue behind them. Null Saboteurs breach walls and enemy bombers can bomb them when aircraft are enabled.',
    why: 'Walls turn open ground into corridors and choke points. Combined with terrain, they decide which enemies meet which turrets.',
    how: [
      'Select Walls (Q) and click or drag across cells to paint a wall line.',
      'A permanent structure is rejected if it would seal the last route from the explored frontier to the base.',
      'Build corridors with bends or open pockets so area weapons and Focus Target can hit queued enemies.',
    ],
    tips: ['Saboteurs head straight for walls and cut them open — keep a response force near important corners.', 'Natural rock formations can serve as free walls.'],
  },
  {
    id: 'upgrades',
    category: 'Weapons',
    title: 'Upgrades and targeting policies',
    summary: 'Select a turret to upgrade Damage, Fire Rate or Range and choose how it picks targets.',
    what: 'Each turret can be upgraded up to level 3 in Damage (+18% per level), Fire Rate (+9%) and Range (+6%). Targeting policies decide which enemy it engages autonomously.',
    why: 'Upgrades and policies fix specific weaknesses: armour, short range, or poor target priority. There are no upkeep fees, so every upgrade only adds capability.',
    how: [
      'Click a turret on the battlefield or choose Manage from Research (R).',
      'Buy upgrades in the contextual panel. Upgrading clears old performance warnings so the turret is re-evaluated.',
      'Upgraded towers show pips on the battlefield: Damage (amber, top row), Fire Rate (cyan, middle row) and Range (green, bottom row), one pip per level.',
      'Saw Blade Towers upgrade their teeth through Serrated, Hardened and Diamond-Tipped Blades; each tier adds damage and armour penetration.',
      'Pick a Targeting policy: Closest, Strongest, Weakest, Fastest or Siege first.',
      'Use Focus Target (F) on a selected enemy to override autonomous targeting temporarily.',
    ],
  },
  {
    id: 'focus',
    category: 'Combat',
    title: 'Focus Target',
    summary: 'Direct every compatible turret onto one enemy or boss component.',
    what: 'Select an enemy (click or tap it), then press F for Focus Target or use the enemy panel. Every turret across the battlefield receives the order.',
    why: 'Bosses, siege artillery and Saboteurs are far more dangerous if left alone. Focus Target removes priority threats before they reach the base.',
    how: [
      'Focus Target (priority): compatible turrets prefer this enemy, and engage others when it is out of range or blocked.',
      'Only this target (exclusive): compatible turrets hold fire until the target can be engaged.',
      'Boss components: select a component on the Siege Colossus, then issue the order to strip it first.',
      'The turret status report lists engaging, preparing, out of range, blocked, incompatible and component-lost systems.',
    ],
    tips: ['Incompatible turrets keep firing on their own — ground-only weapons cannot help against aircraft.', 'Press X or Cancel order to return every turret to autonomous targeting.'],
  },
  {
    id: 'tower-performance',
    category: 'Combat',
    title: 'Tower warnings',
    summary: 'A glowing triangle above a turret means it is underperforming — and why.',
    what: 'FRONTIER measures each turret\'s real output against its opportunities. A turret that cannot engage, is blocked, is defeated by armour or deals very little damage shows an amber warning triangle. Critical issues turn red.',
    why: 'Building more towers is not always the answer. The warning tells you whether the problem is armour, line of sight, target compatibility or raw damage.',
    how: [
      'Hover the warning triangle for the exact reason and a suggested action, or click it to open the turret panel.',
      'Struggling against armour: upgrade damage or switch to a weapon with more armour penetration.',
      'Line of sight blocked: reposition the turret or open a firing lane.',
      'Cannot engage these enemies: add an Autocannon or Pulse Laser for aircraft.',
      'Dealing little damage: upgrade, review targeting, or replace the weapon.',
    ],
    tips: ['A turret with no enemies in range is never flagged. Warnings need a few seconds of real opportunity.'],
  },
  {
    id: 'workshop',
    category: 'Weapons',
    title: 'Turret Workshop',
    summary: 'Combine chassis, weapon and payload for a specialised turret.',
    what: 'The Workshop builds custom turrets from three chassis (Sentry, Bastion, Aegis), nine weapons (Autocannon, Flamethrower, Cryo Emitter, Pulse Laser, Saw Blade Launcher, Tesla Coil, Rocket Battery, Rail Cannon, Plasma Mortar) and three payloads (Standard, Incendiary, Cryogenic).',
    why: 'Specialisation beats generalisation: Flamethrowers wash groups in burning fuel, Ice Towers chill enemies to 55% speed, Saw Blades slice through whole lanes and get Diamond-Tipped Blades at level 3, Tesla Coils chain lightning across packs, Rocket Batteries arc homing blasts over walls, Rail Cannons pierce armour, Pulse Lasers track aircraft and Plasma Mortars deliver heavy splash.',
    how: [
      'Open Build → Custom turret to launch the Workshop.',
      'Choose a chassis for its cost, durability, damage, range and rate multipliers.',
      'Choose a weapon and a payload, then place the turret like any other.',
      'Incendiary burns targets over time; Cryogenic slows them; both trade a little impact damage for control. Flamethrowers and Cryo Emitters have their elemental effect built in.',
      'When the aircraft system is disabled, anti-air weapons and turrets are hidden from the Build menu, Research list and Workshop.',
    ],
    tips: ['Mortars and Rocket Batteries ignore line of sight and fire over walls.', 'Rail Cannon, Flamethrower, Saw Blade Launcher, Rocket Battery and Plasma Mortar cannot target aircraft.'],
  },
  {
    id: 'aircraft',
    category: 'Weapons',
    title: 'Aircraft',
    summary: 'An opt-in system: Airbase, interceptors and enemy bombers.',
    what: 'Aircraft are disabled by default. When enabled in Custom rules, you can build an Airbase and up to three autonomous interceptors. Enemy Vulture Bombers also join the assault and can bomb walls near their flight path.',
    why: 'Interceptors give mobile defence anywhere on the map and are the best answer to enemy aircraft. Enemy bombers make static wall mazes less reliable.',
    how: [
      'To enable aircraft, choose Custom rules in the main menu and switch on the Aircraft system.',
      'Build an Airbase from Build → Support (one per base), then select it and build Interceptors.',
      'Interceptors automatically hunt enemy aircraft first, then the nearest ground threat.',
    ],
  },
  {
    id: 'terrain',
    category: 'Terrain',
    title: 'Terrain and biomes',
    summary: 'Seven biomes change appearance, movement costs and what you can build on.',
    what: 'The world is generated in chunks from coherent biome regions: Grassland, Desert, Ice, Moon, Rocky Highlands, Volcanic and Swamp. Each cell is either solid ground, rough terrain or a hazard.',
    why: 'Rough terrain slows different unit classes by different amounts, and A* pathfinding includes that cost. Enemies choose faster routes for their own capabilities.',
    how: [
      'Ground cells are buildable and have normal movement.',
      'Rough cells — dunes, mud, slick ice, craters, scree, ash — are also buildable. The rough ground remains under any structure, and passing enemies still pay its higher movement cost. Scouts, tanks, siege vehicles and swarms each respond differently.',
      'Hazard cells — lava and deep swamp pools — are impassable to ground units and cannot be built on.',
      'The same rough terrain is cheaper for some units than others: hovering swarms ignore most mud and sand penalties, while tanks and siege vehicles struggle in swamp and sand.',
    ],
    tips: ['Use terrain together with walls: funnel heavy vehicles into swamp or sand while your turrets cover the exit.', 'Terrain costs are included in enemy pathfinding, so enemies naturally prefer faster ground.'],
  },
  {
    id: 'obstacles',
    category: 'Terrain',
    title: 'Natural formations',
    summary: 'Large rocks, ice shelves, thickets and outcrops block cells and shape the battlefield.',
    what: 'Natural formations are irregular multi-cell obstacles (often 4–8 cells) placed across the world. They block movement, construction and line of sight.',
    why: 'Formations create chokepoints and free walls, but they can also hide approach lanes or deny building space. Some can be removed by the right enemy — or made irrelevant by a route around them.',
    how: [
      'Select a formation to see its size, type, health and whether it is destructible.',
      'Indestructible formations force every ground unit to path around them.',
      'Destructible formations (weaker rock, ice shelves, dense thickets) can be smashed by Manticore Siege vehicles and the Siege Colossus when they block the unit\'s chosen route.',
      'When a formation is destroyed its cells become cleared ground, opening both movement and construction.',
    ],
  },
  {
    id: 'deposits',
    category: 'Resources',
    title: 'Resource deposits',
    summary: 'Colour-coded deposits are future mining sites. Select one to inspect it.',
    what: 'Resource deposits appear as glowing clusters of two to five cells. Each resource type always uses the same colour, listed in the guide\'s resource legend.',
    why: 'Deposits mark valuable ground and cannot be built on or crossed. Their locations should influence where you establish your base and how you expand.',
    how: [
      'Select any glowing deposit to see its resource, quantity, biome and size.',
      'Deposits block construction and ground movement, so plan walls and approach lanes around them.',
      'Deposits outside the explored area are hidden by fog until you Explore further.',
    ],
    tips: ['Mining facilities, resource extraction and transport logistics are not implemented in this build. Deposits are surveyable expansion sites for now.'],
  },
  {
    id: 'logistics',
    category: 'Logistics',
    title: 'Mining and transport',
    summary: 'Planned systems: extraction facilities and logistics networks.',
    what: 'The wider design calls for mining facilities on deposits and a progression of transport systems (drones, trucks, rail, pipelines, quantum links).',
    why: 'In the full game, extracted resources would need to be transported to the base and could be intercepted by enemies.',
    how: [
      'Not available in this build: deposits can be inspected, but there is no mining facility, transport route or resource inventory yet.',
      'Your economy currently runs on credits from enemy bounties and wave bonuses.',
      'Territory exploration is already in place so future extraction sites can be scouted.',
    ],
  },
  {
    id: 'enemies',
    category: 'Enemies',
    title: 'Enemy intelligence',
    summary: 'Enemies make their own route decisions and have distinct roles.',
    what: 'Scouts, swarms, tanks, siege vehicles, saboteurs, bombers and the Siege Colossus each have their own speed, armour, abilities and movement profile.',
    why: 'Each enemy independently evaluates terrain cost, distance, congestion and its own breaching abilities. Two units heading for the same base may take different routes.',
    how: [
      'Light units and swarms avoid crowded lanes and detour readily; heavy tanks and siege vehicles accept congestion and prefer reliable routes.',
      'Null Saboteurs prefer to cut straight through walls. Siege vehicles and the Collosus can smash destructible rock formations in their way. Bombers fly over walls and bomb them.',
      'Open an enemy\'s panel to see health, armour, bounty, threat, abilities and weaknesses.',
    ],
    tips: ['Congestion matters: a slow siege vehicle in a narrow lane makes faster units behind it look for another route — or queue up for area weapons.'],
  },
  {
    id: 'congestion',
    category: 'Advanced',
    title: 'Congestion and route manipulation',
    summary: 'How independent routing and traffic interact with your layout.',
    what: 'Every ground enemy periodically re-evaluates its route using terrain cost, its own breaching options and a live congestion penalty for crowded cells. A slow vehicle ahead can make a detour worthwhile.',
    why: 'You cannot rely on every enemy walking into the same kill box. Strong layouts cover multiple lanes while making the preferred lane deadly.',
    how: [
      'Use terrain and walls together: make the fast lane pass through your strongest defences.',
      'Wide corridors let light units slip around slow vehicles; narrow ones force queues that area weapons exploit.',
      'Units only reroute when an alternative is meaningfully better, so short detours are ignored.',
      'A unit blocked in traffic re-evaluates quickly; destroy the obstruction or keep the pressure on.',
    ],
  },
];

export const GUIDE_BY_ID: Record<string, GuideTopic> = Object.fromEntries(GUIDE_TOPICS.map((t) => [t.id, t]));

export const BIOME_GUIDE: { id: string; name: string; terrain: string; ground: string; rough: string; hazard?: string }[] = [
  { id: 'grassland', name: 'Grassland', terrain: 'Buildable ground is common; scattered rough soil patches slow heavy units.', ground: 'Standard buildable ground.', rough: 'Soft soil and moss slow heavy units slightly — structures can still be built on it.' },
  { id: 'desert', name: 'Desert', terrain: 'Wide dunes cover much of the sand sea.', ground: 'Sand flats are buildable.', rough: 'Loose dunes slow heavy and siege vehicles sharply.' },
  { id: 'ice', name: 'Ice', terrain: 'Snow plains broken by slick frozen patches.', ground: 'Packed snow is buildable.', rough: 'Black ice cuts traction — tanks and siege lose speed.' },
  { id: 'moon', name: 'Moon', terrain: 'Regolith plains and crater rubble.', ground: 'Regolith flats are buildable.', rough: 'Crater rubble slows heavy units; swarms skim over it.' },
  { id: 'highlands', name: 'Rocky Highlands', terrain: 'Dense rock formations and broken scree.', ground: 'Packed rock is buildable.', rough: 'Scree is rough underfoot; many formations block routes.' },
  { id: 'volcanic', name: 'Volcanic', terrain: 'Basalt fields cut by glowing lava channels.', ground: 'Cooled basalt is buildable.', rough: 'Ash slows movement.', hazard: 'Lava is impassable and cannot be built on.' },
  { id: 'swamp', name: 'Swamp', terrain: 'Murky mud broken by deep pools.', ground: 'Firm ground is buildable.', rough: 'Mud slows nearly everyone — except hovering swarms.', hazard: 'Deep pools are impassable and cannot be built on.' },
];
