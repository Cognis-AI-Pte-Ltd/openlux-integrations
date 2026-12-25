// Bundles src/ into dist/index.js. The shared package is inlined; the DSH host
// packages stay external because DSH provides them at run time (they are peers).
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
await build({
  absWorkingDir: root,
  entryPoints: ['src/index.ts'],
  outfile: 'dist/index.js',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  external: ['@deepseek-ai/*', '@earendil-works/*'],
  legalComments: 'inline',
  logLevel: 'warning',
});
