import { defineConfig } from 'vite';

// Sandboxed Electron preload scripts cannot require local files. Bundle the
// bridge and its shared helpers into one CommonJS file that only requires
// Electron's built-in module surface.
export default defineConfig({
  build: {
    outDir: 'dist/preload',
    // Keep tsc-emitted preload helpers (tasks/video APIs) used by UI tests;
    // the shipped entry is the single-file bundle written last as index.js.
    emptyOutDir: false,
    target: 'node22',
    minify: false,
    lib: {
      entry: 'src/preload/index.ts',
      formats: ['cjs'],
      fileName: () => 'index.js',
    },
    rollupOptions: {
      external: ['electron'],
    },
  },
});
