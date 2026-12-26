// Runs the standalone FRONTIER multiplayer server and, by default, opens a temporary
// Cloudflare Quick Tunnel so browsers on the HTTPS web app (https://frontier-td.github.io/)
// can connect with a wss:// address. Quick Tunnels need no account.
//
// Usage:
//   node scripts/run-server.mjs              # server + Quick Tunnel (unless TLS_CERT/TLS_KEY set)
//   node scripts/run-server.mjs --no-tunnel  # server only (ws://localhost:8787/ws)
//   node scripts/run-server.mjs --tunnel     # force tunnel even if TUNNEL=0
// Environment:
//   PORT=8787, HOST=0.0.0.0, TLS_CERT, TLS_KEY
//   TUNNEL=0 / NO_TUNNEL=1 disables the tunnel; TUNNEL=1 forces it.

import { spawn, spawnSync } from 'node:child_process';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const serverEntry = path.join(root, 'server', 'dist', 'server.mjs');
const port = Number(process.env.PORT || 8787);
const targetUrl = `http://127.0.0.1:${port}`;
const args = new Set(process.argv.slice(2));
const hasTls = Boolean(process.env.TLS_CERT?.trim() && process.env.TLS_KEY?.trim());
const env = process.env;
const tunnelEnvOff = env.TUNNEL === '0' || /^(0|false|off|no)$/i.test(env.TUNNEL ?? '') || /^(1|true|yes)$/i.test(env.NO_TUNNEL ?? '');
const tunnelEnvOn = env.TUNNEL === '1' || /^(1|true|yes)$/i.test(env.TUNNEL ?? '');
const wantTunnel = args.has('--no-tunnel')
  ? false
  : hasTls
    ? !tunnelEnvOff
    : args.has('--tunnel')
      ? true
      : tunnelEnvOff
        ? false
        : tunnelEnvOn
          ? true
          : true;

let serverChild = null;
let tunnelChild = null;
let shuttingDown = false;

function log(...parts) {
  console.log(...parts);
}

function bannerTunnel(url) {
  const line = '='.repeat(72);
  log(`\n${line}`);
  log('  CLOUDFLARE QUICK TUNNEL READY — no account needed');
  log('  Enter this server address in the web app:');
  log(`\n      ${url}\n`);
  log('  Web app: https://frontier-td.github.io/  →  Multiplayer → Community');
  log('  The address is temporary and changes every time you restart the server.');
  log(`${line}\n`);
}

function bannerNoTunnel() {
  log('\n  Running local-only (no tunnel). WebSocket endpoint: ws://localhost:' + port + '/ws');
  log('  For the HTTPS web app, use `npm run server` (Quick Tunnel) or direct TLS (TLS_CERT/TLS_KEY).\n');
}

function bannerTls() {
  log('\n  Direct TLS is enabled. Use the wss:// LAN/local endpoint printed by the server above.');
  log('  (Cloudflare Quick Tunnel is skipped while TLS_CERT/TLS_KEY are set.)\n');
}

function findCloudflared() {
  // 1) system-installed binary
  try {
    const probe = spawnSync('cloudflared', ['--version'], { stdio: 'ignore' });
    if (!probe.error && probe.status === 0) return { command: 'cloudflared', args: [] };
  } catch {
    // not installed
  }
  // 2) npx package fallback (downloads on first use; no global install required)
  try {
    const probe = spawnSync('npx', ['--version'], { stdio: 'ignore' });
    if (!probe.error && probe.status === 0) return { command: 'npx', args: ['--yes', 'cloudflared'] };
  } catch {
    // npx unavailable
  }
  return null;
}

function waitForServer(timeoutMs = 8000) {
  return new Promise((resolve) => {
    const started = Date.now();
    const attempt = () => {
      if (shuttingDown) return resolve(false);
      if (!serverChild || serverChild.exitCode !== null) return resolve(false);
      const client = hasTls ? https : http;
      const req = client.get({ host: '127.0.0.1', port, path: '/health', timeout: 600, ...(hasTls ? { rejectUnauthorized: false } : {}) }, (res) => {
        res.resume();
        if (res.statusCode === 200) resolve(true);
        else retry();
      });
      req.on('error', retry);
      req.on('timeout', () => {
        req.destroy();
        retry();
      });
      function retry() {
        if (Date.now() - started >= timeoutMs) resolve(false);
        else setTimeout(attempt, 160);
      }
    };
    attempt();
  });
}

