// JSON-driven challenge system: validates external definitions, evaluates
// composable conditions against authoritative Career state and tracks state
// transitions (deficits/recoveries) so historical conditions are meaningful.

import type { CareerState } from './types';
import type {
  ChallengeConditionDef,
  ChallengeDefinition,
  ConditionOperator,
} from './config';
import type { ChallengeRewardDef } from './types';
import rawChallengeFile from './data/challenges.json';

export interface ChallengeDiagnostic {
  severity: 'error' | 'warning';
  code: string;
  challengeId?: string;
  path: string;
  message: string;
}

export interface LoadedChallenges {
  version: number;
  definitions: ChallengeDefinition[];
  diagnostics: ChallengeDiagnostic[];
}

const VALID_OPERATORS: readonly ConditionOperator[] = ['greater_than', 'less_than', 'equal_to', 'greater_than_or_equal', 'less_than_or_equal'];
const LEAF_TYPES = new Set([
  'enemy_defeated',
  'resource_extracted',
  'resource_sold',
  'base_expanded',
  'floor_constructed',
  'weapon_manufactured',
  'research_completed',
  'currency',
  'power_generation',
  'time_survived',
  'attacks_survived',
  'infrastructure_destroyed',
  'salvage_processed',
  'state',
]);
const REWARD_KEYS = new Set(['research_points', 'currency', 'resources', 'unlock']);
const STATE_REQUIREMENTS = new Set(['financial_sustainable', 'power_stable', 'base_operational', 'tutorial_complete']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function validateCondition(
  raw: unknown,
  path: string,
  challengeId: string,
  diagnostics: ChallengeDiagnostic[],
  depth = 0,
): ChallengeConditionDef | null {
  const err = (code: string, message: string): void => {
    diagnostics.push({ severity: 'error', code, challengeId, path, message });
  };
  if (!isRecord(raw)) {
    err('invalid_condition', 'Condition must be an object');
    return null;
  }
  if (depth > 6) {
    err('condition_too_deep', 'Condition nesting exceeds the maximum depth of 6');
    return null;
  }
  const type = raw.type;
  if (typeof type !== 'string' || type.length === 0) {
    err('missing_condition_type', 'Condition is missing a type');
    return null;
  }
  if (type === 'and' || type === 'or') {
    if (!Array.isArray(raw.conditions) || raw.conditions.length === 0) {
      err('invalid_group', `"${type}" condition needs a non-empty conditions array`);
      return null;
    }
    const conditions: ChallengeConditionDef[] = [];
    (raw.conditions as unknown[]).forEach((c, i) => {
      const parsed = validateCondition(c, `${path}.conditions[${i}]`, challengeId, diagnostics, depth + 1);
      if (parsed) conditions.push(parsed);
    });
    if (conditions.length !== raw.conditions.length) return null;
    return { type, conditions };
  }
  if (!LEAF_TYPES.has(type)) {
    err('invalid_condition_type', `Unsupported condition type "${type}"`);
    return null;
  }
  const operator = raw.operator === undefined ? 'greater_than_or_equal' : raw.operator;
  if (typeof operator !== 'string' || !(VALID_OPERATORS as readonly string[]).includes(operator)) {
    err('invalid_operator', `Unsupported operator "${String(raw.operator)}"`);
    return null;
  }
  const amountRaw = raw.amount ?? raw.value ?? 1;
  if (typeof amountRaw !== 'number' || !Number.isFinite(amountRaw) || amountRaw < 0) {
    err('invalid_amount', 'Condition amount must be a non-negative number');
    return null;
  }
  if (raw.resource !== undefined && (typeof raw.resource !== 'string' || raw.resource.length === 0)) {
    err('invalid_resource', 'Condition resource must be a non-empty string');
    return null;
  }
  if (raw.floor !== undefined && (typeof raw.floor !== 'string' || raw.floor.length === 0)) {
    err('invalid_floor', 'Condition floor must be a non-empty string');
    return null;
  }
  if (raw.state !== undefined && (typeof raw.state !== 'string' || raw.state.length === 0)) {
    err('invalid_state', 'Condition state must be a non-empty string');
    return null;
  }
  if (type === 'state' && raw.state === undefined) {
    err('missing_state', 'State conditions require a "state" key');
    return null;
  }
  return {
    type,
    operator: operator as ConditionOperator,
    amount: Math.round(amountRaw * 1000) / 1000,
    resource: typeof raw.resource === 'string' ? raw.resource : undefined,
    floor: typeof raw.floor === 'string' ? raw.floor : undefined,
    state: typeof raw.state === 'string' ? raw.state : undefined,
  };
}

function validateRewards(raw: unknown, path: string, challengeId: string, diagnostics: ChallengeDiagnostic[]): ChallengeRewardDef {
  const rewards: ChallengeRewardDef = {};
  if (raw === undefined) return rewards;
  if (!isRecord(raw)) {
    diagnostics.push({ severity: 'error', code: 'invalid_rewards', challengeId, path, message: 'Rewards must be an object' });
    return rewards;
  }
  for (const key of Object.keys(raw)) {
    if (!REWARD_KEYS.has(key)) {
      diagnostics.push({ severity: 'warning', code: 'unknown_reward', challengeId, path: `${path}.${key}`, message: `Unknown reward type "${key}" was ignored` });
    }
  }
  for (const key of ['research_points', 'currency'] as const) {
    const value = raw[key];
    if (value === undefined) continue;
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
      diagnostics.push({ severity: 'error', code: 'malformed_reward', challengeId, path: `${path}.${key}`, message: `${key} must be a non-negative whole number` });
    } else if (value > 0) rewards[key] = value;
  }
  if (raw.resources !== undefined) {
    if (!isRecord(raw.resources)) {
      diagnostics.push({ severity: 'error', code: 'malformed_reward', challengeId, path: `${path}.resources`, message: 'resources reward must be an object' });
    } else {
      const resources: Record<string, number> = {};
      for (const [id, qty] of Object.entries(raw.resources)) {
        if (typeof qty !== 'number' || !Number.isFinite(qty) || qty <= 0) {
          diagnostics.push({ severity: 'error', code: 'malformed_reward', challengeId, path: `${path}.resources.${id}`, message: 'Resource reward quantities must be positive numbers' });
        } else {
          resources[id] = qty;
        }
      }
      if (Object.keys(resources).length > 0) rewards.resources = resources;
    }
  }
  if (raw.unlock !== undefined) {
    if (!Array.isArray(raw.unlock) || raw.unlock.some((u) => typeof u !== 'string' || u.length === 0)) {
      diagnostics.push({ severity: 'error', code: 'malformed_reward', challengeId, path: `${path}.unlock`, message: 'unlock reward must be an array of non-empty strings' });
    } else if (raw.unlock.length > 0) {
      rewards.unlock = raw.unlock.slice(0, 32);
    }
  }
  return rewards;
}

