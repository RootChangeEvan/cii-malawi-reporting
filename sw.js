// CII Family Journal - offline support.
// Caches the form so it opens with no signal. Bump VERSION when index.html changes.
const VERSION = 'cii-form-v2';
const FILES = ['./', './index.html', './manifest.webmanifest', './icon.svg'];
const HOME = new URL('./', self.location).pathname;
const isForm = url => url.pathname === HOME || url.pathname === HOME + 'index.html';
self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;  // database calls go straight to the network
  if (e.request.mode === 'navigate') {
    if (!isForm(url)) return;   // Overview and Analysis: never stored as, or replaced by, the form
    // Form: network first (gets updates), fall back to the saved copy when offline.
    // Only a page that loaded properly is saved (not an error or a sign-in page).
    e.respondWith(fetch(e.request).then(r => {
      if (r.ok && !r.redirected) { const c = r.clone(); caches.open(VERSION).then(x => x.put('./index.html', c)); }
      return r;
    }).catch(() => caches.match('./index.html')));
    return;
  }
  e.respondWith(caches.match(e.request, {ignoreSearch: true}).then(r => r || fetch(e.request)));
});
