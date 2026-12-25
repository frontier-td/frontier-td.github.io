// Weapon catalogue for Career mode: core weapons with manufacturing recipes,
// plus community/mod weapons detected from the shared content registry.

import { WEAPONS } from '../../sim/content';
import { coreRegistry } from '../Content/coreContent';
import { localId } from '../Content/ContentIdentifier';
import { CAREER_WEAPON_CATALOG, WEAPON_RECIPES, type CareerWeaponDef } from './config';

export const MOD_BALANCE_WARNING =
  'Community modification detected. This content may affect Career balance or progression. Some modifications may introduce unintended advantages or disrupt the intended gameplay experience.';

export interface CareerWeaponInfo extends CareerWeaponDef {
  modded: boolean;
  careerCompatible: boolean;
  discoveryId?: string;
}

/** Returns the merged Career weapon catalogue (core + registered non-core weapons). */
export function getCareerWeaponCatalog(): CareerWeaponInfo[] {
  const out: CareerWeaponInfo[] = [];
  const seen = new Set<string>();
  for (const seed of CAREER_WEAPON_CATALOG) {
    const def = WEAPONS[seed.id];
    if (!def) continue;
    seen.add(seed.id);
    out.push({
      id: seed.id,
      name: def.name,
      category: seed.category,
      family: String(def.family),
      description: def.description ?? '',
      research: seed.research,
      defaultUnlocked: seed.defaultUnlocked,
      recipe: WEAPON_RECIPES[seed.id],
      modded: false,
      careerCompatible: true,
    });
  }
  for (const rec of coreRegistry.towers.recordsOfKind('weapon')) {
    if (rec.origin === 'core') continue;
    const id = localId(rec.id);
    if (seen.has(id)) continue;
    const def = WEAPONS[id] ?? WEAPONS[rec.id];
    if (!def) continue;
    seen.add(id);
    const raw = rec.def as { category?: unknown; careerCompatible?: unknown; career?: { compatible?: unknown } };
    const declaredCompatible = raw.careerCompatible === true || raw.career?.compatible === true;
    out.push({
      id,
      name: def.name,
      category: typeof raw.category === 'string' ? raw.category : 'Community',
      family: String(def.family),
      description: def.description ?? '',
      recipe: WEAPON_RECIPES[id],
      modded: true,
      careerCompatible: declaredCompatible,
      discoveryId: rec.id,
    });
  }
  return out;
}

export function getCareerWeaponInfo(weaponId: string): CareerWeaponInfo | undefined {
  const bare = localId(weaponId);
  return getCareerWeaponCatalog().find((w) => w.id === bare || w.id === weaponId);
}

/** Career-legal weapons are unlocked core schematics, plus visible mod weapons (with warning). */
export function isWeaponAvailableInCareer(weaponId: string, unlockedWeapons: readonly string[]): boolean {
  const info = getCareerWeaponInfo(weaponId);
  if (!info) return false;
  if (info.modded) return true;
  return info.defaultUnlocked === true || unlockedWeapons.includes(info.id);
}

/** Weapons that can be manufactured: core unlocked weapons with a recipe. */
export function getManufacturableWeapons(unlockedWeapons: readonly string[]): CareerWeaponInfo[] {
  return getCareerWeaponCatalog().filter((w) => !w.modded && w.recipe && isWeaponAvailableInCareer(w.id, unlockedWeapons));
}

/** Modded weapons require no manufacturing stock but display an unverified warning. */
export function careerWeaponStockRequired(weaponId: string): boolean {
  const info = getCareerWeaponInfo(weaponId);
  if (!info || info.modded || info.defaultUnlocked) return false;
  return Boolean(info.recipe);
}
