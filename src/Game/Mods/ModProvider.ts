// External content providers. Browser-native fetch only — no Git installs, CLI
// tools or native executables. GitHub and direct HTTP(S) resources are
// supported through the same small provider interface so further providers can
// be added without touching the mod loader.

import { isSafeRelativePath } from './ModManifest';

export interface FetchResponseLike {
  ok: boolean;
  status: number;
  statusText?: string;
  text(): Promise<string>;
  arrayBuffer(): Promise<ArrayBuffer>;
  headers?: { get(name: string): string | null };
}

export interface FetchInitLike {
  method?: string;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  cache?: string;
  credentials?: string;
  redirect?: string;
}

export type FetchLike = (url: string, init?: FetchInitLike) => Promise<FetchResponseLike>;

export type FetchErrorKind = 'network' | 'http' | 'timeout' | 'too_large' | 'invalid_url' | 'invalid_response';

export class ModFetchError extends Error {
  readonly kind: FetchErrorKind;
  readonly url: string;
  readonly status?: number;

  constructor(kind: FetchErrorKind, message: string, url: string, status?: number) {
    super(message);
    this.name = 'ModFetchError';
    this.kind = kind;
    this.url = url;
    this.status = status;
  }
}

export const MAX_DOWNLOAD_BYTES = 20 * 1024 * 1024;
export const DEFAULT_TIMEOUT_MS = 20_000;

export const defaultFetch: FetchLike = (url, init) => {
  if (typeof fetch !== 'function') {
    return Promise.reject(new ModFetchError('network', 'Fetch API is not available in this environment', url));
  }
  return fetch(url, {
    method: init?.method ?? 'GET',
    headers: init?.headers,
    signal: init?.signal,
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'follow',
  }) as unknown as Promise<FetchResponseLike>;
};

export function validateHttpUrl(url: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new ModFetchError('invalid_url', `Invalid URL: ${url}`, url);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ModFetchError('invalid_url', `Only HTTP(S) URLs are supported (got ${parsed.protocol})`, url);
  }
  if (parsed.username || parsed.password) {
    throw new ModFetchError('invalid_url', 'URLs with embedded credentials are not supported', url);
  }
  return parsed;
}

export interface FetchBytesOptions {
  maxBytes?: number;
  timeoutMs?: number;
}

export interface FetchedBytes {
  bytes: Uint8Array;
  contentType: string | null;
  url: string;
}

/** Downloads bytes with timeout and size limiting; maps failures to useful diagnostics. */
export async function fetchBytes(fetchImpl: FetchLike, url: string, options: FetchBytesOptions = {}): Promise<FetchedBytes> {
  validateHttpUrl(url);
  const maxBytes = options.maxBytes ?? MAX_DOWNLOAD_BYTES;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  let controller: AbortController | null = null;
  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  let timedOut = false;
  if (typeof AbortController !== 'undefined') {
    controller = new AbortController();
    timeoutId = setTimeout(() => {
      timedOut = true;
      controller?.abort();
    }, timeoutMs);
  }
  try {
    let res: FetchResponseLike;
    try {
      res = await fetchImpl(url, { method: 'GET', signal: controller?.signal ?? undefined });
    } catch (err) {
      if (timedOut) throw new ModFetchError('timeout', `Download timed out after ${Math.round(timeoutMs / 1000)}s: ${url}`, url);
      const detail = err instanceof Error ? err.message : String(err);
      throw new ModFetchError('network', `Network error or blocked by CORS while fetching ${url}: ${detail}`, url);
    }
    if (!res || typeof res.arrayBuffer !== 'function') {
      throw new ModFetchError('invalid_response', `Unexpected response while fetching ${url}`, url);
    }
    if (!res.ok) {
      throw new ModFetchError('http', `HTTP ${res.status}${res.statusText ? ` ${res.statusText}` : ''} while fetching ${url}`, url, res.status);
    }
    const declaredLength = Number(res.headers?.get('content-length') ?? NaN);
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      throw new ModFetchError('too_large', `Resource is ${declaredLength} bytes, over the ${maxBytes} byte limit`, url);
    }
    const buffer = await res.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    if (bytes.byteLength > maxBytes) {
      throw new ModFetchError('too_large', `Resource is ${bytes.byteLength} bytes, over the ${maxBytes} byte limit`, url);
    }
    return { bytes, contentType: res.headers?.get('content-type') ?? null, url };
  } finally {
    if (timeoutId !== null) clearTimeout(timeoutId);
  }
}

