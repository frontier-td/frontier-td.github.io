// Trusted content origin classification.
// Origin is assigned by the loading pipeline, never read from untrusted JSON.

export type ContentOrigin = 'core' | 'community' | 'custom';

export const CONTENT_ORIGINS: readonly ContentOrigin[] = ['core', 'community', 'custom'];

export const ORIGIN_LABELS: Record<ContentOrigin, string> = {
  core: 'Core',
  community: 'Community',
  custom: 'Custom (Mod Studio)',
};

export const ORIGIN_DESCRIPTIONS: Record<ContentOrigin, string> = {
  core: 'Shipped with the game and maintained in the game repository.',
  community: 'Installed from an external community mod package.',
  custom: 'Created locally in the Mod Studio.',
};

/**
 * What created the content. The pipeline uses this — never a field in the
 * definition file — to stamp the immutable origin on every registered record.
 */
export type ContentTrustSource = 'core-repository' | 'community-package' | 'mod-studio';

export function assignOrigin(trustSource: ContentTrustSource): ContentOrigin {
  switch (trustSource) {
    case 'core-repository':
      return 'core';
    case 'community-package':
      return 'community';
    case 'mod-studio':
      return 'custom';
  }
}

export function isContentOrigin(value: unknown): value is ContentOrigin {
  return value === 'core' || value === 'community' || value === 'custom';
}

/** Core content is never overwritten, replaced or impersonated by other origins. */
export function mayReplaceOrigin(existing: ContentOrigin, incoming: ContentOrigin): boolean {
  if (incoming === 'core') return false;
  return existing !== 'core';
}
