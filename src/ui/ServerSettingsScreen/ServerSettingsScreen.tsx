import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  DEFAULT_PLAYER_PERMISSIONS,
  GAME_SPEEDS,
  PERMISSION_KEYS,
  PERMISSION_LABELS,
  PROTOCOL_VERSION,
  defaultServerUrl,
  normalizeServerUrl,
  parseServerMessage,
  type AdminPlayerInfo,
  type AdminRoomInfo,
  type GameSpeed,
  type PermissionKey,
  type PermissionMap,
  type ServerConfig,
  type ServerConfigInput,
} from '../../multiplayer/protocol';
import { formatNumber } from '../../engine/format';
import { IconCheck, IconGlobe, IconLock, IconWarning } from '../common/icons';

const SERVER_URL_STORAGE_KEY = 'frontier-mp-server-v1';
const SESSION_KEY = 'frontier-server-admin-url-v1';

function loadServerUrl(): string {
  try {
    return localStorage.getItem(SESSION_KEY) || localStorage.getItem(SERVER_URL_STORAGE_KEY) || defaultServerUrl();
  } catch {
    return defaultServerUrl();
  }
}

interface ConfigDraft {
  name: string;
  motd: string;
  defaultSpeed: GameSpeed;
  defaultPermissions: PermissionMap;
}

function draftFromConfig(config: ServerConfig): ConfigDraft {
  return {
    name: config.name,
    motd: config.motd,
    defaultSpeed: config.defaultSpeed,
    defaultPermissions: { ...DEFAULT_PLAYER_PERMISSIONS, ...config.defaultPermissions },
  };
}

function inputFromDraft(draft: ConfigDraft): ServerConfigInput {
  return {
    name: draft.name,
    motd: draft.motd,
    defaultSpeed: draft.defaultSpeed,
    defaultPermissions: { ...draft.defaultPermissions },
  };
}

interface AdminState {
  config: ServerConfig;
  rooms: AdminRoomInfo[];
}

