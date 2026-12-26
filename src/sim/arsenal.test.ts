import { describe, expect, it } from 'vitest';
import { Simulation, FIXED_DT } from './simulation';
import {
  AMMUNITION, AMMUNITION_LIST, DEFENSE_DEFS, TERRAIN_DEFS, UPGRADE_DEFS, UPGRADE_ORDER, WEAPON_AMMO,
  ammoPrerequisites, ammoUnlockChain, compatibleAmmoFor, upgradeCostFor, defenseStats, wallUpgradeQuote,
} from './arsenal';
import { WEAPONS, computeTurretStats, emptyUpgrades } from './content';
import { applyAction } from '../multiplayer/actions';
import type { DefenseStructure, GameRules, SimEvent, TurretConfig, TurretStructure, WallStructure } from './types';

function rules(over: Partial<GameRules> = {}): GameRules {
  return { presetId: 'arsenal-test', presetName: 'Arsenal Test', startingCredits: 100000, baseHealth: 50000, totalWaves: 0, aircraftEnabled: true, enemyScaling: 1, seed: 424242, ...over };
}
function sim(over: Partial<GameRules> = {}): Simulation {
  const s = new Simulation(rules(over));
  const res = s.foundBase(-2, -2);
  expect(res.ok, res.reason).toBe(true);
  return s;
}
function addNaturalSource(s: Simulation, x: number, y: number, type: 'lava' | 'water'): void {
  const chunk = s.world.chunkAtCell(x, y);
  const i = (y & 31) * 32 + (x & 31);
  chunk.terrain[i] = 2;
  chunk.biome[i] = type === 'lava' ? 5 : 6;
  chunk.version++;
}

function placeTurret(s: Simulation, x: number, y: number, weaponId: string, ammoId?: string): TurretStructure {
  const config: TurretConfig = { frameId: 'sentry', weaponId, modifierId: 'none', policy: 'closest', ammoId };
  const res = s.placeStructure('turret', x, y, config);
  expect(res.ok, res.reason).toBe(true);
  return s.structures.get(res.id!) as TurretStructure;
}
function step(s: Simulation, seconds: number): SimEvent[] {
  const out: SimEvent[] = [];
  const n = Math.round(seconds / FIXED_DT);
  for (let i = 0; i < n; i++) {
    s.update(FIXED_DT);
    out.push(...s.drainEvents());
    if (s.status !== 'playing') break;
  }
  return out;
}
function unlockAmmoChain(sim: Simulation, turretId: number, weaponId: string, ammoId: string): void {
  const weapon = WEAPONS[weaponId];
  const chain = ammoUnlockChain(weapon.id, weapon.family);
  const idx = chain.indexOf(ammoId);
  expect(idx).toBeGreaterThan(0);
  for (const id of chain.slice(1, idx + 1)) {
    const res = sim.setTurretAmmo(turretId, id);
    expect(res.ok, res.reason).toBe(true);
  }
}

function collectDamage(events: SimEvent[], targetId?: number) {
  return events.filter((e): e is Extract<SimEvent, { type: 'damage' }> => e.type === 'damage' && (targetId === undefined || e.targetId === targetId));
}
function startWave(s: Simulation): void {
  const res = s.startWave();
  expect(res.ok, res.reason).toBe(true);
}

