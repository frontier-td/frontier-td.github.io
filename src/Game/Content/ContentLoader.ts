// Unified content loading. Core repository JSON and external mod definitions are
// validated and registered through the same ContentRegistry pipeline; only the
// trusted loading context differs.

import type { ContentDiagnostics } from './ContentDiagnostics';
import type { ContentDomain, EntityRegistrationContext } from './domainTypes';
import { CONTENT_DOMAINS, DIRECTORY_TO_DOMAIN, DOMAIN_DIRECTORIES } from './domainTypes';

/** Domains are registered in dependency order so references resolve within a core load. */
export const CORE_LOAD_ORDER: readonly ContentDomain[] = [
  'effects',
  'abilities',
  'projectiles',
  'resources',
  'terrain',
  'environment',
  'vehicles',
  'walls',
  'placeables',
  'traps',
  'research',
  'towers',
  'enemies',
];

export interface RawContentFile {
  path: string;
  /** Parsed JSON value, or raw text that still needs parsing. */
  content: unknown;
  /** Set when the caller knows the file is a text payload (e.g. fetched JSON). */
  text?: string;
}

export interface LoadResult {
  loaded: number;
  failed: number;
  byDomain: Partial<Record<ContentDomain, number>>;
}

export interface RegisterContentOptions {
  origin: EntityRegistrationContext['origin'];
  sourceId: string;
  modId?: string;
}

/** Maps a repository/package path such as `Towers/autocannon.json` to its domain. */
export function domainFromPath(path: string): { domain: ContentDomain; file: string } | null {
  const normalized = path.replace(/\\/g, '/').replace(/^\.\//, '');
  const segments = normalized.split('/').filter((s) => s.length > 0);
  for (let i = 0; i < segments.length - 1; i++) {
    const domain = DIRECTORY_TO_DOMAIN[segments[i].toLowerCase()];
    if (domain) {
      return { domain, file: segments.slice(i + 1).join('/') };
    }
  }
  return null;
}

/** Joins a domain with a relative package path, e.g. `Towers/frost-tower.json`. */
export function packageContentPath(domain: ContentDomain, relativePath: string): string {
  const clean = relativePath.replace(/\\/g, '/').replace(/^\.\//, '');
  if (domainFromPath(clean)) return clean;
  return `${DOMAIN_DIRECTORIES[domain]}/${clean.replace(/^\/+/, '')}`;
}

function parseFileValue(file: RawContentFile, diagnostics: ContentDiagnostics, ctx: Partial<EntityRegistrationContext>): unknown[] | null {
  let value: unknown = file.content;
  if (file.text !== undefined) {
    try {
      value = JSON.parse(file.text);
    } catch (err) {
      diagnostics.error('invalid_json', `Invalid JSON: ${err instanceof Error ? err.message : String(err)}`, {
        ...ctx,
        file: file.path,
      });
      return null;
    }
  }
  if (Array.isArray(value)) return value;
  if (value && typeof value === 'object' && Array.isArray((value as { entities?: unknown }).entities) && (value as { id?: unknown }).id === undefined) {
    return (value as { entities: unknown[] }).entities;
  }
  return [value];
}

/**
 * Loads raw domain files through the shared pipeline. Used for core repository
 * content and, with a different trusted context, for external mod packages.
 */
export function loadContentFiles(
  registry: import('./ContentRegistry').ContentRegistry,
  files: RawContentFile[],
  options: RegisterContentOptions,
  order: readonly ContentDomain[] = CORE_LOAD_ORDER,
): LoadResult {
  const diagnostics = registry.diagnostics;
  const grouped = new Map<ContentDomain, RawContentFile[]>();
  const result: LoadResult = { loaded: 0, failed: 0, byDomain: {} };

  for (const file of files) {
    const mapped = domainFromPath(file.path);
    if (!mapped) {
      diagnostics.error('schema', `File path does not contain a known content domain directory (${Object.values(DOMAIN_DIRECTORIES).join(', ')})`, {
        modId: options.modId,
        origin: options.origin,
        file: file.path,
      });
      result.failed++;
      continue;
    }
    const list = grouped.get(mapped.domain) ?? [];
    list.push(file);
    grouped.set(mapped.domain, list);
  }

  const orderedDomains = [...order, ...CONTENT_DOMAINS.filter((d) => !order.includes(d))];
  for (const domain of orderedDomains) {
    const domainFiles = grouped.get(domain);
    if (!domainFiles) continue;
    const entries: Array<{ raw: unknown; file?: string }> = [];
    for (const file of domainFiles) {
      const ctx: Partial<EntityRegistrationContext> = { origin: options.origin, modId: options.modId, file: file.path };
      const parsed = parseFileValue(file, diagnostics, ctx);
      if (!parsed) {
        result.failed++;
        continue;
      }
      for (const raw of parsed) entries.push({ raw, file: file.path });
    }
    const batch = registry.registerBatch(domain, entries, {
      origin: options.origin,
      sourceId: options.sourceId,
      modId: options.modId,
    });
    result.loaded += batch.registered.length;
    result.failed += batch.failed;
    result.byDomain[domain] = (result.byDomain[domain] ?? 0) + batch.registered.length;
  }
  return result;
}

/** Loads a single JSON text payload (e.g. an external definition file) into its domain. */
export function loadJsonText(
  registry: import('./ContentRegistry').ContentRegistry,
  path: string,
  text: string,
  options: RegisterContentOptions,
): LoadResult {
  const mapped = domainFromPath(path);
  if (!mapped) {
    registry.diagnostics.error('schema', 'File path does not contain a known content domain directory', {
      origin: options.origin,
      modId: options.modId,
      file: path,
    });
    return { loaded: 0, failed: 1, byDomain: {} };
  }
  return loadContentFiles(registry, [{ path, text, content: undefined }], options);
}
