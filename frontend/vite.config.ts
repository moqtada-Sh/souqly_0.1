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

// Route-aware preload: a lazy page chunk is normally found only after the main bundle has run (one more round trip
// before the first paint). A tiny inline script reads location.pathname and preloads the chunks of that page only.
const ROUTE_CHUNKS: [RegExp, string][] = [
  [/^\/$/, 'src/pages/shop/Home.tsx'],
  [/^\/s\/[^/]+\/p\//, 'src/pages/shop/Product.tsx'],
  [/^\/s\/[^/]+\/?$/, 'src/pages/shop/Store.tsx'],
  [/^\/search/, 'src/pages/shop/Search.tsx'],
  [/^\/cart/, 'src/pages/shop/Cart.tsx'],
  [/^\/login/, 'src/pages/auth/Login.tsx'],
];
function preloadRouteChunks(): Plugin {
  return {
    name: 'souqly-preload-route-chunks',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        const bundle = ctx.bundle ?? {};
        const chunks = Object.values(bundle).filter((c) => c.type === 'chunk');
        const entry = chunks.find((c) => c.type === 'chunk' && c.isEntry);
        const inEntry = new Set<string>([entry?.fileName ?? '', ...((entry?.type === 'chunk' && entry.imports) || [])]);
        const files = (mod: string) => {
          const c = chunks.find((x) => x.type === 'chunk' && x.facadeModuleId?.replace(/\\/g, '/').endsWith(mod));
          if (!c || c.type !== 'chunk') return [];
          const out = new Set<string>();
          const add = (f: string) => {
            if (out.has(f) || inEntry.has(f)) return;
            out.add(f);
            const k = bundle[f];
            if (k?.type === 'chunk') k.imports.forEach(add);
          };
          add(c.fileName);
          return [...out];
        };
        const map = ROUTE_CHUNKS.map(([re, mod]) => [re.source, files(mod)] as const).filter(([, f]) => f.length);
        // Arabic sessions render only after ar.json has loaded (no flash of English): fetch it with the main bundle.
        const ar = files('src/i18n/ar.json');
        const js = `(function(){function pre(f){var l=document.createElement('link');l.rel='modulepreload';l.href='/'+f;document.head.appendChild(l);}var m=${JSON.stringify(map)},a=${JSON.stringify(ar)},p=location.pathname;try{if(document.documentElement.lang==='ar')a.forEach(pre);}catch(e){}for(var i=0;i<m.length;i++){if(new RegExp(m[i][0]).test(p)){m[i][1].forEach(pre);break;}}})();`;
        return [{ tag: 'script', children: js, injectTo: 'head' }];
      },
    },
  };
}

// Compressed assets, as any production host serves them: the build writes .br and .gz next to every JS/CSS/SVG file
// over 1 KB, and `vite preview` (what the demo runs) answers with the precompressed copy when the browser accepts it.
// Hashed /assets/* files are immutable, so a returning visitor loads them from its cache.
const COMPRESS = /\.(js|css|svg|json|html)$/;
function precompress(): Plugin {
  let outDir = 'dist';
  return {
    name: 'souqly-precompress',
    apply: 'build',
    configResolved(c) {
      outDir = c.build.outDir;
    },
    async closeBundle() {
      const { readdirSync, readFileSync, writeFileSync, statSync } = await import('node:fs');
      const { join } = await import('node:path');
      const zlib = await import('node:zlib');
      const walk = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
      for (const f of walk(outDir)) {
        if (!COMPRESS.test(f)) continue;
        const buf = readFileSync(f);
        if (buf.length < 1024) continue;
        writeFileSync(`${f}.br`, zlib.brotliCompressSync(buf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 } }));
        writeFileSync(`${f}.gz`, zlib.gzipSync(buf, { level: 9 }));
      }
    },
  };
}
const TYPES: Record<string, string> = { js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', json: 'application/json', html: 'text/html' };
function servePrecompressed(): Plugin {
  return {
    name: 'souqly-serve-precompressed',
    configurePreviewServer(server) {
      const root = server.config.build.outDir;
      server.middlewares.use(async (req, res, next) => {
        const url = (req.url ?? '').split('?')[0] ?? '';
        const ext = /\.([a-z0-9]+)$/.exec(url)?.[1] ?? '';
        if (!url.startsWith('/assets/') || !TYPES[ext]) return next();
        const accept = String(req.headers['accept-encoding'] ?? '');
        const { existsSync, createReadStream } = await import('node:fs');
        const { join } = await import('node:path');
        for (const [enc, suffix] of [['br', '.br'], ['gzip', '.gz']] as const) {
          const file = join(root, `${url}${suffix}`);
          if (accept.includes(enc) && existsSync(file)) {
            res.setHeader('Content-Type', `${TYPES[ext]}; charset=utf-8`);
            res.setHeader('Content-Encoding', enc);
            res.setHeader('Vary', 'Accept-Encoding');
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            createReadStream(file).pipe(res);
            return;
          }
        }
        next();
      });
    },
  };
}

const backend = process.env.SOUQLY_API ?? 'http://localhost:4000';
// Same-origin in dev and preview: the browser sees /api on the frontend's origin, so Server-Timing and
// X-Response-Time are readable without CORS exposure rules.
const proxy = { '/api': { target: backend, changeOrigin: true } };

export default defineConfig({
  plugins: [react(), tailwindcss(), preloadMainFont(), preloadRouteChunks(), precompress(), servePrecompressed()],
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
