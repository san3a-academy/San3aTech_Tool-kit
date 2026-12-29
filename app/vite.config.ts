import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      workbox: {
        inlineWorkboxRuntime: true,
        // Only React routes fall back to the app shell. Every other page
        // (whiteboard, PCB kit, calendar, tools, onboarding…) is its own
        // static HTML and must be loaded from the network.
        navigateFallbackAllowlist: [/^\/$/, /^\/courses(\/|$)/],
        // The PCB kit is a separate app; don't precache it for every visitor.
        // The same goes for the parts of the debugging pages: only the first page's own files (index-*) are precached.
        globIgnores: ['**/node_modules/**', 'onboarding/**', 'employability/pcb-design-and-manufacturing/**', 'tools/diagram-studio/vendor/**', 'tools/enclosure-generator/vendor/**', 'assets/!(index)-*.js'],
        // Files that were used once open from this browser the next time, also without internet.
        runtimeCaching: [{
          urlPattern: ({ url, sameOrigin }) => sameOrigin && /^\/(assets|tools\/enclosure-generator\/(vendor|fonts))\//.test(url.pathname),
          handler: 'StaleWhileRevalidate',
          options: { cacheName: 'used-files', expiration: { maxEntries: 120, maxAgeSeconds: 60 * 60 * 24 * 60 } }
        }]
      },
      includeAssets: ['favicon.ico', 'apple-touch-icon.png', 'mask-icon.svg'],
      manifest: {
        name: 'San3a Academy Toolkit',
        short_name: 'San3aToolkit',
        description: 'Courses, tools, and utilities for San3a Academy',
        theme_color: '#CF2027',
        icons: [
          {
            src: 'pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png'
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png'
          }
        ]
      }
    }),
    {
      // Show the dashboard only once React has drawn it. Without this, coming
      // back from a tool flashes an empty page.
      name: 'render-blocking-entry',
      transformIndexHtml: {
        order: 'post',
        handler: (html) => html.replace('<script type="module" crossorigin', '<script type="module" blocking="render" crossorigin')
      }
    },
    {
      name: 'onboarding-rewrite',
      configureServer(server) {
        server.middlewares.use((req, _res, next) => {
          if (req.url && (req.url === '/onboarding' || req.url.startsWith('/onboarding?'))) {
            req.url = req.url.replace('/onboarding', '/onboarding/index.html');
          }
          // Serve public/<folder>/index.html for folder URLs (e.g. /whiteboard/,
          // /employability/pcb-design-and-manufacturing/) like Cloudflare does,
          // instead of falling back to the React app.
          if (req.url) {
            const [path, query = ''] = req.url.split('?');
            if (path.length > 1 && path.endsWith('/')) {
              const file = resolve(__dirname, 'public', `.${decodeURIComponent(path)}index.html`);
              if (file.startsWith(resolve(__dirname, 'public')) && existsSync(file)) {
                req.url = `${path}index.html${query ? `?${query}` : ''}`;
              }
            }
          }
          next();
        });
      }
    }
  ],
})