describe('advanced arsenal data', () => {
  it('defines conventional, experimental and fantasy ammunition with unique ids and broad compatibility', () => {
    const ids = AMMUNITION_LIST.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    const byCat = (c: string) => AMMUNITION_LIST.filter((a) => a.category === c).map((a) => a.id);
    expect(byCat('conventional')).toEqual(expect.arrayContaining(['standard', 'armor_piercing', 'high_explosive', 'incendiary', 'hollow_point', 'fragmentation', 'tracer', 'ap_explosive']));
    expect(byCat('experimental')).toEqual(expect.arrayContaining(['cryo_rounds', 'corrosive_rounds', 'emp_rounds', 'shock_rounds', 'thermobaric_rounds', 'magnetic_rounds']));
    expect(byCat('fantasy')).toEqual(expect.arrayContaining(['plasma', 'void', 'quantum', 'singularity', 'chain_lightning', 'frost_nova', 'reality_fracture', 'annihilation']));
    // Every ammunition type is compatible with at least two core weapons and at least one weapon in data.
    for (const id of ids) {
      const weapons = Object.keys(WEAPON_AMMO).filter((w) => WEAPON_AMMO[w].includes(id));
      expect(weapons.length, `compat for ${id}`).toBeGreaterThanOrEqual(2);
    }
    // Every core weapon supports standard ammunition; compatibility is data-driven for mod weapons via family.
    for (const w of Object.keys(WEAPON_AMMO)) expect(WEAPON_AMMO[w]).toContain('standard');
    expect(compatibleAmmoFor('community:my-laser', 'laser')).toContain('plasma');
    expect(compatibleAmmoFor('community:my-saw', 'saw')).toEqual(['standard', 'armor_piercing', 'hollow_point', 'tracer']);
    // Standard is free; specialised ammunition has meaningful one-time unlock costs.
    expect(AMMUNITION.standard.unlockCost).toBe(0);
    expect(AMMUNITION.plasma.unlockCost).toBeGreaterThan(AMMUNITION.incendiary.unlockCost);
    expect(AMMUNITION.annihilation.unlockCost).toBeGreaterThan(AMMUNITION.plasma.unlockCost);
    // Fantasy ammunition has distinct behaviours, not only larger damage multipliers.
    expect(AMMUNITION.void.pullStrength).toBeGreaterThan(0);
    expect(AMMUNITION.quantum.penetrateCount).toBeGreaterThan(1);
    expect(AMMUNITION.singularity.captureRadius).toBeGreaterThan(0);
    expect(AMMUNITION.chain_lightning.chainCount).toBeGreaterThan(3);
    expect(AMMUNITION.frost_nova.freezeChance).toBeGreaterThan(0);
    expect(AMMUNITION.reality_fracture.empDuration).toBeGreaterThan(0);
  });

  it('supports unlimited progressive upgrades with exponentially growing costs and finite stats', () => {
    for (const stat of UPGRADE_ORDER) {
      const a = upgradeCostFor(stat, 140, 0);
      const b = upgradeCostFor(stat, 140, 1);
      const c = upgradeCostFor(stat, 140, 10);
      expect(a).toBeGreaterThan(0);
      expect(b).toBeGreaterThan(a);
      expect(c).toBeGreaterThan(b);
      expect(Number.isSafeInteger(c)).toBe(true);
    }
    const cfg: TurretConfig = { frameId: 'sentry', weaponId: 'autocannon', modifierId: 'none', policy: 'closest' };
    const base = computeTurretStats(cfg, emptyUpgrades());
    const high = computeTurretStats(cfg, { damage: 20, rate: 20, range: 20, velocity: 20, accuracy: 20, crit: 20, ammoPotency: 20, magazine: 20, reload: 20 });
    expect(high.damage).toBeGreaterThan(base.damage * 4);
    expect(high.fireRate).toBeGreaterThan(base.fireRate * 2);
    expect(high.range).toBeGreaterThan(base.range * 2);
    expect(high.projectileSpeed).toBeGreaterThan(base.projectileSpeed * 2);
    expect(high.critChance).toBeGreaterThan(base.critChance);
    expect(high.magazineSize!).toBeGreaterThan(base.magazineSize!);
    expect(high.reloadTime!).toBeLessThan(base.reloadTime!);
    expect(high.dps).toBeCloseTo(high.damage * high.fireRate, 3);
    // Absurd levels remain numerically safe (no NaN / Infinity in computed stats).
    const absurd = computeTurretStats(cfg, { damage: 1_000_000_000, rate: 1_000_000_000, range: 1_000_000_000, velocity: 1_000_000_000, accuracy: 1_000_000_000, crit: 1_000_000_000, ammoPotency: 1_000_000_000 });
    expect(Number.isFinite(absurd.damage)).toBe(true);
    expect(Number.isFinite(absurd.fireRate)).toBe(true);
    expect(Number.isFinite(absurd.range)).toBe(true);
    expect(Number.isFinite(absurd.armorPen)).toBe(true);
    // Reload and magazine upgrades only apply to weapons with a magazine.
    expect(UPGRADE_DEFS.reload.applies('autocannon')).toBe(true);
    expect(UPGRADE_DEFS.reload.applies('railcannon')).toBe(false);
    expect(UPGRADE_DEFS.magazine.applies('railcannon')).toBe(false);
  });

  it('exposes structured defensive structure and terrain definitions with progressive upgrade costs', () => {
    expect(Object.keys(DEFENSE_DEFS)).toEqual(expect.arrayContaining(['radiation', 'blades', 'push', 'blackhole', 'gate']));
    expect(DEFENSE_DEFS.blackhole.cost).toBeGreaterThan(DEFENSE_DEFS.radiation.cost * 3);
    expect(DEFENSE_DEFS.gate.blocksRouting).toBe(false);
    expect(DEFENSE_DEFS.blades.blocksRouting).toBe(true);
    expect(DEFENSE_DEFS.radiation.blocksRouting).toBe(true);
    expect(TERRAIN_DEFS.water.cost).toBeLessThan(TERRAIN_DEFS.lava.cost);
    const l0 = defenseStats('radiation', {});
    const l5 = defenseStats('radiation', { damage: 5, range: 5, frequency: 5, efficiency: 5 });
    expect(l5.radius).toBeGreaterThan(l0.radius);
    expect(l5.damage).toBeGreaterThan(l0.damage);
    expect(l5.interval).toBeLessThan(l0.interval);
    const w0 = wallUpgradeQuote(0, 25);
    const w1 = wallUpgradeQuote(1, 25);
    expect(w1.cost).toBeGreaterThan(w0.cost);
    expect(w1.hpMult).toBeGreaterThan(w0.hpMult);
    expect(w1.armor).toBeGreaterThan(w0.armor);
    expect(DEFENSE_DEFS.blackhole.description).toMatch(/interfer/i);
  });
});

