import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { getModManager } from '../../Game/bootstrap';
import { ORIGIN_LABELS, type ContentOrigin } from '../../Game/Content/ContentOrigin';
import { coreRegistry } from '../../Game/Content/coreContent';
import type { ContentDiagnostic } from '../../Game/Content/ContentDiagnostics';
import type { ContentDomain } from '../../Game/Content/domainTypes';
import { DOMAIN_LABELS } from '../../Game/Content/domainTypes';
import { mimeForFormat, type AssetFormat } from '../../Game/Assets/AssetValidator';
import { bytesToBase64 } from '../../Game/Security/Bytes';
import { decodeModPackage } from '../../Game/ModStudio/ModExporter';
import type { InspectionIssue, ModInspection, ModpackInspection } from '../../Game/Mods/ModInspection';
import { SECURITY_NOTICE } from '../../Game/Mods/ModInspection';
import type { InstalledModpackRecord, InstalledModRecord } from '../../Game/Mods/ModRegistry';
import type { ModManager as ModManagerApi, ModOperationResult } from '../../Game/Mods/ModManager';
import { IconCheck, IconClose, IconInfo, IconShield, IconTrash, IconWarning } from '../common/icons';

// ---------------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------------

function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  if (n < 1024) return `${Math.round(n)} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function shortHash(value: string | null | undefined): string {
  if (!value) return '—';
  const hex = value.replace(/^sha256:/, '');
  return `${hex.slice(0, 12)}…${hex.slice(-6)}`;
}

function formatTimestamp(ts: number): string {
  try {
    return new Date(ts).toLocaleString();
  } catch {
    return String(ts);
  }
}

function imageDataUrl(format: AssetFormat | null, bytes: Uint8Array | undefined): string | null {
  if (!format || !bytes || bytes.byteLength === 0) return null;
  return `data:${mimeForFormat(format)};base64,${bytesToBase64(bytes)}`;
}

function originLabel(origin: 'community' | 'custom' | ContentOrigin): string {
  return ORIGIN_LABELS[origin];
}

function statusBadge(ok: boolean, okText: string, badText: string) {
  return (
    <span className={`mm-badge ${ok ? 'ok' : 'bad'}`}>
      {ok ? <IconCheck size={12} /> : <IconWarning size={12} />}
      {ok ? okText : badText}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Shared inspection renderers
// ---------------------------------------------------------------------------

function IssueList({ issues }: { issues: InspectionIssue[] }) {
  if (issues.length === 0) return null;
  return (
    <ul className="mm-issues">
      {issues.map((issue, index) => (
        <li key={`${issue.code}-${index}`} className={`mm-issue ${issue.severity}`}>
          <span className="mm-issue-dot" aria-hidden="true" />
          <span>
            <b>
              {issue.severity === 'error' ? 'Error' : issue.severity === 'warning' ? 'Warning' : 'Info'}
              {issue.code ? ` · ${issue.code}` : ''}
              {issue.modId ? ` · ${issue.modId}` : ''}:
            </b>{' '}
            {issue.message}
          </span>
        </li>
      ))}
    </ul>
  );
}

function ModInspectionDetails({ inspection, showIdentity = true }: { inspection: ModInspection; showIdentity?: boolean }) {
  const m = inspection.manifest;
  const assetBytes = new Map<string, Uint8Array>();
  for (const file of inspection.files) {
    if (file.role === 'asset' && file.bytes) assetBytes.set(file.path, file.bytes);
  }
  return (
    <div className="mm-inspect-details">
      {showIdentity && (
        <>
          <div className="mm-inspect-title">
            <div>
              <h3>{m.name}</h3>
              <p className="mm-id">
                {m.id} · v{m.version} · {m.author}
              </p>
            </div>
            <div className="mm-badges">
              <span className={`mm-badge origin-${inspection.origin}`}>{originLabel(inspection.origin)}</span>
              {inspection.optional && <span className="mm-badge">Optional</span>}
              {statusBadge(inspection.gameCompatible, 'Game compatible', 'Incompatible game version')}
              {statusBadge(inspection.manifestChecksumValid, 'Manifest checksum verified', 'Manifest checksum failed')}
            </div>
          </div>
          <p className="mm-desc">{m.description || 'No description provided.'}</p>
          <dl className="mm-dl">
            <div>
              <dt>Source</dt>
              <dd className="mm-mono mm-break">{inspection.displaySource}</dd>
            </div>
            <div>
              <dt>Provider</dt>
              <dd>{inspection.providerId}</dd>
            </div>
            <div>
              <dt>Game version</dt>
              <dd>
                requires {m.gameVersion} · running {inspection.gameVersion}
              </dd>
            </div>
            <div>
              <dt>License</dt>
              <dd>{m.license ?? 'Not specified'}</dd>
            </div>
            <div>
              <dt>Manifest checksum</dt>
              <dd className="mm-mono">{shortHash(inspection.manifestChecksum)}</dd>
            </div>
            <div>
              <dt>Declared checksum</dt>
              <dd className="mm-mono">{inspection.declaredManifestChecksum ? shortHash(inspection.declaredManifestChecksum) : 'Missing'}</dd>
            </div>
            {inspection.pinnedChecksum && (
              <div>
                <dt>Modpack pin</dt>
                <dd className="mm-mono">
                  {shortHash(inspection.pinnedChecksum)} · {inspection.pinValid ? 'matched' : 'MISMATCH'}
                </dd>
              </div>
            )}
            <div>
              <dt>Content fingerprint</dt>
              <dd className="mm-mono mm-break">{inspection.fingerprint}</dd>
            </div>
            <div>
              <dt>Download / assets</dt>
              <dd>
                {formatBytes(inspection.totalDownloadBytes)} total · {formatBytes(inspection.totalAssetBytes)} assets
              </dd>
            </div>
          </dl>
        </>
      )}

      {inspection.issues.length > 0 && (
        <section className="mm-section">
          <h4>Verification results ({inspection.issues.length})</h4>
          <IssueList issues={inspection.issues} />
        </section>
      )}

      <section className="mm-section">
        <h4>Entity definitions ({inspection.entities.length})</h4>
        {inspection.entities.length === 0 ? (
          <p className="mm-muted">This package does not declare any entity definitions.</p>
        ) : (
          <ul className="mm-entity-list">
            {inspection.entities.map((e, i) => (
              <li key={`${e.id}-${i}`} className={e.valid ? '' : 'invalid'}>
                <div className="mm-entity-main">
                  <b>{e.name || '(unnamed)'}</b>
                  <span className="mm-mono">{e.id}</span>
                </div>
                <div className="mm-badges">
                  <span className="mm-badge">{DOMAIN_LABELS[e.domain as ContentDomain] ?? e.domain}</span>
                  <span className="mm-badge">{e.kind}</span>
                  {statusBadge(e.valid, 'Valid', 'Invalid')}
                </div>
                {e.description && <p className="mm-entity-desc">{e.description}</p>}
                {e.issues.length > 0 && <p className="mm-error-text">{e.issues.join('; ')}</p>}
                {e.references.length > 0 && (
                  <p className="mm-refs">
                    References:{' '}
                    {e.references.map((r) => (
                      <span key={`${r.field}-${r.id}`} className="mm-chip">
                        {r.field} → {r.id}
                      </span>
                    ))}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
        <p className="mm-muted">
          Custom towers: {inspection.entities.filter((e) => e.domain === 'towers' && e.kind === 'weapon').length} · Custom enemies: {inspection.entities.filter((e) => e.domain === 'enemies').length} · Research
          definitions: {inspection.entities.filter((e) => e.domain === 'research').length}
        </p>
      </section>

      <section className="mm-section">
        <h4>Custom assets ({inspection.assets.length})</h4>
        {inspection.assets.length === 0 ? (
          <p className="mm-muted">No image assets. Procedural game artwork is used as a fallback.</p>
        ) : (
          <ul className="mm-asset-list">
            {inspection.assets.map((a) => {
              const url = imageDataUrl(a.format, assetBytes.get(a.path));
              return (
                <li key={a.path} className={a.valid ? '' : 'invalid'}>
                  <div className="mm-asset-preview">{url ? <img src={url} alt="" /> : <IconWarning size={18} />}</div>
                  <div className="mm-asset-info">
                    <b className="mm-mono">{a.path}</b>
                    <span>
                      {a.format ?? 'unknown'} · {a.width ?? '?'}×{a.height ?? '?'} · {formatBytes(a.size)}
                      {a.sanitized ? ' · SVG sanitised' : ''}
                    </span>
                    <span className="mm-mono mm-muted">sha256 {shortHash(a.sha256)}</span>
                    {a.referencedBy.length > 0 && <span className="mm-refs">Used by {a.referencedBy.join(', ')}</span>}
                    {a.issues.length > 0 && <span className="mm-error-text">{a.issues.join('; ')}</span>}
                  </div>
                  <div className="mm-badges">{statusBadge(a.valid, 'Valid', 'Invalid')}</div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="mm-section">
        <h4>Script files ({inspection.scripts.length})</h4>
        {inspection.scripts.length === 0 ? (
          <p className="mm-muted">No executable scripts. This package only introduces declarative JSON content and assets.</p>
        ) : (
          <ul className="mm-script-list">
            {inspection.scripts.map((s) => (
              <li key={s.path}>
                <div className="mm-entity-main">
                  <b className="mm-mono">{s.path}</b>
                  <span>{formatBytes(s.size)}</span>
                </div>
                <div className="mm-badges">
                  {statusBadge(s.checksumStatus === 'verified', 'Checksum verified', `Checksum ${s.checksumStatus}`)}
                  {s.permissions.length === 0 ? <span className="mm-badge">No permissions</span> : s.permissions.map((p) => <span key={p} className="mm-badge perm">{p}</span>)}
                </div>
                <span className="mm-mono mm-muted">sha256 {shortHash(s.sha256)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mm-section">
        <h4>Requested capabilities and permissions</h4>
        {inspection.permissions.length === 0 ? (
          <p className="mm-muted">No privileged capabilities requested.</p>
        ) : (
          <div className="mm-chip-row">
            {inspection.permissions.map((p) => (
              <span key={p} className="mm-chip perm">
                {p}
              </span>
            ))}
          </div>
        )}
        {(m.dependencies.length > 0 || m.optionalDependencies.length > 0 || m.incompatibilities.length > 0 || m.repository) && (
          <dl className="mm-dl compact">
            {m.dependencies.length > 0 && (
              <div>
                <dt>Required dependencies</dt>
                <dd>
                  {m.dependencies.map((d) => (
                    <span key={d.id} className="mm-chip">
                      {d.id}
                      {d.version ? ` ${d.version}` : ''}
                    </span>
                  ))}
                </dd>
              </div>
            )}
            {m.optionalDependencies.length > 0 && (
              <div>
                <dt>Optional dependencies</dt>
                <dd>
                  {m.optionalDependencies.map((d) => (
                    <span key={d.id} className="mm-chip">
                      {d.id}
                      {d.version ? ` ${d.version}` : ''}
                    </span>
                  ))}
                </dd>
              </div>
            )}
            {m.incompatibilities.length > 0 && (
              <div>
                <dt>Incompatibilities</dt>
                <dd>
                  {m.incompatibilities.map((d) => (
                    <span key={d.id} className="mm-chip warn">
                      {d.id}
                      {d.version ? ` ${d.version}` : ''}
                    </span>
                  ))}
                </dd>
              </div>
            )}
            {m.repository && (
              <div>
                <dt>Repository</dt>
                <dd className="mm-break">{m.repository}</dd>
              </div>
            )}
          </dl>
        )}
      </section>
    </div>
  );
}

function ModpackInspectionDetails({ inspection }: { inspection: ModpackInspection }) {
  const pack = inspection.pack;
  return (
    <div className="mm-inspect-details">
      <div className="mm-inspect-title">
        <div>
          <h3>{pack.name}</h3>
          <p className="mm-id">
            {pack.id} · v{pack.version} · {pack.author ?? 'Unknown author'}
          </p>
        </div>
        <div className="mm-badges">
          <span className="mm-badge origin-community">Modpack</span>
          {statusBadge(inspection.gameCompatible, 'Game compatible', 'Incompatible game version')}
          {statusBadge(inspection.checksumValid, 'Modpack checksum verified', 'Modpack checksum failed')}
        </div>
      </div>
      <p className="mm-desc">{pack.description || 'No description provided.'}</p>
      <dl className="mm-dl">
        <div>
          <dt>Source</dt>
          <dd className="mm-mono mm-break">{inspection.displaySource}</dd>
        </div>
        <div>
          <dt>Game version</dt>
          <dd>
            requires {pack.gameVersion} · running {inspection.gameVersion}
          </dd>
        </div>
        <div>
          <dt>Modpack checksum</dt>
          <dd className="mm-mono">{shortHash(inspection.packChecksum)}</dd>
        </div>
        <div>
          <dt>Declared checksum</dt>
          <dd className="mm-mono">{inspection.declaredChecksum ? shortHash(inspection.declaredChecksum) : 'Missing'}</dd>
        </div>
        <div>
          <dt>Resolved content fingerprint</dt>
          <dd className="mm-mono mm-break">{inspection.fingerprint}</dd>
        </div>
        <div>
          <dt>Resolved contents</dt>
          <dd>
            {inspection.mods.length} mods ({inspection.requiredModIds.length} required, {inspection.optionalModIds.length} optional) · {formatBytes(inspection.totalDownloadBytes)} download ·{' '}
            {formatBytes(inspection.totalAssetBytes)} assets
          </dd>
        </div>
      </dl>

      {inspection.issues.length > 0 && (
        <section className="mm-section">
          <h4>Pack verification results ({inspection.issues.length})</h4>
          <IssueList issues={inspection.issues} />
        </section>
      )}

      <section className="mm-section">
        <h4>Resolved mods ({inspection.mods.length})</h4>
        <p className="mm-muted">Every mod below was fetched and inspected from its pinned source. Expand a mod to review its complete definitions, assets, scripts, permissions and checksum results.</p>
        <div className="mm-pack-mods">
          {inspection.mods.map((mod) => (
            <details key={mod.manifest.id} className="mm-pack-mod" open={inspection.mods.length <= 2}>
              <summary>
                <span>
                  <b>{mod.manifest.name}</b> <span className="mm-mono">v{mod.manifest.version}</span>
                  {mod.optional && <span className="mm-badge">Optional</span>}
                </span>
                <span className="mm-badges">
                  {statusBadge(mod.canInstall, 'Ready', 'Has errors')}
                  <span className="mm-muted">{formatBytes(mod.totalDownloadBytes)}</span>
                </span>
              </summary>
              <ModInspectionDetails inspection={mod} showIdentity={false} />
            </details>
          ))}
        </div>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Installed content
// ---------------------------------------------------------------------------

function InstalledModCard({
  mod,
  busy,
  onUpdate,
  onRequestRemove,
  confirmRemove,
  onCancelRemove,
  blocked,
  onForceRemove,
  onClearBlocked,
}: {
  mod: InstalledModRecord;
  busy: string | null;
  onUpdate: (id: string) => void;
  onRequestRemove: (id: string) => void;
  confirmRemove: boolean;
  onCancelRemove: () => void;
  blocked: string[] | null;
  onForceRemove: (id: string) => void;
  onClearBlocked: () => void;
}) {
  const id = mod.manifest.id;
  return (
    <article className="mm-card">
      <header className="mm-card-head">
        <div>
          <h3>
            {mod.manifest.name} <span className="mm-badge version">v{mod.manifest.version}</span>
          </h3>
          <p className="mm-id">
            {id} · by {mod.manifest.author}
          </p>
        </div>
        <div className="mm-badges">
          <span className={`mm-badge origin-${mod.origin}`}>{originLabel(mod.origin)}</span>
          {statusBadge(mod.integrity === 'verified', 'Integrity verified', 'Integrity unverified')}
        </div>
      </header>
      {mod.manifest.description && <p className="mm-desc">{mod.manifest.description}</p>}
      <dl className="mm-dl compact">
        <div>
          <dt>Source</dt>
          <dd className="mm-mono mm-break">{mod.sourceUrl}</dd>
        </div>
        <div>
          <dt>Installed</dt>
          <dd>{formatTimestamp(mod.updatedAt || mod.installedAt)}</dd>
        </div>
        <div>
          <dt>Fingerprint</dt>
          <dd className="mm-mono" title={mod.fingerprint}>
            {shortHash(mod.fingerprint)}
          </dd>
        </div>
        <div>
          <dt>Inventory</dt>
          <dd>
            {mod.entities.length} entities · {mod.assets.length} assets · {mod.scripts.length} scripts
          </dd>
        </div>
      </dl>
      {mod.manifest.license && (
        <p className="mm-muted">
          License: {mod.manifest.license}
          {mod.manifest.repository ? ` · ${mod.manifest.repository}` : ''}
        </p>
      )}
      {mod.manifest.scripts.length > 0 && (
        <div className="mm-section tight">
          <h4>Script capabilities</h4>
          <div className="mm-chip-row">
            {Array.from(new Set(mod.manifest.scripts.flatMap((s) => s.permissions))).map((p) => (
              <span key={p} className="mm-chip perm">
                {p}
              </span>
            ))}
          </div>
        </div>
      )}
      {blocked && (
        <div className="mm-blocked" role="alert">
          <b>Removal blocked</b>
          <ul>
            {blocked.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
          <p>Removing this mod would invalidate content that depends on it. You can remove it anyway, but affected mods, modpacks or saved games may stop working.</p>
          <div className="btn-row">
            <button type="button" className="btn danger small" onClick={() => onForceRemove(id)} disabled={busy !== null}>
              Remove anyway
            </button>
            <button type="button" className="btn ghost small" onClick={onClearBlocked}>
              Keep mod
            </button>
          </div>
        </div>
      )}
      <div className="mm-actions">
        {mod.origin === 'community' && (
          <button type="button" className="btn secondary small" onClick={() => onUpdate(id)} disabled={busy !== null}>
            {busy === `update:${id}` ? 'Updating…' : 'Update from source'}
          </button>
        )}
        {confirmRemove ? (
          <>
            <button type="button" className="btn danger small" onClick={() => onRequestRemove(id)} disabled={busy !== null}>
              Confirm remove
            </button>
            <button type="button" className="btn ghost small" onClick={onCancelRemove} disabled={busy !== null}>
              Cancel
            </button>
          </>
        ) : (
          <button type="button" className="btn ghost small" onClick={() => onRequestRemove(id)} disabled={busy !== null}>
            <IconTrash size={14} /> Remove
          </button>
        )}
      </div>
      <details className="mm-details">
        <summary>Inspect installed entities, assets, scripts and checksums</summary>
        <div className="mm-section">
          <h4>Entities ({mod.entities.length})</h4>
          {mod.entities.length === 0 ? (
            <p className="mm-muted">No entities.</p>
          ) : (
            <ul className="mm-entity-list">
              {mod.entities.map((e) => (
                <li key={e.id}>
                  <div className="mm-entity-main">
                    <b>{e.name}</b>
                    <span className="mm-mono">{e.id}</span>
                  </div>
                  <div className="mm-badges">
                    <span className="mm-badge">{DOMAIN_LABELS[e.domain] ?? e.domain}</span>
                    <span className="mm-badge">{e.kind}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="mm-section">
          <h4>Assets ({mod.assets.length})</h4>
          {mod.assets.length === 0 ? (
            <p className="mm-muted">No custom assets.</p>
          ) : (
            <ul className="mm-asset-list">
              {mod.assets.map((a) => {
                const url = imageDataUrl(a.format, mod.packageFiles[a.path]);
                return (
                  <li key={a.path}>
                    <div className="mm-asset-preview">{url ? <img src={url} alt="" /> : <IconWarning size={18} />}</div>
                    <div className="mm-asset-info">
                      <b className="mm-mono">{a.path}</b>
                      <span>
                        {a.format ?? 'unknown'} · {formatBytes(a.size)}
                      </span>
                      <span className="mm-mono mm-muted">sha256 {shortHash(a.sha256)}</span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <div className="mm-section">
          <h4>Scripts ({mod.scripts.length})</h4>
          {mod.scripts.length === 0 ? (
            <p className="mm-muted">No scripts.</p>
          ) : (
            <ul className="mm-script-list">
              {mod.scripts.map((s) => (
                <li key={s.path}>
                  <div className="mm-entity-main">
                    <b className="mm-mono">{s.path}</b>
                    <span>{formatBytes(s.size)}</span>
                  </div>
                  <div className="mm-badges">
                    {s.permissions.length === 0 ? <span className="mm-badge">No permissions</span> : s.permissions.map((p) => <span key={p} className="mm-chip perm">{p}</span>)}
                  </div>
                  <span className="mm-mono mm-muted">sha256 {shortHash(s.sha256)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="mm-section">
          <h4>Checksums</h4>
          <dl className="mm-dl compact">
            <div>
              <dt>Manifest</dt>
              <dd className="mm-mono mm-break">{mod.manifestChecksum}</dd>
            </div>
            <div>
              <dt>Content fingerprint</dt>
              <dd className="mm-mono mm-break">{mod.fingerprint}</dd>
            </div>
            <div>
              <dt>Files</dt>
              <dd>
                {mod.files.length} files · {mod.files.filter((f) => f.role === 'entity').length} entity JSON · {mod.files.filter((f) => f.role === 'asset').length} assets
              </dd>
            </div>
          </dl>
        </div>
      </details>
    </article>
  );
}

function InstalledPackCard({ pack, busy, onRemove }: { pack: InstalledModpackRecord; busy: string | null; onRemove: (id: string) => void }) {
  return (
    <article className={`mm-card ${pack.broken ? 'broken' : ''}`}>
      <header className="mm-card-head">
        <div>
          <h3>
            {pack.pack.name} <span className="mm-badge version">v{pack.pack.version}</span>
          </h3>
          <p className="mm-id">
            {pack.pack.id} · modpack · {pack.modIds.length} mods
          </p>
        </div>
        <div className="mm-badges">
          <span className="mm-badge origin-community">Modpack</span>
          {statusBadge(pack.integrity === 'verified' && !pack.broken, 'Integrity verified', pack.broken ? 'Broken — referenced mod removed' : 'Integrity unverified')}
        </div>
      </header>
      {pack.pack.description && <p className="mm-desc">{pack.pack.description}</p>}
      <dl className="mm-dl compact">
        <div>
          <dt>Source</dt>
          <dd className="mm-mono mm-break">{pack.sourceUrl}</dd>
        </div>
        <div>
          <dt>Installed</dt>
          <dd>{formatTimestamp(pack.installedAt)}</dd>
        </div>
        <div>
          <dt>Checksum</dt>
          <dd className="mm-mono">{shortHash(pack.checksum)}</dd>
        </div>
        <div>
          <dt>Fingerprint</dt>
          <dd className="mm-mono mm-break">{pack.fingerprint}</dd>
        </div>
      </dl>
      <div className="mm-chip-row">
        {pack.modIds.map((id) => (
          <span key={id} className="mm-chip">
            {id}
          </span>
        ))}
      </div>
      <div className="mm-actions">
        <button type="button" className="btn ghost small" onClick={() => onRemove(pack.pack.id)} disabled={busy !== null}>
          <IconTrash size={14} /> Remove modpack record
        </button>
      </div>
    </article>
  );
}

// ---------------------------------------------------------------------------
// History + diagnostics
// ---------------------------------------------------------------------------

function HistoryList({ entries }: { entries: ReturnType<ModManagerApi['listHistory']> }) {
  if (entries.length === 0) return <p className="mm-muted">No installation history yet. Installing, updating or removing content records an entry here.</p>;
  return (
    <ol className="mm-history">
      {entries
        .slice()
        .reverse()
        .map((entry, index) => (
          <li key={`${entry.id}-${entry.at}-${index}`} className={`mm-history-row action-${entry.action}`}>
            <div className="mm-history-head">
              <span className={`mm-badge action-${entry.action}`}>{entry.action}</span>
              <b>{entry.id}</b>
              <span className="mm-mono">v{entry.version}</span>
              <span className="mm-muted">{formatTimestamp(entry.at)}</span>
              {statusBadge(entry.integrity === 'verified', 'Verified', entry.integrity === 'failed' ? 'Failed' : 'Unverified')}
            </div>
            <dl className="mm-dl compact">
              <div>
                <dt>Source</dt>
                <dd className="mm-mono mm-break">{entry.source}</dd>
              </div>
              <div>
                <dt>Fingerprint</dt>
                <dd className="mm-mono mm-break">{entry.fingerprint}</dd>
              </div>
              <div>
                <dt>Manifest checksum</dt>
                <dd className="mm-mono mm-break">{entry.manifestChecksum ?? '—'}</dd>
              </div>
              <div>
                <dt>Inventory</dt>
                <dd>
                  {entry.files.length} files · {entry.assets.length} assets · {entry.scripts.length} scripts
                </dd>
              </div>
            </dl>
            {(entry.scripts.length > 0 || entry.assets.length > 0) && (
              <details className="mm-details">
                <summary>Script and asset inventory</summary>
                {entry.scripts.length > 0 && (
                  <ul className="mm-script-list">
                    {entry.scripts.map((s) => (
                      <li key={s.path}>
                        <b className="mm-mono">{s.path}</b> <span className="mm-mono mm-muted">sha256 {shortHash(s.sha256)}</span>{' '}
                        <span className="mm-muted">permissions: {s.permissions.length > 0 ? s.permissions.join(', ') : 'none'}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {entry.assets.length > 0 && (
                  <ul className="mm-plain-list">
                    {entry.assets.map((a) => (
                      <li key={a.path}>
                        <span className="mm-mono">{a.path}</span> · {a.format} · {formatBytes(a.size)} · <span className="mm-mono">{shortHash(a.sha256)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </details>
            )}
          </li>
        ))}
    </ol>
  );
}

function DiagnosticRow({ d }: { d: ContentDiagnostic }) {
  return (
    <li className={`mm-diag ${d.severity}`}>
      <span className="mm-issue-dot" aria-hidden="true" />
      <div>
        <div>
          <b>{d.severity.toUpperCase()}</b> <span className="mm-mono">{d.code}</span>
          {d.modId && <span className="mm-badge">{d.modId}</span>}
          {d.domain && <span className="mm-badge">{d.domain}</span>}
          {d.origin && <span className="mm-badge">{originLabel(d.origin)}</span>}
        </div>
        <p>{d.message}</p>
        {(d.entityId || d.file) && (
          <p className="mm-mono mm-muted">
            {d.entityId ? `entity ${d.entityId}` : ''}
            {d.entityId && d.file ? ' · ' : ''}
            {d.file ? `file ${d.file}` : ''}
          </p>
        )}
      </div>
    </li>
  );
}

// ---------------------------------------------------------------------------
// Manager component
// ---------------------------------------------------------------------------

interface ModManagerProps {
  onClose: () => void;
  onOpenStudio?: () => void;
  inGame?: boolean;
  /** Renders the manager as a normal page section instead of a modal overlay. */
  embedded?: boolean;
}

type ManagerTab = 'installed' | 'add' | 'history' | 'diagnostics';

export function ModManager({ onClose, onOpenStudio, inGame = false, embedded = false }: ModManagerProps) {
  const manager = useMemo(() => getModManager(), []);
  const [, setTick] = useState(0);
  const refresh = useCallback(() => setTick((t) => t + 1), []);

  const [tab, setTab] = useState<ManagerTab>('installed');
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'good' | 'bad' | 'info'; text: string } | null>(null);

  const [sourceUrl, setSourceUrl] = useState('');
  const [sourceKind, setSourceKind] = useState<'mod' | 'modpack'>('mod');
  const [inspection, setInspection] = useState<ModInspection | ModpackInspection | null>(null);
  const [inspectIssues, setInspectIssues] = useState<InspectionIssue[]>([]);
  const [acknowledged, setAcknowledged] = useState(false);
  const [includeOptional, setIncludeOptional] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [blockedRemoval, setBlockedRemoval] = useState<{ id: string; blockers: string[] } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void manager
      .initialize()
      .then(() => {
        if (!cancelled) refresh();
      })
      .catch(() => undefined);
    const unsubscribe = manager.diagnostics.subscribe(() => refresh());
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [manager, refresh]);

  const inspectionKey = inspection
    ? inspection.kind === 'mod'
      ? `${inspection.manifest.id}@${inspection.manifest.version}:${inspection.fingerprint}`
      : `${inspection.pack.id}@${inspection.pack.version}:${inspection.fingerprint}`
    : '';
  // Any materially changed content requires a fresh security acknowledgement.
  useEffect(() => {
    setAcknowledged(false);
  }, [inspectionKey]);

  // Escape closes this overlay without also closing a pause menu behind it.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const inspectSource = async () => {
    const url = sourceUrl.trim();
    if (!url) {
      setInspectIssues([{ severity: 'error', code: 'invalid_url', message: 'Enter a manifest URL, modpack URL or GitHub repository URL.' }]);
      return;
    }
    setBusy('inspect');
    setNotice(null);
    setInspectIssues([]);
    setInspection(null);
    setIncludeOptional(false);
    try {
      const outcome = sourceKind === 'modpack' ? await manager.inspectModpack(url) : await manager.inspectMod(url);
      if (outcome.ok) setInspection(outcome.inspection);
      else setInspectIssues(outcome.issues);
    } catch (err) {
      setInspectIssues([{ severity: 'error', code: 'network_error', message: err instanceof Error ? err.message : String(err) }]);
    } finally {
      setBusy(null);
    }
  };

  const importPackageFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy('inspect');
    setNotice(null);
    setInspectIssues([]);
    setInspection(null);
    setIncludeOptional(false);
    try {
      if (file.size > 20 * 1024 * 1024) throw new Error('Package file is larger than 20 MB.');
      const decoded = decodeModPackage(await file.text());
      if (!decoded.ok || !decoded.files) {
        setInspectIssues(decoded.issues.map((message) => ({ severity: 'error' as const, code: 'invalid_package' as const, message })));
        return;
      }
      const outcome = await manager.inspectLocalFiles(decoded.files, { displaySource: file.name, sourceUrl: `local://${file.name}` });
      if (outcome.ok) setInspection(outcome.inspection);
      else setInspectIssues(outcome.issues);
    } catch (err) {
      setInspectIssues([{ severity: 'error', code: 'invalid_package', message: err instanceof Error ? err.message : String(err) }]);
    } finally {
      setBusy(null);
    }
  };

  const installCurrent = async () => {
    if (!inspection) return;
    setBusy('install');
    setNotice(null);
    setInspectIssues([]);
    try {
      let result: ModOperationResult;
      if (inspection.kind === 'mod') {
        result = await manager.install(inspection, { acknowledgeSecurity: acknowledged });
      } else {
        result = await manager.installPack(inspection, { acknowledgeSecurity: acknowledged, includeOptional });
      }
      if (result.ok) {
        const label = inspection.kind === 'mod' ? inspection.manifest.name : inspection.pack.name;
        setNotice({ tone: 'good', text: `${label} installed. Content fingerprint ${shortHash(result.fingerprint ?? inspection.fingerprint)}.` });
        setInspection(null);
        setSourceUrl('');
        setAcknowledged(false);
        setTab('installed');
      } else {
        setInspectIssues(
          result.issues.length > 0 ? result.issues : [{ severity: 'error', code: 'registration_failed', message: 'Installation failed; no content was changed.' }],
        );
        setNotice({ tone: 'bad', text: 'Installation failed. Existing content was left unchanged.' });
      }
    } catch (err) {
      setNotice({ tone: 'bad', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(null);
      refresh();
    }
  };

  const updateMod = async (id: string) => {
    setBusy(`update:${id}`);
    setNotice(null);
    try {
      const result = await manager.update(id);
      if (result.ok) setNotice({ tone: 'good', text: `Updated ${id}. Fingerprint ${shortHash(result.fingerprint)}.` });
      else setNotice({ tone: 'bad', text: `Update failed (${result.issues[0]?.message ?? 'unknown error'}). The previous version remains installed.` });
    } catch (err) {
      setNotice({ tone: 'bad', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(null);
      refresh();
    }
  };

  const requestRemove = async (id: string) => {
    setBusy(`remove:${id}`);
    setNotice(null);
    setBlockedRemoval(null);
    try {
      const result = await manager.remove(id);
      if (result.ok) {
        setNotice({ tone: 'good', text: `Removed ${id} and unregistered its content.` });
        setConfirmRemove(null);
      } else if (result.blocked) {
        setBlockedRemoval({ id, blockers: result.blockers ?? [] });
      } else {
        setNotice({ tone: 'bad', text: result.issues[0]?.message ?? 'Removal failed.' });
      }
    } catch (err) {
      setNotice({ tone: 'bad', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(null);
      refresh();
    }
  };

  const forceRemove = async (id: string) => {
    setBusy(`remove:${id}`);
    setNotice(null);
    try {
      const result = await manager.remove(id, { force: true });
      if (result.ok) {
        setNotice({ tone: 'good', text: `Force-removed ${id}. Dependent content may need to be repaired or removed.` });
        setBlockedRemoval(null);
        setConfirmRemove(null);
      } else {
        setNotice({ tone: 'bad', text: result.issues[0]?.message ?? 'Removal failed.' });
      }
    } catch (err) {
      setNotice({ tone: 'bad', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(null);
      refresh();
    }
  };

  const removePack = async (id: string) => {
    setBusy(`pack:${id}`);
    setNotice(null);
    try {
      const result = await manager.removePack(id);
      if (result.ok) setNotice({ tone: 'good', text: `Removed modpack record ${id}. Its mods remain installed and can be removed individually.` });
      else setNotice({ tone: 'bad', text: result.issues[0]?.message ?? 'Could not remove modpack.' });
    } catch (err) {
      setNotice({ tone: 'bad', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(null);
      refresh();
    }
  };

  const installedMods = manager.listInstalled();
  const installedPacks = manager.listInstalledPacks();
  const history = manager.listHistory();
  const diagnostics = manager.diagnostics.all();
  const contentCounts = coreRegistry.countByOrigin();
  const errorCount = diagnostics.filter((d) => d.severity === 'error').length;

  const inspectionBlockingReason = (() => {
    if (!inspection) return 'Run an inspection first.';
    if (!inspection.canInstall) return 'Resolve the errors above before installing.';
    if (inspection.kind === 'modpack' && includeOptional) {
      const badOptional = inspection.mods.filter((m) => m.optional && !m.canInstall);
      if (badOptional.length > 0) return `Optional mod(s) have errors: ${badOptional.map((m) => m.manifest.name).join(', ')}. Disable optional content to install the required set.`;
    }
    if (!acknowledged) return 'Acknowledge the security notice to enable installation.';
    return null;
  })();

  const inner = (
      <div
        className={embedded ? 'mm-embedded panel-frame' : 'modal mod-manager-modal panel-frame'}
        role={embedded ? 'region' : 'dialog'}
        aria-modal={embedded ? undefined : true}
        aria-labelledby="mod-manager-title"
      >
        <header className="modal-head">
          <div>
            <p className="overline">Community content</p>
            {embedded ? (
              <h1 id="mod-manager-title">Mods</h1>
            ) : (
              <h2 id="mod-manager-title">Mod Manager</h2>
            )}
            <p className="modal-sub">
              Inspect, install, update and remove community mods and modpacks, or create your own in Mod Studio. Core content always loads locally from the game repository; installed community content is cached in local browser storage.
            </p>
          </div>
          <div className="modal-head-actions">
            {onOpenStudio && (
              <button type="button" className="btn secondary small" onClick={onOpenStudio}>
                Open Mod Studio
              </button>
            )}
            {!embedded && (
              <button type="button" className="icon-btn" onClick={onClose} aria-label="Close Mod Manager">
                <IconClose size={19} />
              </button>
            )}
          </div>
        </header>

        <div className="mm-tabs" role="tablist" aria-label="Mod Manager sections">
          <button type="button" role="tab" aria-selected={tab === 'installed'} className={`mm-tab ${tab === 'installed' ? 'active' : ''}`} onClick={() => setTab('installed')}>
            Installed <span className="mm-count">{installedMods.length + installedPacks.length}</span>
          </button>
          <button type="button" role="tab" aria-selected={tab === 'add'} className={`mm-tab ${tab === 'add' ? 'active' : ''}`} onClick={() => setTab('add')}>
            Add content
          </button>
          <button type="button" role="tab" aria-selected={tab === 'history'} className={`mm-tab ${tab === 'history' ? 'active' : ''}`} onClick={() => setTab('history')}>
            History <span className="mm-count">{history.length}</span>
          </button>
          <button type="button" role="tab" aria-selected={tab === 'diagnostics'} className={`mm-tab ${tab === 'diagnostics' ? 'active' : ''}`} onClick={() => setTab('diagnostics')}>
            Diagnostics {errorCount > 0 && <span className="mm-count bad">{errorCount}</span>}
          </button>
        </div>

        {inGame && (
          <p className="mm-banner" role="note">
            You are managing content during an active match. Changes register immediately, but restart the match for clean script, texture and save state.
          </p>
        )}
        {notice && (
          <div className={`mm-notice ${notice.tone}`} role="status">
            {notice.text}
            <button type="button" className="icon-btn small" onClick={() => setNotice(null)} aria-label="Dismiss message">
              <IconClose size={14} />
            </button>
          </div>
        )}

        <div className="mm-body" role="tabpanel">
          {tab === 'installed' && (
            <div className="mm-tab-panel">
              <div className="mm-summary-row">
                <div>
                  <b>{installedMods.length}</b> <span>installed mods</span>
                </div>
                <div>
                  <b>{installedPacks.length}</b> <span>modpacks</span>
                </div>
                <div>
                  <b>{contentCounts.core}</b> <span>core entities</span>
                </div>
                <div>
                  <b>{contentCounts.community}</b> <span>community entities</span>
                </div>
                <div>
                  <b>{contentCounts.custom}</b> <span>custom entities</span>
                </div>
              </div>

              <h3 className="mm-section-title">Installed mods</h3>
              {installedMods.length === 0 ? (
                <div className="mm-empty">
                  <IconInfo size={20} />
                  <div>
                    <b>No community or custom mods installed.</b>
                    <p>Use Add content to inspect and install a mod or modpack from a GitHub repository or HTTPS manifest URL, or create custom content in the Mod Studio.</p>
                    <button type="button" className="btn secondary small" onClick={() => setTab('add')}>
                      Add content
                    </button>
                  </div>
                </div>
              ) : (
                <div className="mm-card-list">
                  {installedMods.map((mod) => (
                    <InstalledModCard
                      key={mod.manifest.id}
                      mod={mod}
                      busy={busy}
                      onUpdate={(id) => void updateMod(id)}
                      onRequestRemove={(id) => {
                        if (confirmRemove === id) void requestRemove(id);
                        else {
                          setConfirmRemove(id);
                          setBlockedRemoval(null);
                        }
                      }}
                      confirmRemove={confirmRemove === mod.manifest.id}
                      onCancelRemove={() => setConfirmRemove(null)}
                      blocked={blockedRemoval?.id === mod.manifest.id ? blockedRemoval.blockers : null}
                      onForceRemove={(id) => void forceRemove(id)}
                      onClearBlocked={() => setBlockedRemoval(null)}
                    />
                  ))}
                </div>
              )}

              {installedPacks.length > 0 && (
                <>
                  <h3 className="mm-section-title">Installed modpacks</h3>
                  <div className="mm-card-list">
                    {installedPacks.map((pack) => (
                      <InstalledPackCard key={pack.pack.id} pack={pack} busy={busy} onRemove={(id) => void removePack(id)} />
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          {tab === 'add' && (
            <div className="mm-tab-panel">
              <section className="mm-add-form" aria-label="Add community content">
                <h3 className="mm-section-title">Add mod or modpack</h3>
                <div className="mm-kind-row" role="radiogroup" aria-label="Content kind">
                  <label className={`mm-kind ${sourceKind === 'mod' ? 'active' : ''}`}>
                    <input type="radio" name="mod-source-kind" checked={sourceKind === 'mod'} onChange={() => setSourceKind('mod')} />
                    <span>
                      <b>Mod</b>
                      <em>manifest.json URL or GitHub repository</em>
                    </span>
                  </label>
                  <label className={`mm-kind ${sourceKind === 'modpack' ? 'active' : ''}`}>
                    <input type="radio" name="mod-source-kind" checked={sourceKind === 'modpack'} onChange={() => setSourceKind('modpack')} />
                    <span>
                      <b>Modpack</b>
                      <em>HTTPS URL of a modpack JSON</em>
                    </span>
                  </label>
                </div>
                <div className="mm-source-row">
                  <label className="mm-field grow">
                    <span>{sourceKind === 'modpack' ? 'Modpack URL' : 'Mod source URL'}</span>
                    <input
                      type="url"
                      className="mm-input"
                      placeholder={sourceKind === 'modpack' ? 'https://example.com/packs/frozen-kingdom.json' : 'https://github.com/owner/repo or https://example.com/mod/manifest.json'}
                      value={sourceUrl}
                      onChange={(e) => setSourceUrl(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && busy === null) void inspectSource();
                      }}
                    />
                  </label>
                  <button type="button" className="btn primary" onClick={() => void inspectSource()} disabled={busy !== null}>
                    {busy === 'inspect' ? 'Inspecting…' : 'Inspect'}
                  </button>
                </div>
                <p className="mm-help">
                  Inspection downloads and verifies the manifest, definitions, assets and scripts before anything is installed. Cross-origin hosts must allow CORS requests. You can also import a Mod Studio package file.
                </p>
                <div className="mm-file-row">
                  <input ref={fileInputRef} type="file" accept=".json,application/json" className="mm-file-input" onChange={(e) => void importPackageFile(e)} aria-label="Import Mod Studio package file" />
                  <button type="button" className="btn secondary small" onClick={() => fileInputRef.current?.click()} disabled={busy !== null}>
                    Import Mod Studio package (.frontier-mod.json)
                  </button>
                </div>
              </section>

              {inspectIssues.length > 0 && (
                <section className="mm-section">
                  <h4>Inspection problems</h4>
                  <IssueList issues={inspectIssues} />
                </section>
              )}

              {inspection && (
                <section className="mm-inspection" aria-label="Pre-install inspection">
                  {inspection.kind === 'mod' ? <ModInspectionDetails inspection={inspection} /> : <ModpackInspectionDetails inspection={inspection} />}

                  {inspection.kind === 'modpack' && inspection.optionalModIds.length > 0 && (
                    <label className="mm-option-toggle">
                      <input type="checkbox" checked={includeOptional} onChange={(e) => setIncludeOptional(e.target.checked)} />
                      <span>
                        <b>Include optional mods</b> ({inspection.optionalModIds.length}) — optional content is shown above and is only installed when this is checked.
                      </span>
                    </label>
                  )}

                  <div className="mm-security" role="note">
                    <h4>
                      <IconShield size={16} /> {SECURITY_NOTICE.title}
                    </h4>
                    <p className="mm-muted">
                      You are about to install {inspection.kind === 'mod' ? `“${inspection.manifest.name}”` : `“${inspection.pack.name}”`}. Review the security notice carefully.
                    </p>
                    {SECURITY_NOTICE.paragraphs.map((p) => (
                      <p key={p}>{p}</p>
                    ))}
                    <label className="mm-ack">
                      <input type="checkbox" checked={acknowledged} onChange={(e) => setAcknowledged(e.target.checked)} />
                      <span>{SECURITY_NOTICE.acknowledgement}</span>
                    </label>
                  </div>

                  {inspectionBlockingReason && (
                    <p className="mm-muted" role="status">
                      {inspectionBlockingReason}
                    </p>
                  )}
                  <div className="mm-install-row">
                    <button type="button" className="btn primary" onClick={() => void installCurrent()} disabled={busy !== null || inspectionBlockingReason !== null}>
                      {busy === 'install'
                        ? 'Installing…'
                        : inspection.kind === 'mod'
                          ? `Install ${inspection.manifest.name}`
                          : `Install ${inspection.pack.name}${includeOptional ? ' (with optional mods)' : ''}`}
                    </button>
                    <button
                      type="button"
                      className="btn ghost"
                      onClick={() => {
                        setInspection(null);
                        setInspectIssues([]);
                      }}
                      disabled={busy !== null}
                    >
                      Discard inspection
                    </button>
                  </div>
                </section>
              )}
            </div>
          )}

          {tab === 'history' && (
            <div className="mm-tab-panel">
              <div className="mm-section-head">
                <div>
                  <h3 className="mm-section-title">Installation history</h3>
                  <p className="mm-help">Local record of installed, updated and removed content, including versions, sources, fingerprints, integrity results and script/asset inventories.</p>
                </div>
              </div>
              <HistoryList entries={history} />
            </div>
          )}

          {tab === 'diagnostics' && (
            <div className="mm-tab-panel">
              <div className="mm-section-head">
                <div>
                  <h3 className="mm-section-title">Content diagnostics</h3>
                  <p className="mm-help">Errors, warnings and validation results reported by the entity managers, asset validator, mod loader and script runtime. Invalid community content never blocks core content.</p>
                </div>
                <button type="button" className="btn secondary small" onClick={refresh}>
                  Refresh
                </button>
              </div>
              <div className="mm-diag-summary">
                <span className="mm-badge bad">{diagnostics.filter((d) => d.severity === 'error').length} errors</span>
                <span className="mm-badge warn">{diagnostics.filter((d) => d.severity === 'warning').length} warnings</span>
                <span className="mm-badge">{diagnostics.filter((d) => d.severity === 'info').length} info</span>
              </div>
              <h3 className="mm-section-title">Registered content by domain</h3>
              <div className="mm-domain-grid">
                {(Object.keys(DOMAIN_LABELS) as ContentDomain[]).map((domain) => {
                  const records = coreRegistry.recordsIn(domain);
                  const byOrigin: Record<ContentOrigin, number> = { core: 0, community: 0, custom: 0 };
                  for (const r of records) byOrigin[r.origin]++;
                  return (
                    <div key={domain} className="mm-domain-card">
                      <b>{DOMAIN_LABELS[domain]}</b>
                      <span>
                        core {byOrigin.core} · community {byOrigin.community} · custom {byOrigin.custom}
                      </span>
                    </div>
                  );
                })}
              </div>
              <h3 className="mm-section-title">Diagnostic log</h3>
              {diagnostics.length === 0 ? (
                <p className="mm-muted">No diagnostics reported. Core content and installed mods validated cleanly.</p>
              ) : (
                <ul className="mm-diag-list">
                  {diagnostics
                    .slice()
                    .reverse()
                    .map((d, i) => (
                      <DiagnosticRow key={`${d.code}-${i}`} d={d} />
                    ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </div>
  );

  if (embedded) return inner;
  return (
    <div className="modal-overlay community-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      {inner}
    </div>
  );
}
