/* MAKROS Service Worker — App-Shell offline verfügbar machen */
const CACHE = 'makros-v2';
const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './apple-touch-icon.png',
  './vendor/supabase.js'
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  // Nur eigene GET-Requests cachen — Groq, Supabase, OpenFoodFacts und Fonts gehen direkt ins Netz
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // Eigene Serverfunktionen nie cachen
  if (url.pathname.startsWith('/api/')) return;

  if (e.request.mode === 'navigate') {
    // App-Seite: erst Netz (frische Version), sonst Cache (offline)
    e.respondWith(
      fetch(e.request)
        .then(r => {
          if (r.ok) {
            const copy = r.clone();
            caches.open(CACHE).then(c => c.put('./index.html', copy));
          }
          return r;
        })
        .catch(() => caches.match('./index.html'))
    );
    return;
  }

  // Statische Dateien: erst Cache, sonst Netz
  e.respondWith(
    caches.match(e.request).then(hit =>
      hit || fetch(e.request).then(r => {
        if (r.ok) {
          const copy = r.clone();
          caches.open(CACHE).then(c => c.put(e.request, copy));
        }
        return r;
      })
    )
  );
});
