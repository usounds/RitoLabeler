import { defineConfig } from 'tsup';
import pkg from './package.json';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  bundle: true,
  dts: true,
  clean: true,
  shims: true,
  external: [
    'picocolors',
    '@clack/prompts',
    'commander',
    'bcryptjs',
    'node:fs/promises',
    'node:child_process',
    'node:crypto',
    'node:path'
  ],
  noExternal: [
    '@noble/curves',
    '@noble/hashes',
    'uint8arrays',
    '@atcute/atproto',
    '@atcute/bluesky',
    '@atcute/lexicons',
    '@atcute/xrpc-server',
    '@atcute/client',
    '@atcute/identity-resolver',
    '@atcute/identity',
  ],
  loader: {
    '.template': 'text',
  },
  define: {
    APP_VERSION: JSON.stringify(pkg.version),
  },
});