export interface ResolvedSource {
  providerId: string;
  /** User-supplied source URL (shown in inspection/history). */
  sourceUrl: string;
  /** Resolved URL of manifest.json. */
  manifestUrl: string;
  /** Human-friendly repository or URL. */
  displaySource: string;
  /** Fetches the manifest bytes. */
  fetchManifest(): Promise<Uint8Array>;
  /** Fetches a package-relative file for this source. */
  fetchFile(relativePath: string): Promise<Uint8Array>;
}

export interface ModProvider {
  readonly id: string;
  readonly label: string;
  canHandle(url: string): boolean;
  resolveSource(sourceUrl: string): Promise<ResolvedSource>;
}

export interface ProviderOptions {
  fetchImpl?: FetchLike;
  timeoutMs?: number;
  maxBytes?: number;
  maxManifestBytes?: number;
}

abstract class BaseHttpProvider implements ModProvider {
  abstract readonly id: string;
  abstract readonly label: string;
  protected readonly fetchImpl: FetchLike;
  protected readonly timeoutMs: number;
  protected readonly maxBytes: number;
  protected readonly maxManifestBytes: number;

  constructor(options: ProviderOptions = {}) {
    this.fetchImpl = options.fetchImpl ?? defaultFetch;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.maxBytes = options.maxBytes ?? MAX_DOWNLOAD_BYTES;
    this.maxManifestBytes = options.maxManifestBytes ?? 512 * 1024;
  }

  abstract canHandle(url: string): boolean;
  abstract resolveSource(sourceUrl: string): Promise<ResolvedSource>;

  protected makeSource(sourceUrl: string, manifestUrl: string, displaySource: string = sourceUrl): ResolvedSource {
    const base = new URL('.', manifestUrl);
    const resolveRelative = (relativePath: string): string => {
      if (!isSafeRelativePath(relativePath)) {
        throw new ModFetchError('invalid_url', `Unsafe relative file path: ${JSON.stringify(relativePath)}`, sourceUrl);
      }
      const resolved = new URL(relativePath, base);
      if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') {
        throw new ModFetchError('invalid_url', `Unsupported protocol for ${relativePath}`, resolved.toString());
      }
      return resolved.toString();
    };
    const fetchFile = async (relativePath: string): Promise<Uint8Array> => {
      const url = resolveRelative(relativePath);
      const { bytes } = await fetchBytes(this.fetchImpl, url, { maxBytes: this.maxBytes, timeoutMs: this.timeoutMs });
      return bytes;
    };
    return {
      providerId: this.id,
      sourceUrl,
      manifestUrl,
      displaySource,
      fetchManifest: async () => {
        const { bytes } = await fetchBytes(this.fetchImpl, manifestUrl, { maxBytes: this.maxManifestBytes, timeoutMs: this.timeoutMs });
        return bytes;
      },
      fetchFile,
    };
  }
}

/** Direct HTTP(S) resource source: the URL points at manifest.json; files resolve relative to it. */
export class DirectHttpProvider extends BaseHttpProvider {
  readonly id = 'http';
  readonly label = 'Direct HTTP(S)';

  canHandle(url: string): boolean {
    try {
      const parsed = new URL(url);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
      return false;
    }
  }

  async resolveSource(sourceUrl: string): Promise<ResolvedSource> {
    const parsed = validateHttpUrl(sourceUrl);
    return this.makeSource(sourceUrl, parsed.toString());
  }
}

/**
 * GitHub provider. Supported source forms:
 *  - https://github.com/{owner}/{repo}                       (main or master branch manifest.json)
 *  - https://github.com/{owner}/{repo}/tree/{ref}[/{dir}]    (raw files at that ref/dir)
 *  - https://github.com/{owner}/{repo}/blob/{ref}/{file}     (raw file; manifest may live beside it)
 *  - https://github.com/{owner}/{repo}/releases/tag/{tag}    (raw files at that tag)
 *  - https://github.com/{owner}/{repo}/releases/download/{tag}/{asset}
 */
export class GitHubProvider extends BaseHttpProvider {
  readonly id = 'github';
  readonly label = 'GitHub';

