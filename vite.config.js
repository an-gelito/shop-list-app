import { copyFileSync, mkdirSync } from 'node:fs'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// The receipt reader's files are big, so they are served by us but only downloaded on first use.
mkdirSync('public/ocr', { recursive: true })
for (const f of [
  'tesseract.js/dist/worker.min.js',
  'tesseract.js-core/tesseract-core-simd-lstm.wasm.js',
  '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz',
]) copyFileSync(`node_modules/${f}`, `public/ocr/${f.split('/').pop()}`)

export default defineConfig({
  base: './', // works at any address, including a GitHub Pages subfolder
  plugins: [
    react(),
    VitePWA({
      // A new version waits until the app is closed, so it never reloads mid-shopping.
      registerType: 'prompt',
      injectRegister: 'script-defer',
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,woff2,wasm}'],
        globIgnores: ['ocr/**'],
        clientsClaim: true, // so the receipt reader is cached even on the very first visit
        runtimeCaching: [{
          urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.includes('/ocr/'),
          handler: 'CacheFirst',
          options: { cacheName: 'receipt-reader-7', cacheableResponse: { statuses: [200] } },
        }],
      },
      manifest: {
        name: 'Shop List App',
        short_name: 'Shop List',
        description: 'Plan groceries, stay on budget, and compare store prices.',
        display: 'standalone',
        start_url: './',
        background_color: '#F4F0EB',
        theme_color: '#1A1D46',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
})