function startTunnel() {
  const cf = findCloudflared();
  if (!cf) {
    console.warn('\n[tunnel] cloudflared is not installed and npx is unavailable.');
    console.warn('[tunnel] Install cloudflared (https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/) or ensure npx is available, then rerun.');
    console.warn('[tunnel] Continuing local-only: ws://localhost:' + port + '/ws\n');
    return;
  }
  const cfArgs = [...cf.args, 'tunnel', '--url', targetUrl];
  log(`[tunnel] Starting Cloudflare Quick Tunnel (${cf.command} ${cf.args.join(' ')} tunnel --url ${targetUrl})…`);
  log('[tunnel] First run may download cloudflared if it is not installed yet. No account is required.');
  let found = false;
  let buffered = '';
  const timeout = setTimeout(() => {
    if (found || shuttingDown) return;
    console.warn('\n[tunnel] Timed out waiting for a tunnel URL. The local server is still running on ws://localhost:' + port + '/ws');
    if (buffered.trim()) console.warn('[tunnel] Last output:\n' + buffered.trim().split('\n').slice(-6).join('\n'));
    console.warn('[tunnel] Check your network connection / cloudflared installation and restart.\n');
  }, 60000);
  timeout.unref?.();

  let child;
  try {
    child = spawn(cf.command, cfArgs, { stdio: ['ignore', 'pipe', 'pipe'], env: process.env });
  } catch (error) {
    console.warn(`[tunnel] Could not start cloudflared: ${error instanceof Error ? error.message : String(error)}`);
    return;
  }
  tunnelChild = child;
  const onOutput = (chunk) => {
    const text = chunk.toString();
    buffered += text;
    if (buffered.length > 6000) buffered = buffered.slice(-6000);
    if (!found) {
      // Match against the tail buffer so a URL split across chunks is still detected.
      const match = buffered.match(/https:\/\/[a-z0-9][a-z0-9.-]*\.trycloudflare\.com/i);
      if (match) {
        found = true;
        clearTimeout(timeout);
        const wssUrl = match[0].replace(/^https:/i, 'wss:');
        bannerTunnel(wssUrl);
      }
    }
  };
  child.stdout?.on('data', onOutput);
  child.stderr?.on('data', onOutput);
  child.on('error', (error) => {
    if (found || shuttingDown) return;
    console.warn(`[tunnel] cloudflared error: ${error.message}`);
  });
  child.on('exit', (code) => {
    clearTimeout(timeout);
    if (tunnelChild === child) tunnelChild = null;
    if (shuttingDown) return;
    if (!found) {
      console.warn(`\n[tunnel] cloudflared exited (code ${code ?? 'unknown'}) before a tunnel URL was ready.`);
      if (buffered.trim()) console.warn(buffered.trim().split('\n').slice(-8).join('\n'));
      console.warn('[tunnel] The local server is still running on ws://localhost:' + port + '/ws.\n');
    } else {
      console.warn('\n[tunnel] Quick Tunnel stopped. The local server is still running on ws://localhost:' + port + '/ws.');
      console.warn('[tunnel] Restart `npm run server` to get a new wss:// address.\n');
    }
  });
}

function cleanup(exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  try {
    tunnelChild?.kill('SIGTERM');
  } catch {
    // ignore
  }
  try {
    serverChild?.kill('SIGTERM');
  } catch {
    // ignore
  }
  setTimeout(() => {
    try {
      tunnelChild?.kill('SIGKILL');
    } catch {
      // ignore
    }
    try {
      serverChild?.kill('SIGKILL');
    } catch {
      // ignore
    }
    process.exit(exitCode);
  }, 600).unref?.();
}

process.on('SIGINT', () => cleanup(0));
process.on('SIGTERM', () => cleanup(0));
process.on('exit', () => {
  try {
    tunnelChild?.kill('SIGTERM');
  } catch {
    // ignore
  }
  try {
    serverChild?.kill('SIGTERM');
  } catch {
    // ignore
  }
});

// Start the authoritative server child and wait until it answers /health.
serverChild = spawn(process.execPath, [serverEntry], { stdio: 'inherit', env: process.env });
serverChild.on('error', (error) => {
  console.error(`[server] Failed to start: ${error.message}`);
  cleanup(1);
});
serverChild.on('exit', (code) => {
  if (shuttingDown) return;
  cleanup(code ?? 0);
});

const ready = await waitForServer();
if (!ready) {
  if (!shuttingDown) console.error('[server] Server did not become ready. Check the output above (for example PORT in use or invalid TLS_CERT/TLS_KEY).');
  cleanup(1);
}

if (!ready) {
  // cleanup() already scheduled above; do not start a tunnel for a server that failed to boot.
} else if (wantTunnel) {
  if (hasTls) {
    bannerTls();
  } else {
    startTunnel();
  }
} else {
  bannerNoTunnel();
}
