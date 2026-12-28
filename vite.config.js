import { createHash } from 'node:crypto';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The page may talk to these places and nowhere else, whatever a bug or a bad
// dependency tries. Added at build time because Vite's dev server needs inline scripts.
const CSP = [
  "default-src 'self'", "img-src 'self' data: blob:", "style-src 'self' 'unsafe-inline'", "font-src 'self' data:",
  "connect-src 'self' https://api.anthropic.com https://api.openai.com https://generativelanguage.googleapis.com http://localhost:* http://127.0.0.1:*", "object-src 'none'", "base-uri 'none'", "form-action 'none'",
].join('; ');

/** Writes sw.js, which stores this exact build so the app opens offline. */
const offline = () => ({
  name: 'recallly-offline',
  apply: 'build',
  transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' }],
  generateBundle(_, bundle) {
    const files = ['./', 'icon.svg', 'icon-192.png', 'manifest.webmanifest', ...Object.keys(bundle).filter((f) => f !== 'index.html' && !f.endsWith('.map'))];
    const version = createHash('sha256').update(JSON.stringify(files)).update(Object.values(bundle).map((b) => b.code ?? '').join('')).digest('hex').slice(0, 12);
    this.emitFile({ type: 'asset', fileName: 'sw.js', source: `const CACHE = 'recallly-${version}';
const FILES = ${JSON.stringify(files)};
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES))));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('recallly-') && k !== CACHE).map((k) => caches.delete(k))))));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  // Pages: newest from the network, stored copy when offline. Files: stored copy first.
  e.respondWith(e.request.mode === 'navigate'
    ? fetch(e.request).catch(() => caches.match('./'))
    : caches.match(e.request).then((hit) => hit ?? fetch(e.request)));
});
` });
  },
});

// Relative paths plus hash routing: the build works at any address or subfolder.
export default defineConfig({ base: './', plugins: [react(), offline()] });
