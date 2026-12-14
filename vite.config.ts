import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

// The main window has no inline scripts of its own. `'unsafe-inline'` scripts
// remain allowed because sandboxed HTML preview frames (srcdoc) inherit this
// policy while running user-generated pages. Remote scripts, connections and
// frames stay blocked. Development mode uses Vite's inline React refresh
// preamble and HMR socket, so this policy is only injected into build output.
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https: safine-media: safine-video:",
  "media-src 'self' data: blob: safine-video:",
  "font-src 'self' data:",
  "connect-src 'self' data: blob: safine-media: safine-video:",
  "frame-src 'self' data: blob: safine-media: safine-video:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

// Relative base so the built renderer works when loaded from file:// in Electron.
export default defineConfig({
  root: 'src/renderer',
  base: './',
  plugins: [
    react(),
    {
      name: 'safine-content-security-policy',
      apply: 'build',
      transformIndexHtml() {
        return [{
          tag: 'meta',
          attrs: { 'http-equiv': 'Content-Security-Policy', content: CONTENT_SECURITY_POLICY },
          injectTo: 'head-prepend',
        }];
      },
    },
  ],
  resolve: {
    alias: { '@shared': fileURLToPath(new URL('./src/shared', import.meta.url)) },
  },
  build: {
    outDir: '../../dist/renderer',
    emptyOutDir: true,
  },
  server: { port: 5273, strictPort: true },
});
