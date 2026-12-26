# FRONTIER Multiplayer

FRONTIER multiplayer uses two independently deployed pieces:

1. **The web app** — always played from the static site (**https://frontier-td.github.io/** in production, or the local Vite dev server during development).
2. **The game server** — a standalone authoritative WebSocket server that you run on its own (`npm run server`). It does not host the web app; it only runs rooms, the shared simulation, `/health` and `/rooms`.

The server has **zero npm dependencies** (Node built-ins only). It opens a pre-game **lobby** where players join with a **player card** (username, avatar/image, accent, tagline and stats), chat with text or preset messages, and the host configures **rules, world generation seed, enabled mods, level gating and player capacity** before starting the shared match (solo or with everyone in the lobby).

---

## 1. Run the game server

Requirements: Node.js 22+ on the host machine.

```bash
npm install                 # first time only
npm run server              # bundle the server, start it on :8787, and open a no-account Cloudflare Quick Tunnel
```

`npm run server` is the all-in-one command for playing from the HTTPS web app:

1. Bundles `server/dist/server.mjs`.
2. Starts the authoritative server on `:8787`.
3. Launches a **Cloudflare Quick Tunnel** (no account or login required) and prints a banner such as:

```text
========================================================================
  CLOUDFLARE QUICK TUNNEL READY — no account needed
  Enter this server address in the web app:

      wss://random-words-1234.trycloudflare.com

  Web app: https://frontier-td.github.io/  →  Play → Online → Direct Connection
  The address is temporary and changes every time you restart the server.
========================================================================
```

Copy that `wss://…trycloudflare.com` address into the web app's server field. If `cloudflared` is not installed, the runner falls back to `npx --yes cloudflared` (first run downloads it; requires `npx` and network access). If neither is available it prints install guidance and keeps the local server running.

Other server commands:

```bash
npm run server:local        # build + start the server only (ws://localhost:8787/ws), no tunnel
npm run server:tunnel       # explicitly request the Quick Tunnel
npm run server:build        # rebuild server/dist/server.mjs only
npm run server:start        # start the already-built server bundle locally (no tunnel)
PORT=9000 npm run server    # custom port (tunnel forwards to that port)
TUNNEL=0 npm run server     # disable the Quick Tunnel for this run
TLS_CERT=... TLS_KEY=... npm run server   # direct wss:// (skips the Quick Tunnel)
```

The server prints its endpoints on startup:

```text
FRONTIER multiplayer server listening on 0.0.0.0:8787 (ws)
  WebSocket endpoint:  ws://localhost:8787/ws
  LAN endpoint:        ws://192.168.1.20:8787/ws   (address to enter: 192.168.1.20:8787 or ws://192.168.1.20:8787/ws)
  Health / open rooms: http://localhost:8787/health  ·  http://localhost:8787/rooms
  Web app:             https://frontier-td.github.io/  (Play -> Online -> Direct Connection)
  Server settings:     open the web app -> Server -> log in with the admin password
  Admin password:      3F9A2C  (temporary — set ADMIN_PASSWORD to keep it stable)
  Server config file:  .frontier-server-config.json
```

Environment variables:

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `8787` | Listening port for HTTP + WebSocket |
| `HOST` | `0.0.0.0` | Bind address |
| `TLS_CERT` | unset | Path to a PEM certificate; when set with `TLS_KEY`, serves `https://` + `wss://` directly |
| `TLS_KEY` | unset | Path to the matching PEM private key |
| `ADMIN_PASSWORD` | random 6-character code printed on startup | Password for the **Server** settings admin page |
| `FRONTIER_SERVER_CONFIG` | `<cwd>/.frontier-server-config.json` | JSON file where server defaults, permissions and per-user overrides are saved |

### HTTPS web app + `wss://` (important)

The production web app is served over **HTTPS**. Browsers block an HTTPS page from opening a plain `ws://` connection (**mixed content**). Therefore a server address entered in **https://frontier-td.github.io/** must be **`wss://`**.

Choose one of these options to get a `wss://` endpoint:

#### Option A — automatic Quick Tunnel (default `npm run server`)

`npm run server` already starts a Cloudflare Quick Tunnel and prints the `wss://…trycloudflare.com` server address. No Cloudflare account, login or certificate is needed.

- Keep the command running while playing; the address is valid only while the tunnel process is alive.
- The random address changes each time you restart `npm run server` — paste the new one into the web app.
- Anyone who knows the address can reach the server while the tunnel is open; stop the command when finished.
- Under the hood the runner invokes `cloudflared tunnel --url http://127.0.0.1:<port>`, preferring a system-installed `cloudflared` and falling back to `npx --yes cloudflared`.
- You can also run your own tunnel manually in another terminal instead:
  ```bash
  cloudflared tunnel --url http://localhost:8787
  ```

#### Option B — Direct TLS on the server

Provide a certificate that client browsers trust (a public-CA certificate for a domain, or a certificate whose issuing CA is installed as trusted on every client device):

```bash
TLS_CERT=/path/to/fullchain.pem TLS_KEY=/path/to/privkey.pem npm run server
```

The server then listens with `https://` + `wss://` on the same port and the Quick Tunnel step is skipped. Enter `wss://<host-or-ip>:<port>/ws` in the web app. Self-signed certificates that clients have not trusted will be rejected by the browser.

#### Option C — your own reverse proxy / tunnel

Any TLS-terminating tunnel or reverse proxy that forwards WebSocket upgrades to `127.0.0.1:8787` works. Start the server with `npm run server:local` (or `TUNNEL=0 npm run server`) and enter your `wss://` endpoint in the web app.

#### Local development without TLS

For local development only, the Vite dev page runs on `http://localhost:5173` (or `--port 5199`), so plain `ws://localhost:8787` is allowed there. Production play from `https://frontier-td.github.io/` always needs `wss://`.

---

## 2. Host a lobby from the web app

1. Open **https://frontier-td.github.io/** (or the local dev page).
2. Open the **Online** tab, then choose **Direct Connection**. (**Official Servers** is disabled until managed matchmaking exists; the grey **Play mode** button can also cycle between **Offline**, **Multiplayer: Direct Connect** and **Multiplayer: Official Servers**.)
3. Press **Connect**, paste the **Server address**, and press **Scan rooms**:
   - Hosting on the same computer as the browser: use `ws://localhost:8787` (or `localhost:8787`) and run `npm run server`.
   - Hosting on another computer or playing from the HTTPS site: use your **`wss://` address** (TLS tunnel or direct TLS, see above).
4. In the scanned room list, press **Join** beside the lobby you want. Below the list, press **Start new lobby** to open a **Pre-game lobby** as host; new lobbies use the playable shared-base co-op rules (**Team Survival**). Open **Game modes** in the Play footer (or **All game modes** under Start new lobby) for a plain-language, explicit field manual covering every mode: Local Play (solo), Team Survival (co-op shared base), PvE / Co-op (same rules as Team Survival for now), and PvP / Team vs Team (planned versus modes, not available yet).
5. Share the **room code** shown in the header (copy button) — or, when only one live lobby is open, players can join with just the server address.
6. Use the three menu buttons at the bottom to open focused sheets:
   - **Lobby chat** — text chat, preset messages.
   - **Your card** — username, avatar preset or uploaded image, accent color, tagline, stats refresh.
   - **Match settings** — host controls (rules, world generation seed, enabled mods, join rules); non-hosts see this sheet read-only.
7. Press **Start game**. It works solo: with one player in the lobby the button says “Solo — start now”. With other players, non-host players press **Ready up** and the host's Start button unlocks once every online non-host player is ready. Returning to the lobby resets readiness for the next match.

   When the match starts, every player sees a short **Mission briefing** loading screen before deployment: it explains the current mode (Local Play solo defence, or shared-base co-op for the selected multiplayer mode), the squad/objective/economy rules, match conditions and win/lose outcome. It auto-continues after about five seconds, or stays open while you hover/press a key and wait for **Continue to deployment**.

---

## 3. Join from another device / browser

1. Open **https://frontier-td.github.io/** on the second device (the web app always runs there; nothing needs to be installed or loaded from the game server).
2. In the Play panel, open the **Online** tab (or cycle the grey **Play mode** button to **Multiplayer: Direct Connection**) and choose **Direct Connection**.
3. Press **Connect** and paste the server address, then press **Scan rooms**:
   - `wss://<your-tunnel-or-domain>` for an HTTPS page (recommended/production), or
   - `<host-ip>:<port>` / `ws://<host-ip>:8787` only when the page itself is HTTP (local dev). Browsers block `ws://` from the HTTPS site.
   - Accepted forms: `wss://host/ws`, `wss://host`, `https://host`, `ws://host:8787`, `host:8787` (converted to `ws://host:8787`).
4. The game requests `GET /rooms` from that server and lists every open lobby with its room code, host, player count, level gate and shared speed:
   - Press **Join** beside a lobby your card meets the level requirement for.
   - Lobbies that are full or above your level are shown disabled with the reason.
   - If no lobby is open, press **Start new lobby** to host a shared-base co-op room instead.
5. You enter the same pre-game lobby:
   - **Lobby chat** sheet: text chat + one-tap preset messages.
   - **Your card** sheet: set username, choose a preset avatar or upload an image (cropped to a 96×96 JPEG thumbnail), pick an accent color, add a tagline, and press **Save & send card**. **Refresh stats** re-sends your latest local stats.
   - Wait for the host to press **Start game** (the host waits until every online non-host player has pressed **Ready up**). Everyone sees the Mission briefing loading screen, then transitions to the shared deployment screen and commands the same base, credits, defences and waves.

The last server address is remembered in `localStorage` (`frontier-mp-server-v1`). Edit the field to change it.

### Joining is pre-game only

Rooms open in the `lobby` phase. Once the host starts the match, new joins are refused with “This match is already in progress — wait for the host to open a new lobby”. If a member leaves the lobby, host ownership passes to the next player, who then controls settings and can start. If the host leaves during a match, the next connected player becomes host.

---

## 4. Pre-game lobby details

### Match settings (host controls)

The host edits a draft in the **Match settings** sheet and presses **Apply settings** / **Apply & close**; the server clamps and broadcasts the settings to every player. Pressing **Start game** with unsaved settings applies the draft automatically before starting.

- **Rules preset** — Recruit, Commander, Veteran or Sky Marshal.
- **Starting credits** (200–5000), **base health** (500–10000), **total waves** (1–50, or **0 = endless**), **enemy scaling** (0.7–1.5).
- **Aircraft operations** — opt-in Airbase/interceptors/enemy bombers; Runways/jets are always available regardless.
- **World generation** — numeric **generation seed** (0–4294967295) with a **Randomize** button. The seed drives terrain, biomes, formations, deposits and route preferences; all players receive the same world.
- **Enabled mods** — lists mods installed in the host's browser and stores selected mod ids in the lobby and final `GameRules.enabledMods`.
  - **Limitation:** the standalone server bundles FRONTIER's core content. The enabled-mods list is advertised and carried into the rules, but automatic mod-package upload/sync from a browser to the server is not implemented yet; keep the same mods installed on every client and in the server bundle for modded content to be playable. Core play works out of the box.
- **Minimum player level** — level gating (0–999). Players whose card level is below this value are refused when joining with a clear `Level gate: this server requires level N+` message. `0` disables gating. Existing members are not removed if the gate is raised later.
- **Max players** — 1–8. Extra joins receive “Room is full”.
- **Solo start** — the host can start immediately with no other players connected.

### Room chat and preset messages (lobby + in-match)

- Free text up to 240 characters; the room keeps the last 100 messages and new players receive the history. Enter or **Send** submits.
- Preset message chips: `Ready!`, `Start when you are ready`, `Give me a moment`, `I will build the defences`, `Please cover the left flank`, `Good luck!`, `GG`. They are stored with `kind: 'preset'` and styled as chips in the chat log.
- System notices (joined/left, username changed, host changed, settings updated, match started/rematch/lobby return) appear inline.
- Pre-game chat lives in the **Lobby chat** sheet.
- **In-match chat**: while a multiplayer match is running (and in the post-game summary), use the **chat button** (speech-bubble icon) in the top HUD controls. It opens a room-chat drawer (right-side panel on wide screens, bottom sheet on narrow screens / touch layouts) with the same message history, preset chips and text input. Unread messages show a numeric badge on the chat button while the drawer is closed; Esc or tapping outside closes it. Chat requires the **Lobby chat** permission (default allowed for everyone).

### Player cards

Each roster entry shows the player's card; stats are also carried on the wire:

- **Username** (1–24 characters) — also the in-room player name.
- **Avatar** — 8 built-in presets (Recruit, Pilot, Vanguard, Ranger, Sentinel, Medic, Technician, Raider) or an uploaded image compressed locally to a 96×96 JPEG data URL (max 60,000 characters). The server accepts only presets or bounded `data:image/(png|jpeg|webp);base64,…` thumbnails and falls back to `default` otherwise.
- **Accent color** — `#rrggbb`, used on the roster and chat name.
- **Tagline** — up to 60 characters.
- **Stats** — level, XP progress, total XP earned, research points, waves cleared, highest wave, total kills, boss kills, victories, defeats, play time and achievements unlocked, collected from the local progression profile and lifelong service record when joining, saving the card, or pressing **Refresh stats**.

Cards and stats are **self-reported by each browser** (no accounts/authentication/verification). Level gating and displayed stats therefore rely on honest clients; use this for community/friend play rather than ranked competition.

### Finishing a match: rematch, return to lobby and staying in sync

When a multiplayer match ends (victory or defeat) every player sees the same post-game summary, and the room stays connected:

- **Host / `startGame` permission**: **Rematch · rule set** starts a fresh authoritative match for everyone with the same rules and seed — all clients reset their summary and follow the new deployment phase together. A **Return to lobby** button sends the whole room back to the pre-game lobby with the same players so the host can change rules, speed or settings before starting again.
- **Other players**: see the summary and a “Waiting for the host…” note. If the host rematches, returns to the lobby or restarts, every client follows automatically (summary clears, lobby or new deployment state appears). Players can leave from the summary at any time.
- The server keeps broadcasting authoritative state after game over so no client drifts; if the host leaves after the match, host ownership migrates to the next player, who then gains rematch/return controls.
- New players cannot join a room while a match is in progress or during the summary (`in_progress`); the host returns the room to the lobby first.

### Shared game speed (multiplayer)

Game speed is a **shared room property**, not a per-client setting:

- The host sets the starting speed in **Match settings → Shared game speed** (1× / 2× / 3×); it is saved in the lobby settings and used by the authoritative server tick.
- During a non-versus match, the in-game **1× / 2× / 3× speed controls** change the room's shared simulation speed for **everyone**. All clients show the active speed and a `SHARED` marker; the server broadcasts a `speed` message and accelerates/slows its simulation steps. Changing shared speed requires the **Change game speed** permission; hosts always have it and regular players can be granted or denied it from the **Server** settings page.
- Pause is solo-only in non-versus online matches; those matches run continuously.

### Versus speed and pause requests (PvP / Team vs Team)

In **PvP** and **Team vs Team** matches, tempo control is a request/answer system shared by both sides:

- Either side can request **1× / 2× / 3× speed**, **pause** or **resume** using the normal HUD speed and pause buttons. Speed requests do not require the Change game speed permission in versus; the request is sent with the existing `setSpeed` message (new `requestPause` handles pause/resume). No speed or pause state changes until the opposing side accepts.
- A room has **one pending request at a time**. A pending-request banner (and server `state` snapshot fields `request`) announces it to everyone; accepting/rejecting uses `respondRequest { id, accept }`.
- **Only the opposing side can answer.** The requester cannot answer their own request, and in Team vs Team allies cannot answer for their team — any member of the opposing team may accept or reject. Invalid responders receive `own_request` / `not_opponent` errors.
- Accepting a speed request changes shared speed for the room and broadcasts `speed`. Accepting a pause freezes the simulation and autoplay (`state.paused`), while periodic state broadcasts continue; resume needs its own accepted request.
- **Rejecting** clears the request and puts a **20-second cooldown** on that requester only (`state.cooldowns`); further requests during cooldown fail with `request_cooldown` and the HUD shows a cooldown chip. The opposing side can still make its own requests.
- Cooldowns are tracked with the room clock and reported as remaining milliseconds. Pending requests, pause state and cooldowns clear on rematch, return to lobby, or when the requester/target leaves; a second request while one is pending fails with `request_pending`.

### Shared auto-next wave (multiplayer)

- Wave autoplay in multiplayer is a **shared room property** run by the authoritative server, enabled with the pause/play toggle beside the in-game wave controls (available on desktop and mobile).
- **Any seated player** can turn it on or off during a match. The server broadcasts the shared state in every `state` snapshot (`autoWaves`, `autoWaveIn`), so every client shows the same on/off state and countdown (`Auto in Ns` on the wave label) and the button state converges for everyone.
- Once on, the server runs a single 3.5-second intermission countdown when the match is active between waves (including wave 1 after the base is deployed) and starts the next wave for the whole room. If a wave is already active when toggled on, the countdown begins when that wave finishes.
- **Wave 1 is always manual** in every room: even with auto-next wave enabled, the server waits for a player to start wave 1 after the base is placed. Once wave 1 clears, auto-next takes over and starts later waves after the 3.5 s delay.
- It uses the same real-time 3.5 s delay at every shared speed, freezes while paused by an accepted versus request, freezes while all seats are offline (the room's all-offline pause), and persists as a room setting across rematch / return-to-lobby within the same room (default off for new rooms). Local browser autoplay preference (`frontier-autoplay-v1`) remains solo-only.
- Changes are announced as a room-chat system line, e.g. `DemoPlayer turned auto-next wave on`. The toggle works without requiring the host or speed permission.

### Server settings page (admin login, defaults and per-player permissions)

The web app has a dedicated **Server** destination in the main navigation. It is a standalone admin page that connects directly to a game server:

1. Open the web app and choose **Server** in the top navigation.
2. Enter the **Server address** (same `IP:port` / `ws://` / `wss://` rules as joining; the HTTPS web app needs `wss://`).
3. Enter the **Admin password** printed by `npm run server` (or the value of `ADMIN_PASSWORD`) and press **Log in as admin**.

Once logged in, the admin can:

- **Server defaults**: server name, message of the day (shown as a system line when players join lobbies), default shared game speed for new lobbies, and default permissions for non-host players:
  - Start game
  - Edit lobby settings
  - Change game speed
  - Lobby chat
- **Players & permissions**: every open room with its phase, shared speed and connected players. Each non-host player has checkboxes for the four permissions plus **Reset to defaults** if a custom override is active. Hosts always have all permissions and their checkboxes are locked on.
- Changes apply **immediately** to all existing rooms and newly created lobbies (permission broadcasts refresh every client's lobby/UI without reconnecting), and are written to the server config JSON file (`FRONTIER_SERVER_CONFIG`, default `.frontier-server-config.json`) so they survive restarts.

Permission resolution:

1. The room host (including a player who becomes host after migration) always has all permissions.
2. Otherwise, a per-username override from `userPermissions` is used.
3. Otherwise, the server's `defaultPermissions` apply (defaults: `chat` allowed; `startGame`, `editSettings`, `changeSpeed` denied — so out of the box only the host controls settings, speed and match start, and simple lobby chat works for everyone).

Permission overrides are keyed by username (case-insensitive): if a player changes their username in their card they fall back to the server defaults until an admin adjusts them again. The admin password is the only login factor; treat it as a shared server secret and use `wss://` so it is not sent in clear text.

### Latency, smoothing and responsiveness

The multiplayer runtime is tuned to stay responsive during shared matches:

- The authoritative server advances the simulation using **measured elapsed wall-clock time** (not a fixed timer step), so the shared 1×/2×/3× speed tracks real time.
- State snapshots are streamed at **30 Hz**; accepted actions also trigger an immediate broadcast, and rejected actions return a fresh state so predictions reconcile.
- Clients never simulate game time, but they apply a capped **visual extrapolation** of enemy, projectile and aircraft positions between authoritative snapshots (up to 130 ms, disabled for teleport/wave jumps) so movement renders smoothly at display refresh rate and snaps back on the next snapshot.
- React HUD snapshots from incoming states are throttled to roughly **10 Hz** during active play while lobby, phase, speed, permission and event updates stay immediate, keeping UI work off the render path.

---

## 5. Server API and lifecycle

### HTTP endpoints

| Path | Purpose |
| --- | --- |
| `/health` | JSON status: `{ ok, service, protocol, uptimeMs, rooms }` with each room's id, name, phase, players, maxPlayers, minLevel, host name, tick, wave, status, enabledMods. |
| `/rooms` | JSON `{ ok, rooms }` listing live open lobbies (`phase === 'lobby'`, at least one player). |
| `/ws` (or `/`) | WebSocket upgrade endpoint. |
| `GET /` or `GET /ws` | JSON service info. |

### Wire protocol (v4)

Defined in `src/multiplayer/protocol.ts` and shared by the web app and server:

- **Client → server:** `join` (carries `player.resume` when reconnecting), `action`, `updateLobby`, `setSpeed`, `setAutoWaves`, `setReady`, `lobbyChat`, `updateCard`, `startGame` (also used for rematch after a finished game), `returnToLobby`, `leave` (clean exit frees the seat immediately), `adminLogin`, `adminLogout`, `adminUpdateConfig`, `adminSetUserPermissions`, `ping`.
- **Server → client:** `welcome` (includes the seat's `resumeToken` and `resumed: true` when a seat was restored), `lobby`, `gameStart`, `speed`, `state` (includes shared `autoWaves`, the server-timed `autoWaveIn` seconds, `paused`, pending `request` and per-requester `cooldowns`), `players`, `adminState`, `actionResult`, `error`, `pong`. New client messages: `requestPause { paused }` and `respondRequest { id, accept }`.
- Lobby player entries carry `online: true/false` and `ready: true/false` (the host is implicitly ready); disconnected seats stay in the roster marked offline until the grace period expires.
- Every message is validated and clamped at the boundary (`parseClientMessage` / `parseServerMessage`): cards, chat text, settings, speeds (1/2/3 only), permissions, room codes, coordinates and actions.
- `PROTOCOL_VERSION` is **4**; the web app and server must both be rebuilt/redeployed after protocol changes.

### Room lifecycle

1. **Create** — `join` with `create` rules/settings creates a room in the `lobby` phase and makes the sender host.
2. **Join** — `join` with `roomId` (or with neither `roomId` nor `create` for auto-join) checks phase, capacity and the level gate, then attaches the player and broadcasts the lobby.
3. **Lobby messages** — host updates settings, chat, player card updates and start are validated; accepted changes broadcast a complete `lobby` state.
4. **Ready & start** — each online non-host lobby player toggles `setReady`; the server stores it on the seat, announces changes in lobby chat and broadcasts the lobby (host is always implicitly ready). Host `startGame` is rejected with `not_ready` until every online non-host player is ready, then builds final rules (lobby rules + enabled mods), constructs a fresh authoritative `Simulation`, switches the room to `playing`, sends `gameStart` and the first state snapshot. Returning to the lobby resets non-host readiness.
5. **Gameplay** — actions are validated/applied through `applyAction`; snapshots stream at 30 Hz (configurable) with immediate broadcasts after accepted actions; clients run `RemoteController` and only render server state.
6. **Disconnect/expiry** — an explicit `leave` or closing the tab via the menu removes the player immediately (host migrates). An unexpected socket drop keeps the seat reserved for a **90-second reconnect grace window**; if the grace expires the player is removed and host migrates to the next online player. Empty rooms stay for 120 seconds and are then pruned.

### Disconnects, reconnects and seat resume

Dropped connections are handled instead of freezing the battlefield:

- **Server seat hold** — every join receives an opaque `resumeToken` in `welcome`. When the socket closes unexpectedly, the server marks the seat offline (`online: false`), keeps the player in the lobby/room, keeps host status and permissions, announces the disconnect in room chat and holds the seat for 90 seconds. Other clients see an offline **RECONNECTING** badge in the lobby roster.
- **All-offline pause** — if every seat in a running match is temporarily offline, the authoritative simulation freezes until someone returns, so the base cannot die while everyone is disconnected. If at least one player stays online, the match continues and returning players catch up from the next full state snapshot.
- **Automatic client reconnect** — `RemoteController` reconnects on its own using exponential backoff (0.6 s, 1.2 s, 2.4 s, 3.2 s, capped at 4 s, 15 attempts ≈ 55 s). Each attempt opens a fresh WebSocket and sends `join` with the room id and saved `player.resume` token. The server restores the same canonical player id, host status, permissions, card and authoritative state; chat resumes and the simulation catches up.
- **Clear UI while offline** — the last frame stays visible behind a blurred overlay. On narrow screens it becomes a bottom sheet.
  - Mid-match / deployment: **“Reconnecting to the room…”** card with the live attempt count (`attempt N/15`), error detail, animated progress bar, **Retry now** and **Leave room**.
  - Lobby: **“Reconnecting to lobby…”** wait card with **Retry now** and **Back to main menu**.
  - The HUD network pill switches to `RECONNECTING` (compact `↻ ROOM` on narrow screens) and the chat drawer closes while offline; input/actions are refused with a reconnect message until state is restored.
  - Once connected again the overlay disappears, a **“Reconnected to room …”** toast appears, and the room chat history gets a `reconnected` system notice.
- **Terminal errors** — if the room no longer exists (for example the server restarted, losing in-memory rooms) or the grace window expired before reconnect, the server rejects the resume with `room_not_found` or `seat_expired`. The client stops reconnecting and shows **“Disconnected”** with the specific reason and a **Leave room** button (no retry, since retrying cannot restore the seat).
- **Manual retry** — if all 15 automatic attempts fail (server unreachable / network still down), the overlay shows **“Connection lost”** with **Retry now** (starts a fresh retry cycle immediately) and **Leave room**. Retrying is a no-op for terminal join errors.
- **Leaving** — **Leave room** disposes the session, sends a best-effort `leave` message so the seat is freed immediately, and returns to the main menu.
- **Clean socket close** — the bundled WebSocket server runs `onClose` for graceful close frames as well as abrupt drops, so tab closes/refreshes release seats or start the reconnect grace consistently.

### Shared controller boundary

- `LocalController` applies `PlayerAction`s directly to the local simulation (solo play unchanged).
- `RemoteController` opens the WebSocket, sends the local player card, mirrors lobby state/phase through `ConnectionInfo`, sends lobby messages, and after `gameStart` sends actions as intents with optimistic shadow prediction reconciled by server snapshots. It never advances simulation time or saves locally. On a drop it switches `ConnectionInfo.status` to `reconnecting`, exposes `reconnectAttempt`/`error`/`errorCode`, retries with backoff via a fresh transport, and exposes `retryConnection()` for manual retry.

### Source map

| File | Role |
| --- | --- |
| `server/index.ts` | Standalone HTTP/HTTPS server: `/health`, `/rooms`, WebSocket upgrade, optional TLS, LAN endpoint logging |
| `server/ws.ts` | Minimal RFC 6455 WebSocket server (Node built-ins only; reports graceful and abrupt closes to the room manager) |
| `scripts/build-server.mjs` | Vite SSR bundle of `server/index.ts` → `server/dist/server.mjs` |
| `scripts/run-server.mjs` | Runs the server child + optional Cloudflare Quick Tunnel, parses and prints the `wss://` address, handles cleanup |
| `src/multiplayer/protocol.ts` | Protocol v4 types (including resume tokens, ready-up and leave), sanitizers, URL normalization |
| `src/multiplayer/authority.ts` | `GameRoom` / `RoomManager`: lobby, chat, cards, settings, shared speed, permissions, admin actions, simulation ticks |
| `src/multiplayer/controller.ts` | `GameController`, `LocalController`, `RemoteController` |
| `src/multiplayer/playerCard.ts` | Local card preferences, stats collection, image thumbnail compression |
| `src/session.ts` | Game session with lobby control methods |
| `src/ui/PreGameLobby/` | Simple lobby main screen + chat/card/settings sheets |
| `src/multiplayer/roomBrowser.ts` | Direct Connection scanner: derives HTTP(S) `/rooms` from the WS address, validates open-lobby summaries, timeout/error handling |
| `src/ui/LobbyPlay/LobbyPlay.tsx` | Trading-card profile, Local Play / Online tabs, local game setup pop-out (format cards + specific rules + seed) and saved-session continue, grey mode-cycle button, Direct Connection Connect → scan → Join / Start new lobby |
| `src/ui/ProfileEditor/` | Local profile editor (callsign, tagline, avatar preset/upload, accent) opened from the card or top-bar badge |
| `src/missionBriefing.ts` | Concise rule-summary builder for the pre-deployment loading screen (current mode, cards, conditions, outcome) |
| `src/ui/MissionBriefing/` | Pre-deployment loading screen shown for local starts and multiplayer `gameStart`, with auto-continue/hold-to-read and a single current-mode panel |
| `src/ui/common/RulesEditor.tsx` | Shared specific-rule fields and generation-seed field reused by Local Play setup and the multiplayer Match settings sheet |
| `src/ui/LobbyPlay/LobbyPlay.css` | Responsive Play surface, trading card and mobile bottom-sheet styles |
| `src/ui/MatchChat/` | In-match room chat drawer with presets and unread badge |
| `src/ui/GameScreen/` | In-match HUD, reconnect overlay, network pill |
| `src/ui/ServerSettingsScreen/` | **Server** admin page: login, server defaults, shared-speed default, per-player permissions |
| `.github/workflows/` | Deploys the static web app to GitHub Pages |

---

## 6. Production deployment checklist

- **Web app:** push to the repository; the GitHub Pages workflow runs tests, builds and deploys the static site. Nothing needs to be copied to the game server.
- **Game server:** run `npm run server` on the host, or run `node server/dist/server.mjs` from a built checkout. Put a TLS tunnel/reverse proxy in front so browser clients on `https://frontier-td.github.io/` can connect with `wss://`, or configure `TLS_CERT`/`TLS_KEY`.
- **Firewall:** allow inbound TCP on the listening port if clients connect across a local network or the internet; with a tunnel only the outbound tunnel connection is needed.
- **Both sides:** keep the web app and server on the same `PROTOCOL_VERSION` (currently 4).

---

## 7. Troubleshooting

| Symptom | Check |
| --- | --- |
| “Connecting to lobby…” never finishes on the HTTPS site | The page is HTTPS, so the address must be `wss://`. Plain `ws://` is blocked as mixed content. Use a TLS tunnel/reverse proxy or configure `TLS_CERT`/`TLS_KEY`; verify the server is running and reachable. |
| Browser rejects certificate | Use a publicly trusted certificate/tunnel, or install your CA as trusted on the client device. Self-signed certificates that are not trusted fail the WebSocket handshake. |
| Cannot connect across the local network | Check the host's LAN address and port, firewall rules for Node, network client isolation (guest networks often block peer connections), and use the matching address scheme (`wss` for HTTPS pages). |
| “Level gate: this server requires level N+” | Host raised the minimum level. Earn levels or ask the host to lower the gate (0 disables it). |
| “Room is full” | Host's max players is reached. |
| “This match is already in progress” | Host has started; the room is no longer accepting lobby joins. |
| Wrong server address remembered | Edit the Server field (persisted in `localStorage` key `frontier-mp-server-v1`). |
| “Protocol mismatch” | Rebuild/redeploy both the web app and the server so both speak protocol v4. |
| Port in use | Use `PORT=9000 npm run server` or stop the conflicting process. |
| “No open lobby found” | No live lobby on that server is in the lobby phase with a free seat passing your level gate. Host a lobby or use the host's room code. |
| Speed buttons are disabled or say permission required | In non-versus matches ask the host or server admin to grant **Change game speed** on the Server admin page (or make you host); speed is shared across the room. In versus matches anyone can request speed, but buttons lock while a request is pending or your reject cooldown is active. |
| Admin login says Incorrect admin password | Use the admin password printed by `npm run server` or the `ADMIN_PASSWORD` value used when starting the server. Restarting without `ADMIN_PASSWORD` generates a new temporary password. |
| `npm run server` says cloudflared is not installed / no tunnel URL | The runner tries `cloudflared` then `npx --yes cloudflared`. Ensure `npx` works and the machine has internet access, or install `cloudflared`, or use direct TLS (`TLS_CERT`/`TLS_KEY`) or your own tunnel. Use `npm run server:local` for local-only play. |
| Quick Tunnel banner URL stopped working | Quick Tunnel addresses are temporary and change on restart; start `npm run server` again and enter the new `wss://` address. |
| “Reconnecting to the room…” overlay appears | The WebSocket dropped (Wi-Fi blip, tunnel hiccup, tab slept). It retries automatically with backoff (up to 15 attempts ≈ 55 s) and resumes the same seat; use **Retry now** to try immediately or **Leave room** to return to the menu. |
| “Room … is no longer available — the server may have restarted” | The server process was restarted or the room closed, so in-memory rooms are gone and the old seat cannot be restored. Leave to the main menu and host/join a new room. |
| “Your previous seat is no longer available (reconnect window expired)” | The 90-second reconnect grace window passed and the seat was pruned. Ask the host for a new lobby or host a new room. |
| Game froze while another player disconnected | Other players keep playing; if *all* players are temporarily offline the authoritative simulation pauses until someone reconnects. |

## 8. Scope and limitations

- Implemented: standalone server, pre-game lobby, host rules/seed/mods/level gate/max players, shared 1×/2×/3× game speed (lobby + in-game speed controls), versus speed/pause request accept/reject system with 20 s reject cooldown and paused server state, shared server-timed auto-next wave toggle (manual wave 1), permission-based start/settings/speed/chat control, solo or co-op start, lobby chat and preset messages, in-match room chat, player cards with username/avatar/accent/tagline/stats, IP:port / WebSocket URL direct connect, authoritative shared simulation with the same controller interface as solo, disconnect handling with seat resume/auto-reconnect/offline overlay/retry and all-offline pause, post-match rematch/return-to-lobby sync, and the **Server** admin settings page (admin password login, server defaults, per-user permission overrides persisted to JSON).
- Not implemented: user accounts beyond the admin password, persistent server directory or official matchmaking, ranked/anti-cheat protection, late joining after start (existing seats can resume after a drop), room persistence across a server restart, server-side mod package sync, server-side verification of player-card stats, kicking/banning from the admin page.
- Treat community servers as self-hosted friend/community play and terminate TLS properly for any network you do not control.