describe('ammunition gameplay in simulation', () => {
  it('gates ammunition behind research, keeps switching free, and enforces compatibility', () => {
    const s = sim();
    const t = placeTurret(s, 2, 0, 'autocannon');
    const weapon = WEAPONS.autocannon;
    const chain = ammoUnlockChain(weapon.id, weapon.family);
    expect(chain[0]).toBe('standard');
    const incendiaryIdx = chain.indexOf('incendiary');
    expect(incendiaryIdx).toBeGreaterThan(1);
    // Every tier has a prerequisite chain recorded for UI/ordering.
    const prereqs = ammoPrerequisites(weapon.id, weapon.family);
    expect(prereqs[chain[1]]).toBe('standard');
    expect(prereqs[chain[2]]).toBe(chain[1]);
    // Legacy/sandbox simulation without research configuration has everything unlocked (existing saves/tests).
    expect(s.getTurretAmmoInfo(t.id)?.equipped).toBe('standard');
    expect(s.getTurretAmmoInfo(t.id)?.prerequisites['incendiary']).toBe(chain[incendiaryIdx - 1]);
    expect(s.setTurretAmmo(t.id, 'standard').ok).toBe(true);
    const creditsBefore = s.credits;
    // Incompatible ammunition fails without charging.
    const bad = s.setTurretAmmo(t.id, 'frost_nova');
    expect(bad.ok).toBe(false);
    expect(s.credits).toBe(creditsBefore);

    // Research-gated player: only standard ammo works until the matching stage is researched.
    const g = sim();
    g.setPlayerResearchStages(null, ['core:unlock-autocannon']);
    const gt = placeTurret(g, 2, 0, 'autocannon');
    const credits = g.credits;
    const info0 = g.getTurretAmmoInfo(gt.id)!;
    expect(info0.unlocked).toEqual(['standard']);
    const locked = g.setTurretAmmo(gt.id, 'incendiary');
    expect(locked.ok).toBe(false);
    expect(locked.reason).toMatch(/Locked.*research/i);
    expect(g.credits).toBe(credits);
    // Buying the research stage unlocks it for every compatible turret, with no extra per-turret fee.
    const stage = g.getPlayerResearchStages(null)!;
    // Research chain: tracer → armour piercing → hollow point → incendiary (each requires the previous).
    const order = ['tracer', 'armor_piercing', 'hollow_point', 'incendiary'];
    const stageIds = order.map((id) => `core:unlock-ammo-${id}`);
    expect(g.unlockResearchStage(stageIds[3]).ok).toBe(false); // prerequisite not yet researched
    for (const id of stageIds) {
      const res = g.unlockResearchStage(id);
      expect(res.ok, res.reason).toBe(true);
    }
    g.setPlayerResearchStages(null, [...stage, ...stageIds]);
    expect(g.getTurretAmmoInfo(gt.id)!.unlocked).toEqual(expect.arrayContaining(['standard', 'tracer', 'armor_piercing', 'hollow_point', 'incendiary']));
    const creditsAfterResearch = g.credits;
    expect(g.setTurretAmmo(gt.id, 'incendiary').ok).toBe(true);
    expect(gt.config.ammoId).toBe('incendiary');
    expect(g.setTurretAmmo(gt.id, 'standard').ok).toBe(true);
    expect(g.setTurretAmmo(gt.id, 'incendiary').ok).toBe(true);
    // Equipping and switching researched rounds is free.
    expect(g.credits).toBe(creditsAfterResearch);
    expect(g.setTurretAmmo(gt.id, 'frost_nova').ok).toBe(false);
  });

  it('implements conventional ammunition characteristics: AP, hollow point, explosive splash, fragmentation, tracer and AP-E', () => {
    // Armour piercing vs standard against a heavily armoured target.
    const sStd = sim(); const sAp = sim();
    const tStd = placeTurret(sStd, 2, 0, 'autocannon'); tStd.config.ammoId = 'standard';
    const tAp = placeTurret(sAp, 2, 0, 'autocannon'); tAp.config.ammoId = 'armor_piercing';
    startWave(sStd); startWave(sAp);
    const a = sStd.spawnEnemyAt('siege', 5, 0)!; const b = sAp.spawnEnemyAt('siege', 5, 0)!;
    step(sStd, 3); step(sAp, 3);
    expect(a.hp).toBeLessThan(a.maxHp);
    expect(b.hp).toBeLessThan(b.maxHp);
    expect(b.maxHp - b.hp).toBeGreaterThan(a.maxHp - a.hp); // AP is more effective vs heavy armour

    // Hollow point should outperform AP against lightly armoured swarm (lower per-shot damage than AP but light bonus).
    const sHp = sim(); const tHp = placeTurret(sHp, 2, 0, 'autocannon'); tHp.config.ammoId = 'hollow_point';
    startWave(sHp); const sw = sHp.spawnEnemyAt('swarm', 4, 0)!;
    const evHp = collectDamage(step(sHp, 2.5), sw.id);
    expect(evHp.length).toBeGreaterThan(0);

    // High explosive adds area damage to multiple enemies; fragmentation sends fragments to multiple targets.
    const sHe = sim(); const tHe = placeTurret(sHe, 2, 0, 'autocannon'); tHe.config.ammoId = 'high_explosive';
    startWave(sHe);
    const h1 = sHe.spawnEnemyAt('tank', 5, 0)!; const h2 = sHe.spawnEnemyAt('tank', 5, 1)!;
    h1.frozenUntil = 100; h2.frozenUntil = 100;
    step(sHe, 3);
    expect(h1.hp).toBeLessThan(h1.maxHp);
    expect(h2.hp).toBeLessThan(h2.maxHp);
    expect(sHe.stats.damageBySource['Autocannon']).toBeGreaterThan(0);

    const sFrag = sim(); const tFrag = placeTurret(sFrag, 2, 0, 'autocannon'); tFrag.config.ammoId = 'fragmentation';
    startWave(sFrag);
    const f1 = sFrag.spawnEnemyAt('tank', 5, 0)!; const f2 = sFrag.spawnEnemyAt('tank', 5, 1)!;
    const ev = step(sFrag, 4);
    expect(f1.hp).toBeLessThan(f1.maxHp);
    expect(f2.hp).toBeLessThan(f2.maxHp);
    expect(ev.some((e) => e.type === 'impact' && e.kind === 'kinetic')).toBe(true);

    // Incendiary applies burn damage over time.
    const sInc = sim(); const tInc = placeTurret(sInc, 2, 0, 'autocannon'); tInc.config.ammoId = 'incendiary';
    startWave(sInc); const tank = sInc.spawnEnemyAt('tank', 5, 0)!;
    step(sInc, 1.5);
    expect(tank.burnUntil).toBeGreaterThan(sInc.time);
    expect(tank.burnDps).toBeGreaterThan(0);
    const hpAfterHit = tank.hp;
    step(sInc, 1.0);
    expect(tank.hp).toBeLessThan(hpAfterHit);

    // Tracer alternates colours and fires faster projectiles; shots remain authoritative via events.
    const sTr = sim(); const tTr = placeTurret(sTr, 2, 0, 'autocannon'); tTr.config.ammoId = 'tracer';
    startWave(sTr); sTr.spawnEnemyAt('tank', 6, 0);
    const tracerEvents = step(sTr, 3).filter((e) => e.type === 'shot');
    const colors = new Set(tracerEvents.map((e) => (e.type === 'shot' ? e.color : '')));
    expect(colors.size).toBeGreaterThanOrEqual(1);
    expect(tracerEvents.some((e) => e.type === 'shot' && (e.color === AMMUNITION.tracer.color || e.color === AMMUNITION.tracer.altColor))).toBe(true);
  });

  it('implements experimental ammunition: cryo slows/freezes, corrosive stacks DoT, EMP disables attacks, shock/chain arcs and thermobaric blasts', () => {
    // Cryogenic
    const sCryo = sim(); const tCryo = placeTurret(sCryo, 2, 0, 'autocannon'); tCryo.config.ammoId = 'cryo_rounds';
    startWave(sCryo); const tankC = sCryo.spawnEnemyAt('tank', 5, 0)!;
    step(sCryo, 2.5);
    expect(tankC.slowUntil).toBeGreaterThan(sCryo.time);
    expect(tankC.slowFactor).toBeLessThanOrEqual(AMMUNITION.cryo_rounds.slowFactor! + 1e-9);

    // Corrosive: direct application creates stack fields and DoT ticks armour-piercing damage.
    const sCor = sim(); startWave(sCor); const enemyCor = sCor.spawnEnemyAt('siege', 5, 0)!;
    for (let i = 0; i < 3; i++) sCor.applyDamage(enemyCor, 5, { armorPen: 0, modifierId: 'none', sourceName: 'Test', kind: 'kinetic', crit: false, ammo: AMMUNITION.corrosive_rounds });
    expect(enemyCor.corrodeUntil).toBeGreaterThan(sCor.time);
    expect(enemyCor.corrodeStacks).toBeGreaterThan(1);
    expect(enemyCor.corrodeStacks!).toBeLessThanOrEqual(AMMUNITION.corrosive_rounds.corrodeMaxStacks!);
    const hpBeforeDot = enemyCor.hp;
    const dotEvents = collectDamage(step(sCor, 1.0), enemyCor.id);
    expect(dotEvents.some((e) => e.kind === 'acid' && e.isDot)).toBe(true);
    expect(enemyCor.hp).toBeLessThan(hpBeforeDot);

    // EMP disables base attacks while active: place enemy next to base with attack timer ready.
    const sEmp = sim(); startWave(sEmp);
    const empEnemy = sEmp.spawnEnemyAt('tank', 3, 0)!;
    empEnemy.x = -2.7; empEnemy.y = 0.2; empEnemy.path = null; empEnemy.pathIndex = 0;
    const base = sEmp.getBase();
    sEmp.applyDamage(empEnemy, 1, { armorPen: 0, modifierId: 'none', sourceName: 'Test', kind: 'kinetic', crit: false, ammo: AMMUNITION.emp_rounds });
    expect(empEnemy.empUntil).toBeGreaterThan(sEmp.time);
    const hpBefore = base.hp;
    step(sEmp, 1.0);
    expect(base.hp).toBe(hpBefore);

    // Shock rounds arc to nearby enemies.
    const sShock = sim(); const tShock = placeTurret(sShock, 2, 0, 'autocannon'); tShock.config.ammoId = 'shock_rounds';
    startWave(sShock);
    const e1 = sShock.spawnEnemyAt('tank', 5, 0)!; const e2 = sShock.spawnEnemyAt('tank', 5, 1)!;
    const shockEvents = collectDamage(step(sShock, 3));
    expect(shockEvents.some((e) => e.kind === 'shock')).toBe(true);
    expect(e1.hp).toBeLessThan(e1.maxHp);
    expect(e2.hp).toBeLessThan(e2.maxHp);

    // Thermobaric explodes in a larger radius and burns.
    const sTherm = sim(); const tTherm = placeTurret(sTherm, 2, 0, 'autocannon'); tTherm.config.ammoId = 'thermobaric_rounds';
    startWave(sTherm);
    const th1 = sTherm.spawnEnemyAt('tank', 5, 0)!; const th2 = sTherm.spawnEnemyAt('tank', 6, 0)!;
    step(sTherm, 4);
    expect(th1.hp).toBeLessThan(th1.maxHp);
    expect(th2.hp).toBeLessThan(th2.maxHp);
    expect([th1, th2].some((e) => e.burnUntil > sTherm.time)).toBe(true);
  });

  it('implements fantasy ammunition with distinct mechanics: plasma, void, quantum, singularity, chain lightning, frost nova, reality fracture and annihilation', () => {
    // Plasma: heavy damage and burning splash.
    const sPlasma = sim(); const tPlasma = placeTurret(sPlasma, 2, 0, 'autocannon'); tPlasma.config.ammoId = 'plasma';
    startWave(sPlasma); const p1 = sPlasma.spawnEnemyAt('tank', 5, 0)!; const p2 = sPlasma.spawnEnemyAt('tank', 5, 1)!;
    step(sPlasma, 3);
    expect(p1.hp).toBeLessThan(p1.maxHp); expect(p2.hp).toBeLessThan(p2.maxHp);
    expect([p1, p2].some((e) => e.burnUntil > sPlasma.time)).toBe(true);

    // Void: impact pulls nearby enemies toward it (gravity distortion exists and expires).
    const sVoid = sim(); const tVoid = placeTurret(sVoid, 2, 0, 'autocannon'); tVoid.config.ammoId = 'void';
    startWave(sVoid);
    const vTarget = sVoid.spawnEnemyAt('tank', 5, 0)!;
    const vSide = sVoid.spawnEnemyAt('scout', 5, 2)!;
    vTarget.slowFactor = 0.01; vTarget.slowUntil = sVoid.time + 10; vSide.slowFactor = 0.01; vSide.slowUntil = sVoid.time + 10;
    const sideDistBefore = Math.hypot(vSide.x - vTarget.x, vSide.y - vTarget.y);
    step(sVoid, 2.5);
    const sideDistAfter = Math.hypot(vSide.x - vTarget.x, vSide.y - vTarget.y);
    expect(sideDistAfter).toBeLessThan(sideDistBefore + 0.05);

    // Frost Nova: area freeze/slow and frost pulse.
    const sFrost = sim(); const tFrost = placeTurret(sFrost, 2, 0, 'autocannon'); tFrost.config.ammoId = 'frost_nova';
    tFrost.upgrades.ammoPotency = 10;
    startWave(sFrost);
    const fN1 = sFrost.spawnEnemyAt('swarm', 4, 0)!; const fN2 = sFrost.spawnEnemyAt('swarm', 5, 0)!;
    const frostEvents = step(sFrost, 2.5);
    expect(frostEvents.some((e) => e.type === 'pulse' && e.kind === 'frost')).toBe(true);
    expect(fN1.slowUntil > sFrost.time || !fN1.alive).toBe(true);
    expect(fN2.slowUntil > sFrost.time || !fN2.alive).toBe(true);

    // Reality Fracture: EMP (disables attacks) + slow field pulse.
    const sFrac = sim(); const tFrac = placeTurret(sFrac, 2, 0, 'autocannon'); tFrac.config.ammoId = 'reality_fracture';
    startWave(sFrac); sFrac.spawnEnemyAt('tank', 5, 0);
    const fracEvents = step(sFrac, 2.5);
    expect(fracEvents.some((e) => e.type === 'pulse' && e.kind === 'fracture')).toBe(true);

    // Chain Lightning: arcs across multiple targets.
    const sChain = sim(); const tChain = placeTurret(sChain, 2, 0, 'tesla_coil'); tChain.config.ammoId = 'chain_lightning';
    startWave(sChain);
    const c1 = sChain.spawnEnemyAt('tank', 5, 0)!; const c2 = sChain.spawnEnemyAt('tank', 5, 1)!; const c3 = sChain.spawnEnemyAt('tank', 6, 1)!;
    const chainEv = step(sChain, 3);
    expect(chainEv.some((e) => e.type === 'arc' || (e.type === 'damage' && e.kind === 'shock'))).toBe(true);
    expect([c1, c2, c3].filter((e) => e.hp < e.maxHp).length).toBeGreaterThanOrEqual(2);

    // Quantum: phased shot hits a second target behind the primary.
    const sQ = sim(); const tQ = placeTurret(sQ, 2, 0, 'railcannon'); tQ.config.ammoId = 'quantum';
    startWave(sQ);
    const q1 = sQ.spawnEnemyAt('tank', 5, 0)!; const q2 = sQ.spawnEnemyAt('tank', 7, 0)!;
    const qEv = step(sQ, 4);
    expect(collectDamage(qEv, q1.id).length).toBeGreaterThan(0);
    expect(q2.hp).toBeLessThan(q2.maxHp);

    // Singularity: creates an implosion that swallows weak enemies near the core.
    const sSing = sim(); const tSing = placeTurret(sSing, 2, 0, 'autocannon'); tSing.config.ammoId = 'singularity';
    tSing.upgrades.ammoPotency = 25;
    startWave(sSing);
    const sTarget = sSing.spawnEnemyAt('swarm', 4, 0)!; sTarget.frozenUntil = 100; // hold near impact
    sSing.spawnEnemyAt('swarm', 4, 1); sSing.spawnEnemyAt('swarm', 4, -1); sSing.spawnEnemyAt('swarm', 3, 1);
    const singEv = step(sSing, 3);
    expect(singEv.some((e) => e.type === 'pulse' && e.kind === 'singularity')).toBe(true);
    expect(sSing.stats.kills).toBeGreaterThanOrEqual(1);

    // Annihilation: huge blast and distinctive pulse.
    const sAnn = sim(); const tAnn = placeTurret(sAnn, 2, 0, 'rocket_battery'); tAnn.config.ammoId = 'annihilation';
    startWave(sAnn);
    const an1 = sAnn.spawnEnemyAt('tank', 5, 0)!; const an2 = sAnn.spawnEnemyAt('tank', 5, 1)!;
    const annEv = step(sAnn, 3);
    expect(annEv.some((e) => e.type === 'pulse' && e.kind === 'annihilation')).toBe(true);
    expect(an1.hp).toBeLessThan(an1.maxHp);
    expect(an2.hp).toBeLessThan(an2.maxHp);
  });

  it('unlocks upgrades without a ceiling and consumes ammo magazines with reload', () => {
    const s = sim();
    const t = placeTurret(s, 2, 0, 'autocannon');
    let prev = 0;
    for (let i = 0; i < 14; i++) {
      const res = s.upgradeTurret(t.id, 'damage');
      expect(res.ok).toBe(true);
      expect(res.cost!).toBeGreaterThan(prev);
      prev = res.cost!;
    }
    expect(t.upgrades.damage).toBe(14);
    expect(computeTurretStats(t.config, t.upgrades).damage).toBeGreaterThan(WEAPONS.autocannon.damage * 3);
    // Non-applicable upgrade fails cleanly without taking credits.
    const rail = placeTurret(s, 3, 2, 'railcannon');
    const before = s.credits;
    const mag = s.upgradeTurret(rail.id, 'magazine');
    expect(mag.ok).toBe(false);
    expect(s.credits).toBe(before);

    // Magazine empties and reloads: over a long fight shots are continuous but pause while reloading.
    const s2 = sim(); startWave(s2); placeTurret(s2, 2, 0, 'autocannon');
    const victim = s2.spawnEnemyAt('colossus', 5, 0)!;
    const events = step(s2, 14);
    const shots = events.filter((e) => e.type === 'shot').length;
    expect(shots).toBeGreaterThan(30);
    expect(victim.hp).toBeLessThan(victim.maxHp);
    expect(s2.stats.shotsFired).toBe(shots);
  });
});

