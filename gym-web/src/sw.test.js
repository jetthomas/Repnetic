import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// public/sw.js is a plain worker script, not a module, so it runs here with a stand-in `self`
// (it only adds its event listeners at the top level) and hands back keepBuild
const source = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
const { keepBuild } = new Function('self', `${source}\nreturn { keepBuild };`)({
  addEventListener() {},
});

// Just enough of the Cache API for keepBuild: entries by path, a fresh Response on each match
function fakeCache() {
  const kept = new Map();
  const path = (r) => (typeof r === 'string' ? r : new URL(r.url).pathname);
  return {
    kept,
    match: async (r) => kept.get(path(r))?.clone(),
    keys: async () => [...kept.keys()].map((p) => ({ url: `https://app.test${p}` })),
    addAll: async (paths) => paths.forEach((p) => kept.set(p, new Response(p))),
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
  const assets = () => [...cache.kept.keys()].filter((p) => p.startsWith('/assets/')).sort();
  await keepBuild(cache, manifest('A'));
  assert.deepEqual(assets(), files('A').sort());
  await keepBuild(cache, manifest('B'));
  assert.deepEqual(assets(), [...files('A'), ...files('B')].sort());
  await keepBuild(cache, manifest('C'));
  assert.deepEqual(assets(), [...files('B'), ...files('C')].sort());
});
