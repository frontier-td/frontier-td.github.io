// Source for the mod script Web Worker. It deliberately contains no engine
// access: scripts only see the `frontier` API object, whose privileged methods
// are asynchronous RPCs validated on the main thread by GameApi.
//
// SECURITY NOTE: Web Workers provide isolation from the DOM and help keep the
// rendering thread responsive, but they are NOT a complete security sandbox.
// A worker can still consume CPU and memory, and the browser shares the origin.
// Never install community scripts from untrusted sources.

export const SCRIPT_WORKER_SOURCE = String.raw`
'use strict';
var runtime = {
  mods: new Map(),
  handlers: new Map(),
  pending: new Map(),
  seq: 1
};

function post(message) {
  self.postMessage(message);
}

function errorInfo(err) {
  if (err && typeof err === 'object') {
    return { message: String(err.message || err), stack: err.stack ? String(err.stack).slice(0, 2000) : undefined };
  }
  return { message: String(err) };
}

function reportError(modId, scriptPath, err, phase) {
  var info = errorInfo(err);
  post({ type: 'error', modId: modId, scriptPath: scriptPath || null, phase: phase, message: info.message, stack: info.stack });
}

function makeApi(modId, scriptPath, permissions) {
  var perms = Array.isArray(permissions) ? permissions.slice() : [];
  function requirePermission(permission) {
    if (perms.indexOf(permission) < 0) {
      throw new Error('Permission "' + permission + '" is required for this API call');
    }
  }
  function call(method, args) {
    return new Promise(function (resolve, reject) {
      var rpcId = runtime.seq++;
      runtime.pending.set(rpcId, { resolve: resolve, reject: reject });
      post({ type: 'rpc', rpcId: rpcId, modId: modId, method: method, args: args || [] });
    });
  }
  var api = {
    apiVersion: 1,
    mod: Object.freeze({ id: modId }),
    on: function (eventName, handler) {
      requirePermission('events');
      if (typeof eventName !== 'string' || typeof handler !== 'function') {
        throw new Error('frontier.on(event, handler) requires an event name and a handler function');
      }
      var entry = {
        modId: modId,
        scriptPath: scriptPath,
        permissions: perms,
        fn: function (payload) {
          return handler(payload, api);
        }
      };
      var list = runtime.handlers.get(eventName);
      if (!list) {
        list = [];
        runtime.handlers.set(eventName, list);
      }
      list.push(entry);
      return function () {
        var current = runtime.handlers.get(eventName);
        if (!current) return;
        var index = current.indexOf(entry);
        if (index >= 0) current.splice(index, 1);
      };
    },
    state: {
      snapshot: function () {
        requirePermission('state.read');
        return call('state.read', []);
      }
    },
    combat: {
      damage: function (enemyId, amount, options) {
        requirePermission('combat');
        return call('combat.damage', [enemyId, amount, options || {}]);
      },
      effect: function (enemyId, effect, value, duration) {
        requirePermission('combat');
        return call('combat.effect', [enemyId, effect, value, duration]);
      }
    },
    enemies: {
      status: function (enemyId, effect, value, duration) {
        requirePermission('enemy-control');
        return call('enemy.status', [enemyId, effect, value, duration]);
      }
    },
    resources: {
      add: function (amount) {
        requirePermission('resources');
        return call('resources.add', [amount]);
      },
      spend: function (amount) {
        requirePermission('resources');
        return call('resources.spend', [amount]);
      }
    },
    research: {
      isUnlocked: function (techId) {
        requirePermission('state.read');
        return call('research.isUnlocked', [techId]);
      },
      unlock: function (techId) {
        requirePermission('research');
        return call('research.unlock', [techId]);
      }
    },
    player: {
      getInfo: function () {
        requirePermission('state.read');
        return call('player.info', []);
      }
    },
    spawn: {
      enemy: function (enemyId, options) {
        requirePermission('spawning');
        return call('spawn.enemy', [enemyId, options || {}]);
      }
    },
    log: function () {
      var args = [];
      for (var i = 0; i < arguments.length; i++) {
        var value = arguments[i];
        try {
          args.push(typeof value === 'string' ? value : JSON.stringify(value));
        } catch (e) {
          args.push(String(value));
        }
      }
      post({ type: 'log', modId: modId, scriptPath: scriptPath, args: args });
    }
  };
  return api;
}

self.onmessage = function (event) {
  var msg = event && event.data;
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'load') {
    var modId = String(msg.modId || '');
    var scripts = Array.isArray(msg.scripts) ? msg.scripts : [];
    for (var i = 0; i < scripts.length; i++) {
      var script = scripts[i];
      var permissions = Array.isArray(script.permissions) ? script.permissions : [];
      runtime.mods.set(modId, { scripts: scripts.length });
      try {
        var api = makeApi(modId, script.path, permissions);
        var source = '"use strict";\n' + String(script.code || '') + '\n//# sourceURL=' + String(script.path || 'mod-script.js');
        var fn = new Function('frontier', source);
        fn(api);
      } catch (err) {
        reportError(modId, script && script.path, err, 'load');
      }
    }
    post({ type: 'loaded', modId: modId });
    return;
  }
  if (msg.type === 'event') {
    var handlers = runtime.handlers.get(msg.name);
    if (!handlers) return;
    var snapshot = handlers.slice();
    for (let h = 0; h < snapshot.length; h++) {
      const entry = snapshot[h];
      if (entry.permissions.indexOf('events') < 0) continue;
      try {
        var result = entry.fn(msg.payload);
        if (result && typeof result.then === 'function') {
          result.then(undefined, function (err) {
            reportError(entry.modId, entry.scriptPath, err, 'event');
          });
        }
      } catch (err) {
        reportError(entry.modId, entry.scriptPath, err, 'event');
      }
    }
    return;
  }
  if (msg.type === 'rpc-result') {
    var pending = runtime.pending.get(msg.rpcId);
    if (!pending) return;
    runtime.pending.delete(msg.rpcId);
    if (msg.ok) {
      pending.resolve(msg.result);
    } else {
      var error = new Error(msg.error || 'Script API call failed');
      error.code = msg.code || 'host_error';
      pending.reject(error);
    }
    return;
  }
  if (msg.type === 'dispose') {
    runtime.pending.forEach(function (p) {
      p.reject(new Error('Script runtime disposed'));
    });
    runtime.pending.clear();
    runtime.handlers.clear();
    runtime.mods.clear();
    if (typeof self.close === 'function') self.close();
  }
};
`;