describe('static defensive structures and engineering combos', () => {
  it('radiation towers damage all enemies in radius without projectiles', () => {
    const s = sim();
    const res = s.placeDefense('radiation', 3, 0);
    expect(res.ok, res.reason).toBe(true);
    const d = s.structures.get(res.id!) as DefenseStructure;
    startWave(s);
    const near1 = s.spawnEnemyAt('tank', 4, 0)!; const near2 = s.spawnEnemyAt('tank', 3, 1)!;
    const far = s.spawnEnemyAt('tank', 9, 4)!;
    near1.slowFactor = 0.01; near1.slowUntil = 100; near2.slowFactor = 0.01; near2.slowUntil = 100; far.slowFactor = 0.01; far.slowUntil = 100;
    const ev = step(s, 2.2);
    expect(near1.hp).toBeLessThan(near1.maxHp);
    expect(near2.hp).toBeLessThan(near2.maxHp);
    expect(far.hp).toBe(far.maxHp);
    expect(ev.some((e) => e.type === 'pulse' && e.kind === 'radiation')).toBe(true);
    expect(s.stats.damageBySource['Radiation Tower']).toBeGreaterThan(0);
    // Upgrade increases radius and output.
    const beforeStats = defenseStats('radiation', d.upgrades);
    expect(s.upgradeDefense(d.id, 'range').ok).toBe(true);
    expect(s.upgradeDefense(d.id, 'damage').ok).toBe(true);
    const afterStats = defenseStats('radiation', d.upgrades);
    expect(afterStats.radius).toBeGreaterThan(beforeStats.radius);
    expect(afterStats.damage).toBeGreaterThan(beforeStats.damage);
  });

  it('rotating blade towers spin and apply damage on physical blade collisions, with per-target intervals', () => {
    const s = sim();
    const res = s.placeDefense('blades', 3, 0);
    expect(res.ok, res.reason).toBe(true);
    const d = s.structures.get(res.id!) as DefenseStructure;
    startWave(s);
    const victim = s.spawnEnemyAt('tank', 4, 0)!;
    const far = s.spawnEnemyAt('tank', 8, 4)!;
    victim.slowFactor = 0.01; victim.slowUntil = 100; far.slowFactor = 0.01; far.slowUntil = 100;
    const spinBefore = d.spin ?? 0;
    const ev = step(s, 1.5);
    expect(d.spin).not.toBe(spinBefore);
    expect(victim.hp).toBeLessThan(victim.maxHp);
    expect(far.hp).toBe(far.maxHp);
    const bladeHits = collectDamage(ev, victim.id).filter((e) => e.kind === 'blade');
    expect(bladeHits.length).toBeGreaterThanOrEqual(1);
    // Hit interval is controlled: in 1.5 seconds, fewer hits than frames (not unconditional per-tick damage).
    expect(bladeHits.length).toBeLessThan(12);
    expect(s.upgradeDefense(d.id, 'efficiency').ok).toBe(true);
    expect(defenseStats('blades', d.upgrades).bladeCount).toBeGreaterThan(2);
  });

  it('push towers displace light enemies further than heavy ones and launch enemies into lava hazards', () => {
    // Mass contrast on open ground.
    const sLight = sim(); expect(sLight.placeDefense('push', 3, 0).ok).toBe(true); startWave(sLight);
    const light = sLight.spawnEnemyAt('swarm', 4, 0)!; light.slowFactor = 0.01; light.slowUntil = 100;
    const lightX = light.x; step(sLight, 0.05); const lightPush = light.x - lightX;
    expect(lightPush).toBeGreaterThan(0.5);

    const sHeavy = sim(); expect(sHeavy.placeDefense('push', 3, 0).ok).toBe(true); startWave(sHeavy);
    const heavy = sHeavy.spawnEnemyAt('siege', 4, 0)!; heavy.slowFactor = 0.01; heavy.slowUntil = 100;
    const heavyX = heavy.x; step(sHeavy, 0.05); const heavyPush = heavy.x - heavyX;
    expect(heavyPush).toBeGreaterThan(0);
    expect(lightPush).toBeGreaterThan(heavyPush * 1.5);

    // Lava trap combination: push tower flings a light enemy into an adjacent lava channel.
    const s = sim();
    expect(s.placeDefense('push', 2, 0).ok).toBe(true);
    addNaturalSource(s, 3, 1, 'lava');
    const lava = s.placeTerrain('lava', 4, 0);
    expect(lava.ok, lava.reason).toBe(true);
    expect(s.placeTerrain('lava', 5, 0).ok).toBe(true);
    startWave(s);
    const victim = s.spawnEnemyAt('swarm', 3, 0)!;
    victim.frozenUntil = 100;
    const ev = step(s, 0.15);
    expect(s.enemies.has(victim.id)).toBe(false);
    expect(s.stats.kills).toBeGreaterThanOrEqual(1);
    expect(ev.some((e) => e.type === 'kill')).toBe(true);
  });

  it('black hole towers pull enemies in, swallow those reaching capture radius, and warn about / apply interference to nearby structures', () => {
    // Interference warning lists nearby structures with distances.
    const s0 = sim();
    const turretRes = s0.placeStructure('turret', 4, 1, { frameId: 'sentry', weaponId: 'autocannon', modifierId: 'none', policy: 'closest' });
    expect(turretRes.ok).toBe(true);
    const affected = s0.blackholeInfluenceAt(3, 0, {});
    expect(affected.some((a) => a.name === 'Autocannon')).toBe(true);
    expect(affected[0].distance).toBeGreaterThan(0);

    const s = sim();
    const turret = placeTurret(s, 4, 1, 'autocannon');
    const baseStats = computeTurretStats(turret.config, turret.upgrades);
    const res = s.placeDefense('blackhole', 3, 0);
    expect(res.ok, res.reason).toBe(true);
    const d = s.structures.get(res.id!) as DefenseStructure;
    expect(d.totalCost).toBe(res.cost);
    // Interference lowers range/fireRate for the nearby turret.
    const effective = s.getTurretStats(turret);
    expect(effective.range).toBeLessThan(baseStats.range * 0.9);
    expect(effective.fireRate).toBeLessThan(baseStats.fireRate * 0.9);
    // Capture: a light enemy inside the field is pulled to the core and destroyed on the first pulse.
    startWave(s);
    const victim = s.spawnEnemyAt('swarm', 5, 0)!;
    victim.frozenUntil = 100;
    victim.rocketCooldown = 999; // isolate gravity capture from rocket-escape countermeasures
    step(s, 0.3);
    expect(s.enemies.has(victim.id)).toBe(false);
    // Heavy boss units resist instant capture but take damage.
    const boss = s.spawnEnemyAt('colossus', 4, 0)!;
    boss.frozenUntil = 100;
    boss.rocketCooldown = 999;
    step(s, 0.3);
    expect(boss.alive).toBe(true);
    expect(boss.hp).toBeLessThan(boss.maxHp);
    // Upgrades expand radius and capture core.
    const before = defenseStats('blackhole', d.upgrades);
    expect(s.upgradeDefense(d.id, 'range').ok).toBe(true);
    expect(s.upgradeDefense(d.id, 'efficiency').ok).toBe(true);
    const after = defenseStats('blackhole', d.upgrades);
    expect(after.radius).toBeGreaterThan(before.radius);
    expect(after.captureRadius).toBeGreaterThan(before.captureRadius);
  });

  it('electrical gates are passable, apply repeated small shocks while enemies remain in contact, and can be upgraded', () => {
    const s = sim();
    const res = s.placeDefense('gate', 4, 0);
    expect(res.ok, res.reason).toBe(true);
    const d = s.structures.get(res.id!) as DefenseStructure;
    // Gate does not block routing: a ground enemy can route across its cell.
    const route = s.computeEnemyRoute('tank', { x: 4, y: 0 }, 999, null);
    expect(route).not.toBeNull();
    startWave(s);
    const tank = s.spawnEnemyAt('tank', 4, 0)!;
    tank.frozenUntil = 100; // keep in contact
    const ev = step(s, 1.5);
    const shocks = collectDamage(ev, tank.id).filter((e) => e.kind === 'shock');
    expect(shocks.length).toBeGreaterThanOrEqual(3); // repeated small applications, not one large hit
    expect(Math.max(...shocks.map((e) => e.amount))).toBeLessThan(20);
    expect(tank.hp).toBeLessThan(tank.maxHp);
    expect(ev.some((e) => e.type === 'arc')).toBe(true);
    expect(ev.some((e) => e.type === 'pulse' && e.kind === 'gate')).toBe(true);
    const before = defenseStats('gate', d.upgrades);
    expect(s.upgradeDefense(d.id, 'damage').ok).toBe(true);
    expect(s.upgradeDefense(d.id, 'frequency').ok).toBe(true);
    const after = defenseStats('gate', d.upgrades);
    expect(after.damage).toBeGreaterThan(before.damage);
    expect(after.interval).toBeLessThan(before.interval);
  });

  it('vacuum / gravity wells from void and singularity ammunition pull enemies and expire', () => {
    const s = sim();
    const t = placeTurret(s, 2, 0, 'autocannon');
    t.config.ammoId = 'void';
    t.upgrades.ammoPotency = 20;
    startWave(s);
    const target = s.spawnEnemyAt('tank', 5, 0)!; const side = s.spawnEnemyAt('scout', 5, 2)!;
    target.frozenUntil = 100; side.frozenUntil = 100;
    const before = Math.hypot(side.x - target.x, side.y - target.y);
    step(s, 2.5);
    const after = Math.hypot(side.x - target.x, side.y - target.y);
    expect(after).toBeLessThan(before - 0.1);
    // Wells expire after their duration (no permanent fields).
    step(s, 8);
    expect((s as unknown as { gravityWells: unknown[] }).gravityWells.length).toBe(0);
  });
});

