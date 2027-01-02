import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// public/sw.js is a plain worker script, not a module, so it runs here with a stand-in `self`
// (it only adds its event listeners at the top level) and hands back keepBuild and keepPage,
// with fetch and caches swapped for the stand-ins a test sets here
const source = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
const stubs = {};
const on = {}; // what the worker listens for
const self = {
  addEventListener: (event, listener) => (on[event] = listener),
  location: { origin: 'https://app.test' },
};
// What the site answers: a built file it has, or the app's page for any other address, as Cloudflare does
const js = (text) => new Response(text, { headers: { 'content-type': 'text/javascript' } });
const html = (text) => new Response(text, { headers: { 'content-type': 'text/html' } });
const { keepBuild, keepPage } = new Function(
  'self',
  'fetch',
  'caches',
  `${source}\nreturn { keepBuild, keepPage };`,
)(self, (...args) => stubs.fetch(...args), {
  open: async () => stubs.cache,
  match: async (r) => stubs.cache.match(r),
});

// Just enough of the Cache API for keepBuild: entries by path, a fresh Response on each match
function fakeCache() {
  const kept = new Map();
  const path = (r) => (typeof r === 'string' ? r : new URL(r.url).pathname);
  return {
    kept,
    match: async (r) => kept.get(path(r))?.clone(),
    keys: async () => [...kept.keys()].map((p) => ({ url: `https://app.test${p}` })),
    put: async (r, response) => kept.set(path(r), response),
    delete: async (r) => kept.delete(path(r)),
  };
}

// asset-manifest.json as vite build writes it: the page's script and styles, and a file loaded later
const manifest = (build) =>
  new Response(
    JSON.stringify({
      'index.html': {
        file: `assets/index-${build}.js`,
        css: [`assets/index-${build}.css`],
        assets: [`assets/font-${build}.woff2`],
      },
      'src/scanner.js': { file: `assets/scanner-${build}.js` },
    }),
  );
const files = (build) => [
  `/assets/font-${build}.woff2`,
  `/assets/index-${build}.css`,
  `/assets/index-${build}.js`,
  `/assets/scanner-${build}.js`,
];

// The page on screen may still be the previous build and load its scanner late, so that build stays;
// one two deploys back can't be on screen any more
test('the service worker keeps this build and the one before it, and drops older ones', async () => {
  const cache = fakeCache();
  stubs.fetch = async (path) => js(path);
  const assets = () => [...cache.kept.keys()].filter((p) => p.startsWith('/assets/')).sort();
  await keepBuild(cache, manifest('A'));
  assert.deepEqual(assets(), files('A').sort());
  await keepBuild(cache, manifest('B'));
  assert.deepEqual(assets(), [...files('A'), ...files('B')].sort());
  await keepBuild(cache, manifest('C'));
  assert.deepEqual(assets(), [...files('B'), ...files('C')].sort());
});

test('of the languages, only one this phone has used is kept for no signal, and stays kept', async () => {
  const cache = fakeCache();
  stubs.fetch = async (path) => js(path);
  const languages = (build) =>
    new Response(
      JSON.stringify({
        'index.html': { file: `assets/index-${build}.js` },
        'src/text/fr.json': { file: `assets/fr-${build}.js` },
        'src/text/es.json': { file: `assets/es-${build}.js` },
      }),
    );
  await keepBuild(cache, languages('A'));
  assert.ok(!cache.kept.has('/assets/fr-A.js'));
  // Loaded once, so the fetch listener kept it
  cache.kept.set('/assets/fr-A.js', new Response('fr'));
  await keepBuild(cache, languages('B'));
  assert.ok(cache.kept.has('/assets/fr-B.js'));
  assert.ok(!cache.kept.has('/assets/es-B.js'));
});

// Opening /robots.txt or /tools in the browser is a page visit too: keeping that as '/' would make the
// next app open show robots.txt, or the calculators' title, instead of the app
test('any page visit keeps a fresh copy of the app itself, and only if it is a web page', async () => {
  const cache = fakeCache();
  cache.kept.set('/', new Response('the app'));
  stubs.cache = cache;
  stubs.fetch = async (r) =>
    r === '/asset-manifest.json'
      ? manifest('A')
      : new Response('User-agent: *', { headers: { 'content-type': 'text/plain' } });
  await keepPage();
  assert.equal(await (await cache.match('/')).text(), 'the app');

  stubs.fetch = async (r) =>
    r === '/asset-manifest.json'
      ? manifest('B')
      : r === '/'
        ? new Response('new app', { headers: { 'content-type': 'text/html; charset=utf-8' } })
        : js(r);
  await keepPage();
  assert.equal(await (await cache.match('/')).text(), 'new app');
});

