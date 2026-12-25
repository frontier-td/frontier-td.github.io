// Controlled scripting API surface exposed to community mods. The worker never
// receives engine objects: every privileged action is a validated RPC handled
// on the main thread by GameApi, which checks permissions declared in the mod
// manifest and clamps arguments before touching the simulation.

import type { ContentDiagnostics } from '../Content/ContentDiagnostics';
import type { ScriptPermission } from '../Mods/ModManifest';
import type { PublicPlayerInfo } from '../Progression/types';

export interface EnemySpawnOptions {
  x?: number;
  y?: number;
  wave?: number;
}

export interface CombatDamageOptions {
  source?: string;
  armorPen?: number;
}

export interface ScriptHost {
  /** Read-only snapshot for `state.read`. Must be structured-clone friendly. */
  getSnapshot(): Record<string, unknown>;
  damageEnemy(enemyId: number, amount: number, options?: CombatDamageOptions): { ok: boolean; reason?: string };
  applyEnemyEffect(enemyId: number, effect: string, value?: number, duration?: number): { ok: boolean; reason?: string };
  addCredits(amount: number): { ok: boolean; reason?: string };
  spendCredits(amount: number): { ok: boolean; reason?: string };
  isResearchUnlocked(techId: string): boolean;
  unlockResearch(techId: string): { ok: boolean; reason?: string };
  spawnEnemy(enemyId: string, options?: EnemySpawnOptions): { ok: boolean; enemyId?: number; reason?: string };
  /** Read-only public progression snapshot. */
  getPlayerInfo(): PublicPlayerInfo;
}

/** Methods callable from the worker and the permission each requires. */
export const RPC_PERMISSIONS: Record<string, ScriptPermission> = {
  'state.read': 'state.read',
  'combat.damage': 'combat',
  'combat.effect': 'combat',
  'enemy.status': 'enemy-control',
  'resources.add': 'resources',
  'resources.spend': 'resources',
  'research.isUnlocked': 'state.read',
  'research.unlock': 'research',
  'player.info': 'state.read',
  'spawn.enemy': 'spawning',
};

export type RpcErrorCode = 'permission_denied' | 'invalid_arguments' | 'not_available' | 'host_error' | 'unknown_method';

export interface RpcResponse {
  ok: boolean;
  result?: unknown;
  error?: string;
  code?: RpcErrorCode;
}

export interface ScriptFrontierApi {
  readonly apiVersion: number;
  readonly mod: { readonly id: string };
  on(eventName: string, handler: (payload: unknown, api: ScriptFrontierApi) => unknown): () => void;
  state: { snapshot(): Promise<Record<string, unknown>> };
  combat: {
    damage(enemyId: number, amount: number, options?: CombatDamageOptions): Promise<{ ok: boolean; reason?: string }>;
    effect(enemyId: number, effect: string, value?: number, duration?: number): Promise<{ ok: boolean; reason?: string }>;
  };
  enemies: { status(enemyId: number, effect: string, value?: number, duration?: number): Promise<{ ok: boolean; reason?: string }> };
  resources: { add(amount: number): Promise<{ ok: boolean; reason?: string }>; spend(amount: number): Promise<{ ok: boolean; reason?: string }> };
  research: { isUnlocked(techId: string): Promise<boolean>; unlock(techId: string): Promise<{ ok: boolean; reason?: string }> };
  player: { getInfo(): Promise<PublicPlayerInfo> };
  spawn: { enemy(enemyId: string, options?: EnemySpawnOptions): Promise<{ ok: boolean; enemyId?: number; reason?: string }> };
  log(...args: unknown[]): void;
}

export const SCRIPT_API_VERSION = 1;
const MAX_DAMAGE = 1_000_000;
const MAX_CREDITS = 1_000_000;
const MAX_DURATION = 120;
const MAX_SPAWN_BATCH = 50;

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function clampNumber(v: unknown, min: number, max: number): number | null {
  if (!isFiniteNumber(v)) return null;
  return Math.max(min, Math.min(max, v));
}

export interface RpcLogEntry {
  at: number;
  modId: string;
  method: string;
  ok: boolean;
  error?: string;
}

export class GameApi {
  private readonly host: ScriptHost;
  private readonly permissionsFor: (modId: string) => readonly ScriptPermission[];
  private readonly diagnostics?: ContentDiagnostics;
  private readonly log: RpcLogEntry[] = [];
  private readonly now: () => number;

  constructor(host: ScriptHost, permissionsFor: (modId: string) => readonly ScriptPermission[], diagnostics?: ContentDiagnostics, now: () => number = () => Date.now()) {
    this.host = host;
    this.permissionsFor = permissionsFor;
    this.diagnostics = diagnostics;
    this.now = now;
  }

  permissions(modId: string): ScriptPermission[] {
    return [...this.permissionsFor(modId)];
  }

  hasPermission(modId: string, permission: ScriptPermission): boolean {
    return this.permissionsFor(modId).includes(permission);
  }

  recentCalls(): readonly RpcLogEntry[] {
    return this.log;
  }

  /** Validates and executes one API call. Never throws. */
  async handleRpc(modId: string, method: string, args: unknown[]): Promise<RpcResponse> {
    const entry: RpcLogEntry = { at: this.now(), modId, method, ok: false };
    this.log.push(entry);
    if (this.log.length > 200) this.log.shift();
    if (typeof method !== 'string' || typeof args === 'undefined' || !Array.isArray(args)) {
      return this.deny(entry, 'invalid_arguments', 'API calls must provide a method name and an argument array');
    }
    const required = RPC_PERMISSIONS[method];
    if (!required) {
      return this.deny(entry, 'unknown_method', `Unknown API method "${method}"`);
    }
    if (!this.hasPermission(modId, required)) {
      const message = `Mod "${modId}" lacks the "${required}" permission required for ${method}`;
      this.report(modId, 'permission_denied', message, { method, permission: required });
      return this.deny(entry, 'permission_denied', message);
    }
    try {
      const response = this.execute(modId, method, args);
      entry.ok = response.ok;
      if (!response.ok) entry.error = response.error;
      return response;
    } catch (err) {
      const message = `Script API call ${method} failed: ${err instanceof Error ? err.message : String(err)}`;
      this.report(modId, 'script_runtime', message, { method });
      entry.error = message;
      return { ok: false, code: 'host_error', error: message };
    }
  }