/** Validates raw challenge JSON. Invalid entries are excluded with diagnostics instead of crashing. */
export function loadChallengeFile(raw: unknown): LoadedChallenges {
  const diagnostics: ChallengeDiagnostic[] = [];
  let data: unknown = raw;
  if (typeof raw === 'string') {
    try {
      data = JSON.parse(raw);
    } catch (err) {
      diagnostics.push({ severity: 'error', code: 'invalid_json', path: '$', message: err instanceof Error ? err.message : 'Invalid JSON' });
      return { version: 0, definitions: [], diagnostics };
    }
  }
  let list: unknown;
  let version = 1;
  if (Array.isArray(data)) list = data;
  else if (isRecord(data)) {
    if (typeof data.version === 'number' && Number.isFinite(data.version)) version = data.version;
    list = data.challenges;
  }
  if (!Array.isArray(list)) {
    diagnostics.push({ severity: 'error', code: 'invalid_root', path: '$', message: 'Challenge file must contain a "challenges" array' });
    return { version, definitions: [], diagnostics };
  }
  const definitions: ChallengeDefinition[] = [];
  const seen = new Set<string>();
  list.forEach((entry, index) => {
    const path = `challenges[${index}]`;
    if (!isRecord(entry)) {
      diagnostics.push({ severity: 'error', code: 'invalid_challenge', path, message: 'Challenge entry must be an object' });
      return;
    }
    const id = typeof entry.id === 'string' ? entry.id.trim() : '';
    const challengeId = id || `#${index}`;
    if (!id) {
      diagnostics.push({ severity: 'error', code: 'missing_id', path: `${path}.id`, message: 'Challenge is missing an id' });
      return;
    }
    if (!/^[a-z0-9][a-z0-9_-]{1,63}$/.test(id)) {
      diagnostics.push({ severity: 'error', code: 'invalid_id', challengeId, path: `${path}.id`, message: 'Challenge id must be 2-64 lowercase letters, digits, underscores or dashes' });
      return;
    }
    if (seen.has(id)) {
      diagnostics.push({ severity: 'error', code: 'duplicate_id', challengeId, path: `${path}.id`, message: `Duplicate challenge id "${id}" was ignored` });
      return;
    }
    seen.add(id);
    const fail = (code: string, p: string, message: string): void => {
      diagnostics.push({ severity: 'error', code, challengeId, path: p, message });
    };
    if (typeof entry.name !== 'string' || entry.name.trim().length === 0) fail('missing_name', `${path}.name`, 'Challenge is missing a display name');
    if (typeof entry.description !== 'string' || entry.description.trim().length === 0) fail('missing_description', `${path}.description`, 'Challenge is missing a description');
    if (typeof entry.category !== 'string' || entry.category.trim().length === 0) fail('missing_category', `${path}.category`, 'Challenge is missing a category');
    if (entry.difficulty !== undefined && !['easy', 'normal', 'hard'].includes(String(entry.difficulty))) {
      diagnostics.push({ severity: 'warning', code: 'invalid_difficulty', challengeId, path: `${path}.difficulty`, message: 'Unknown difficulty label; defaulting to normal' });
    }
    if (!Array.isArray(entry.conditions) || entry.conditions.length === 0) {
      fail('missing_conditions', `${path}.conditions`, 'Challenge must define at least one completion condition');
    }
    const conditions: ChallengeConditionDef[] = [];
    if (Array.isArray(entry.conditions)) {
      entry.conditions.forEach((c, i) => {
        const parsed = validateCondition(c, `${path}.conditions[${i}]`, challengeId, diagnostics);
        if (parsed) conditions.push(parsed);
      });
    }
    const failureConditions: ChallengeConditionDef[] = [];
    if (entry.failureConditions !== undefined) {
      if (!Array.isArray(entry.failureConditions)) fail('invalid_failure_conditions', `${path}.failureConditions`, 'failureConditions must be an array');
      else {
        entry.failureConditions.forEach((c, i) => {
          const parsed = validateCondition(c, `${path}.failureConditions[${i}]`, challengeId, diagnostics);
          if (parsed) failureConditions.push(parsed);
        });
      }
    }
    const prerequisites: string[] = [];
    if (entry.prerequisites !== undefined) {
      if (!Array.isArray(entry.prerequisites) || entry.prerequisites.some((p) => typeof p !== 'string' || p.length === 0)) {
        fail('invalid_prerequisites', `${path}.prerequisites`, 'prerequisites must be an array of challenge ids');
      } else {
        for (const p of entry.prerequisites as string[]) {
          prerequisites.push(p);
          if (!seen.has(p) && !list.some((other) => isRecord(other) && other.id === p)) {
            diagnostics.push({ severity: 'warning', code: 'unknown_prerequisite', challengeId, path: `${path}.prerequisites`, message: `Prerequisite "${p}" is not defined in this file` });
          }
        }
      }
    }
    const stateRequirements: string[] = [];
    if (entry.stateRequirements !== undefined) {
      if (!Array.isArray(entry.stateRequirements) || entry.stateRequirements.some((s) => typeof s !== 'string')) {
        fail('invalid_state_requirements', `${path}.stateRequirements`, 'stateRequirements must be an array of strings');
      } else {
        for (const req of entry.stateRequirements as string[]) {
          if (!STATE_REQUIREMENTS.has(req)) {
            diagnostics.push({ severity: 'warning', code: 'unknown_state_requirement', challengeId, path: `${path}.stateRequirements`, message: `Unknown state requirement "${req}" was ignored` });
          } else stateRequirements.push(req);
        }
      }
    }
    const rewards = validateRewards(entry.rewards, `${path}.rewards`, challengeId, diagnostics);
    const hasErrors = diagnostics.some((d) => d.severity === 'error' && d.challengeId === challengeId);
    if (hasErrors || conditions.length === 0) return;
    definitions.push({
      id,
      name: String(entry.name).trim(),
      description: String(entry.description).trim(),
      category: String(entry.category).trim(),
      difficulty: entry.difficulty === 'easy' || entry.difficulty === 'hard' ? entry.difficulty : 'normal',
      prerequisites,
      conditions,
      failureConditions: failureConditions.length > 0 ? failureConditions : undefined,
      stateRequirements: stateRequirements.length > 0 ? stateRequirements : undefined,
      repeatable: entry.repeatable === true,
      rewards,
    });
  });
  return { version, definitions, diagnostics };
}

