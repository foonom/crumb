import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vite';

const workspace = fileURLToPath(new URL('../..', import.meta.url));
const example = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  root: example,
  resolve: {
    alias: [
      {
        find: '@crumb/player/styles.css',
        replacement: fileURLToPath(
          new URL('../../packages/player/src/styles.css', import.meta.url),
        ),
      },
      {
        find: '@crumb/player/inspector.css',
        replacement: fileURLToPath(
          new URL('../../packages/player/src/inspector/inspector.css', import.meta.url),
        ),
      },
      {
        find: '@crumb/player/inspector',
        replacement: fileURLToPath(
          new URL('../../packages/player/src/inspector/index.ts', import.meta.url),
        ),
      },
      {
        find: '@crumb/player',
        replacement: fileURLToPath(new URL('../../packages/player/src/index.ts', import.meta.url)),
      },
      {
        find: '@crumb/core',
        replacement: fileURLToPath(new URL('../../packages/core/src/index.ts', import.meta.url)),
      },
    ],
  },
  server: {
    host: '127.0.0.1',
    port: 4322,
    strictPort: true,
    fs: {
      allow: [workspace],
    },
  },
});
