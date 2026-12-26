// Pure combat analysis: tower makeup percentages and enemy anti-glow exposure.
// Shared by the HUD modal and unit tests without requiring a renderer.

import { WEAPONS } from './content';
import { DEFENSE_DEFS, DEFENSE_ORDER } from './arsenal';
import { MUTATION_DEFS, MUTATION_ORDER, mutationForDefenseType, mutationForWeaponFamily } from './mutations';
import type { Simulation } from './simulation';
import type { DefenseType } from './arsenal';
import type { MutationId } from './types';

export interface TowerMakeupEntry {
  id: string;
  name: string;
  kind: 'turret' | 'defense';
  family: string;
  color: string;
  count: number;
  kills: number;
  damage: number;
  countPct: number;
  damagePct: number;
  killPct: number;
  counterpart: string;
  counterpartColor: string;
}

export interface EnemyGlowExposure {
  id: string;
  name: string;
  immunityLabel: string;
  color: string;
  count: number;
  sharePct: number;
  activeCount: number;
  blocks: string[];
  description: string;
}

export interface CombatAnalysis {
  towerMakeup: TowerMakeupEntry[];
  enemyGlows: EnemyGlowExposure[];
  totalTowers: number;
  totalDamage: number;
  totalKills: number;
  mutationInstances: number;
  adaptiveSeen: number;
  adaptiveActive: number;
  springTraps?: number;
}

function localOf(id: string): string {
  return id.startsWith('core:') ? id.slice(5) : id;
}

export function buildCombatAnalysis(sim: Simulation): CombatAnalysis {
  const groups = new Map<
    string,
    {
      id: string;
      name: string;
      kind: 'turret' | 'defense';
      family: string;
      color: string;
      count: number;
      kills: number;
      damage: number;
      counterpart: string;
      counterpartColor: string;
    }
  >();
  for (const s of sim.structures.values()) {
    if (s.kind === 'turret' || (s.kind === 'wall' && s.mount)) {
      const turret = s.kind === 'turret' ? s : s.mount!;
      const weapon = WEAPONS[turret.config.weaponId];
      if (!weapon) continue;
      const id = `weapon:${localOf(String(weapon.id))}`;
      const mId = mutationForWeaponFamily(weapon.family);
      const mDef = MUTATION_DEFS[mId];
      let entry = groups.get(id);
      if (!entry) {
        entry = {
          id,
          name: weapon.name,
          kind: 'turret',
          family: String(weapon.family),
          color: weapon.color || '#ffd166',
          count: 0,
          kills: 0,
          damage: 0,
          counterpart: mDef?.immunityLabel ?? 'Kinetic immune',
          counterpartColor: mDef?.color ?? '#ffffff',
        };
        groups.set(id, entry);
      }
      entry.count++;
      entry.kills += turret.kills;
      entry.damage += turret.damageDealt;
    } else if (s.kind === 'defense') {
      const type = s.defenseType as DefenseType;
      const def = DEFENSE_DEFS[type];
      if (!def) continue;
      const id = `defense:${String(type)}`;
      const mId = mutationForDefenseType(String(type));
      const mDef = MUTATION_DEFS[mId];
      let entry = groups.get(id);
      if (!entry) {
        entry = {
          id,
          name: def.name,
          kind: 'defense',
          family: def.category,
          color: mDef?.color ?? '#9fe6ff',
          count: 0,
          kills: 0,
          damage: sim.stats.damageBySource[def.name] ?? 0,
          counterpart: mDef?.immunityLabel ?? 'Immune',
          counterpartColor: mDef?.color ?? '#ffffff',
        };
        groups.set(id, entry);
      }
      entry.count++;
      entry.kills += s.kills ?? 0;
    }
  }
  const list = [...groups.values()];
  const totalTowers = list.reduce((sum, e) => sum + e.count, 0);
  const totalDamage = list.reduce((sum, e) => sum + e.damage, 0);
  const totalKills = list.reduce((sum, e) => sum + e.kills, 0);
  const towerMakeup: TowerMakeupEntry[] = list
    .map((e) => ({
      ...e,
      damage: Math.round(e.damage),
      countPct: totalTowers > 0 ? Math.round((e.count / totalTowers) * 1000) / 10 : 0,
      damagePct: totalDamage > 0 ? Math.round((e.damage / totalDamage) * 1000) / 10 : 0,
      killPct: totalKills > 0 ? Math.round((e.kills / totalKills) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.damage - a.damage || b.kills - a.kills || b.count - a.count || a.name.localeCompare(b.name));

  const seen = { ...(sim.stats.mutationsSeen ?? {}) };
  const activeCounts: Record<string, number> = {};
  let adaptiveActive = 0;
  for (const e of sim.enemies.values()) {
    if (!e.alive) continue;
    if (e.adaptive) adaptiveActive++;
    for (const id of e.mutations ?? []) activeCounts[id] = (activeCounts[id] ?? 0) + 1;
  }
  for (const [id, count] of Object.entries(activeCounts)) seen[id] = Math.max(seen[id] ?? 0, count);
  const totalGlow = Object.values(seen).reduce((sum, n) => sum + n, 0);
  const enemyGlows: EnemyGlowExposure[] = MUTATION_ORDER.map((id: MutationId) => {
    const def = MUTATION_DEFS[id];
    const count = seen[id] ?? 0;
    const blocks: string[] = [];
    for (const weapon of Object.values(WEAPONS)) {
      if (!weapon) continue;
      if (mutationForWeaponFamily(weapon.family) === id) blocks.push(weapon.name);
    }
    for (const defType of DEFENSE_ORDER) {
      const defense = DEFENSE_DEFS[defType];
      if (defense && mutationForDefenseType(defType) === id) blocks.push(defense.name);
    }
    return {
      id,
      name: def.name,
      immunityLabel: def.immunityLabel,
      color: def.color,
      count,
      sharePct: totalGlow > 0 ? Math.round((count / totalGlow) * 1000) / 10 : 0,
      activeCount: activeCounts[id] ?? 0,
      blocks,
      description: def.description,
    };
  })
    .filter((e) => e.count > 0)
    .sort((a, b) => b.count - a.count || b.activeCount - a.activeCount || a.name.localeCompare(b.name));

  let springTraps = 0;
  for (const s of sim.structures.values()) {
    if (s.kind === 'roadway' && s.trapType === 'spring_trap') springTraps++;
  }

  return {
    towerMakeup,
    enemyGlows,
    totalTowers,
    totalDamage: Math.round(totalDamage),
    totalKills,
    mutationInstances: totalGlow,
    adaptiveSeen: sim.stats.adaptiveSeen ?? 0,
    adaptiveActive,
    springTraps,
  };
}
