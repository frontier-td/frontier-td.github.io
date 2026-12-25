import { describe, expect, it } from 'vitest';
import { ContentDiagnostics } from '../Content/ContentDiagnostics';
import { GameApi, type ScriptHost } from './GameApi';
import { ScriptRuntime, type WorkerLike } from './ScriptRuntime';
import { SCRIPT_WORKER_SOURCE } from './ScriptWorkerSource';

function makeHost() {
  const state = { credits: 0, unlocked: new Set<string>(), spawned: [] as string[], damage: [] as Array<{ id: number; amount: number }> };
  const host: ScriptHost = {
    getSnapshot: () => ({ wave: 3, credits: state.credits, enemies: 2 }),
    damageEnemy: (id, amount) => {
      state.damage.push({ id, amount });
      return { ok: true };
    },
    applyEnemyEffect: () => ({ ok: true }),
    addCredits: (amount) => {
      state.credits += amount;
      return { ok: true };
    },
    spendCredits: (amount) => {
      if (state.credits < amount) return { ok: false, reason: 'insufficient credits' };
      state.credits -= amount;
      return { ok: true };
    },
    isResearchUnlocked: (techId) => state.unlocked.has(techId),
    unlockResearch: (techId) => {
      state.unlocked.add(techId);
      return { ok: true };
    },
    spawnEnemy: (enemyId) => {
      state.spawned.push(enemyId);
      return { ok: true, enemyId: 42 };
    },
    getPlayerInfo: () => ({
      id: 'test-player',
      username: 'Tester',
      level: 2,
      experience: 10,
      experienceToNextLevel: 150,
      totalExperienceEarned: 110,
      availableResearchPoints: 1,
      totalResearchPointsEarned: 1,
      unlockedResearch: [],
    }),
  };
  return { host, state };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('controlled script API', () => {
  it('exposes read-only player progression and never lets mods overwrite it', async () => {
    const { host } = makeHost();
    const api = new GameApi(host, () => ['state.read']);
    const info = await api.handleRpc('community:reader', 'player.info', []);
    expect(info.ok).toBe(true);
    expect(info.result).toMatchObject({ username: 'Tester', level: 2, availableResearchPoints: 1, totalExperienceEarned: 110 });
    // No API method exists for awarding XP or changing protected progression fields.
    expect((await api.handleRpc('community:reader', 'player.setLevel', [99])).code).toBe('unknown_method');
    expect((await api.handleRpc('community:reader', 'player.awardExperience', [99999])).code).toBe('unknown_method');
    // Unlocking through the API still requires the research permission and uses normal point validation.
    expect((await api.handleRpc('community:reader', 'research.unlock', ['core:tower-foundry'])).code).toBe('permission_denied');
  });

  it('executes permissioned scripts, delivers events and reports diagnostics', async () => {
    const { host, state } = makeHost();
    const diagnostics = new ContentDiagnostics();
    const runtime = new ScriptRuntime({ host, diagnostics, mode: 'inline', now: () => 123 });
    const loaded = runtime.loadMod('community:frost-expansion', [
      {
        path: 'Scripts/behaviours.js',
        permissions: ['events', 'resources', 'state.read'],
        code: `
          frontier.on('wave:start', async (payload, api) => {
            const snap = await api.state.snapshot();
            frontier.log('wave', snap.wave);
            await api.resources.add(25);
            frontier.log('payload', payload.wave);
          });
        `,
      },
    ]);
    expect(loaded).toEqual({ ok: true, errors: 0, mode: 'inline' });
    expect(runtime.getMode()).toBe('inline');

    runtime.dispatchEvent('wave:start', { wave: 3 });
    await tick();
    expect(state.credits).toBe(25);
    const logs = runtime.runtimeLogs();
    expect(logs.some((l) => l.args.includes('wave') && l.args.includes('3'))).toBe(true);
    expect(runtime.errorCount).toBe(0);

    // Exposed API on the object handed to scripts contains only documented methods.
    expect(typeof runtime.api.handleRpc).toBe('function');
    runtime.dispose();
    runtime.dispatchEvent('wave:start', { wave: 4 });
    await tick();
    expect(state.credits).toBe(25);
  });

  it('denies actions without the required permission and records permission diagnostics', async () => {
    const { host, state } = makeHost();
    const diagnostics = new ContentDiagnostics();
    const runtime = new ScriptRuntime({ host, diagnostics, mode: 'inline' });
    const loaded = runtime.loadMod('community:no-perms', [
      {
        path: 'Scripts/bad.js',
        permissions: ['events'],
        code: `frontier.on('tick', async () => { await frontier.resources.add(100); });`,
      },
    ]);
    expect(loaded.ok).toBe(true);
    runtime.dispatchEvent('tick', {});
    await tick();
    expect(state.credits).toBe(0);
    expect(diagnostics.errors().some((d) => d.code === 'permission_denied')).toBe(true);
    expect(runtime.errorCount).toBe(1);

    // Calling an API the script is not allowed even to reference fails at load time.
    const runtime2 = new ScriptRuntime({ host, diagnostics: new ContentDiagnostics(), mode: 'inline' });
    const result = runtime2.loadMod('community:no-events', [
      { path: 'Scripts/listen.js', permissions: ['state.read'], code: `frontier.on('tick', () => {});` },
    ]);
    expect(result.ok).toBe(false);
    expect(result.errors).toBe(1);

    // Main-thread enforcement cannot be bypassed by a compromised worker / forged message.
    const api = new GameApi(host, () => ['events']);
    const forged = await api.handleRpc('community:no-perms', 'resources.add', [100]);
    expect(forged.ok).toBe(false);
    expect(forged.code).toBe('permission_denied');
    expect((await api.handleRpc('community:no-perms', 'made.up.method', [])).code).toBe('unknown_method');
    expect((await api.handleRpc('community:no-perms', 'state.read', [])).ok).toBe(false);
    expect(state.credits).toBe(0);
  });

  it('validates and clamps API arguments and reports load/runtime errors per mod and script', async () => {
    const { host, state } = makeHost();
    const diagnostics = new ContentDiagnostics();
    const api = new GameApi(host, () => ['combat', 'resources', 'spawning', 'research', 'enemy-control', 'state.read'], diagnostics);
    expect((await api.handleRpc('community:x', 'resources.add', [Number.MAX_SAFE_INTEGER])).ok).toBe(true);
    expect(state.credits).toBe(1_000_000);
    expect((await api.handleRpc('community:x', 'combat.damage', ['not-a-number', 5])).code).toBe('invalid_arguments');
    expect((await api.handleRpc('community:x', 'combat.damage', [7, -5])).code).toBe('invalid_arguments');
    const hit = await api.handleRpc('community:x', 'combat.damage', [7, 12.5, { armorPen: 99 }]);
    expect(hit.ok).toBe(true);
    expect(state.damage[0].amount).toBe(12.5);
    expect((await api.handleRpc('community:x', 'spawn.enemy', ['core:scout', { x: 3.9, wave: 2 }])).result).toEqual({ ok: true, enemyId: 42 });
    expect(state.spawned).toEqual(['core:scout']);

    const runtime = new ScriptRuntime({ host, diagnostics, mode: 'inline' });
    const bad = runtime.loadMod('community:broken', [
      { path: 'Scripts/syntax-error.js', permissions: [], code: 'function (' },
      { path: 'Scripts/throws.js', permissions: ['events'], code: `frontier.on('boom', () => { throw new Error('kaboom'); });` },
    ]);
    expect(bad.ok).toBe(false);
    expect(bad.errors).toBe(1);
    runtime.dispatchEvent('boom', {});
    await tick();
    const errors = diagnostics.errors();
    expect(errors.some((d) => d.code === 'script_load' && d.modId === 'community:broken' && d.file === 'Scripts/syntax-error.js')).toBe(true);
    expect(errors.some((d) => d.code === 'script_runtime' && d.modId === 'community:broken' && d.file === 'Scripts/throws.js' && d.message.includes('kaboom'))).toBe(true);
  });

  it('uses a Web Worker transport when available and disposes it', async () => {
    const { host, state } = makeHost();
    const diagnostics = new ContentDiagnostics();
    const posted: unknown[] = [];
    let terminated = false;
    const handlers: { onmessage: ((event: { data: unknown }) => void) | null } = { onmessage: null };
    const fakeWorker: WorkerLike = {
      postMessage: (message) => {
        posted.push(message);
        const msg = message as Record<string, unknown>;
        if (msg.type === 'load') {
          handlers.onmessage?.({ data: { type: 'rpc', rpcId: 1, modId: msg.modId, method: 'resources.add', args: [15] } });
        }
      },
      terminate: () => {
        terminated = true;
      },
      set onmessage(fn) {
        handlers.onmessage = fn;
      },
      get onmessage() {
        return handlers.onmessage;
      },
      onerror: null,
    };
    const runtime = new ScriptRuntime({ host, diagnostics, mode: 'auto', workerFactory: () => fakeWorker, now: () => 5 });
    const loaded = runtime.loadMod('community:worker-mod', [{ path: 'Scripts/a.js', permissions: ['events', 'resources'], code: '1;' }]);
    expect(loaded.mode).toBe('worker');
    expect(posted[0]).toMatchObject({ type: 'load', modId: 'community:worker-mod' });
    await tick();
    expect(state.credits).toBe(15);
    expect(posted.some((m) => (m as Record<string, unknown>).type === 'rpc-result' && (m as Record<string, unknown>).ok === true)).toBe(true);

    runtime.dispatchEvent('wave:start', { wave: 2 });
    expect(posted.some((m) => (m as Record<string, unknown>).type === 'event' && (m as Record<string, unknown>).name === 'wave:start')).toBe(true);
    handlers.onmessage?.({ data: { type: 'error', modId: 'community:worker-mod', scriptPath: 'Scripts/a.js', phase: 'event', message: 'worker boom' } });
    expect(diagnostics.errors().some((d) => d.code === 'script_runtime' && d.message.includes('worker boom'))).toBe(true);

    runtime.dispose();
    expect(terminated).toBe(true);
    expect(runtime.api.recentCalls().length).toBeGreaterThan(0);
  });

  it('runs the generated worker bootstrap with only the documented frontier API', async () => {
    const outbox: Array<Record<string, unknown>> = [];
    let closed = false;
    const fakeSelf: Record<string, unknown> = {
      postMessage: (m: Record<string, unknown>) => outbox.push(m),
      close: () => {
        closed = true;
      },
    };
    // Evaluate the worker source against a fake worker global scope.
    const factory = new Function('self', SCRIPT_WORKER_SOURCE) as (scope: Record<string, unknown>) => void;
    factory(fakeSelf);
    const onmessage = fakeSelf.onmessage as (ev: { data: Record<string, unknown> }) => void;

    onmessage({
      data: {
        type: 'load',
        modId: 'community:worker-test',
        scripts: [
          {
            path: 'Scripts/behaviour.js',
            permissions: ['events', 'state.read'],
            code: `frontier.on('wave:start', async (payload, api) => { const snap = await api.state.snapshot(); frontier.log('wave', snap.wave, payload.wave); });`,
          },
        ],
      },
    });
    expect(outbox.some((m) => m.type === 'loaded')).toBe(true);

    onmessage({ data: { type: 'event', name: 'wave:start', payload: { wave: 4 } } });
    const rpc = outbox.find((m) => m.type === 'rpc')!;
    expect(rpc).toMatchObject({ type: 'rpc', modId: 'community:worker-test', method: 'state.read', args: [] });
    onmessage({ data: { type: 'rpc-result', rpcId: rpc.rpcId, ok: true, result: { wave: 4 } } });
    await tick();
    expect(outbox.some((m) => m.type === 'log' && Array.isArray(m.args) && (m.args as string[]).includes('wave'))).toBe(true);

    // Calling a privileged API without its permission fails inside the worker.
    onmessage({
      data: {
        type: 'load',
        modId: 'community:no-perm',
        scripts: [{ path: 'Scripts/bad.js', permissions: ['events'], code: `frontier.on('go', () => { frontier.resources.add(10); });` }],
      },
    });
    onmessage({ data: { type: 'event', name: 'go', payload: {} } });
    await tick();
    const error = outbox.find((m) => m.type === 'error' && m.modId === 'community:no-perm');
    expect(error).toBeDefined();
    expect(String(error?.message)).toContain('Permission "resources"');

    // Syntax errors are reported as load failures instead of crashing the worker.
    onmessage({ data: { type: 'load', modId: 'community:syntax', scripts: [{ path: 'Scripts/syntax.js', permissions: [], code: 'const = ;' }] } });
    expect(outbox.some((m) => m.type === 'error' && m.modId === 'community:syntax' && m.phase === 'load')).toBe(true);

    onmessage({ data: { type: 'dispose' } });
    expect(closed).toBe(true);
  });

  it('falls back to inline execution with a diagnostic when no worker can be created', () => {
    const { host } = makeHost();
    const diagnostics = new ContentDiagnostics();
    const runtime = new ScriptRuntime({ host, diagnostics, mode: 'auto', workerFactory: () => null });
    const loaded = runtime.loadMod('community:fallback', [{ path: 'Scripts/a.js', permissions: ['events'], code: `frontier.on('tick', () => {});` }]);
    expect(loaded.mode).toBe('inline');
    expect(diagnostics.warnings().some((d) => d.code === 'script_load' && d.message.includes('no isolation'))).toBe(true);
  });
});