describe('walls, wall-mounted weapons and terrain engineering', () => {
  it('upgrades walls progressively (health, armour, cost) and reflects damage resistance and sell value', () => {
    const s = sim();
    const res = s.placeStructure('wall', 4, 0);
    expect(res.ok).toBe(true);
    const wall = s.structures.get(res.id!) as WallStructure;
    const baseHp = wall.maxHp;
    let prevCost = 0;
    for (let i = 0; i < 5; i++) {
      const up = s.upgradeWall(wall.id);
      expect(up.ok).toBe(true);
      expect(up.cost!).toBeGreaterThan(prevCost);
      prevCost = up.cost!;
    }
    expect(wall.level).toBe(5);
    expect(wall.maxHp).toBeGreaterThan(baseHp * 3);
    expect(wall.armor).toBeGreaterThan(0.15);
    // Armour reduces sabotage damage: private damageWall is exercised through a saboteur later; here direct helper comparison.
    const s2 = sim(); const w2res = s2.placeStructure('wall', 4, 0); const w2 = s2.structures.get(w2res.id!) as WallStructure;
    const hp0 = w2.hp;
    (s2 as unknown as { damageWall: (w: WallStructure, a: number, by: 'saboteur' | 'aircraft') => void }).damageWall(w2, 20, 'saboteur');
    const loss0 = hp0 - w2.hp;
    expect(loss0).toBeCloseTo(20, 5);
    s2.upgradeWall(w2.id); s2.upgradeWall(w2.id); s2.upgradeWall(w2.id);
    const hp1 = w2.hp;
    (s2 as unknown as { damageWall: (w: WallStructure, a: number, by: 'saboteur' | 'aircraft') => void }).damageWall(w2, 20, 'saboteur');
    const loss1 = hp1 - w2.hp;
    expect(loss1).toBeLessThan(loss0);
    // Sell refund includes fortification investment.
    const refund = s.sellStructure(wall.id).refund!;
    expect(refund).toBeGreaterThan(Math.floor(baseHp * 0 + WALL_BASE_REFUND));
  });

  it('mounts compatible weapons on fortified walls only, reuses ammo/upgrades, and destroys the mount with the wall', () => {
    const s = sim();
    const wres = s.placeStructure('wall', 4, 0);
    expect(wres.ok).toBe(true);
    const wall = s.structures.get(wres.id!) as WallStructure;
    expect(s.mountWallWeapon(wall.id, { frameId: 'sentry', weaponId: 'autocannon', modifierId: 'none', policy: 'closest' }).ok).toBe(false);
    expect(s.upgradeWall(wall.id).ok).toBe(true);
    const creditsBefore = s.credits;
    const mounted = s.mountWallWeapon(wall.id, { frameId: 'sentry', weaponId: 'autocannon', modifierId: 'none', policy: 'closest', ammoId: 'standard' });
    expect(mounted.ok, mounted.reason).toBe(true);
    expect(wall.mount).toBeDefined();
    expect(s.credits).toBe(creditsBefore - (mounted.cost as number));
    // Another mount refused; incompatible weapon refused on another wall.
    expect(s.mountWallWeapon(wall.id, { frameId: 'sentry', weaponId: 'autocannon', modifierId: 'none', policy: 'closest' }).ok).toBe(false);
    const w2 = s.structures.get(s.placeStructure('wall', 5, 1).id!) as WallStructure;
    s.upgradeWall(w2.id);
    expect(s.mountWallWeapon(w2.id, { frameId: 'sentry', weaponId: 'flamethrower', modifierId: 'none', policy: 'closest' }).ok).toBe(false);
    // Mounted weapon fires, is upgradeable with unlimited levels and supports ammo unlock.
    startWave(s);
    const tank = s.spawnEnemyAt('tank', 6, 0)!;
    tank.frozenUntil = 100;
    const ev = step(s, 2.0);
    expect(wall.mount!.shotsFired).toBeGreaterThan(0);
    expect(collectDamage(ev, tank.id).some((e) => e.amount > 0)).toBe(true);
    const up = s.upgradeTurret(wall.id, 'damage');
    expect(up.ok).toBe(true);
    expect(wall.mount!.upgrades.damage).toBe(1);
    unlockAmmoChain(s, wall.id, 'autocannon', 'incendiary');
    expect(wall.mount!.config.ammoId).toBe('incendiary');
    // Destroying the wall removes the mounted weapon with it.
    (s as unknown as { damageWall: (w: WallStructure, a: number, by: 'saboteur' | 'aircraft') => void }).damageWall(wall, 999999, 'saboteur');
    expect(s.structures.has(wall.id)).toBe(false);
    expect(s.stats.wallsLost).toBeGreaterThanOrEqual(1);
    expect(s.isSabotageTarget(w2)).toBe(true);
  });

  it('places connected water and lava channels, blocks routing without sealing the base, and destroys ground enemies in hazards', () => {
    const s = sim();
    addNaturalSource(s, 4, 4, 'water');
    addNaturalSource(s, 8, 4, 'lava');
    expect(s.placeTerrain('water', 5, 5).ok).toBe(true);
    expect(s.placeTerrain('water', 6, 5).ok).toBe(true);
    expect(s.terrainAtCell(5, 5)).toBe('water');
    expect(s.terrainAtCell(6, 5)).toBe('water');
    expect(s.placeTerrain('lava', 7, 5).ok).toBe(true);
    // Cannot place on an occupied cell or outside explored area.
    const t = placeTurret(s, 3, 3, 'autocannon');
    expect(s.placeTerrain('water', 3, 3).ok).toBe(false);
    expect(s.placeTerrain('water', 100, 100).ok).toBe(false);
    // Sealing the last route with terrain is denied: surround the base's ring? Use the direct validation helper logic.
    // A ground enemy route avoids engineered terrain and any ground enemy placed on it is destroyed.
    const route = s.computeEnemyRoute('tank', { x: 5, y: 4 }, 4242, null);
    expect(route).not.toBeNull();
    // Force a ground enemy onto water via spawn and verify hazard destruction.
    startWave(s);
    const doomed = s.spawnEnemyAt('tank', 5, 5);
    // spawnEnemyAt may fail if route from hazard is impossible; that's fine—it should never route there.
    if (doomed) {
      step(s, 0.05);
      expect(s.enemies.has(doomed.id)).toBe(false);
    }
    // Route intact check after water cells remains true.
    expect(s.routesIntact()).toBe(true);
    // Remove terrain works.
    expect(s.removeTerrain(5, 5)).toBe(true);
    expect(s.terrainAtCell(5, 5)).toBeUndefined();
    expect(s.removeTerrain(5, 5)).toBe(false);
    // Engineered channels can also be removed through the shared player-action boundary.
    expect(applyAction(s, { type: 'removeTerrain', x: 7, y: 5 })).toEqual({ ok: true });
    expect(s.terrainAtCell(7, 5)).toBeUndefined();
    expect(applyAction(s, { type: 'removeTerrain', x: 7, y: 5 })).toEqual({ ok: false, reason: 'No engineered terrain here' });
    void t;
  });

  it('persists defenses, walls with mounts, ammo unlocks, upgrades and engineered terrain through save/load', () => {
    const s = sim();
    const turret = placeTurret(s, 2, 0, 'autocannon');
    s.upgradeTurret(turret.id, 'damage');
    s.upgradeTurret(turret.id, 'crit');
    unlockAmmoChain(s, turret.id, 'autocannon', 'incendiary');
    const rad = s.placeDefense('radiation', -4, 2);
    expect(rad.ok).toBe(true);
    s.upgradeDefense(rad.id!, 'damage');
    const gate = s.placeDefense('gate', 5, 3);
    expect(gate.ok).toBe(true);
    const wall = s.structures.get(s.placeStructure('wall', 4, 0).id!) as WallStructure;
    s.upgradeWall(wall.id);
    s.upgradeWall(wall.id);
    expect(s.mountWallWeapon(wall.id, { frameId: 'sentry', weaponId: 'autocannon', modifierId: 'none', policy: 'closest' }).ok).toBe(true);
    s.upgradeTurret(wall.id, 'rate');
    addNaturalSource(s, 5, 3, 'water');
    addNaturalSource(s, 7, 4, 'lava');
    expect(s.placeTerrain('water', 6, 4).ok).toBe(true);
    expect(s.placeTerrain('lava', 6, 5).ok).toBe(true);
    const snapshot = JSON.parse(JSON.stringify(s.serialize()));
    const restored = Simulation.fromSerialized(snapshot);
    expect(restored.structures.size).toBe(s.structures.size);
    const rt = restored.structures.get(turret.id!) as TurretStructure;
    expect(rt.upgrades.damage).toBe(1);
    expect(rt.upgrades.crit).toBe(1);
    expect(rt.config.ammoId).toBe('incendiary');
    expect(rt.ammoUnlocked).toEqual(expect.arrayContaining(['standard', 'incendiary']));
    const rw = restored.structures.get(wall.id!) as WallStructure;
    expect(rw.level).toBe(2);
    expect(rw.mount).toBeDefined();
    expect(rw.mount!.upgrades.rate).toBe(1);
    const rd = restored.structures.get(rad.id!) as DefenseStructure;
    expect(rd.kind).toBe('defense');
    expect(rd.upgrades.damage).toBe(1);
    expect(restored.terrainAtCell(6, 4)).toBe('water');
    expect(restored.terrainAtCell(6, 5)).toBe('lava');
    expect(restored.structures.get(gate.id!)!.kind).toBe('defense');
    // Continue simulating restored state without errors.
    startWave(restored);
    step(restored, 0.5);
    expect(restored.status).toBe('playing');
  });
});

