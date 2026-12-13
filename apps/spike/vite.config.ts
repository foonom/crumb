import { defineConfig } from 'vite';

// Tauri development loads this server; production uses relative asset paths so
// the same build works from tauri://localhost, a file server, or itch.io.
export default defineConfig({
  base: './',
  clearScreen: false,
  server: {
    host: true,
    port: 1420,
    strictPort: true,
    watch: {
      ignored: ['**/src-tauri/**'],
    },
  },
  build: {
    target: 'es2022',
    sourcemap: true,
  },
});
