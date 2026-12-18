/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath, URL } from 'node:url';
import type { Plugin } from 'vite';

// Preload only the main text font (Plex Sans 400, Latin). Other weights and Arabic load on demand (unicode-range).
function preloadMainFont(): Plugin {
  return {
    name: 'souqly-preload-main-font',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        const file = Object.keys(ctx.bundle ?? {}).find((f) => /ibm-plex-sans-latin-400-normal.*\.woff2$/.test(f));
        if (!file) return html;
        return [{ tag: 'link', attrs: { rel: 'preload', href: `/${file}`, as: 'font', type: 'font/woff2', crossorigin: '' }, injectTo: 'head' }];
      },
    },
  };
}

const backend = process.env.SOUQLY_API ?? 'http://localhost:4000';
// Same-origin in dev and preview: the browser sees /api on the frontend's origin, so Server-Timing and
// X-Response-Time are readable without CORS exposure rules.
const proxy = { '/api': { target: backend, changeOrigin: true } };

export default defineConfig({
  plugins: [react(), tailwindcss(), preloadMainFont()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { port: 5173, proxy },
  preview: { port: 4173, proxy },
  build: { target: 'es2022', sourcemap: false },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
  },
});
