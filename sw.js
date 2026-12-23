// sw.js. The service worker. It makes the page installable and lets it open
// offline.
//
// The site is published on every push to main and games.json changes every
// week, so visitors must not be stuck with old files:
//
//   navigations and games.json  network first, cache only if that fails
//   everything else same-origin from the cache, then updated in the background,
//                               so an old file is used at most once
//   cross-origin                left to the browser
//
// Fonts and BGG's images are cross-origin. Caching those responses uses a lot
// of the storage quota, and the worker can't check whether they loaded
// correctly.
//
// Changing VERSION deletes the old caches. Normal updates don't need it, but it
// helps if a bad file gets stuck.

const VERSION = 'v1';
const CACHE = `gameknight-${VERSION}`;

// What the page needs to open offline. The paths are relative, so they also
// work from a repo subpath.
const SHELL = [
  './',
  './index.html',
  './css/styles.css',
  './js/app.js',
  './js/data.js',
  './js/link.js',
  './js/questions.js',
  './js/ranking.js',
  './data/games.json',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

// Added one at a time, because addAll fails the whole install if one file is
// missing, for example after a fork renames something.
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await Promise.allSettled(SHELL.map((url) => cache.add(url)));
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
      await self.clients.claim();
    })()
  );
});

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response && response.ok) await cache.put(request, response.clone());
    return response;
  } catch {
    const hit = await cache.match(request);
    if (hit) return hit;
    // Offline, on a URL that is not cached: open the app anyway.
    const shell = await cache.match('./index.html');
    return shell || Response.error();
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  const update = fetch(request)
    .then(async (response) => {
      if (response && response.ok) await cache.put(request, response.clone());
      return response;
    })
    .catch(() => null);
  if (hit) return hit;
  const fresh = await update;
  return fresh || Response.error();
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  const isData = url.pathname.endsWith('/data/games.json');
  const isNavigation = request.mode === 'navigate';
  event.respondWith(isNavigation || isData ? networkFirst(request) : staleWhileRevalidate(request));
});
