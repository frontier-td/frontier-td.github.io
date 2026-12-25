# FRONTIER Modding Guide

This document covers the data-driven content system, community mod packages, modpacks, the scripting API and the in-game **Mod Studio**. Everything runs in the browser using native APIs (`fetch`, Web Crypto, IndexedDB, Cache API, Web Workers). No Git installation, native executables, server-side compilation or desktop tools are required.

> **Security first:** community mods are third-party content. Checksums prove that files match an expected hash — they do **not** prove that content is safe or identify its author. Only install content from sources you trust.

---

## 1. Where modding lives in the game

| Entry point | Location | What it does |
|---|---|---|
| **Mod Manager** | Main menu → Community content → **Mod Manager**; in-game → Pause menu → **Mod Manager** | Browse installed mods/modpacks, inspect, add, update, remove, view history and diagnostics |
| **Mod Studio** | Main menu → **Mod Studio**; in-game → Pause menu → **Mod Studio**; and from Mod Manager → **Open Mod Studio** | Visually create towers, enemies, research trees, persistent research stages and assets; export or install a standard package |
| **Mod towers** | In-game → Build panel → **Mod towers** | Registered community/custom tower weapons can be placed like core towers |
| **Diagnostics** | Mod Manager → **Diagnostics** tab | Schema, reference, asset, checksum, script and registration diagnostics per mod, domain, entity and file |

Installed mods are cached in browser storage and re-registered on launch before the first screen renders (`initializeModSystem()` in `src/main.tsx`). If browser storage is cleared, installed content is gone; reinstall from the recorded source URL. The game remains fully playable with core content only.

---

## 2. Entity architecture

```
src/Game/Content/
├── ContentIdentifier.ts       namespaced ids (core:, community:, custom:)
├── ContentOrigin.ts           trusted origin classification
├── ContentDiagnostics.ts      structured diagnostics
├── EntityManager.ts           isolated per-domain managers
├── schemas.ts                 runtime schema validation
├── ContentLoader.ts           shared load/parse/register pipeline
├── ContentRegistry.ts         single registration pipeline + references
├── coreContent.ts             bundling of repository JSON at startup
└── core/                      all core game content as JSON
    ├── Towers/{weapons,frames,modifiers}/
    ├── Enemies/enemies/
    ├── Walls/
    ├── Research/{techs,trees,stages}/
    ├── Resources/resources/
    ├── Vehicles/aircraft/
    ├── Traps/
    ├── Placeables/
    ├── Projectiles/projectiles/
    ├── Terrain/{biomes,terrain}/
    ├── Environment/obstacles/
    ├── Abilities/abilities/
    └── Effects/effects/
```

- **13 isolated managers** own their domain: towers, enemies, walls, research, resources, vehicles, traps, placeables, projectiles, terrain, environment, abilities, effects. Managers never read each other's storage; cross-domain references are validated by `ContentRegistry` through canonical ids.
- **Core content is repository JSON** bundled into the game build. It is never downloaded. The legacy exports in `src/sim/content.ts` (`WEAPONS`, `ENEMIES`, `TRAPS_DEFS`, …) and `src/sim/world.ts` (`RESOURCE_INFO`, `BIOME_NAMES`) are live read-only facades over the registry, so gameplay, UI and renderers treat core and registered mod content identically.
- **Same pipeline for everyone**: core JSON, community mods and Mod Studio packages all pass through `ContentLoader` → schema validation → `ContentRegistry.registerBatch()` → the domain manager.
- **Stable identifiers** use `namespace:local`, e.g. `core:autocannon`, `community:frost-tower`, `custom:my-tower`. Local part: lowercase letters, digits, `. _ / -`, up to 96 chars. Core content uses `core:`. Community/custom content must not use `core:` (rejected as a schema error).
  - For backwards compatibility, legacy **bare core ids** (`autocannon`) are accepted as lookup aliases at runtime and in old saves. New content must always use namespaced ids.
- **Origin is assigned by the trusted pipeline**, never by JSON:
  - `core` — bundled repository JSON.
  - `community` — installed from an external mod package or modpack.
  - `custom` — installed from a local Mod Studio package.
  - An `origin` field inside a definition is ignored and reported as an `origin_spoof` warning.
