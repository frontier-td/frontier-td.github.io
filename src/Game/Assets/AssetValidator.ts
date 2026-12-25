// Validation for mod image assets (PNG, JPEG, SVG). External files are treated
// as untrusted input: magic numbers and headers are checked, dimensions and
// sizes are bounded, and SVG markup is sanitised before it can ever be rendered.

import { checksumsEqual, formatChecksum, normalizeHexChecksum, sha256Hex } from '../Security/HashVerifier';

export type AssetFormat = 'png' | 'jpeg' | 'svg';

export const SUPPORTED_ASSET_FORMATS: readonly AssetFormat[] = ['png', 'jpeg', 'svg'];

export const ASSET_LIMITS = {
  maxBytes: 2 * 1024 * 1024,
  maxSvgBytes: 256 * 1024,
  maxDimension: 4096,
  minDimension: 1,
} as const;

export type AssetIssueCode =
  | 'unsupported_format'
  | 'too_large'
  | 'invalid_image'
  | 'dimension_out_of_range'
  | 'format_mismatch'
  | 'svg_forbidden'
  | 'checksum_mismatch';

export interface AssetIssue {
  code: AssetIssueCode;
  message: string;
}

export interface AssetValidationOptions {
  maxBytes?: number;
  maxSvgBytes?: number;
  maxDimension?: number;
  minDimension?: number;
  allowedFormats?: readonly AssetFormat[];
  /** Path or filename used only to verify that the declared extension matches the actual format. */
  pathHint?: string;
  /** Expected sha256 of the final (sanitised) asset bytes. */
  expectedSha256?: string;
}

