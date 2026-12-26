// Bundles server/index.ts (and the shared TypeScript simulation/protocol) into a
// runnable Node ESM bundle at server/dist/server.mjs. Uses Vite's SSR build so no
// extra tooling is needed.
import { build } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

await build({
  root,
  configFile: false,
  publicDir: false,
  logLevel: 'warn',
  build: {
    ssr: path.join(root, 'server/index.ts'),
    outDir: path.join(root, 'server/dist'),
    emptyOutDir: true,
    copyPublicDir: false,
    target: 'node22',
    minify: false,
    rollupOptions: {
      output: {
        entryFileNames: 'server.mjs',
        format: 'esm',
      },
    },
  },
});

console.log('Built server/dist/server.mjs');