let cachedDefault: LoadedChallenges | null = null;
export function getDefaultChallenges(): LoadedChallenges {
  if (!cachedDefault) cachedDefault = loadChallengeFile(rawChallengeFile as unknown);
  return cachedDefault;
}

export function compareValue(actual: number, operator: ConditionOperator, target: number): boolean {
  switch (operator) {
    case 'greater_than':
      return actual > target;
    case 'less_than':
      return actual < target;
    case 'equal_to':
      return actual === target;
    case 'less_than_or_equal':
      return actual <= target;
    case 'greater_than_or_equal':
    default:
      return actual >= target;
  }
}

export interface ChallengeContext {
  state: CareerState;
  unlockedResearchCount: number;
}

function floorBuiltCount(state: CareerState, type?: string): number {
  let n = 0;
  for (const col of state.columns) {
    for (const floor of col.floors) {
      if (floor.status === 'constructing') continue;
      if (type && floor.type !== type) continue;
      n++;
    }
  }
  return n;
}

export function stateRequirementMet(requirement: string, ctx: ChallengeContext): boolean {
  const { state } = ctx;
  switch (requirement) {
    case 'financial_sustainable':
      return !state.gameOver.active && state.currency >= 0 && !state.flags.financialDeficit;
    case 'power_stable':
      return !state.power.deficit;
    case 'base_operational':
      return state.base.deployed && !state.gameOver.active;
    case 'tutorial_complete':
      return state.tutorial.completed;
    default:
      return false;
  }
}