// Two deploys close together: the list is the old build's, and its files are already gone. The site
// answers those with the app's page, which kept as a script would open the app blank
test('a build whose files are already gone is not kept, and the one before it still opens', async () => {
  const cache = fakeCache();
  stubs.cache = cache;
  const site = (build, gone) => async (r) =>
    r === '/asset-manifest.json'
      ? manifest(build)
      : r === '/' || gone
        ? html(`page ${build}`)
        : js(r);
  stubs.fetch = site('A');
  await keepPage();
  stubs.fetch = site('B', true);
  await assert.rejects(keepPage());
  assert.equal(await (await cache.match('/')).text(), 'page A');
  assert.deepEqual(
    [...cache.kept.keys()].filter((p) => p.startsWith('/assets/')).sort(),
    files('A'),
  );
  // The next open has the newest build
  stubs.fetch = site('C');
  await keepPage();
  assert.equal(await (await cache.match('/')).text(), 'page C');
  assert.ok(cache.kept.has('/assets/index-C.js'));
});

test('a script asked for after a deploy removed it is never kept as the web page that came back', async () => {
  const cache = fakeCache();
  stubs.cache = cache;
  const ask = async (path, answer) => {
    stubs.fetch = async () => answer;
    let response;
    const request = { url: `https://app.test${path}`, method: 'GET' };
    on.fetch({ request, respondWith: (r) => (response = r), waitUntil: () => {} });
    await response;
    await new Promise((done) => setTimeout(done)); // it's kept after it's answered
  };
  await ask('/assets/scanner-A.js', html('the app'));
  assert.ok(!cache.kept.has('/assets/scanner-A.js'));
  await ask('/assets/scanner-B.js', js('scanner'));
  assert.ok(cache.kept.has('/assets/scanner-B.js'));
});

// Runs one of the worker's listeners and waits for what it asked the browser to wait for
async function fire(event, details) {
  let done;
  on[event]({ ...details, waitUntil: (promise) => (done = promise) });
  await done;
}

test('a new message shows who wrote, one notification a chat, and the number on the icon', async () => {
  const shown = [];
  let badge;
  self.navigator = { setAppBadge: async (n) => (badge = n) };
  self.registration = { showNotification: async (...args) => shown.push(args) };
  const news = { title: 'New message from Sam', chat: 9, page: 'coach', unread: 3 };
  await fire('push', { data: { json: () => news } });
  const [title, { body, tag, data }] = shown[0];
  assert.deepEqual(
    [title, body, tag, data, badge],
    ['New message from Sam', 'Tap to read it', 'chat-9', { chat: 9, page: 'coach' }, 3],
  );
  // iPhones before 16.4 and most computers have no such number: the notification still shows
  self.navigator = {};
  await fire('push', { data: { json: () => news } });
  assert.equal(shown.length, 2);
});

test('a reminder shows its own words, leaves the number alone, and opens its page', async () => {
  const shown = [];
  let badge = 2;
  self.navigator = { setAppBadge: async (n) => (badge = n) };
  self.registration = { showNotification: async (...args) => shown.push(args) };
  const text = { title: 'Time to train', body: 'Pull day is next. 5 exercises.', remind: 'train' };
  await fire('push', { data: { json: () => text } });
  const [title, { body, tag, data }] = shown[0];
  assert.deepEqual(
    [title, body, tag, badge],
    ['Time to train', 'Pull day is next. 5 exercises.', 'remind-train', 2],
  );
  const opened = [];
  self.clients = { matchAll: async () => [], openWindow: async (address) => opened.push(address) };
  await fire('notificationclick', { notification: { data, close: () => {} } });
  assert.deepEqual(opened, ['/?remind=train']);
});

test('tapping it opens the chat in the app already open, or opens the app at it', async () => {
  const said = [];
  const page = (path) => ({
    url: `https://app.test${path}`,
    postMessage: (m) => said.push([path, m]),
    focus: async () => said.push([path, 'focus']),
  });
  let windows = [page('/privacy'), page('/')];
  self.clients = {
    matchAll: async () => windows,
    openWindow: async (address) => said.push(['new', address]),
  };
  const notification = { data: { chat: 9, page: 'coach' }, close: () => said.push('closed') };
  await fire('notificationclick', { notification });
  assert.deepEqual(said.splice(0), ['closed', ['/', { chat: 9, page: 'coach' }], ['/', 'focus']]);
  windows = [page('/privacy')];
  await fire('notificationclick', { notification });
  assert.deepEqual(said, ['closed', ['new', '/?chat=9&page=coach']]);
});