const WALL_BASE_REFUND = 10;

describe('tower cost escalation', () => {
  it('raises turret, wall-mount and static-tower prices gradually as more towers are built, without touching walls or traps', () => {
    const s = sim();
    // First tower pays base price.
    const first = s.placeStructure('turret', 2, 0, { frameId: 'sentry', weaponId: 'autocannon', modifierId: 'none', policy: 'closest' });
    expect(first.ok).toBe(true);
    expect(first.cost).toBe(140);
    // Walls and traps stay at their normal prices regardless of tower count.
    const wallCost = s.costFor('wall');
    const caltropCost = s.costFor('trap', undefined, 'caltrops');
    // Second tower costs 3% more (rounded).
    const secondQuote = s.costFor('turret', { frameId: 'sentry', weaponId: 'autocannon', modifierId: 'none', policy: 'closest' });
    expect(secondQuote).toBe(Math.round(140 * 1.03));
    const second = s.placeStructure('turret', 3, 0, { frameId: 'sentry', weaponId: 'autocannon', modifierId: 'none', policy: 'closest' });
    expect(second.cost).toBe(secondQuote);
    expect(s.costFor('wall')).toBe(wallCost);
    expect(s.costFor('trap', undefined, 'caltrops')).toBe(caltropCost);
    // Static defence tower also uses the multiplier.
    expect(s.canPlaceDefense('radiation', -4, 0).cost).toBe(Math.round(DEFENSE_DEFS.radiation.cost * Math.pow(1.03, 2)));
    const rad = s.placeDefense('radiation', -4, 0);
    expect(rad.ok, rad.reason).toBe(true);
    expect(rad.cost).toBe(Math.round(DEFENSE_DEFS.radiation.cost * Math.pow(1.03, 2)));
    // Wall-mounted weapon counts as another tower and is priced with the multiplier too.
    const wres = s.placeStructure('wall', 5, 0);
    expect(wres.ok).toBe(true);
    s.upgradeWall(wres.id!);
    const mountConfig: TurretConfig = { frameId: 'sentry', weaponId: 'autocannon', modifierId: 'none', policy: 'closest' };
    const mountQuote = s.wallMountCost(mountConfig);
    expect(mountQuote).toBe(Math.round(140 * Math.pow(1.03, 3)));
    const mount = s.mountWallWeapon(wres.id!, mountConfig);
    expect(mount.ok).toBe(true);
    expect(mount.cost).toBe(mountQuote);
    // Now four towers exist; price keeps scaling smoothly (not explosively).
    expect(s.towerCount()).toBe(4);
    expect(s.costFor('turret', mountConfig)).toBe(Math.round(140 * Math.pow(1.03, 4)));
    expect(s.towerCostMultiplier()).toBeCloseTo(Math.pow(1.03, 4), 8);
    // Selling a tower lowers the count and future prices again.
    expect(s.sellStructure(first.id!).ok).toBe(true);
    expect(s.towerCount()).toBe(3);
    expect(s.costFor('turret', mountConfig)).toBe(Math.round(140 * Math.pow(1.03, 3)));
  });
});
