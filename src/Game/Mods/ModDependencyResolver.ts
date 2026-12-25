// Dependency, version and incompatibility resolution for mod installations and
// modpacks. Produces an install order with dependencies before dependents and
// explicit issue records instead of silently dropping problems.

import type { ModDependency, ModManifest } from './ModManifest';
import { isValidSemver } from './ModManifest';

export interface Semver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
}

export function parseSemver(value: string): Semver | null {
  if (!isValidSemver(value)) return null;
  const withoutBuild = value.split('+')[0];
  const dash = withoutBuild.indexOf('-');
  const corePart = dash >= 0 ? withoutBuild.slice(0, dash) : withoutBuild;
  const prerelease = dash >= 0 ? withoutBuild.slice(dash + 1).split('.') : [];
  const [major, minor, patch] = corePart.split('.').map(Number);
  return { major, minor, patch, prerelease };
}

export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return a.localeCompare(b);
  if (pa.major !== pb.major) return pa.major - pb.major;
  if (pa.minor !== pb.minor) return pa.minor - pb.minor;
  if (pa.patch !== pb.patch) return pa.patch - pb.patch;
  if (pa.prerelease.length === 0 && pb.prerelease.length === 0) return 0;
  if (pa.prerelease.length === 0) return 1;
  if (pb.prerelease.length === 0) return -1;
  const len = Math.max(pa.prerelease.length, pb.prerelease.length);
  for (let i = 0; i < len; i++) {
    const x = pa.prerelease[i];
    const y = pb.prerelease[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    const nx = /^\d+$/.test(x);
    const ny = /^\d+$/.test(y);
    if (nx && ny) {
      const diff = Number(x) - Number(y);
      if (diff !== 0) return diff;
    } else if (nx !== ny) {
      return nx ? -1 : 1;
    } else if (x !== y) {
      return x < y ? -1 : 1;
    }
  }
  return 0;
}

