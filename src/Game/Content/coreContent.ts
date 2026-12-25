// Bootstrap for repository-owned core content. Core JSON is bundled by Vite via
// glob import — there is no external repository, network fetch or runtime
// dependency involved in loading core content.

import { ContentDiagnostics } from './ContentDiagnostics';
import { loadContentFiles, type RawContentFile } from './ContentLoader';
import { ContentRegistry } from './ContentRegistry';

/** Eagerly bundles every JSON file under src/Game/Content/core/. */
export const CORE_CONTENT_FILES: Record<string, unknown> = import.meta.glob('./core/**/*.json', {
  eager: true,
  import: 'default',
});

export interface CoreContentRuntime {
  registry: ContentRegistry;
  diagnostics: ContentDiagnostics;
  loaded: number;
  failed: number;
}

export function createCoreContentRuntime(files: Record<string, unknown> = CORE_CONTENT_FILES): CoreContentRuntime {
  const diagnostics = new ContentDiagnostics();
  const registry = new ContentRegistry(diagnostics);
  const rawFiles: RawContentFile[] = Object.entries(files).map(([path, content]) => ({
    path: path.replace(/^\.\/core\//, ''),
    content,
  }));
  const result = loadContentFiles(registry, rawFiles, { origin: 'core', sourceId: 'core' });
  if (result.failed > 0) {
    // Core validation failures are development/build errors and must be surfaced loudly.
    const details = diagnostics.errors().map((d) => (d.file ? `${d.file}: ${d.message}` : d.message));
    console.error(`[FRONTIER] Core content failed validation (${result.failed} problem(s)):\n${details.join('\n')}`);
  }
  return { registry, diagnostics, loaded: result.loaded, failed: result.failed };
}

export const coreContent: CoreContentRuntime = createCoreContentRuntime();
export const coreRegistry: ContentRegistry = coreContent.registry;
export const contentDiagnostics: ContentDiagnostics = coreContent.diagnostics;