/** Server settings admin page: password login, server defaults, per-player permissions. */
export function ServerSettingsScreen() {
  const [address, setAddress] = useState(loadServerUrl);
  const [password, setPassword] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [connected, setConnected] = useState(false);
  const [serverUrl, setServerUrl] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [state, setState] = useState<AdminState | null>(null);
  const [draft, setDraft] = useState<ConfigDraft>(() => draftFromConfig({ name: 'FRONTIER Community Server', motd: '', defaultSpeed: 1, defaultPermissions: { ...DEFAULT_PLAYER_PERMISSIONS }, userPermissions: {} }));
  const [dirty, setDirty] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const manualClose = useRef(false);

  useEffect(() => {
    if (state && !dirty) setDraft(draftFromConfig(state.config));
  }, [state, dirty]);

  useEffect(() => {
    return () => {
      manualClose.current = true;
      try {
        wsRef.current?.close();
      } catch {
        // ignore
      }
    };
  }, []);

  const closeSocket = () => {
    manualClose.current = true;
    try {
      wsRef.current?.close();
    } catch {
      // ignore
    }
    wsRef.current = null;
  };

  const login = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    const url = normalizeServerUrl(address);
    if (!url) {
      setError('Enter the server IP:port or URL (for example 192.168.1.20:8787 or wss://your-tunnel.trycloudflare.com).');
      return;
    }
    if (typeof WebSocket === 'undefined') {
      setError('WebSocket is not available in this browser.');
      return;
    }
    closeSocket();
    manualClose.current = false;
    setConnecting(true);
    setServerUrl(url);
    try {
      localStorage.setItem(SESSION_KEY, address.trim());
      localStorage.setItem(SERVER_URL_STORAGE_KEY, url);
    } catch {
      // storage unavailable
    }
    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch (err) {
      setConnecting(false);
      setError(`Could not open a connection: ${err instanceof Error ? err.message : 'unknown error'}`);
      return;
    }
    wsRef.current = ws;
    let gotAdminState = false;
    ws.onopen = () => {
      try {
        ws.send(JSON.stringify({ type: 'adminLogin', password }));
      } catch {
        setError('Could not send the admin login.');
      }
    };
    ws.onmessage = (ev) => {
      if (typeof ev.data !== 'string') return;
      let raw: unknown;
      try {
        raw = JSON.parse(ev.data);
      } catch {
        return;
      }
      const message = parseServerMessage(raw);
      if (!message) return;
      if (message.type === 'adminState') {
        gotAdminState = true;
        setState({ config: message.config, rooms: message.rooms });
        setConnected(true);
        setConnecting(false);
        setError(null);
      } else if (message.type === 'error') {
        setError(message.message);
        if (!gotAdminState) {
          setConnecting(false);
          // Wrong password / not admin: close the attempt cleanly.
          manualClose.current = true;
          try {
            ws.close();
          } catch {
            // ignore
          }
        }
      }
    };
    ws.onerror = () => {
      if (!gotAdminState) {
        setError((prev) => prev ?? 'Could not reach that server. Check the address and that the server is running.');
        setConnecting(false);
      }
    };
    ws.onclose = () => {
      setConnecting(false);
      wsRef.current = null;
      if (!manualClose.current && gotAdminState) {
        setConnected(false);
        setError('Disconnected from the server. Log in again to continue.');
      }
      manualClose.current = false;
    };
  };

  const logout = () => {
    try {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) wsRef.current.send(JSON.stringify({ type: 'adminLogout' }));
    } catch {
      // ignore
    }
    closeSocket();
    setConnected(false);
    setState(null);
    setPassword('');
    setDirty(false);
    setError(null);
    setNotice(null);
  };

  const send = (message: unknown): boolean => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      setError('Not connected to the server.');
      return false;
    }
    try {
      ws.send(JSON.stringify(message));
      return true;
    } catch {
      setError('Could not send that change to the server.');
      return false;
    }
  };

  const saveDefaults = () => {
    setError(null);
    if (send({ type: 'adminUpdateConfig', config: inputFromDraft(draft) })) {
      setDirty(false);
      setNotice('Server defaults saved. They apply to connected rooms immediately.');
    }
  };

  const updateDraft = (patch: Partial<ConfigDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setDirty(true);
    setNotice(null);
  };

  const toggleDefaultPermission = (key: PermissionKey) => {
    updateDraft({ defaultPermissions: { ...draft.defaultPermissions, [key]: !draft.defaultPermissions[key] } });
  };

  const togglePlayerPermission = (player: AdminPlayerInfo, key: PermissionKey) => {
    if (player.host) return;
    setError(null);
    const next: PermissionMap = { ...player.permissions, [key]: !player.permissions[key] };
    if (send({ type: 'adminSetUserPermissions', username: player.name, permissions: next })) {
      setNotice(`Updated permissions for ${player.name}.`);
    }
  };

  const resetPlayerPermissions = (player: AdminPlayerInfo) => {
    setError(null);
    if (send({ type: 'adminSetUserPermissions', username: player.name, permissions: null })) {
      setNotice(`Reset ${player.name} to server defaults.`);
    }
  };

  const totalPlayers = state ? state.rooms.reduce((n, room) => n + room.players.length, 0) : 0;

  return (
    <section className="srv-screen" aria-label="Server settings">
      <div className="srv-shell">
        <header className="srv-head panel-frame">
          <div>
            <p className="overline">FRONTIER · Community server</p>
            <h1>Server settings</h1>
            <p className="srv-sub">
              Log in with the server admin password to edit server defaults, shared game speed and per-player permissions. Changes apply immediately and are saved to the server config file.
            </p>
          </div>
          <span className={`srv-status ${connected ? 'ok' : connecting ? 'busy' : ''}`}>
            <i aria-hidden="true" /> {connected ? 'ADMIN CONNECTED' : connecting ? 'CONNECTING…' : 'NOT CONNECTED'}
          </span>
        </header>

        {error && (
          <div className="srv-banner error" role="alert">
            <IconWarning size={16} aria-hidden="true" /> {error}
          </div>
        )}
        {notice && !error && (
          <div className="srv-banner ok" role="status">
            <IconCheck size={16} aria-hidden="true" /> {notice}
          </div>
        )}

        {!connected && (
          <form className="srv-login panel-frame" onSubmit={login}>
            <div className="srv-card-head">
              <h2><IconLock size={17} aria-hidden="true" /> Admin login</h2>
              <span className="srv-hint">The password is printed by <code>npm run server</code> (or set with <code>ADMIN_PASSWORD</code>).</span>
            </div>
            <div className="srv-form-grid">
              <label className="srv-field">
                <span>Server address</span>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="192.168.1.20:8787 or wss://your-tunnel.trycloudflare.com"
                  spellCheck={false}
                  autoComplete="off"
                />
              </label>
              <label className="srv-field">
                <span>Admin password</span>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Admin password"
                  autoComplete="current-password"
                />
              </label>
            </div>
            <div className="srv-login-foot">
              <p className="srv-hint">
                <IconGlobe size={13} aria-hidden="true" /> This page is served over the web app, so HTTPS pages need a <code>wss://</code> server address (use <code>npm run server</code> which opens a Quick Tunnel, or direct TLS).
              </p>
              <button type="submit" className="srv-btn primary" disabled={connecting || !password.trim()}>
                {connecting ? 'Logging in…' : 'Log in as admin'}
              </button>
            </div>
          </form>
        )}

        {connected && state && (
          <>
            <div className="srv-connbar panel-frame">
              <span className="srv-conn-url"><IconGlobe size={14} aria-hidden="true" /> <code>{serverUrl}</code></span>
              <span className="srv-conn-meta">Protocol v{PROTOCOL_VERSION} · {state.rooms.length} active room{state.rooms.length === 1 ? '' : 's'} · {formatNumber(totalPlayers)} connected player{totalPlayers === 1 ? '' : 's'}</span>
              <button type="button" className="srv-btn ghost" onClick={logout}>Log out</button>
            </div>

            <div className="srv-grid">
              <section className="srv-card panel-frame" aria-labelledby="srv-defaults-title">
                <header className="srv-card-head">
                  <h2 id="srv-defaults-title">Server defaults</h2>
                  {dirty && <span className="srv-dirty">Unsaved changes</span>}
                </header>
                <div className="srv-form-grid">
                  <label className="srv-field">
                    <span>Server name</span>
                    <input type="text" maxLength={48} value={draft.name} onChange={(e) => updateDraft({ name: e.target.value })} />
                  </label>
                  <label className="srv-field">
                    <span>Message of the day</span>
                    <input type="text" maxLength={200} value={draft.motd} onChange={(e) => updateDraft({ motd: e.target.value })} placeholder="Shown to admins / future lobby welcome (optional)" />
                  </label>
                </div>

                <div className="srv-block">
                  <h3>Default shared game speed</h3>
                  <div className="srv-speed-row" role="group" aria-label="Default shared game speed">
                    {GAME_SPEEDS.map((n) => (
                      <button
                        key={n}
                        type="button"
                        className={`srv-speed-btn ${draft.defaultSpeed === n ? 'selected' : ''}`}
                        onClick={() => updateDraft({ defaultSpeed: n })}
                        aria-pressed={draft.defaultSpeed === n}
                      >
                        {n}×
                      </button>
                    ))}
                  </div>
                  <p className="srv-hint">New lobbies start at this shared simulation speed. Hosts can change a room's speed in Match settings, and anyone with the “Change game speed” permission can change it from the in-game speed controls.</p>
                </div>

                <div className="srv-block">
                  <h3>Default permissions for players</h3>
                  <p className="srv-hint">Applies to every non-host player in every room unless they have a personal override below. Hosts always have all permissions.</p>
                  <div className="srv-perm-grid">
                    {PERMISSION_KEYS.map((key) => (
                      <label key={key} className="srv-perm-toggle">
                        <input type="checkbox" checked={draft.defaultPermissions[key]} onChange={() => toggleDefaultPermission(key)} />
                        <span>{PERMISSION_LABELS[key]}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <div className="srv-card-foot">
                  <button type="button" className="srv-btn primary" disabled={!dirty} onClick={saveDefaults}>
                    <IconCheck size={15} aria-hidden="true" /> Save server defaults
                  </button>
                </div>
              </section>

              <section className="srv-card panel-frame" aria-labelledby="srv-players-title">
                <header className="srv-card-head">
                  <h2 id="srv-players-title">Players &amp; permissions</h2>
                  <span className="srv-hint">Checkboxes apply to the player's username across rooms; host permissions cannot be reduced.</span>
                </header>

                {state.rooms.length === 0 && (
                  <p className="srv-empty">No rooms are open on this server right now. Default permissions above will apply when players join a new room.</p>
                )}
                {state.rooms.map((room) => (
                  <div className="srv-room" key={room.id}>
                    <div className="srv-room-head">
                      <div>
                        <b>{room.name}</b>
                        <span className="srv-room-code">ROOM {room.id}</span>
                      </div>
                      <span className={`srv-room-chip phase-${room.phase}`}>{room.phase === 'lobby' ? 'In lobby' : 'Playing'}</span>
                      <span className="srv-room-chip">{room.speed}× speed</span>
                    </div>
                    {room.players.length === 0 && <p className="srv-empty">No players connected.</p>}
                    <div className="srv-player-list">
                      {room.players.map((player) => (
                        <article className={`srv-player ${player.host ? 'is-host' : ''}`} key={player.id}>
                          <div className="srv-player-top">
                            <b>{player.name}</b>
                            {player.host && <span className="srv-tag host">HOST</span>}
                            <span className="srv-tag">LV {player.level}</span>
                            {player.overridden && !player.host && <span className="srv-tag override">CUSTOM PERMISSIONS</span>}
                            {!player.host && player.overridden && (
                              <button type="button" className="srv-link" onClick={() => resetPlayerPermissions(player)}>
                                Reset to defaults
                              </button>
                            )}
                          </div>
                          <div className="srv-perm-row" role="group" aria-label={`${player.name} permissions`}>
                            {PERMISSION_KEYS.map((key) => (
                              <label
                                key={key}
                                className={`srv-perm-check ${player.host ? 'locked' : ''}`}
                                title={player.host ? 'Hosts always have every permission' : `${player.permissions[key] ? 'Revoke' : 'Grant'} ${PERMISSION_LABELS[key]} for ${player.name}`}
                              >
                                <input
                                  type="checkbox"
                                  checked={player.permissions[key]}
                                  disabled={player.host}
                                  onChange={() => togglePlayerPermission(player, key)}
                                />
                                <span>{PERMISSION_LABELS[key]}</span>
                              </label>
                            ))}
                          </div>
                        </article>
                      ))}
                    </div>
                  </div>
                ))}
                <p className="srv-hint">
                  <IconWarning size={12} aria-hidden="true" /> Permission overrides are keyed by username. If a player changes their username later they fall back to the server defaults until adjusted here.
                </p>
              </section>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
