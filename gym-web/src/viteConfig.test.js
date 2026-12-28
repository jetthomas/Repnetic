import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import config from '../vite.config.js';

test('only the built site answers a tunnel, and it sends the security headers', () => {
  // The dev server keeps Vite's default: localhost only
  assert.equal(config.server.allowedHosts, undefined);
  // Not .trycloudflare.com: a quick tunnel would skip the site's Cloudflare rules
  assert.deepEqual(config.preview.allowedHosts, ['.barmetric.app', '.repnetic.app']);
  const headers = config.preview.headers;
  const csp = headers['Content-Security-Policy'];
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /script-src 'self' /);
  assert.doesNotMatch(csp, /'unsafe-(inline|eval)'/, 'no inline or eval scripts');
  // The captcha's script and frame
  assert.match(csp, /script-src [^;]*https:\/\/challenges\.cloudflare\.com/);
  assert.match(csp, /frame-src [^;]*https:\/\/challenges\.cloudflare\.com/);
  // Cloudflare Web Analytics' script (the Admin Status card's Website row)
  assert.match(csp, /script-src [^;]*https:\/\/static\.cloudflareinsights\.com/);
  assert.equal(headers['X-Frame-Options'], 'DENY');
  assert.equal(headers['X-Content-Type-Options'], 'nosniff');
  assert.match(headers['Strict-Transport-Security'], /max-age=63072000/);
  assert.match(headers['Permissions-Policy'], /camera=\(self\)/);
  assert.match(headers['Permissions-Policy'], /microphone=\(\)/);
});

test('the calculators and policies are built with a title, description and address of their own', () => {
  const home = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const files = {};
  const plugin = config.plugins.flat().find((p) => p.name === 'public-pages');
  plugin.generateBundle.handler.call(
    {
      emitFile: (f) => (files[f.fileName] = f.source),
      error: (message) => assert.fail(message),
    },
    {},
    { 'index.html': { source: home } },
  );
  assert.deepEqual(Object.keys(files), [
    'tools.html',
    'privacy.html',
    'unsubscribe.html',
    'terms.html',
  ]);
  assert.match(files['tools.html'], /<title>Free gym calculators: .* \| Repnetic<\/title>/);
  assert.match(files['tools.html'], /rel="canonical" href="https:\/\/repnetic\.app\/tools"/);
  const [, homeText] = home.match(/name="description"\s+content="([^"]*)"/);
  for (const page of Object.values(files)) {
    assert.ok(
      !page.includes('Workout and calorie tracker'),
      'nothing left of the home page’s title',
    );
    assert.ok(!page.includes(homeText), 'nor its description');
  }
});

test('the script that sets light or dark is the only inline one the policy lets run', () => {
  const home = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const inline = [...home.matchAll(/<script>([^]*?)<\/script>/g)];
  assert.equal(inline.length, 1);
  const hash = createHash('sha256').update(inline[0][1]).digest('base64');
  assert.ok(config.preview.headers['Content-Security-Policy'].includes(`'sha256-${hash}'`));
});

// lazy() only helps while nothing else imports the page the ordinary way
test('the pages opened now and then stay out of the first download', () => {
  const first = new Set();
  const follow = (file) => {
    if (first.has(file)) return;
    first.add(file);
    const code = readFileSync(new URL(file, import.meta.url), 'utf8');
    for (const [, from] of code.matchAll(/^(?:import|export)\b[^;(]*?['"](\.\/[^'"]+)['"];/gm))
      if (!/\.(css|json|svg)$/.test(from))
        follow(
          [`${from}.jsx`, `${from}.js`, from].find((f) => existsSync(new URL(f, import.meta.url))),
        );
  };
  follow('./main.jsx');
  assert.ok(first.has('./HomeScreen.jsx') && first.size > 100, `followed ${first.size} files`);
  for (const page of [
    'AdminScreen',
    'ClientsScreen',
    'CoachScreen',
    'PrivacyGate',
    'PrivacyPolicy',
    'RecipesScreen',
    'Terms',
    'Tools',
  ])
    assert.ok(!first.has(`./${page}.jsx`), page);
});
