import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  base: './', // works at any address, including a GitHub Pages subfolder
  plugins: [
    react(),
    VitePWA({
      // A new version waits until the app is closed, so it never reloads mid-shopping.
      registerType: 'prompt',
      injectRegister: 'script-defer',
      workbox: { globPatterns: ['**/*.{js,css,html,png,woff2,wasm}'] },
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
