// Mod script runtime. Scripts run in a Web Worker (preferred) or, when Workers
// are unavailable, in an explicitly-labelled inline compatibility executor.
// Web Workers isolate scripts from the DOM and keep the rendering thread free,
// but they are not a complete security sandbox (CPU/memory are still shared).

import type { ContentDiagnostics } from '../Content/ContentDiagnostics';
import type { ScriptPermission } from '../Mods/ModManifest';
import { GameApi, SCRIPT_API_VERSION, type ScriptFrontierApi, type ScriptHost } from './GameApi';
import { reportScriptError, reportScriptWarning, type ScriptLoadInput, type ScriptLogEntry } from './ScriptDiagnostics';
import { SCRIPT_WORKER_SOURCE } from './ScriptWorkerSource';

export type ScriptRuntimeMode = 'auto' | 'worker' | 'inline';

export interface WorkerLike {
  postMessage(message: unknown): void;
  terminate(): void;
  onmessage: ((event: { data: unknown }) => void) | null;
  onerror?: ((event: { message?: string }) => void) | null;
}

export interface ScriptRuntimeOptions {
  host: ScriptHost;
  diagnostics?: ContentDiagnostics;
  /** `auto` uses a Web Worker when possible and falls back to inline execution with a warning. */
  mode?: ScriptRuntimeMode;
  workerFactory?: (source: string) => WorkerLike | null;
  now?: () => number;
}

export interface LoadModResult {
  ok: boolean;
  errors: number;
  mode: 'worker' | 'inline' | 'none';
}

