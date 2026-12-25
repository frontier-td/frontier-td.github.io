// Stable, globally unique, namespaced entity identifiers.
// Canonical form: `<namespace>:<local>` e.g. `core:autocannon`, `community:frost-tower`.
// The namespace prefix records the identifier's ownership channel; the trusted
// loading pipeline — never the JSON declaration — decides the entity's origin.

import type { ContentOrigin } from './ContentOrigin';

export const CONTENT_NAMESPACES: readonly ContentOrigin[] = ['core', 'community', 'custom'];

/** Local part: lowercase letters, digits and `. _ / -`, starting alphanumeric, 1-96 chars. */
const ID_PATTERN = /^(core|community|custom):[a-z0-9][a-z0-9._/-]{0,95}$/;
const LOCAL_PATTERN = /^[a-z0-9][a-z0-9._/-]{0,95}$/;

export interface ParsedContentId {
  namespace: ContentOrigin;
  local: string;
  id: string;
}

/** Parses a canonical namespaced identifier. Returns null for bare or malformed values. */
export function parseContentId(value: unknown): ParsedContentId | null {
  if (typeof value !== 'string') return null;
  if (!ID_PATTERN.test(value)) return null;
  const sep = value.indexOf(':');
  const namespace = value.slice(0, sep) as ContentOrigin;
  return { namespace, local: value.slice(sep + 1), id: value };
}

export function isValidContentId(value: unknown): value is string {
  return parseContentId(value) !== null;
}

/**
 * Local part of an identifier, or the input itself when it is a legacy bare core
 * alias (`autocannon`). Compatibility helper for existing save files and runtime
 * code; new definitions must always carry a namespaced id.
 */
export function localId(id: string): string {
  const sep = id.indexOf(':');
  return sep >= 0 ? id.slice(sep + 1) : id;
}

/** Normalises a legacy bare id to the core namespace. Namespaced ids pass through unchanged. */
export function canonicalId(id: string): string {
  return id.includes(':') ? id : `core:${id}`;
}

/** True when the value is a bare (legacy) id without a namespace. */
export function isBareId(id: string): boolean {
  return !id.includes(':');
}

export function isValidLocalName(value: unknown): value is string {
  return typeof value === 'string' && LOCAL_PATTERN.test(value);
}

/** Builds a canonical id from a namespace and local name; returns null if malformed. */
export function makeContentId(namespace: ContentOrigin, local: string): string | null {
  if (!isValidLocalName(local)) return null;
  const id = `${namespace}:${local}`;
  return ID_PATTERN.test(id) ? id : null;
}

/**
 * Derives the origin-channel namespace a trusted loader is allowed to mint ids in.
 * `core` content must use `core:`, external/community content must not, and Mod
 * Studio (`custom`) content must not impersonate `core:` either.
 */
export function namespaceAllowedForOrigin(id: string, origin: ContentOrigin): boolean {
  const parsed = parseContentId(id);
  if (!parsed) return false;
  if (origin === 'core') return parsed.namespace === 'core';
  return parsed.namespace === 'community' || parsed.namespace === 'custom';
}
