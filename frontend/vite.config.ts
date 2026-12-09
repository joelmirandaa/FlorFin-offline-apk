import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Build do app. Não há servidor nem PWA: o Capacitor empacota o dist/ no APK (npm run apk).
export default defineConfig({
  plugins: [react(), tailwindcss()],
})
