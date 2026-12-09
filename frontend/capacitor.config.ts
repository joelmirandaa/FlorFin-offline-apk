import type { CapacitorConfig } from '@capacitor/cli'

// Empacota o build do Vite (dist/) num app Android. Tudo roda dentro do APK, sem servidor.
const config: CapacitorConfig = {
  appId: 'br.com.florfin.offline',
  appName: 'FlorFin',
  webDir: 'dist',
  backgroundColor: '#FBF5EE',
}

export default config
