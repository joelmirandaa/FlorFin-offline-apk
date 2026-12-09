import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // No APK o Capacitor já entrega os arquivos; service worker só atrapalharia as atualizações.
      disable: process.env.CAPACITOR === '1',
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'tema.js', 'icons/apple-touch-icon.png', 'brand/*.svg'],
      manifest: {
        name: 'FlorFin',
        short_name: 'FlorFin',
        description: 'O dinheiro que floresce: suas receitas, despesas, cartões e parcelamentos em um só lugar.',
        lang: 'pt-BR',
        start_url: '/',
        display: 'standalone',
        background_color: '#FBF5EE',
        theme_color: '#FBF5EE',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Dados financeiros nunca ficam em cache offline: só a interface.
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [],
      },
    }),
  ],
  server: {
    proxy: {
      '/api': 'http://localhost:8080',
    },
  },
})