- **No overwrites**: a duplicate id in any domain is rejected (`duplicate_id`). Community content can never replace core. A failed batch (invalid reference, duplicate, schema error) is rolled back. Invalid community content never prevents core content from loading.

### Entity definition basics

Every definition is a JSON object with `id` (namespaced), `kind`, `name`, optional `description`, optional `assets`, and domain-specific fields. See `src/Game/Content/schemas.ts` for exact constraints. Examples:

```json
{
  "id": "community:frost-tower",
  "kind": "weapon",
  "name": "Frost Tower",
  "family": "cryo",
  "techBand": "Cryo · Band I",
  "cost": 100,
  "damage": 12,
  "fireRate": 2.5,
  "range": 6,
  "projectileSpeed": 0,
  "splash": 0,
  "armorPen": 0.15,
  "critChance": 0.05,
  "critMult": 1.5,
  "canHitAir": true,
  "requiresLos": true,
  "homing": false,
  "color": "#8fe9ff",
  "projectileRef": "core:cryo_beam",
  "abilityRefs": ["core:chill"],
  "assets": { "icon": "Assets/Icons/frost.png", "texture": "Assets/Textures/frost.svg" }
}
```

Supported kinds:

| Domain | Kinds | Key fields |
|---|---|---|
| `Towers` | `weapon`, `frame`, `modifier` | combat stats, `innateModifier`, `projectileRef`, `abilityRefs`, `researchRef`, `upgradePath` |
| `Enemies` | `enemy` | stats, `air`, `saboteur`, `boss.components`, `movement`, optional `spawn {minWave,maxCount,gap}` for automatic wave inclusion |
| `Walls` | `wall`, `airbase` | `cost`, `hp`; airbase also `w`, `h`, `aircraftCapacity`, `aircraftCost`, `aircraftUpkeep` |
| `Research` | `tech`, `tree`, `stage` | `tech`: in-match upgrade tech; `tree`: legacy upgrade tree; `stage`: persistent radial-tree progression with mandatory `icon`, `category`, `cost` (research points), `prerequisites`, declarative `effects [{type, domain, target?, value, unit?}]` and optional `positionHint` |
| `Resources` | `resource` | `color` (number), `css`, `order`, `tier` |
| `Vehicles` | `aircraft`, `vehicle` | `speed`, `cost`, `capacity`, `upkeep` |
| `Traps` | `trap` | `cost`, `hp`, `short`, `tags`, `behaviour` |
| `Placeables` | `placeable`, `base` | `footprint {w,h}`, `cost`, `hp` |
| `Projectiles` | `projectile` | `visual`, `color`, `speed`, `radius` |
| `Terrain` | `biome`, `terrain` | biome `index`, names/labels; terrain `buildable`, `passable` |
| `Environment` | `obstacle` | `destructible`, `hp`, `armour` |
| `Abilities` | `ability` | `category`, `parameters`, `effectRefs` |
| `Effects` | `effect` | `visual`, `duration`, `color` |

Files may contain a single entity object, an array of entities, or `{ "entities": [...] }`. The folder name under the domain directory determines the domain (for example `Towers/frost-tower.json` or `Research/techs/cryo-mastery.json`).

---

## 3. Mod package layout

A mod is a folder (or an exported single-file package) containing `manifest.json` and content referenced by it:

```text
MyMod/
├── manifest.json
├── Towers/frost-tower.json
├── Enemies/frost-golem.json
├── Research/cryo-mastery.json
├── Assets/
│   ├── Icons/frost.png
│   ├── Textures/frost.svg
│   └── Previews/frost.jpg
└── Scripts/behaviours.js
```

### `manifest.json`

```json
{
  "manifestVersion": 1,
  "id": "community:frost-expansion",
  "name": "Frost Expansion",
  "version": "1.0.0",
  "author": "Community Creator",
  "description": "Introduces frost-themed towers and enemies.",
  "license": "CC BY 4.0",
  "repository": "https://github.com/example/frost-expansion",
  "gameVersion": "1.0.0",
  "dependencies": [{ "id": "community:frost-core", "version": "^1.0.0" }],
  "optionalDependencies": [],
  "incompatibilities": [{ "id": "community:fire-overhaul" }],
  "content": ["Towers", "Enemies", "Research"],
  "files": [
    { "path": "Towers/frost-tower.json", "sha256": "sha256:…", "size": 812 },
    { "path": "Assets/Icons/frost.png", "sha256": "sha256:…", "size": 2048 }
  ],
  "scripts": [
    { "path": "Scripts/behaviours.js", "sha256": "sha256:…", "size": 640, "permissions": ["events", "state.read"] }
  ],
  "checksum": "sha256:…"
}
```