export interface AssetValidationResult {
  ok: boolean;
  format: AssetFormat | null;
  width?: number;
  height?: number;
  size: number;
  sha256: string | null;
  /** Validated bytes; for sanitised SVG these are the sanitised UTF-8 bytes. */
  bytes?: Uint8Array;
  issues: AssetIssue[];
  warnings: string[];
  sanitized: boolean;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function startsWithBytes(data: Uint8Array, sig: readonly number[], offset = 0): boolean {
  if (data.length < offset + sig.length) return false;
  for (let i = 0; i < sig.length; i++) if (data[offset + i] !== sig[i]) return false;
  return true;
}

export function detectAssetFormat(data: Uint8Array, _pathHint?: string): AssetFormat | null {
  if (startsWithBytes(data, PNG_SIGNATURE)) return 'png';
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'jpeg';
  const head = decodeHead(data, 4096).replace(/^\uFEFF/, '').trimStart();
  if (head.startsWith('<') && /<svg[\s>]/i.test(head)) return 'svg';
  return null;
}

function decodeHead(data: Uint8Array, max = 4096): string {
  return new TextDecoder('utf-8', { fatal: false }).decode(data.slice(0, max));
}

export function formatFromPath(path: string): AssetFormat | null {
  const lower = path.toLowerCase();
  if (lower.endsWith('.png')) return 'png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'jpeg';
  if (lower.endsWith('.svg')) return 'svg';
  return null;
}

function parsePng(data: Uint8Array): { width: number; height: number } | null {
  if (!startsWithBytes(data, PNG_SIGNATURE) || data.length < 33) return null;
  if (!(data[12] === 0x49 && data[13] === 0x48 && data[14] === 0x44 && data[15] === 0x52)) return null; // IHDR
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const width = view.getUint32(16, false);
  const height = view.getUint32(20, false);
  if (width === 0 || height === 0) return null;
  // Require an IEND chunk near the end of the data (allow trailing bytes after it).
  let hasIend = false;
  const start = Math.max(0, data.length - 64);
  for (let i = start; i <= data.length - 8; i++) {
    if (data[i] === 0x49 && data[i + 1] === 0x45 && data[i + 2] === 0x4e && data[i + 3] === 0x44) {
      hasIend = true;
      break;
    }
  }
  if (!hasIend) return null;
  return { width, height };
}

function parseJpeg(data: Uint8Array): { width: number; height: number } | null {
  if (data.length < 4 || data[0] !== 0xff || data[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 3 < data.length) {
    if (data[offset] !== 0xff) return null;
    while (offset < data.length && data[offset] === 0xff) offset++;
    if (offset >= data.length) return null;
    const marker = data[offset];
    offset++;
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (marker === 0xd9 || marker === 0xda) break;
    if (offset + 1 >= data.length) return null;
    const segLen = (data[offset] << 8) | data[offset + 1];
    if (segLen < 2 || offset + segLen > data.length) return null;
    const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isSof) {
      if (segLen < 7) return null;
      const height = (data[offset + 3] << 8) | data[offset + 4];
      const width = (data[offset + 5] << 8) | data[offset + 6];
      if (width === 0 || height === 0) return null;
      return { width, height };
    }
    offset += segLen;
  }
  return null;
}

function parseSvgDimensions(text: string): { width: number; height: number } {
  const rootTag = text.match(/<svg\b[^>]*>/i)?.[0] ?? '';
  const attr = (name: string): string | null => {
    const m = rootTag.match(new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`, 'i'));
    return m ? m[1].trim() : null;
  };
  const toNumber = (value: string | null): number | null => {
    if (!value) return null;
    const m = value.match(/^(\d+(?:\.\d+)?)(px)?$/i);
    return m ? Number(m[1]) : null;
  };
  let width = toNumber(attr('width'));
  let height = toNumber(attr('height'));
  if ((width === null || height === null) && attr('viewBox')) {
    const parts = attr('viewBox')!
      .split(/[\s,]+/)
      .map(Number);
    if (parts.length === 4 && parts.every((n) => Number.isFinite(n)) && parts[2] > 0 && parts[3] > 0) {
      width = width ?? parts[2];
      height = height ?? parts[3];
    }
  }
  return { width: width ?? 300, height: height ?? 150 };
}

export interface SvgSanitizeResult {
  ok: boolean;
  sanitized: string | null;
  issues: AssetIssue[];
  warnings: string[];
}

/**
 * Validates and sanitises SVG markup. Scripts, foreignObject/embedding elements,
 * entities, doctypes and executable URLs are rejected; event handlers, style
 * blocks and external references are stripped and reported.
 */
export function sanitizeSvg(input: string): SvgSanitizeResult {
  const issues: AssetIssue[] = [];
  const warnings: string[] = [];
  let text = input.replace(/^\uFEFF/, '').trim();
  if (!/<svg[\s>]/i.test(text)) {
    return { ok: false, sanitized: null, issues: [{ code: 'invalid_image', message: 'SVG does not contain an <svg> root element' }], warnings };
  }
  const forbidden: Array<[RegExp, string]> = [
    [/<!\s*ENTITY\b/i, 'XML entity declarations are not allowed'],
    [/<!\s*DOCTYPE\b/i, 'SVG doctype declarations are not allowed'],
    [/<\s*script\b/i, '<script> elements are not allowed in SVG assets'],
    [/<\s*foreignObject\b/i, '<foreignObject> is not allowed in SVG assets'],
    [/<\s*(iframe|object|embed|link|meta|audio|video)\b/i, 'Embedding or metadata elements are not allowed in SVG assets'],
    [/<\s*(animate|animateMotion|animateTransform|set|handler|listener)\b/i, 'Animation/event elements are not allowed in SVG assets'],
    [/javascript\s*:/i, 'javascript: URLs are not allowed in SVG assets'],
    [/vbscript\s*:/i, 'vbscript: URLs are not allowed in SVG assets'],
    [/data\s*:\s*text\/(html|javascript)/i, 'HTML data URLs are not allowed in SVG assets'],
  ];
  for (const [pattern, message] of forbidden) {
    if (pattern.test(text)) issues.push({ code: 'svg_forbidden', message });
  }
  if (issues.length > 0) return { ok: false, sanitized: null, issues, warnings };

  let sanitized = false;
  // Remove <style> blocks (could import external CSS).
  text = text.replace(/<\s*style\b[^>]*>[\s\S]*?<\s*\/\s*style\s*>/gi, () => {
    sanitized = true;
    warnings.push('Removed <style> block from SVG');
    return '';
  });
  // Strip event-handler attributes (onclick, onload, ...).
  text = text.replace(/\son[a-z]{2,}\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, () => {
    sanitized = true;
    warnings.push('Removed event-handler attribute from SVG');
    return '';
  });
  // Strip external href/src references (internal #fragment references are allowed).
  text = text.replace(/\s(href|xlink:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi, (match, attr: string, dq?: string, sq?: string) => {
    const value = (dq ?? sq ?? '').trim();
    if (value.startsWith('#') || value.startsWith('data:image/')) return match;
    sanitized = true;
    warnings.push(`Removed external ${attr} reference from SVG`);
    return '';
  });
  // Strip style attributes/url() references that reach outside the document.
  text = text.replace(/\sstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/gi, (match, dq?: string, sq?: string) => {
    const value = dq ?? sq ?? '';
    if (/url\s*\(\s*['"]?(?!#)/i.test(value) || /expression\s*\(/i.test(value) || /@import/i.test(value) || /javascript\s*:/i.test(value)) {
      sanitized = true;
      warnings.push('Removed unsafe SVG style attribute');
      return '';
    }
    return match;
  });
  // Strip any remaining url(...) that points outside the document (e.g. in attributes).
  text = text.replace(/url\s*\(\s*['"]?(?!#)[^)]*\)/gi, () => {
    sanitized = true;
    warnings.push('Removed external url() reference from SVG');
    return '';
  });
  if (!/<svg[\s>]/i.test(text)) {
    return { ok: false, sanitized: null, issues: [{ code: 'invalid_image', message: 'SVG root element was removed during sanitisation' }], warnings };
  }
  void sanitized;
  return { ok: true, sanitized: text, issues: [], warnings: dedupeStrings(warnings) };
}

function dedupeStrings(items: string[]): string[] {
  return Array.from(new Set(items));
}

/**
 * Validates raw asset bytes. Never throws for malformed input; every failure is
 * returned as a diagnostic-ready issue.
 */
export async function validateAsset(data: Uint8Array, options: AssetValidationOptions = {}): Promise<AssetValidationResult> {
  const maxBytes = options.maxBytes ?? ASSET_LIMITS.maxBytes;
  const maxSvgBytes = options.maxSvgBytes ?? ASSET_LIMITS.maxSvgBytes;
  const maxDimension = options.maxDimension ?? ASSET_LIMITS.maxDimension;
  const minDimension = options.minDimension ?? ASSET_LIMITS.minDimension;
  const allowed = options.allowedFormats ?? SUPPORTED_ASSET_FORMATS;
  const issues: AssetIssue[] = [];
  const warnings: string[] = [];
  const base = { ok: false, format: null, size: data.byteLength, sha256: null, issues, warnings, sanitized: false } as AssetValidationResult;

  if (data.byteLength === 0) {
    issues.push({ code: 'invalid_image', message: 'Asset file is empty' });
    return base;
  }
  if (data.byteLength > maxBytes) {
    issues.push({ code: 'too_large', message: `Asset is ${data.byteLength} bytes, over the ${maxBytes} byte limit` });
    return base;
  }
  const format = detectAssetFormat(data, options.pathHint);
  if (!format) {
    issues.push({ code: 'unsupported_format', message: 'Unsupported asset format (expected PNG, JPEG or SVG)' });
    return base;
  }
  if (!allowed.includes(format)) {
    issues.push({ code: 'unsupported_format', message: `Asset format "${format}" is not allowed here` });
    return base;
  }
  if (options.pathHint) {
    const hint = formatFromPath(options.pathHint);
    if (hint && hint !== format && !(hint === 'jpeg' && format === 'jpeg')) {
      issues.push({ code: 'format_mismatch', message: `File extension suggests ${hint} but content is ${format}` });
    }
  }

  let finalBytes = data;
  let width: number | undefined;
  let height: number | undefined;
  let sanitized = false;

  if (format === 'svg') {
    if (data.byteLength > maxSvgBytes) {
      issues.push({ code: 'too_large', message: `SVG is ${data.byteLength} bytes, over the ${maxSvgBytes} byte SVG limit` });
      return base;
    }
    const text = new TextDecoder('utf-8', { fatal: false }).decode(data);
    const cleaned = sanitizeSvg(text);
    warnings.push(...cleaned.warnings);
    if (!cleaned.ok || cleaned.sanitized === null) {
      issues.push(...cleaned.issues);
      return base;
    }
    sanitized = cleaned.warnings.length > 0;
    finalBytes = new TextEncoder().encode(cleaned.sanitized);
    const dims = parseSvgDimensions(cleaned.sanitized);
    width = dims.width;
    height = dims.height;
  } else if (format === 'png') {
    const dims = parsePng(data);
    if (!dims) {
      issues.push({ code: 'invalid_image', message: 'PNG header is malformed or truncated' });
      return base;
    }
    width = dims.width;
    height = dims.height;
  } else {
    const dims = parseJpeg(data);
    if (!dims) {
      issues.push({ code: 'invalid_image', message: 'JPEG data is malformed or has no frame header' });
      return base;
    }
    width = dims.width;
    height = dims.height;
  }

  if (width < minDimension || height < minDimension || width > maxDimension || height > maxDimension) {
    issues.push({
      code: 'dimension_out_of_range',
      message: `Image dimensions ${width}×${height} are outside the allowed ${minDimension}–${maxDimension} px range`,
    });
  }

  const sha256 = formatChecksum(await sha256Hex(finalBytes));
  if (options.expectedSha256 !== undefined) {
    const expectedHex = normalizeHexChecksum(options.expectedSha256);
    if (!expectedHex || !checksumsEqual(sha256, expectedHex)) {
      issues.push({ code: 'checksum_mismatch', message: `Asset checksum mismatch (expected ${expectedHex ? formatChecksum(expectedHex) : 'invalid checksum'}, got ${sha256})` });
    }
  }

  return {
    ok: issues.length === 0,
    format,
    width,
    height,
    size: finalBytes.byteLength,
    sha256,
    bytes: finalBytes,
    issues,
    warnings,
    sanitized,
  };
}

export function mimeForFormat(format: AssetFormat): string {
  switch (format) {
    case 'png':
      return 'image/png';
    case 'jpeg':
      return 'image/jpeg';
    case 'svg':
      return 'image/svg+xml';
  }
}

export function formatFromMime(mime: string): AssetFormat | null {
  const lower = mime.toLowerCase().split(';')[0].trim();
  if (lower === 'image/png') return 'png';
  if (lower === 'image/jpeg' || lower === 'image/jpg') return 'jpeg';
  if (lower === 'image/svg+xml') return 'svg';
  return null;
}
