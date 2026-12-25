import type { ContentOrigin } from './ContentOrigin';

export type DiagnosticSeverity = 'error' | 'warning' | 'info';

export type DiagnosticCode =
  | 'invalid_json'
  | 'invalid_id'
  | 'schema'
  | 'duplicate_id'
  | 'origin_spoof'
  | 'registration_failed'
  | 'missing_dependency'
  | 'invalid_reference'
  | 'dependency_cycle'
  | 'research_cycle'
  | 'research_dependency'
  | 'version_incompatible'
  | 'mod_conflict'
  | 'missing_asset'
  | 'unsupported_asset'
  | 'asset_invalid'
  | 'asset_too_large'
  | 'checksum_mismatch'
  | 'checksum_missing'
  | 'script_load'
  | 'script_runtime'
  | 'permission_denied'
  | 'network_error'
  | 'storage_error'
  | 'removal_blocked'
  | 'transaction_aborted'
  | 'invalid_url'
  | 'invalid_package'
  | 'size_mismatch'
  | 'security_ack'
  | 'presence_conflict';

export interface ContentDiagnostic {
  code: DiagnosticCode;
  severity: DiagnosticSeverity;
  message: string;
  /** Content domain, when the diagnostic concerns an entity domain. */
  domain?: string;
  /** Canonical entity identifier, when known. */
  entityId?: string;
  /** Owning mod id, when the diagnostic came from a community package. */
  modId?: string;
  /** Source file path inside the package or repository, when known. */
  file?: string;
  /** Trusted origin of the content being diagnosed. */
  origin?: ContentOrigin;
  /** Extra machine-readable context (hash, expected value, index, ...). */
  detail?: Record<string, unknown>;
}

export interface DiagnosticSummary {
  errors: number;
  warnings: number;
  infos: number;
  total: number;
}

type Listener = (diagnostics: readonly ContentDiagnostic[]) => void;

/** Collects diagnostics from every layer of the content pipeline. Never throws. */
export class ContentDiagnostics {
  private items: ContentDiagnostic[] = [];
  private listeners = new Set<Listener>();
  private readonly limit: number;

  constructor(limit = 2000) {
    this.limit = limit;
  }

  report(diagnostic: ContentDiagnostic): ContentDiagnostic {
    const item: ContentDiagnostic = { ...diagnostic };
    this.items.push(item);
    if (this.items.length > this.limit) this.items.splice(0, this.items.length - this.limit);
    for (const fn of this.listeners) fn(this.items);
    return item;
  }

  error(code: DiagnosticCode, message: string, context: Partial<ContentDiagnostic> = {}): ContentDiagnostic {
    return this.report({ code, severity: 'error', message, ...context });
  }

  warn(code: DiagnosticCode, message: string, context: Partial<ContentDiagnostic> = {}): ContentDiagnostic {
    return this.report({ code, severity: 'warning', message, ...context });
  }

  info(code: DiagnosticCode, message: string, context: Partial<ContentDiagnostic> = {}): ContentDiagnostic {
    return this.report({ code, severity: 'info', message, ...context });
  }

  all(): readonly ContentDiagnostic[] {
    return this.items;
  }

  errors(): ContentDiagnostic[] {
    return this.items.filter((d) => d.severity === 'error');
  }

  warnings(): ContentDiagnostic[] {
    return this.items.filter((d) => d.severity === 'warning');
  }

  forSource(modId: string): ContentDiagnostic[] {
    return this.items.filter((d) => d.modId === modId);
  }

  forEntity(entityId: string): ContentDiagnostic[] {
    return this.items.filter((d) => d.entityId === entityId);
  }

  summary(): DiagnosticSummary {
    let errors = 0;
    let warnings = 0;
    let infos = 0;
    for (const d of this.items) {
      if (d.severity === 'error') errors++;
      else if (d.severity === 'warning') warnings++;
      else infos++;
    }
    return { errors, warnings, infos, total: this.items.length };
  }

  /** Removes diagnostics belonging to one source (used when a mod is removed or rolled back). */
  clearSource(modId: string): void {
    const next = this.items.filter((d) => d.modId !== modId);
    if (next.length !== this.items.length) {
      this.items = next;
      for (const fn of this.listeners) fn(this.items);
    }
  }

  clear(): void {
    this.items = [];
    for (const fn of this.listeners) fn(this.items);
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}
