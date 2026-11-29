import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Lists every built file, so the service worker can keep them all on install.
  // Not the default .vite/ folder: static servers often hide dot folders
  build: { manifest: 'asset-manifest.json' },
  // Vitest runs the component tests (*.test.jsx) in a fake browser; node --test runs the *.test.js ones
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.jsx'],
    setupFiles: ['vitest.setup.js'],
  },
  server: {
    allowedHosts: ['.trycloudflare.com'],
    proxy: {
      // http://localhost:5173/api/auth/login -> http://127.0.0.1:5080/auth/login
      '/api': {
        target: 'http://127.0.0.1:5080/',
        changeOrigin: true,
        // Adds X-Forwarded-For so the API's rate limit sees each browser's IP, not the proxy's
        xfwd: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
    },
  },
});
