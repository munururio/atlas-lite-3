import type { CapacitorConfig } from '@capacitor/cli'

// APK do Atlas (README-apk.md): o Capacitor empacota o build local (dist/) dentro do app, que
// roda offline no celular, sem a Vercel. A pasta android/ é gerada na máquina de quem builda
// (`npx cap add android`) e não vai para o repositório.
const config: CapacitorConfig = {
  appId: 'com.atlaslite.app',
  appName: 'Atlas',
  webDir: 'dist',
  // fundo da WebView enquanto o app carrega: a mesma noite índigo do app (sem clarão branco)
  backgroundColor: '#17142A',
}

export default config
