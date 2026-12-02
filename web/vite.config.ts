import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

const DAY = 24 * 60 * 60

// https://vite.dev/config/
export default defineConfig({
  base: './',
  plugins: [
    react(),
    VitePWA({
      // New versions download in the background and apply on the next launch.
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      manifest: {
        id: './',
        name: 'Kde nabít',
        short_name: 'Kde nabít',
        description: 'Nejlevnější nabíječky pro elektromobily v okolí podle vašich karet a tarifů.',
        lang: 'cs',
        start_url: './',
        scope: './',
        display: 'standalone',
        orientation: 'portrait',
        // The status bar follows the theme-color meta tags in index.html (light/dark), but an installed
        // Android app takes its navigation bar colour only from here, which can't vary by scheme:
        // dark, to match the dark theme (--bg in index.css).
        theme_color: '#111318',
        background_color: '#ffffff',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // App shell is precached; station data is handled at runtime (below) so it can refresh.
        globPatterns: ['**/*.{js,css,html,svg,png}'],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        navigateFallback: 'index.html',
        runtimeCaching: [
          {
            // Stations + tariffs: show the stored copy immediately, refresh in the background.
            urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.includes('/data/'),
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'data', expiration: { maxEntries: 10 } },
          },
          {
            // Map style, sprites and glyphs change rarely.
            urlPattern: ({ url }) =>
              url.hostname === 'tiles.openfreemap.org' && /^\/(styles|sprites|fonts)\//.test(url.pathname),
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'map-style',
              expiration: { maxEntries: 300, maxAgeSeconds: 60 * DAY },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // Vector tiles the user has seen; ~1500 tiles ≈ 50 MB, oldest evicted first.
            urlPattern: ({ url }) => url.hostname === 'tiles.openfreemap.org',
            handler: 'CacheFirst',
            options: {
              cacheName: 'map-tiles',
              expiration: { maxEntries: 1500, maxAgeSeconds: 30 * DAY, purgeOnQuotaError: true },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
})