Rules enforced by inspection (before anything is installed):

- `id` must be a namespaced `community:` or `custom:` id; `core:` is rejected.
- `version` and `gameVersion` are semantic versions. The game (`1.0.0`) must share the major version and be `>= gameVersion`.
- Every instance in `files` and `scripts` must declare a `sha256` (assets, entity JSON and scripts each have their own checksum). Missing checksums are inspection errors.
- `scripts` may be path strings (with optional top-level `permissions`) or objects with per-script `permissions`. Unknown permissions are rejected.
- All paths are safe package-relative paths (no absolute paths, `..` or backslashes).
- `checksum` is required: SHA-256 over the **canonical JSON** of the manifest with `checksum` excluded (see §6). A missing or mismatched manifest checksum blocks installation.
- `origin` is never read from a manifest or entity definition.

Limits: manifest 512 KiB, external downloads 20 MiB, asset 2 MiB (SVG 256 KiB), image dimensions 1–4096 px, script 2 MiB, modpack listing 100 mods, local package 500 files × 20 MiB.

### Source providers

The Mod Manager accepts:

- **Direct HTTPS/HTTP manifest URL** — `https://example.com/mod/manifest.json` (files are fetched relative to the manifest URL). Cross-origin hosts must send CORS headers.
- **GitHub**:
  - `https://github.com/{owner}/{repo}` — probes `main`, then `master`, for `manifest.json`
  - `https://github.com/{owner}/{repo}/tree/{ref}[/{subdir}]`
  - `https://github.com/{owner}/{repo}/blob/{ref}/{file}` (manifest expected beside the file)
  - `https://github.com/{owner}/{repo}/releases/tag/{tag}`
  - `https://github.com/{owner}/{repo}/releases/download/{tag}/{asset}`

Additional providers can be added by implementing `ModProvider` (`src/Game/Mods/ModProvider.ts`) and registering it with `ModProviderRegistry`. Downloads use the Fetch API with timeout (20 s), size limits, CORS/network diagnostics and retry-by-re-inspecting. Once installed, content is served from local storage and does not need network access.

---

## 4. Modpacks

A modpack is a JSON document referencing external mods, each pinned by version and checksum:

```json
{
  "format": "frontier-modpack",
  "schemaVersion": 1,
  "id": "community:frozen-kingdom",
  "name": "Frozen Kingdom",
  "version": "1.0.0",
  "gameVersion": "1.0.0",
  "description": "A complete frost-themed collection.",
  "mods": [
    {
      "id": "community:frost-core",
      "version": "1.0.0",
      "source": "https://raw.githubusercontent.com/example/frost-core/main/manifest.json",
      "checksum": "sha256:…"
    },
    {
      "id": "community:frost-addon",
      "version": "2.0.0",
      "source": "https://example.com/frost-addon/manifest.json",
      "checksum": "sha256:…"
    }
  ],
  "optionalMods": [],
  "dependencies": [],
  "incompatibilities": [],
  "checksum": "sha256:…"
}
```

- `mods[].checksum` pins the referenced mod's **manifest checksum** (canonical manifest without its `checksum` field). `optionalMods` are shown during inspection and only installed when "Include optional mods" is selected.
- `checksum` is the SHA-256 of the canonical modpack JSON excluding `checksum`.
- Inspection fetches the modpack, verifies its checksum, inspects every referenced mod (manifest, files, assets, scripts) against its pin, resolves dependencies/conflicts among the pack's mods, checks game compatibility, and reports the complete resolved collection before installation.
- Installation is transactional: if any mod fails validation, registration or persistence, **all** entities, assets, records and the pack record are rolled back.
- **Resolved content fingerprint** (deterministic): SHA-256 of canonical JSON

  ```json
  {
    "gameVersion": "1.0.0",
    "mods": [
      { "id": "community:frost-addon", "version": "2.0.0", "manifestChecksum": "sha256:…", "files": [{ "path": "…", "sha256": "sha256:…" }] },
      { "id": "community:frost-core", "version": "1.0.0", "manifestChecksum": "sha256:…", "files": [] },
      { "id": "modpack:community:frozen-kingdom", "version": "1.0.0", "manifestChecksum": "sha256:…", "files": [] }
    ]
  }
  ```

  Mods are sorted by id; each mod's files (entity JSON, assets and scripts) are sorted by path. The same modpack resolves to the same fingerprint for every user, while any version or asset change produces a different fingerprint. The local installed fingerprint (`ModManager.getContentFingerprint()`) uses the same algorithm over installed mods plus installed `modpack:` identities.