  canHandle(url: string): boolean {
    try {
      const parsed = new URL(url);
      return parsed.protocol === 'https:' && (parsed.hostname === 'github.com' || parsed.hostname === 'www.github.com');
    } catch {
      return false;
    }
  }

  async resolveSource(sourceUrl: string): Promise<ResolvedSource> {
    const parsed = validateHttpUrl(sourceUrl);
    const parts = parsed.pathname.split('/').filter(Boolean);
    if (parts.length < 2) throw new ModFetchError('invalid_url', 'GitHub source must include an owner and repository', sourceUrl);
    const owner = parts[0];
    const repo = parts[1];
    const rawBase = `https://raw.githubusercontent.com/${owner}/${repo}`;
    const kind = parts[2];

    if (kind === 'releases' && parts[3] === 'download' && parts[4] && parts[5]) {
      // Release asset: relative files resolve beside the asset under the same tag.
      const manifestUrl = `https://github.com/${owner}/${repo}/releases/download/${parts[4]}/${parts[5]}`;
      return this.makeSource(sourceUrl, manifestUrl, `GitHub release ${owner}/${repo}@${parts[4]}`);
    }
    if (kind === 'releases' && parts[3] === 'tag' && parts[4]) {
      const ref = parts[4];
      return this.makeSource(sourceUrl, `${rawBase}/${ref}/manifest.json`, `GitHub ${owner}/${repo} @ ${ref}`);
    }
    if (kind === 'tree' && parts[3]) {
      const ref = parts[3];
      const subdir = parts.slice(4).join('/');
      const manifestUrl = `${rawBase}/${ref}/${subdir ? `${subdir}/` : ''}manifest.json`;
      return this.makeSource(sourceUrl, manifestUrl, `GitHub ${owner}/${repo} @ ${ref}${subdir ? `/${subdir}` : ''}`);
    }
    if (kind === 'blob' && parts[3]) {
      const ref = parts[3];
      const filePath = parts.slice(4).join('/');
      const dir = filePath.includes('/') ? filePath.slice(0, filePath.lastIndexOf('/') + 1) : '';
      const manifestUrl = `${rawBase}/${ref}/${dir}manifest.json`;
      return this.makeSource(sourceUrl, manifestUrl, `GitHub ${owner}/${repo} @ ${ref}`);
    }
    if (kind === undefined || kind === '') {
      // Bare repository: probe main, then master for manifest.json.
      let lastError: unknown = null;
      for (const ref of ['main', 'master']) {
        const candidate = this.makeSource(sourceUrl, `${rawBase}/${ref}/manifest.json`, `GitHub ${owner}/${repo} @ ${ref}`);
        try {
          await candidate.fetchManifest();
          return candidate;
        } catch (err) {
          lastError = err;
        }
      }
      throw lastError instanceof Error
        ? lastError
        : new ModFetchError('http', `No manifest.json found on main or master of ${owner}/${repo}`, sourceUrl, 404);
    }
    throw new ModFetchError(
      'invalid_url',
      'Unsupported GitHub URL. Use a repository, /tree/{ref} directory, /releases/tag/{tag} or /releases/download/{tag}/{asset} URL.',
      sourceUrl,
    );
  }
}

/** Selects a provider by URL. Providers are tried in registration order (GitHub before generic HTTP). */
export class ModProviderRegistry {
  private readonly providers: ModProvider[] = [];

  constructor(providers: ModProvider[] = []) {
    for (const p of providers) this.register(p);
  }

  register(provider: ModProvider): void {
    if (this.providers.some((p) => p.id === provider.id)) throw new Error(`Provider "${provider.id}" is already registered`);
    this.providers.push(provider);
  }

  list(): ModProvider[] {
    return [...this.providers];
  }

  find(url: string): ModProvider | null {
    return this.providers.find((p) => p.canHandle(url)) ?? null;
  }

  async resolve(url: string): Promise<ResolvedSource> {
    const provider = this.find(url);
    if (!provider) {
      throw new ModFetchError('invalid_url', `No provider supports this source: ${url}. Use an HTTP(S) manifest URL or a GitHub repository.`, url);
    }
    return provider.resolveSource(url);
  }
}

export function createDefaultProviderRegistry(options: ProviderOptions = {}): ModProviderRegistry {
  return new ModProviderRegistry([new GitHubProvider(options), new DirectHttpProvider(options)]);
}
