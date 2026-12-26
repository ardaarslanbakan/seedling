// Offline support.
//
// On install, every file of the current build is saved (the list is written into this file at
// build time, see vite.config.ts), so the app opens with no connection, even on a first cold
// launch from the iPhone home screen. Pages are fetched fresh when online (3 s timeout) and served
// from the saved copy otherwise. Sync calls (/api) never touch the cache.
const BUILD = self.__SEEDLING_BUILD__ || { version: 'dev', files: ['/'] };
const CACHE = 'seedling-' + BUILD.version;
const NETWORK_TIMEOUT = 3000;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(BUILD.files.map((f) => new Request(f, { cache: 'reload' })))));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('seedling-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (err) => {
        clearTimeout(t);
        reject(err);
      },
    );
  });
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;

  // Build files have content hashes in their names: the saved copy is always right.
  if (url.pathname.startsWith('/assets/')) {
    e.respondWith(
      caches.match(req, { ignoreSearch: true }).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(CACHE).then((c) => c.put(req, copy));
            }
            return res;
          }),
      ),
    );
    return;
  }

  // The page, manifest and icons: fresh when online, saved copy when not.
  const key = req.mode === 'navigate' ? '/' : req;
  e.respondWith(
    withTimeout(fetch(req), NETWORK_TIMEOUT)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(key, copy));
        }
        return res;
      })
      .catch(() => caches.match(key, { ignoreSearch: true }).then((hit) => hit || Response.error())),
  );
});