---

## 5. Assets

Placeable entities declare assets in their JSON:

```json
{ "assets": { "icon": "Assets/Icons/frost.png", "texture": "Assets/Textures/frost.svg", "preview": "Assets/Previews/frost.jpg" } }
```

- Formats: **PNG**, **JPEG/JPG**, **SVG**.
- Validation: file existence, magic-number format detection and extension check, image decode sanity (PNG signature/IHDR/IEND; JPEG SOI/SOF/EOI), dimensions 1–4096 px, size limit 2 MiB (SVG 256 KiB), SHA-256 verification.
- **SVG is untrusted markup**: `<script>`, `<foreignObject>`, doctypes/entities, animation/event elements, `javascript:`/`vbscript:` URLs and HTML data URLs are **rejected**. Event-handler attributes, `<style>` blocks, external `href`/`src`, unsafe `style` attributes and non-fragment `url(...)` references are **stripped** and the sanitised SVG bytes are stored/cached.
- Cache: validated bytes are stored **content-addressed by SHA-256** in IndexedDB (`frontier-assets` / `assets`), mirrored into the Cache API where available, with a memory fallback. Identical bytes are stored once (dedupe). A soft size cap evicts the oldest assets; browser quota errors are caught, reported and recovered.
- Installed package bytes are retained in the mod record so assets can be re-added to the cache after browser storage eviction (launch hydration). Missing assets produce `missing_asset` diagnostics and the renderer falls back to procedural artwork.
- Rendering: `Renderer.loadEntityTexture()` + `setEntityTexture()` apply declared `texture`/`icon` assets for tower weapons (`turretHead`), frames (`turretBase`), enemies (`enemy`) and traps (`trap`) through the registry. Mod towers appear in **Build → Mod towers** and can be placed, upgraded and sold like core towers.
- Removing a mod deletes cache entries no longer referenced by any installed mod.

---

## 6. Canonical JSON, checksums and security

`ManifestCanonicalizer.ts` defines the deterministic representation used for all checksums and fingerprints:

- Object keys sorted by Unicode code point; arrays keep their order; no insignificant whitespace.
- `undefined` object properties are omitted (arrays encode them as `null`).
- Numbers use shortest round-trip JSON form; `-0` becomes `0`; `NaN`/`Infinity`, bigint, functions and symbols throw.
- Strings use well-formed JSON escaping and are encoded as UTF-8.
- Checksums are formatted as `sha256:<lowercase hex>`; hashing uses Web Crypto (`crypto.subtle.digest`) with a pure-JS SHA-256 fallback.

**What a checksum proves:** the bytes match the expected hash. **What it does not prove:** who published them or whether they are safe. The Mod Manager shows a security notice before every install and requires an explicit acknowledgement. Changing a version/content fingerprint resets the acknowledgement, so materially changed content or newly added scripts are reviewed again rather than silently trusted. The acknowledgement applies to the whole resolved installation (including all mods of a modpack), not per asset.

Local history (`ModRegistry`) records for each install/update/remove: mod id, version, timestamp, source URL/provider, manifest checksum, content fingerprint, integrity status, file/asset/script inventory and script permissions.

---

## 7. Scripting API

Scripts add dynamic behaviour that JSON cannot express. JSON remains the format for declarative content.

### Package manifest

```json
{
  "scripts": [
    { "path": "Scripts/behaviours.js", "sha256": "sha256:…", "name": "Behaviours", "permissions": ["events", "state.read", "resources"] }
  ]
}
```

Permissions:

| Permission | Grants |
|---|---|
| `events` | Subscribe to game events with `frontier.on()` |
| `state.read` | `frontier.state.snapshot()`, `frontier.player.getInfo()`, `frontier.research.isUnlocked()` |
| `combat` | `frontier.combat.damage()`, `frontier.combat.effect()` |
| `enemy-control` | `frontier.enemies.status()` |
| `resources` | `frontier.resources.add()` / `spend()` |
| `research` | `frontier.research.unlock()` — spends the player's earned research points under normal prerequisite/cost validation |
| `spawning` | `frontier.spawn.enemy()` |

