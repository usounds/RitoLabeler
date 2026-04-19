import { defineConfig } from 'tsup';

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    cli: 'src/cli/index.ts',
  },
  format: ['esm'],
  dts: true,
  clean: true,
  shims: true,
  external: [
    'hono',
    '@atcute/client',
    '@atcute/identity',
    '@atcute/identity-resolver',
    '@atcute/lexicons',
    'wrangler',
    'cloudflare:workers',
    'prompts',
  ],
  noExternal: [
    '@noble/curves',
    '@noble/hashes',
  ],
  loader: {
    '.template': 'text',
  },
});