  private deny(entry: RpcLogEntry, code: RpcErrorCode, error: string): RpcResponse {
    entry.error = error;
    return { ok: false, code, error };
  }

  private report(modId: string, code: 'permission_denied' | 'script_runtime', message: string, detail: Record<string, unknown>): void {
    const origin = modId.startsWith('custom:') ? ('custom' as const) : ('community' as const);
    this.diagnostics?.error(code, message, { modId, origin, detail });
  }

  /** Wraps a host action result as an RPC response; failed actions become host_error rejections in scripts. */
  private hostAction(result: { ok: boolean; reason?: string }): RpcResponse {
    if (!result.ok) return { ok: false, code: 'host_error', error: result.reason ?? 'Action failed' };
    return { ok: true, result };
  }

  private execute(modId: string, method: string, args: unknown[]): RpcResponse {
    switch (method) {
      case 'state.read':
        return { ok: true, result: this.host.getSnapshot() };
      case 'combat.damage': {
        const enemyId = args[0];
        const amount = args[1];
        if (!isFiniteNumber(enemyId) || !isFiniteNumber(amount) || amount <= 0 || amount > MAX_DAMAGE) {
          return { ok: false, code: 'invalid_arguments', error: 'combat.damage(enemyId: number, amount: number up to 1,000,000)' };
        }
        const opts = args[2] && typeof args[2] === 'object' ? (args[2] as Record<string, unknown>) : {};
        const armorPen = clampNumber(opts.armorPen ?? 0, 0, 1) ?? 0;
        return this.hostAction(this.host.damageEnemy(enemyId, amount, { source: typeof opts.source === 'string' ? opts.source.slice(0, 120) : `script:${modId}`, armorPen }));
      }
      case 'combat.effect':
      case 'enemy.status': {
        const enemyId = args[0];
        const effect = args[1];
        if (!isFiniteNumber(enemyId) || typeof effect !== 'string' || effect.length === 0 || effect.length > 40) {
          return { ok: false, code: 'invalid_arguments', error: `${method}(enemyId: number, effect: string, value?: number, duration?: number)` };
        }
        let value: number | undefined;
        if (args[2] !== undefined) {
          if (!isFiniteNumber(args[2]) || args[2] < 0 || args[2] > 1_000_000) {
            return { ok: false, code: 'invalid_arguments', error: `${method}: value must be between 0 and 1,000,000` };
          }
          value = args[2];
        }
        let duration: number | undefined;
        if (args[3] !== undefined) {
          if (!isFiniteNumber(args[3]) || args[3] < 0 || args[3] > MAX_DURATION) {
            return { ok: false, code: 'invalid_arguments', error: `${method}: duration must be between 0 and ${MAX_DURATION} seconds` };
          }
          duration = args[3];
        }
        return this.hostAction(this.host.applyEnemyEffect(enemyId, effect, value, duration));
      }
      case 'resources.add': {
        const amount = clampNumber(args[0], 0, MAX_CREDITS);
        if (amount === null) return { ok: false, code: 'invalid_arguments', error: 'resources.add(amount: number)' };
        return this.hostAction(this.host.addCredits(Math.floor(amount)));
      }
      case 'resources.spend': {
        const amount = clampNumber(args[0], 0, MAX_CREDITS);
        if (amount === null) return { ok: false, code: 'invalid_arguments', error: 'resources.spend(amount: number)' };
        return this.hostAction(this.host.spendCredits(Math.ceil(amount)));
      }
      case 'research.isUnlocked': {
        const techId = args[0];
        if (typeof techId !== 'string' || techId.length > 120) return { ok: false, code: 'invalid_arguments', error: 'research.isUnlocked(techId: string)' };
        return { ok: true, result: this.host.isResearchUnlocked(techId) };
      }
      case 'research.unlock': {
        const techId = args[0];
        if (typeof techId !== 'string' || techId.length > 120) return { ok: false, code: 'invalid_arguments', error: 'research.unlock(techId: string)' };
        return this.hostAction(this.host.unlockResearch(techId));
      }
      case 'player.info':
        return { ok: true, result: this.host.getPlayerInfo() };
      case 'spawn.enemy': {
        const enemyId = args[0];
        if (typeof enemyId !== 'string' || enemyId.length > 120) return { ok: false, code: 'invalid_arguments', error: 'spawn.enemy(enemyId: string, options?: object)' };
        const raw = args[1] && typeof args[1] === 'object' ? (args[1] as Record<string, unknown>) : {};
        const x = clampNumber(raw.x, -100000, 100000);
        const y = clampNumber(raw.y, -100000, 100000);
        const wave = clampNumber(raw.wave, 1, 10000);
        const options: EnemySpawnOptions = {};
        if (x !== null) options.x = Math.floor(x);
        if (y !== null) options.y = Math.floor(y);
        if (wave !== null) options.wave = Math.floor(wave);
        return this.hostAction(this.host.spawnEnemy(enemyId, options));
      }
      default:
        return { ok: false, code: 'unknown_method', error: `Unknown API method "${method}"` };
    }
  }
}

export { MAX_SPAWN_BATCH };