Calling a method without its permission throws inside the script and produces a `permission_denied` diagnostic (reported once with mod id and script path). The main-thread `GameApi` independently re-checks every permission — a compromised worker cannot bypass it.

### Writing a script

Each script is evaluated with a single `frontier` object in scope. Top-level code runs at load; handler callbacks are `(payload, api)` and may be async. API calls return Promises (even the snapshot read).

```js
// Scripts/behaviours.js
frontier.on('wave:start', async (event, api) => {
  const snap = await api.state.snapshot();
  frontier.log('Wave starting', event.wave, 'credits', snap.credits);
  await api.resources.add(15); // costs the "resources" permission
});

frontier.on('tower:placed', async (event, api) => {
  if (event.entityId === 'community:frost-tower') {
    await api.spawn.enemy('core:scout', { x: 4, y: 2 });
  }
});

frontier.on('enemy:killed', async (event, api) => {
  if (event.sourceWeaponId === 'custom:my-tower') {
    await api.combat.effect(12, 'burn', 8, 4);
  }
});
```

### `frontier` reference

| Member | Permission | Description |
|---|---|---|
| `frontier.apiVersion` | — | API version (`1`) |
| `frontier.mod.id` | — | Owning mod id |
| `frontier.on(event, handler)` | `events` | Subscribe; returns an unsubscribe function. Handler receives `(payload, api)`; promises are awaited for rejection reporting |
| `frontier.state.snapshot()` | `state.read` | Read-only snapshot: `{ credits, wave, waveActive, status, time, enemies, towers, research }` |
| `frontier.player.getInfo()` | `state.read` | Read-only public progression: `{ id, username, level, experience, experienceToNextLevel, totalExperienceEarned, availableResearchPoints, totalResearchPointsEarned, unlockedResearch }` |
| `frontier.combat.damage(enemyId, amount, { source?, armorPen? })` | `combat` | Deal damage to a live enemy (armour/shield rules apply). `amount` must be `> 0` and `≤ 1,000,000`; `armorPen` is clamped to 0–1 |
| `frontier.combat.effect(enemyId, effect, value?, duration?)` | `combat` | Apply `burn`/`ignite` (value = damage/s, default 8) or `chill`/`slow` (value = speed factor 0.1–1, default 0.6) for `duration` seconds (0–120) |
| `frontier.enemies.status(enemyId, effect, value?, duration?)` | `enemy-control` | Same effect vocabulary as `combat.effect`, via the enemy-control permission |
| `frontier.resources.add(amount)` | `resources` | Add credits (0–1,000,000, rounded down). Returns `{ ok: true }` |
| `frontier.resources.spend(amount)` | `resources` | Spend credits if available; rejects with a host error when credits are insufficient |
| `frontier.research.isUnlocked(researchId)` | `state.read` | True when the stage id is unlocked on the persistent player profile |
| `frontier.research.unlock(researchId)` | `research` | Validates the stage exists, prerequisites are met and the player has enough research points, then unlocks it atomically |
| `frontier.spawn.enemy(enemyId, { x?, y? })` | `spawning` | Spawn a registered enemy (`core:scout`, a mod enemy id, …). Without coordinates the host searches for a reachable spawn point around the base. Returns `{ ok, enemyId }` or rejects with a reason |
| `frontier.log(...args)` | — | Records a log entry for the Mod Manager (last 200 per runtime) |

Invalid arguments are rejected with `invalid_arguments` (helpers throw an `Error` whose `.code` is set). Host failures (for example an unknown enemy) reject with `host_error` and a reason.

### Events from the game

| Event | Payload |
|---|---|
| `game:start` | `{ wave, credits, rules }` |
| `tower:placed` | `{ kind, x, y, entityId }` (`entityId` is the weapon id for turrets) |
| `tower:upgraded` | `{ x, y, entityId, structureKind }` |
| `enemy:spawned` | `{ x, y, boss }` |
| `enemy:killed` | `{ enemyType, x, y, reward, boss, sourceWeaponId? }` |
| `wave:start` | `{ wave }` |
| `wave:clear` | `{ wave, bonus }` |
| `game:over` | `{ victory }` |