type InlineHandler = { eventName: string; modId: string; scriptPath: string; permissions: ScriptPermission[]; fn: (payload: unknown, api: ScriptFrontierApi) => unknown };

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export class ScriptRuntime {
  private readonly options: ScriptRuntimeOptions;
  private readonly gameApi: GameApi;
  private mode: 'worker' | 'inline' | null = null;
  private worker: WorkerLike | null = null;
  private blobUrl: string | null = null;
  private disposed = false;
  private readonly modPermissions = new Map<string, ScriptPermission[]>();
  private readonly loadedMods = new Map<string, ScriptLoadInput[]>();
  private readonly handlers = new Map<string, InlineHandler[]>();
  private readonly logs: ScriptLogEntry[] = [];
  private loadErrors = 0;
  private runtimeErrors = 0;

  constructor(options: ScriptRuntimeOptions) {
    this.options = options;
    this.gameApi = new GameApi(
      options.host,
      (modId) => this.modPermissions.get(modId) ?? [],
      options.diagnostics,
      options.now,
    );
  }

  get api(): GameApi {
    return this.gameApi;
  }

  getMode(): 'worker' | 'inline' | null {
    return this.mode;
  }

  get errorCount(): number {
    return this.loadErrors + this.runtimeErrors;
  }

  loadedModIds(): string[] {
    return Array.from(this.loadedMods.keys());
  }

  runtimeLogs(): readonly ScriptLogEntry[] {
    return this.logs;
  }

  /** Loads one mod's scripts. Worker load errors arrive asynchronously through diagnostics. */
  loadMod(modId: string, scripts: ScriptLoadInput[]): LoadModResult {
    if (this.disposed) return { ok: false, errors: 1, mode: 'none' };
    if (scripts.length === 0) return { ok: true, errors: 0, mode: this.mode ?? 'none' };
    const existing = this.modPermissions.get(modId) ?? [];
    const merged = new Set<ScriptPermission>(existing);
    for (const script of scripts) for (const p of script.permissions) merged.add(p);
    this.modPermissions.set(modId, Array.from(merged));
    this.loadedMods.set(modId, scripts);

    const useWorker = this.ensureExecutor();
    if (useWorker && this.worker) {
      try {
        this.worker.postMessage({
          type: 'load',
          modId,
          scripts: scripts.map((s) => ({ path: s.path, name: s.name, code: s.code, permissions: s.permissions })),
        });
        return { ok: true, errors: 0, mode: 'worker' };
      } catch (err) {
        this.loadErrors++;
        reportScriptError(this.options.diagnostics, { modId, scriptPath: null, phase: 'load', message: `Could not send scripts to worker: ${errorMessage(err)}` });
        return { ok: false, errors: 1, mode: 'worker' };
      }
    }
    const errors = this.loadInline(modId, scripts);
    return { ok: errors === 0, errors, mode: 'inline' };
  }

  private ensureExecutor(): boolean {
    if (this.mode === 'worker') return true;
    if (this.mode === 'inline') return false;
    if (this.options.mode === 'inline') {
      this.mode = 'inline';
      return false;
    }
    let worker: WorkerLike | null = null;
    try {
      worker = this.options.workerFactory ? this.options.workerFactory(SCRIPT_WORKER_SOURCE) : this.createDefaultWorker();
    } catch (err) {
      reportScriptWarning(this.options.diagnostics, 'script_load', `Web Worker creation failed (${errorMessage(err)}); falling back to the inline script executor without isolation`);
      worker = null;
    }
    if (worker) {
      this.worker = worker;
      this.mode = 'worker';
      this.wireWorker(worker);
      return true;
    }
    this.mode = 'inline';
    if (this.options.mode !== 'worker') {
      reportScriptWarning(
        this.options.diagnostics,
        'script_load',
        'Web Workers are unavailable here; mod scripts run in the inline compatibility executor. This keeps the game working but provides no isolation from the page.',
      );
    }
    return false;
  }

  private createDefaultWorker(): WorkerLike | null {
    if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
      return null;
    }
    const blob = new Blob([SCRIPT_WORKER_SOURCE], { type: 'text/javascript' });
    const url = URL.createObjectURL(blob);
    try {
      const worker = new Worker(url);
      this.blobUrl = url;
      return worker as unknown as WorkerLike;
    } catch (err) {
      URL.revokeObjectURL(url);
      throw err;
    }
  }

  private wireWorker(worker: WorkerLike): void {
    worker.onmessage = (event) => {
      this.handleWorkerMessage(worker, event.data);
    };
    worker.onerror = (event) => {
      this.runtimeErrors++;
      reportScriptError(this.options.diagnostics, {
        modId: 'unknown',
        scriptPath: null,
        phase: 'worker',
        message: `Script worker error: ${event.message ?? 'unknown error'}`,
      });
    };
  }

  private handleWorkerMessage(worker: WorkerLike, data: unknown): void {
    if (!data || typeof data !== 'object') return;
    const msg = data as Record<string, unknown>;
    switch (msg.type) {
      case 'rpc': {
        const rpcId = Number(msg.rpcId);
        const modId = String(msg.modId ?? '');
        const method = String(msg.method ?? '');
        const args = Array.isArray(msg.args) ? msg.args : [];
        void this.gameApi.handleRpc(modId, method, args).then((response) => {
          if (this.disposed) return;
          try {
            worker.postMessage({ type: 'rpc-result', rpcId, ok: response.ok, result: response.result, error: response.error, code: response.code });
          } catch {
            // Worker may have been terminated between the call and the response.
          }
        });
        break;
      }
      case 'error': {
        const phase = msg.phase === 'load' ? 'load' : 'event';
        if (phase === 'load') this.loadErrors++;
        else this.runtimeErrors++;
        reportScriptError(this.options.diagnostics, {
          modId: String(msg.modId ?? 'unknown'),
          scriptPath: typeof msg.scriptPath === 'string' ? msg.scriptPath : null,
          phase,
          message: String(msg.message ?? 'Script error'),
          stack: typeof msg.stack === 'string' ? msg.stack : undefined,
        });
        break;
      }
      case 'log': {
        if (this.logs.length < 200) {
          this.logs.push({
            at: (this.options.now ?? Date.now)(),
            modId: String(msg.modId ?? ''),
            scriptPath: typeof msg.scriptPath === 'string' ? msg.scriptPath : null,
            args: Array.isArray(msg.args) ? msg.args.map(String).slice(0, 20) : [],
          });
        }
        break;
      }
      default:
        break;
    }
  }

  private loadInline(modId: string, scripts: ScriptLoadInput[]): number {
    let errors = 0;
    for (const script of scripts) {
      try {
        const api = this.createInlineApi(modId, script.path, script.permissions);
        const fn = new Function('frontier', `"use strict";\n${script.code}\n//# sourceURL=${script.path}`);
        fn(api);
      } catch (err) {
        errors++;
        this.loadErrors++;
        reportScriptError(this.options.diagnostics, {
          modId,
          scriptPath: script.path,
          phase: 'load',
          message: errorMessage(err),
          stack: err instanceof Error ? err.stack : undefined,
        });
      }
    }
    return errors;
  }

  private requirePermission(permissions: ScriptPermission[], permission: ScriptPermission): void {
    if (!permissions.includes(permission)) {
      throw new Error(`Permission "${permission}" is required for this API call`);
    }
  }

  private async rpc(modId: string, method: string, args: unknown[]): Promise<unknown> {
    const response = await this.gameApi.handleRpc(modId, method, args);
    if (!response.ok) {
      const error = new Error(response.error ?? 'Script API call failed') as Error & { code?: string };
      error.code = response.code;
      throw error;
    }
    return response.result;
  }

  private createInlineApi(modId: string, scriptPath: string, permissions: ScriptPermission[]): ScriptFrontierApi {
    const rpc = (method: string, args: unknown[]): Promise<unknown> => this.rpc(modId, method, args);
    const requirePermission = (permission: ScriptPermission): void => this.requirePermission(permissions, permission);
    const api: ScriptFrontierApi = {
      apiVersion: SCRIPT_API_VERSION,
      mod: Object.freeze({ id: modId }),
      on: (eventName, handler) => {
        requirePermission('events');
        if (typeof eventName !== 'string' || typeof handler !== 'function') {
          throw new Error('frontier.on(event, handler) requires an event name and a handler function');
        }
        const entry: InlineHandler = { eventName, modId, scriptPath, permissions, fn: handler };
        const list = this.handlers.get(eventName) ?? [];
        list.push(entry);
        this.handlers.set(eventName, list);
        return () => {
          const current = this.handlers.get(eventName);
          if (!current) return;
          const index = current.indexOf(entry);
          if (index >= 0) current.splice(index, 1);
        };
      },
      state: {
        snapshot: () => {
          requirePermission('state.read');
          return rpc('state.read', []) as Promise<Record<string, unknown>>;
        },
      },
      combat: {
        damage: (enemyId, amount, options) => {
          requirePermission('combat');
          return rpc('combat.damage', [enemyId, amount, options ?? {}]) as Promise<{ ok: boolean; reason?: string }>;
        },
        effect: (enemyId, effect, value, duration) => {
          requirePermission('combat');
          return rpc('combat.effect', [enemyId, effect, value, duration]) as Promise<{ ok: boolean; reason?: string }>;
        },
      },
      enemies: {
        status: (enemyId, effect, value, duration) => {
          requirePermission('enemy-control');
          return rpc('enemy.status', [enemyId, effect, value, duration]) as Promise<{ ok: boolean; reason?: string }>;
        },
      },
      resources: {
        add: (amount) => {
          requirePermission('resources');
          return rpc('resources.add', [amount]) as Promise<{ ok: boolean; reason?: string }>;
        },
        spend: (amount) => {
          requirePermission('resources');
          return rpc('resources.spend', [amount]) as Promise<{ ok: boolean; reason?: string }>;
        },
      },
      research: {
        isUnlocked: (techId) => {
          requirePermission('state.read');
          return rpc('research.isUnlocked', [techId]) as Promise<boolean>;
        },
        unlock: (techId) => {
          requirePermission('research');
          return rpc('research.unlock', [techId]) as Promise<{ ok: boolean; reason?: string }>;
        },
      },
      player: {
        getInfo: () => {
          requirePermission('state.read');
          return rpc('player.info', []) as Promise<import('../Progression/types').PublicPlayerInfo>;
        },
      },
      spawn: {
        enemy: (enemyId, options) => {
          requirePermission('spawning');
          return rpc('spawn.enemy', [enemyId, options ?? {}]) as Promise<{ ok: boolean; enemyId?: number; reason?: string }>;
        },
      },
      log: (...args) => {
        if (this.logs.length < 200) {
          this.logs.push({
            at: (this.options.now ?? Date.now)(),
            modId,
            scriptPath,
            args: args.map((a) => {
              try {
                return typeof a === 'string' ? a : JSON.stringify(a);
              } catch {
                return String(a);
              }
            }).slice(0, 20),
          });
        }
      },
    };
    return api;
  }

  /** Sends a game event to loaded mod scripts. Events are delivered asynchronously. */
  dispatchEvent(name: string, payload: Record<string, unknown>): void {
    if (this.disposed) return;
    if (this.worker && this.mode === 'worker') {
      try {
        this.worker.postMessage({ type: 'event', name, payload });
      } catch (err) {
        this.runtimeErrors++;
        reportScriptError(this.options.diagnostics, { modId: 'unknown', scriptPath: null, phase: 'event', message: `Could not deliver event "${name}": ${errorMessage(err)}` });
      }
      return;
    }
    const list = this.handlers.get(name);
    if (!list || list.length === 0) return;
    for (const entry of list.slice()) {
      if (!entry.permissions.includes('events')) continue;
      const api = this.createInlineApi(entry.modId, entry.scriptPath, entry.permissions);
      try {
        const result = entry.fn(payload, api);
        if (result && typeof (result as Promise<unknown>).then === 'function') {
          void Promise.resolve(result).catch((err) => {
            this.runtimeErrors++;
            reportScriptError(this.options.diagnostics, {
              modId: entry.modId,
              scriptPath: entry.scriptPath,
              phase: 'event',
              message: errorMessage(err),
              stack: err instanceof Error ? err.stack : undefined,
            });
          });
        }
      } catch (err) {
        this.runtimeErrors++;
        reportScriptError(this.options.diagnostics, {
          modId: entry.modId,
          scriptPath: entry.scriptPath,
          phase: 'event',
          message: errorMessage(err),
          stack: err instanceof Error ? err.stack : undefined,
        });
      }
    }
  }

  /** Permanently stops scripts and releases the worker and event handlers. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.worker) {
      try {
        this.worker.postMessage({ type: 'dispose' });
      } catch {
        // ignore
      }
      try {
        this.worker.terminate();
      } catch {
        // ignore
      }
      this.worker.onmessage = null;
      this.worker = null;
    }
    if (this.blobUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(this.blobUrl);
      this.blobUrl = null;
    }
    this.handlers.clear();
    this.loadedMods.clear();
    this.modPermissions.clear();
  }
}
