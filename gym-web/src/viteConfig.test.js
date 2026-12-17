import { test } from 'node:test';
import assert from 'node:assert/strict';
import config from '../vite.config.js';

test('only the built site answers a tunnel, and it sends the security headers', () => {
  // The dev server keeps Vite's default: localhost only
  assert.equal(config.server.allowedHosts, undefined);
  // Not .trycloudflare.com: a quick tunnel would skip the Cloudflare rules on barmetric.app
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
