// Lets the app open with no signal: it keeps the current build's files (of the languages, only the ones
// used) and answers with those copies first. Icons and the like come from the network when it can.
const CACHE = 'gym-app-v1';
const MANIFEST = '/asset-manifest.json';

// '/assets/x.js' for every file Vite built, from the manifest it writes next to them
const builtFiles = (manifest) =>
  [
    ...new Set(
      Object.values(manifest).flatMap((c) => [c.file, ...(c.css ?? []), ...(c.assets ?? [])]),
    ),
  ].map((f) => `/${f}`);

// The site answers with the app's page, and a 200, for a file a deploy has removed. Kept as a script,
// it would open the app blank
const isBuilt = (response) =>
  response.ok && !response.headers.get('content-type')?.includes('text/html');

// Keeps a build's files (only the ones not kept yet), then drops files from before the previous build.
// The previous build stays: the page on screen may still be it, and it loads some files only when
// they're used (the barcode scanner), which after a deploy the server no longer has
async function keepBuild(cache, manifest) {
  const now = await manifest.clone().json();
  const before = await cache.match(MANIFEST).then((kept) => kept?.json() ?? {});
  const keep = new Set([...builtFiles(now), ...builtFiles(before)]);
  const kept = new Set((await cache.keys()).map((r) => new URL(r.url).pathname));
  // Of the languages (src/text), only one this phone has used: the rest would be a download for nothing
  const wanted = Object.entries(now).filter(
    ([source]) => !source.startsWith('src/text/') || kept.has(`/${before[source]?.file}`),
  );
  const missing = builtFiles(Object.fromEntries(wanted)).filter((f) => !kept.has(f));
  const files = await Promise.all(missing.map((f) => fetch(f)));
  if (!files.every(isBuilt)) throw new Error("This build's files are gone: a newer one is out");
  await Promise.all(missing.map((f, i) => cache.put(f, files[i])));
  await cache.put(MANIFEST, manifest);
  for (const req of await cache.keys()) {
    const path = new URL(req.url).pathname;
    if (path.startsWith('/assets/') && !keep.has(path)) await cache.delete(req);
  }
}

self.addEventListener('install', (event) =>
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await cache.add('/');
      await keepBuild(cache, await fetch(MANIFEST, { cache: 'no-store' }));
      await self.skipWaiting();
    })(),
  ),
);

self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  // API calls are never kept: the outbox handles saving, and an old copy of account data would be wrong
  if (
    event.request.method !== 'GET' ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith('/api/')
  )
    return;
  // Built files have their hash in the name and never change, so the kept copy is always right.
  // Cache first means weak gym signal doesn't stall the app waiting on the network
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(event.request).then((kept) => kept ?? fetchAndKeep(event.request)),
    );
    return;
  }
  // Opening the app shows the kept page at once instead of waiting on a slow link;
  // the fresh copy fetched alongside it is the one shown on the next open.
  // Every address is the same one-page app, so there's one copy, under '/': a copy per address
  // (/?membership=done) would only update when that address opens, and point at deleted files
  if (event.request.mode === 'navigate') {
    const fresh = keepPage();
    event.waitUntil(fresh.catch(() => {}));
    event.respondWith(caches.match('/').then((kept) => kept ?? fresh));
    return;
  }
  // Everything else (icons) can change, so try the network first
  event.respondWith(
    fetchAndKeep(event.request).catch(
      async () => (await caches.match(event.request)) ?? (await caches.match('/')),
    ),
  );
});

// A new message (push.rs): who wrote, never what they said. One notification per chat, a newer one
// taking its place; the tag is also how the app closes it once it's read (push.js). Or a reminder
// (reminders.rs): `remind` is 'train' or 'weigh', and it has words of its own
self.addEventListener('push', (event) => {
  const { title, body = 'Tap to read it', chat, page, unread, remind } = event.data.json();
  // The number on the app's icon, where the phone can
  if (!remind) self.navigator.setAppBadge?.(unread)?.catch(() => {});
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/icon-192.png',
      tag: remind ? `remind-${remind}` : `chat-${chat}`,
      renotify: true,
      data: remind ? { remind } : { chat, page },
    }),
  );
});

// Tapped: that chat, or the page a reminder is about, in the app if it's open already
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const about = event.notification.data;
  event.waitUntil(
    (async () => {
      const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      // Not one on /privacy or /tools, which don't have the app in them
      const app = open.find((w) => new URL(w.url).pathname === '/');
      if (!app) return self.clients.openWindow(`/?${new URLSearchParams(about)}`);
      app.postMessage(about);
      return app.focus();
    })(),
  );
});

// A new build's page replaces the kept one only once that build's files are kept too:
// otherwise the next open with no signal would load scripts that aren't here, and show nothing
async function keepPage() {
  const [page, manifest] = await Promise.all([
    // Not the address being opened: /tools and the policies have their own title in their HTML, and
    // /robots.txt isn't the app at all
    fetch('/'),
    fetch(MANIFEST, { cache: 'no-store' }),
  ]);
  // Only a web page is kept: anything else a broken deploy sent would show instead of the app
  if (!page.ok || !manifest.ok || !page.headers.get('content-type')?.includes('text/html'))
    return page;
  const cache = await caches.open(CACHE);
  await keepBuild(cache, manifest);
  await cache.put('/', page.clone());
  return page;
}

function fetchAndKeep(request) {
  const isAsset = new URL(request.url).pathname.startsWith('/assets/');
  return fetch(request).then((response) => {
    if (isAsset ? isBuilt(response) : response.ok) {
      const copy = response.clone();
      caches.open(CACHE).then((cache) => cache.put(request, copy));
    }
    return response;
  });
}
