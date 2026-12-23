// Keeps a copy of the app on the phone so it opens with no internet. Change VERSION whenever any file changes.
const VERSION = 'imprest-1';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'store.js', 'fx.js', 'format.js', 'reconcile.js', 'report.js', 'pdf.js', 'jspdf.js', 'autotable.js', 'manifest.webmanifest', 'icon.png'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
// Only this app's old copies are removed: other sites on the same address keep theirs.
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('imprest-') && k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith(caches.open(VERSION).then((c) => c.match(e.request, { ignoreSearch: true })).then((hit) => hit ?? fetch(e.request)));
});
