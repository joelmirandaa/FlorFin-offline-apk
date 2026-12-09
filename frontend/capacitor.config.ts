import type { CapacitorConfig } from '@capacitor/cli'

// Empacota o build do Vite (dist/) num app Android. Tudo roda dentro do APK, sem servidor.
const config: CapacitorConfig = {
  appId: 'br.com.florfin.offline',
  appName: 'FlorFin',
  webDir: 'dist',
  backgroundColor: '#FBF5EE',
  plugins: {
    // O app ocupa a tela toda (edge-to-edge) e recebe a altura das barras do Android em --safe-area-inset-*,
    // com o valor certo em qualquer versão do WebView. O CSS usa essas medidas para não ficar atrás das barras.
    SystemBars: { insetsHandling: 'css', initialViewportFitValueHint: 'cover' },
  },
}

export default config