function metricFor(cond: ChallengeConditionDef, ctx: ChallengeContext): number {
  const { state } = ctx;
  switch (cond.type) {
    case 'enemy_defeated':
      return state.stats.enemiesDefeated;
    case 'resource_extracted':
      return cond.resource ? state.stats.byResourceExtracted[cond.resource] ?? 0 : state.stats.resourcesExtracted;
    case 'resource_sold':
      return cond.resource ? state.stats.byResourceSold[cond.resource] ?? 0 : state.stats.resourcesSold;
    case 'base_expanded':
      return state.stats.columnsPurchased;
    case 'floor_constructed':
      return floorBuiltCount(state, cond.floor);
    case 'weapon_manufactured':
      return state.stats.weaponsManufactured;
    case 'research_completed':
      return ctx.unlockedResearchCount;
    case 'currency':
      return state.currency;
    case 'power_generation':
      return state.power.generation;
    case 'time_survived':
      return state.stats.timeSurvived;
    case 'attacks_survived':
      return state.stats.attacksSurvived;
    case 'infrastructure_destroyed':
      return state.stats.structuresLost;
    case 'salvage_processed':
      return state.stats.salvageProcessed;
    case 'state':
      switch (cond.state) {
        case 'financial_sustainability_restored':
          return state.flags.financialRecoveryCount;
        case 'power_restored':
          return state.flags.powerRecoveryCount;
        case 'base_recovered':
          return state.flags.infrastructureRecoveryCount;
        case 'extraction_operation_recovered':
          return state.flags.extractionRecoveryCount;
        case 'financial_deficit':
          return state.flags.financialDeficit ? 1 : 0;
        case 'power_deficit':
          return state.flags.powerDeficit ? 1 : 0;
        case 'financial_sustainable':
          return stateRequirementMet('financial_sustainable', ctx) ? 1 : 0;
        case 'power_stable':
          return stateRequirementMet('power_stable', ctx) ? 1 : 0;
        default:
          return state.challenges.counters[`state:${cond.state}`] ?? (state.challenges.flags[`state:${cond.state}`] ? 1 : 0);
      }
    default:
      return 0;
  }
}

