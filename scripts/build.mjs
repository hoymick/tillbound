import { cp, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const output = new URL('../dist/', import.meta.url);
await rm(output, { force: true, recursive: true });
await cp(new URL('../public/', import.meta.url), output, { recursive: true, filter: (path) => !path.endsWith('.test.mjs') });
await build({
  absWorkingDir: fileURLToPath(new URL('../', import.meta.url)),
  entryPoints: ['client/live.mjs'],
  outfile: 'dist/testnet-client.js',
  bundle: true,
  format: 'esm',
  minify: true,
  target: ['es2022', 'chrome123', 'firefox128', 'safari17'],
});