export function isValidRange(range: string): boolean {
  if (range.trim() === '' || range.trim() === '*') return true;
  return range.split('||').every((clause) =>
    clause
      .trim()
      .split(/\s+/)
      .every((token) => {
        const m = token.match(/^(\^|~|>=|<=|>|<|=)?\s*(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/);
        return m !== null;
      }),
  );
}

/** Checks whether a version satisfies a simple semver range (`^`, `~`, comparators, `||`, `*`). */
export function satisfiesRange(version: string, range: string | undefined): boolean {
  if (!range || range.trim() === '' || range.trim() === '*') return true;
  if (!isValidSemver(version)) return false;
  return range.split('||').some((clause) => {
    const tokens = clause.trim().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return true;
    return tokens.every((token) => {
      const m = token.match(/^(\^|~|>=|<=|>|<|=)?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/);
      if (!m) return false;
      const op = m[1] ?? '=';
      const target = m[2];
      const cmp = compareSemver(version, target);
      switch (op) {
        case '=':
          return cmp === 0;
        case '>':
          return cmp > 0;
        case '>=':
          return cmp >= 0;
        case '<':
          return cmp < 0;
        case '<=':
          return cmp <= 0;
        case '^': {
          if (cmp < 0) return false;
          const p = parseSemver(target)!;
          if (p.major > 0) return parseSemver(version)!.major === p.major;
          if (p.minor > 0) return parseSemver(version)!.major === 0 && parseSemver(version)!.minor === p.minor;
          return compareSemver(version, target) === 0;
        }
        case '~': {
          if (cmp < 0) return false;
          const p = parseSemver(target)!;
          const v = parseSemver(version)!;
          return v.major === p.major && v.minor === p.minor;
        }
      }
      return false;
    });
  });
}

export type DependencyIssueCode = 'missing_dependency' | 'version_incompatible' | 'mod_conflict' | 'dependency_cycle' | 'duplicate_id' | 'presence_conflict';

export interface DependencyIssue {
  code: DependencyIssueCode;
  severity: 'error' | 'warning';
  message: string;
  modId?: string;
  detail?: Record<string, unknown>;
}

export interface DependencyResolution {
  ok: boolean;
  /** Install order: every dependency appears before its dependents. */
  order: string[];
  selected: ModManifest[];
  issues: DependencyIssue[];
}

/**
 * Resolves the reachable dependency closure of `rootIds` from `available`.
 * Incompatibilities are checked among the reachable, enabled set.
 */
export function resolveDependencies(available: ModManifest[], rootIds: string[]): DependencyResolution {
  const issues: DependencyIssue[] = [];
  const byId = new Map<string, ModManifest>();
  for (const mod of available) {
    const existing = byId.get(mod.id);
    if (existing) {
      if (existing.version !== mod.version) {
        issues.push({
          code: 'duplicate_id',
          severity: 'error',
          modId: mod.id,
          message: `Mod "${mod.id}" is supplied in two conflicting versions (${existing.version} and ${mod.version})`,
        });
      }
      continue;
    }
    byId.set(mod.id, mod);
  }

  const selected = new Set<string>();
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const order: string[] = [];
  const cycles: string[][] = [];

  const visit = (id: string, stack: string[], requiredBy: string | null, dep?: ModDependency): void => {
    if (visiting.has(id)) {
      const start = stack.indexOf(id);
      const cycle = [...stack.slice(start >= 0 ? start : 0), id];
      cycles.push(cycle);
      issues.push({ code: 'dependency_cycle', severity: 'error', modId: requiredBy ?? id, message: `Dependency cycle detected: ${cycle.join(' → ')}` });
      return;
    }
    if (visited.has(id)) return;
    const mod = byId.get(id);
    if (!mod) {
      if (!dep?.optional) {
        issues.push({
          code: 'missing_dependency',
          severity: 'error',
          modId: requiredBy ?? undefined,
          message: requiredBy ? `Mod "${requiredBy}" requires "${id}"${dep?.version ? ` (${dep.version})` : ''}, which is not available` : `Mod "${id}" was not found`,
          detail: { dependency: id, range: dep?.version, requiredBy },
        });
      }
      return;
    }
    if (dep?.version && !satisfiesRange(mod.version, dep.version)) {
      issues.push({
        code: 'version_incompatible',
        severity: dep.optional ? 'warning' : 'error',
        modId: requiredBy ?? id,
        message: `${requiredBy ? `Mod "${requiredBy}" requires` : 'Mod'} "${id}" ${dep.version}, but version ${mod.version} is available`,
        detail: { dependency: id, required: dep.version, actual: mod.version, requiredBy },
      });
      if (!dep.optional) return;
    }
    visiting.add(id);
    stack.push(id);
    for (const child of mod.dependencies) {
      visit(child.id, stack, id, child);
    }
    for (const child of mod.optionalDependencies) {
      if (byId.has(child.id)) visit(child.id, stack, id, { ...child, optional: true });
    }
    stack.pop();
    visiting.delete(id);
    if (!visited.has(id)) {
      visited.add(id);
      selected.add(id);
      order.push(id);
    }
  };

  for (const rootId of rootIds) visit(rootId, [], null, undefined);

  // Incompatibilities and conflicts among the reachable set.
  for (const id of selected) {
    const mod = byId.get(id);
    if (!mod) continue;
    for (const bad of mod.incompatibilities) {
      if (!selected.has(bad.id)) continue;
      const other = byId.get(bad.id);
      if (!other) continue;
      if (bad.version && !satisfiesRange(other.version, bad.version)) continue;
      issues.push({
        code: 'mod_conflict',
        severity: 'error',
        modId: mod.id,
        message: `"${mod.name}" is incompatible with "${other.name}"${bad.version ? ` (${bad.version})` : ''}`,
        detail: { mod: mod.id, incompatibleWith: other.id },
      });
    }
    for (const dep of mod.dependencies) {
      if (dep.id === mod.id) continue;
      const other = selected.has(dep.id) ? byId.get(dep.id) : undefined;
      if (!other) continue;
      // If the other mod declares an incompatibility with us, only one direction may already have reported it.
      const mutual = other.incompatibilities.some((i) => i.id === mod.id && (!i.version || satisfiesRange(mod.version, i.version)));
      if (mutual && mod.id < other.id) {
        issues.push({
          code: 'presence_conflict',
          severity: 'error',
          modId: mod.id,
          message: `"${mod.name}" depends on "${other.name}", but "${other.name}" is incompatible with it`,
          detail: { mod: mod.id, dependency: other.id },
        });
      }
    }
  }

  const deduped = dedupeIssues(issues);
  return { ok: deduped.every((i) => i.severity !== 'error'), order, selected: order.map((id) => byId.get(id)!), issues: deduped };
}

function dedupeIssues(issues: DependencyIssue[]): DependencyIssue[] {
  const seen = new Set<string>();
  const out: DependencyIssue[] = [];
  for (const issue of issues) {
    const key = `${issue.code}|${issue.modId ?? ''}|${issue.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(issue);
  }
  return out;
}

/** Checks a mod's minimum game version requirement against the running game version. */
export function isGameVersionCompatible(required: string, gameVersion: string): boolean {
  if (!isValidSemver(required) || !isValidSemver(gameVersion)) return false;
  // Same major version and game version >= required minimum.
  const r = parseSemver(required)!;
  const g = parseSemver(gameVersion)!;
  return g.major === r.major && compareSemver(gameVersion, required) >= 0;
}

/** Summary of who depends on a mod in a set of installed/available manifests. */
export function findDependents(modId: string, mods: ModManifest[]): ModDependency[] {
  const out: ModDependency[] = [];
  for (const mod of mods) {
    if (mod.id === modId) continue;
    for (const dep of mod.dependencies) {
      if (dep.id === modId) out.push({ id: mod.id, version: mod.version });
    }
  }
  return out;
}