export function evaluateCondition(cond: ChallengeConditionDef, ctx: ChallengeContext): boolean {
  if (cond.type === 'and') return (cond.conditions ?? []).every((c) => evaluateCondition(c, ctx));
  if (cond.type === 'or') return (cond.conditions ?? []).some((c) => evaluateCondition(c, ctx));
  const target = cond.amount ?? 0;
  return compareValue(metricFor(cond, ctx), cond.operator ?? 'greater_than_or_equal', target);
}

export interface ConditionProgress {
  label: string;
  current: number;
  target: number;
  met: boolean;
  operator: ConditionOperator;
  children?: ConditionProgress[];
}

function progressFor(cond: ChallengeConditionDef, ctx: ChallengeContext): ConditionProgress {
  if (cond.type === 'and' || cond.type === 'or') {
    const children = (cond.conditions ?? []).map((c) => progressFor(c, ctx));
    return {
      label: cond.type === 'and' ? 'All of' : 'Any of',
      current: children.filter((c) => c.met).length,
      target: cond.type === 'and' ? children.length : 1,
      met: cond.type === 'and' ? children.every((c) => c.met) : children.some((c) => c.met),
      operator: cond.type === 'and' ? 'greater_than_or_equal' : 'greater_than_or_equal',
      children,
    };
  }
  const current = Math.round(metricFor(cond, ctx) * 100) / 100;
  const target = cond.amount ?? 0;
  const operator = cond.operator ?? 'greater_than_or_equal';
  const label = conditionLabel(cond);
  return { label, current, target, met: compareValue(current, operator, target), operator };
}

function conditionLabel(cond: ChallengeConditionDef): string {
  const resource = cond.resource ? ` ${cond.resource}` : '';
  const floor = cond.floor ? ` ${cond.floor}` : '';
  switch (cond.type) {
    case 'enemy_defeated':
      return 'Enemies defeated';
    case 'resource_extracted':
      return `Extract${resource}`;
    case 'resource_sold':
      return `Sell${resource}`;
    case 'base_expanded':
      return 'Base columns purchased';
    case 'floor_constructed':
      return `Construct${floor || ''} floor${cond.floor ? '' : 's'}`;
    case 'weapon_manufactured':
      return 'Weapons manufactured';
    case 'research_completed':
      return 'Research stages completed';
    case 'currency':
      return 'Currency balance';
    case 'power_generation':
      return 'Power generation';
    case 'time_survived':
      return 'Time survived (s)';
    case 'attacks_survived':
      return 'Attacks survived';
    case 'infrastructure_destroyed':
      return 'Infrastructure destroyed';
    case 'salvage_processed':
      return 'Salvage processed';
    case 'state':
      return cond.state === 'financial_sustainability_restored'
        ? 'Recoveries from financial deficit'
        : cond.state === 'power_restored'
          ? 'Recoveries from power deficit'
          : cond.state === 'base_recovered'
            ? 'Infrastructure recoveries'
            : cond.state === 'extraction_operation_recovered'
              ? 'Extraction recoveries'
              : `State: ${cond.state ?? 'unknown'}`;
    default:
      return String(cond.type);
  }
}

export interface ChallengeEvaluation {
  eligible: boolean;
  completed: boolean;
  failed: boolean;
  prerequisites: string[];
  progress: ConditionProgress[];
  stateOk: boolean;
}

export function evaluateChallenge(def: ChallengeDefinition, ctx: ChallengeContext): ChallengeEvaluation {
  const completedIds = ctx.state.challenges.completed;
  const prerequisites = (def.prerequisites ?? []).filter((p) => !completedIds[p]);
  const stateOk = (def.stateRequirements ?? []).every((req) => stateRequirementMet(req, ctx));
  const failed = Boolean(def.failureConditions && def.failureConditions.length > 0 && def.failureConditions.every((c) => evaluateCondition(c, ctx)));
  const progress = def.conditions.map((c) => progressFor(c, ctx));
  const completed = !failed && stateOk && progress.every((p) => p.met);
  return {
    eligible: prerequisites.length === 0,
    completed,
    failed,
    prerequisites,
    progress,
    stateOk,
  };
}

export function evaluateAllChallenges(
  definitions: readonly ChallengeDefinition[],
  ctx: ChallengeContext,
): Array<{ def: ChallengeDefinition; evaluation: ChallengeEvaluation }> {
  return definitions.map((def) => ({ def, evaluation: evaluateChallenge(def, ctx) }));
}
