import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Sent with the built site (Cloudflare, and npm run preview). Not by the dev
// server: React's hot reload runs an inline script that this policy refuses
const securityHeaders = {
  'Content-Security-Policy': [
    "default-src 'self'",
    // The site's own scripts, Apple's sign-in script, the captcha's, Cloudflare Web Analytics' (which
    // Cloudflare adds to the page and which reports to /cdn-cgi/rum here), and the barcode reader's WebAssembly
    "script-src 'self' 'wasm-unsafe-eval' https://appleid.cdn-apple.com https://challenges.cloudflare.com https://static.cloudflareinsights.com",
    // Profile pictures and the 2FA QR code are data: images
    "img-src 'self' data:",
    "connect-src 'self' https://www.googleapis.com https://appleid.apple.com",
    // Apple's sign-in and the captcha (Cloudflare Turnstile) each open in a frame
    'frame-src https://appleid.apple.com https://challenges.cloudflare.com',
    "form-action 'self' https://appleid.apple.com",
    "object-src 'none'",
    "base-uri 'self'",
    // No other site may show this one in a frame and trick a member into tapping something
    "frame-ancestors 'none'",
  ].join('; '),
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  // HTTPS only, for 2 years. Browsers already force it for every .app address; this covers other clients
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
  // Only the barcode scanner needs a device (video only); nothing may ask for the rest
  'Permissions-Policy': 'camera=(self), microphone=(), geolocation=(), payment=(), usb=()',
};

// Cloudflare sends the same headers with the built site, from dist/_headers
const cloudflareHeaders = {
  name: 'cloudflare-headers',
  generateBundle() {
    const lines = Object.entries(securityHeaders).map(([name, value]) => `  ${name}: ${value}`);
    this.emitFile({
      type: 'asset',
      fileName: '_headers',
      source: [
        `/*\n${lines.join('\n')}`,
        // Vite fingerprints these files, so browsers can keep them until the hash changes.
        '/assets/*\n  Cache-Control: public, max-age=31536000, immutable',
        // Keep the app shell and worker fresh so a deploy can take effect on the next visit.
        '/index.html\n  Cache-Control: no-cache',
        '/asset-manifest.json\n  Cache-Control: no-cache',
        '/sw.js\n  Cache-Control: no-cache',
        '/manifest.webmanifest\n  Cache-Control: public, max-age=86400',
        '',
      ].join('\n'),
    });
  },
};

// The sign-in plugin's website code is its own file, which the app asks for as soon as it starts
// (socialSignIn.js). Preloading it from the HTML starts it with the app's script, not after it
const preloadSocialLogin = {
  name: 'preload-social-login',
  transformIndexHtml: {
    order: 'post',
    handler(html, { bundle }) {
      const chunk = Object.values(bundle ?? {}).find((c) =>
        c.facadeModuleId?.includes('capacitor-social-login/dist/esm/web.js'),
      );
      return chunk
        ? [{ tag: 'link', attrs: { rel: 'modulepreload', href: `/${chunk.fileName}` } }]
        : [];
    },
  },
};

export default defineConfig({
  plugins: [react(), preloadSocialLogin, cloudflareHeaders],
  // Lists every built file, so the service worker can keep them all on install.
  // Not the default .vite/ folder: static servers often hide dot folders
  build: { manifest: 'asset-manifest.json' },
  // Vitest runs the component tests (*.test.jsx) in a fake browser; node --test runs the *.test.js ones
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.jsx'],
    setupFiles: ['vitest.setup.js'],
    // No captcha unless a test turns it on (Captcha.test.jsx), whatever key .env has
    env: { VITE_TURNSTILE_SITE_KEY: '' },
  },
  server: {
    proxy: {
      // http://localhost:5173/api/auth/login -> http://127.0.0.1:5080/api/auth/login
      '/api': {
        target: 'http://127.0.0.1:5080/',
        changeOrigin: true,
        // Adds X-Forwarded-For so the API's rate limit sees each browser's IP, not the proxy's
        xfwd: true,
      },
    },
  },
  // The preview server reuses the proxy above. Only it answers a Cloudflare tunnel's address: the dev
  // server isn't made to face the internet, and has had bugs that let a visitor read any file on the Mac.
  // Only the named tunnel's domains: a quick tunnel (.trycloudflare.com) would skip the zone's
  // Cloudflare rules (rate limit, WAF, HTTPS redirect) on the way to this same Mac
  preview: {
    allowedHosts: ['.barmetric.app', '.repnetic.app'],
    headers: securityHeaders,
  },
});