Events are JSON-cloneable plain objects; scripts should treat them as read-only input.

### Runtime lifecycle and security limits

1. On game start, `GameSession` collects installed mods with scripts and sends them to a **Web Worker** created from a Blob URL (`ScriptRuntime`). The worker evaluates scripts in a private global scope with only `frontier` provided by the runtime — no engine objects or simulator internals are exposed to scripts directly.
2. Privileged operations are asynchronous RPC messages validated on the main thread by `GameApi` (permission check, argument validation, bounding), then executed through the `ScriptHost` against the simulation.
3. Scripts are never run on the rendering thread in Worker mode. Loading, dispatch and RPC handling are asynchronous.
4. Errors: syntax/load failures produce `script_load`; thrown errors and rejected handler promises produce `script_runtime`; missing permissions produce `permission_denied`. Diagnostics include mod id, script path and stack where available. A failing script does not crash the game or other mods.
5. `ScriptRuntime.dispose()` posts a dispose message, terminates the worker, revokes the Blob URL and clears handlers; it runs when the game session ends.
6. If `Worker` or Blob URLs are unavailable (some test environments or hardened CSPs), the runtime falls back to an **inline compatibility executor** on the page thread and emits a warning diagnostic. Inline mode provides **no isolation** and can block rendering if a script loops; in production browsers Worker mode is used. CSP must allow `worker-src blob:` and script evaluation inside the worker (`script-src` permitting the worker's `new Function`/eval).
7. **Web Workers are not a complete security sandbox.** They isolate scripts from the DOM and the rendering thread, but scripts still share the origin's CPU, memory and browser process, can perform network requests allowed by CORS/CSP, and can consume unbounded CPU or memory. Only install scripts you trust.

Scripts are stored with their mod package and re-hydrated from cached bytes on launch; updates require inspection and security acknowledgement again.

---


### Persistent research stages in mods

Mods can ship `Research/stages/*.json` (or any file under `Research/` with a `stage` definition). A stage is validated by the shared schema and registered through the normal loader, which stamps `community` or `custom` origin from the trusted package — never from the JSON. Identifiers must be namespaced (`community:…` / `custom:…`), `icon` is mandatory, `cost` is a non-negative integer number of research points, and `effects` must use supported domains and types:

```json
{
  "id": "community:crystal-logistics",
  "kind": "stage",
  "name": "Crystal Logistics",
  "description": "Refined crystal handling improves resource yield.",
  "icon": "Assets/Icons/crystal.png",
  "category": "resources",
  "cost": 2,
  "prerequisites": ["core:field-refining"],
  "effects": [
    { "type": "yield", "domain": "resources", "value": 12, "unit": "percent" }
  ],
  "positionHint": { "preferredDirection": 0.5, "preferredBranch": "resources" },
  "assets": { "icon": "Assets/Icons/crystal.png" }
}
```

- **Domains:** `towers`, `walls`, `traps`, `weapons`, `projectiles`, `resources`, `vehicles`, `terrain`, `environment`, `abilities`, `general`.
- **Effect types:** `damage`, `range`, `fireRate`, `cost`, `hp`, `armorPen`, `splash`, `projectileSpeed`, `burn`, `slow`, `movement`, `yield`, `capacity`, `ability`.
- **Units:** `percent` (additive percentage), `flat` (additive scalar) or `multiplier` (multiplicative). Multiple stages stack deterministically by stage id.
- **Prerequisites** may reference core stages, stages from the same mod, or stages from installed declared dependencies. Missing prerequisites or circular chains mark the affected stages unavailable and report diagnostics; they are never silently removed.
- **Layout:** the tree layout is generated at runtime with the same deterministic radial algorithm used by Mod Studio's preview. Each mod with research gets its own region around the central hub; mods without research occupy none.
- **Mod Studio:** the **Research tree** tab includes a *Persistent research stages* editor (identity, mandatory icon or uploaded asset, category, RP cost, prerequisite picker, structured effects editor, optional layout hints) and a live procedural preview. Export and installation use the existing package pipeline.
- **Player progression events:** subscribe with `frontier.on('player:level-up', …)`, `player:experience`, `player:achievement`, and `research:unlocked` (requires the `events` permission). Payloads contain plain data such as `{ gained, totalExperience, level }` or `{ researchId }`.
- **Reward safety:** mod scripts cannot grant experience or overwrite level, XP, research points or unlocks directly. They can read `frontier.player.getInfo()` and request stage unlocks only through the normal `frontier.research.unlock()` permission and point validation.

## 8. Mod Studio

Open **Main menu → Mod Studio** (or Pause menu → Mod Studio, or Mod Manager → Open Mod Studio).

- **Mod details** — id (`custom:` namespace), name, version, author, description, license, game version, repository.
- **Towers** — visual editor: name/description, custom icon/texture upload, damage, range, fire rate, cost, armour penetration, weapon family, targeting behaviour, anti-air flag, line-of-sight flag, projectile selection, upgrade path, research requirement and special abilities.
- **Enemies** — health, speed, armour, bounty, base damage, attack interval/range, size, wall damage, threat, air/saboteur flags, custom images.
- **Research tree** — create research technologies (cost/level effect, prerequisites, affected weapons) and visual trees: add nodes, drag them on the grid canvas, connect branches by choosing prerequisite technologies (drawn as lines), set research costs, preview the tree, remove nodes.
- **Assets** — import PNG/JPEG/SVG files (validated previews, sanitisation notices, dimensions/size, content hash, remove clears entity references).
- **Export & install** — live validation, **Download package** (`.frontier-mod.json`, containing `manifest.json`, standard domain JSON and assets), or **Install now as custom content** after acknowledging the notice. Exporting/creating towers records creation achievements (`First Custom Tower`, `Tower Architect`); installing a community mod does **not** count as creating one.

Everything produced by the Studio uses the same JSON schemas, checksums and `ContentLoader`/`ContentRegistry` pipeline as external mods. Exported packages can be imported through **Mod Manager → Add content → Import Mod Studio package**. Installing a Mod Studio package gives entities trusted `custom` origin; installing the same package from an external URL gives `community` origin.

Custom towers created in the Studio appear in-game under **Build → Mod towers** (and are placeable/upgradable with the normal turret flow) once installed. Their `defaultPolicy` field controls default targeting; custom textures/icons are applied by the renderer.

---

## 9. Achievements

The existing lifelong profile (`frontier-lifetime-v1`) tracks custom and community tower activity via `CustomTowerTracker` (`src/Game/Achievements/CustomTowerTracker.ts`), which resolves tower origin from the registry and subscribes to simulation lifecycle events rather than individual managers:

- **First Custom Tower** — create a custom tower in the Mod Studio
- **Field Test** — place a custom tower
- **Custom Calibration** — upgrade a custom tower
- **Bespoke Firepower** — defeat an enemy with a custom tower
- **Home-Grown Defence** — complete a match with a custom tower in play
- **Tower Architect** — create 3 unique custom towers
- **Community Defender** — use 3 different community towers

Unique id lists are de-duplicated, so re-registration, reloads and repeated installs never inflate creation counts. Kill counts accumulate.

---

## 10. Diagnostics reference

| Code | Meaning |
|---|---|
| `invalid_json` / `malformed_json` | Malformed JSON in a file/manifest |
| `invalid_id` | Identifier is not `namespace:local` |
| `schema` | Domain schema violation or malformed package/URL |
| `duplicate_id` | Identifier already registered or supplied twice |
| `origin_spoof` | Definition declared an `origin` field; it was ignored |
| `missing_dependency` / `dependency_cycle` / `mod_conflict` / `presence_conflict` | Dependency/conflict resolution problems |
| `version_incompatible` | Mod/pack requires a different/incompatible game version or mod version |
| `invalid_reference` | Cross-domain reference points at a missing entity |
| `missing_asset` | Declared asset file is absent or missing from cache |
| `unsupported_asset` / `asset_invalid` / `asset_too_large` | Asset format/size/content validation failure |
| `checksum_missing` / `checksum_mismatch` / `size_mismatch` | Integrity verification failures |
| `script_load` / `script_runtime` | Script syntax/load or runtime failure |
| `permission_denied` | Script called an API without the required permission |
| `network_error` / `invalid_url` / `timeout` | Fetch failures, unsupported URLs, CORS |
| `storage_error` | Browser storage/quota failure |
| `removal_blocked` | Removing a mod would break dependants, modpacks or a saved game |
| `registration_failed` / `transaction_aborted` | Atomic install/update failed and was rolled back |
| `security_ack` | Install attempted without acknowledging the security notice |

Saved-game references are checked on removal: turret weapon/frame/modifier ids, trap types, live enemies and the spawn queue. Removing content a save uses is blocked unless the user explicitly confirms **Remove anyway**.

---

## 11. Developer notes

- Run `npm test` (Vitest) — suites cover content loading/validation, assets, integrity, mods/modpacks, script runtime, Mod Studio, achievement tracking and the existing simulation tests.
- `npm run typecheck` / `npm run build` type-check and build the static bundle; core JSON is inlined by Vite.
- Key modules:
  - `src/Game/Content/*` — entity architecture
  - `src/Game/Assets/*`, `src/Game/Security/*`, `src/Game/Storage/*` — validation, caching, hashing, persistence
  - `src/Game/Mods/*` — manifests, providers, inspection, install/update/remove, modpacks, history
  - `src/Game/ModRuntime/*` — `GameApi`, worker source, `ScriptRuntime`, diagnostics
  - `src/Game/ModStudio/*` — draft editors, exporters, package encoding
  - `src/Game/Achievements/*` — custom tower achievement bridge
  - `src/Game/bootstrap.ts` — app composition root (`getModManager`, `initializeModSystem`)
  - `src/ui/ModManager.tsx`, `src/ui/ModStudio.tsx` — management/creation UI
- Out of scope for now: multiplayer networking and community server registries; monetisation.

## 12. Career compatibility and community content

Career mode shares the same weapon, enemy, research and world definitions as Arcade, but layers colony rules on top. Mods are never blocked merely because they may affect balance.

### Weapon metadata

A registered tower weapon may declare optional Career metadata in its definition JSON:

```json
{
  "id": "community:my-tower",
  "kind": "weapon",
  "category": "Electro-Weapons",
  "careerCompatible": true
}
```

- Core and custom weapons normally belong to a core Career category (Ballistics, Electro-Weapons, Wind, Archery, Explosives, Anti-Air, Energy, Cryogenic, Thermal, Chemical, Kinetic).
- Community/mod weapons appear in Career's Build panel and are detected automatically from the content registry. If `careerCompatible: true` is declared they are tagged **Career-compatible**; otherwise they are tagged **Unverified**.
- Every Career weapon list and the Build panel display the warning: *"Community modification detected. This content may affect Career balance or progression. Some modifications may introduce unintended advantages or disrupt the intended gameplay experience."*
- Mod weapons are not required to have a Career manufacturing recipe. In Career they can be placed directly (stock is not consumed) but they still cannot bypass the placement tutorial.

### Career research effects

Persistent research stages extend the existing stage schema with career effect types and domains accepted by the validator (see `src/Game/Content/schemas.ts`). Examples:

```json
{
  "type": "powerGeneration",
  "domain": "energy",
  "value": 25,
  "unit": "percent"
}
```

Career bonus types: `extractionSpeed`, `extractionYield`, `carryCapacity`, `travelSpeed`, `automation` (flat), `productionSpeed`, `materialEfficiency`, `productionCapacity`, `powerGeneration`, `powerStorage`, `powerEfficiency`, `storageCapacity`, `waterEfficiency`, `salvageYield`, `sellBonus`, `importDiscount`, `operatingCost`, `constructionSpeed`, `floorEfficiency`, `researchSpeed` and `weaponUnlock` (with `target` set to the full weapon id, e.g. `core:flamethrower`). Domains: `colony`, `extraction`, `logistics`, `industry`, `energy`, `defence`, `water`, `salvage`, `finance`. Defence stages may keep using the `towers` domain so their damage/fire-rate/range effects apply in every mode.

### Challenges

Challenge content lives in `src/Game/Career/data/challenges.json` and is loaded through `loadChallengeFile` in `src/Game/Career/challenges.ts`. Validation reports missing ids, duplicate ids, missing/empty conditions, unsupported condition types or operators, malformed groups and malformed rewards as structured diagnostics; valid definitions continue to load. See the README's **Career data formats** section for the schema. Challenge evaluation is event-driven: gameplay systems mutate authoritative Career state and publish events; the evaluator checks definitions after each batch, and historical state transitions (deficit/recovery counts) are persisted so recovery challenges cannot be satisfied by merely checking a current balance.
