import fs from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import legacy, { cspHashes } from '@vitejs/plugin-legacy';
import browserslist from 'browserslist';
import { browserslistToTargets } from 'lightningcss';

const { version } = JSON.parse(fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

// Oldest supported phones: Android 5.1 (its updatable WebView, Chrome 60+) and iOS 13.
const OLD_BROWSERS = ['chrome >= 60', 'safari >= 13', 'ios_saf >= 13'];

// The legacy plugin adds small inline loader scripts; allow exactly those in the page's Content-Security-Policy.
const allowLegacyScripts = {
  name: 'vexa-csp-legacy-hashes',
  transformIndexHtml(html) {
    return html.replace("script-src 'self'", `script-src 'self' ${cspHashes.map((h) => `'sha256-${h}'`).join(' ')}`);
  },
};

// Phone builds (VEXA_MOBILE=1) also get a legacy bundle for old WebViews. The desktop app loads from file://, where the
// legacy loader misbehaves, and its Chromium is modern, so it gets the modern bundle only.
const MOBILE = process.env.VEXA_MOBILE === '1';

// Relative base so the same build loads from Electron (file://) and Capacitor.
export default defineConfig({
  base: './',
  plugins: [
    react(),
    // Modern phones and the desktop app get the modern bundle; older WebViews get a transpiled, polyfilled copy.
    MOBILE && legacy({ targets: ['chrome >= 60', 'ios >= 12'], modernTargets: ['chrome >= 64', 'safari >= 13', 'ios >= 13', 'edge >= 79', 'firefox >= 67'], modernPolyfills: true }),
    MOBILE && allowLegacyScripts,
  ],
  define: { __APP_VERSION__: JSON.stringify(version) },
  // CSS is lowered for old WebViews too (logical properties such as inset-inline-start, the inset shorthand, nesting).
  css: { transformer: 'lightningcss', lightningcss: { targets: browserslistToTargets(browserslist(OLD_BROWSERS)) } },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    cssMinify: 'lightningcss',
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: { manualChunks: { react: ['react', 'react-dom'] } },
    },
  },
});
