// Deterministic JSON canonicalisation used for checksums and content fingerprints.
// Rules (stable across browsers and JavaScript engines):
//  - object properties are ordered by Unicode code point of their names;
//  - arrays preserve their order;
//  - `undefined` object properties are omitted (as JSON.stringify does);
//  - numbers use JSON.stringify's shortest round-trip form, with -0 normalised to 0;
//  - non-finite numbers, bigint, functions and symbols are rejected;
//  - strings use well-formed JSON escaping and are encoded as UTF-8 bytes.

export class CanonicalJsonError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CanonicalJsonError';
  }
}

export function compareCodePoints(a: string, b: string): number {
  const al = a.length;
  const bl = b.length;
  let i = 0;
  let j = 0;
  while (i < al && j < bl) {
    const ca = a.codePointAt(i)!;
    const cb = b.codePointAt(j)!;
    if (ca !== cb) return ca < cb ? -1 : 1;
    i += ca > 0xffff ? 2 : 1;
    j += cb > 0xffff ? 2 : 1;
  }
  return i < al ? 1 : j < bl ? -1 : 0;
}

function encode(value: unknown, path: string, seen: Set<object>): string | undefined {
  if (value === null) return 'null';
  const type = typeof value;
  if (type === 'string' || type === 'boolean') return JSON.stringify(value);
  if (type === 'number') {
    if (!Number.isFinite(value as number)) throw new CanonicalJsonError(`${path}: non-finite number cannot be canonicalised`);
    return JSON.stringify(Object.is(value, -0) ? 0 : (value as number));
  }
  if (type === 'undefined') return undefined;
  if (type === 'bigint' || type === 'function' || type === 'symbol') {
    throw new CanonicalJsonError(`${path}: ${type} values cannot be canonicalised`);
  }
  if (Array.isArray(value)) {
    if (seen.has(value)) throw new CanonicalJsonError(`${path}: cyclic structure`);
    seen.add(value);
    const items = value.map((item, i) => encode(item, `${path}[${i}]`, seen) ?? 'null');
    seen.delete(value);
    return `[${items.join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  if (seen.has(obj)) throw new CanonicalJsonError(`${path}: cyclic structure`);
  seen.add(obj);
  const keys = Object.keys(obj).sort(compareCodePoints);
  const parts: string[] = [];
  for (const key of keys) {
    const encoded = encode(obj[key], `${path}.${key}`, seen);
    if (encoded === undefined) continue;
    parts.push(`${JSON.stringify(key)}:${encoded}`);
  }
  seen.delete(obj);
  return `{${parts.join(',')}}`;
}

/** Canonical JSON string with sorted object keys and no insignificant whitespace. */
export function canonicalJson(value: unknown): string {
  const encoded = encode(value, '$', new Set());
  if (encoded === undefined) throw new CanonicalJsonError('$: top-level value cannot be undefined');
  return encoded;
}

const encoder = new TextEncoder();

export function canonicalBytes(value: unknown): Uint8Array {
  return encoder.encode(canonicalJson(value));
}

/** Returns a shallow copy of an object without the given top-level field(s). */
export function withoutFields<T extends Record<string, unknown>>(value: T, fields: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value)) {
    if (!fields.includes(key)) out[key] = v;
  }
  return out;
}
