/// <reference types="@capacitor/splash-screen" />
import type { CapacitorConfig } from '@capacitor/cli'

// APK do Atlas (README-apk.md): o Capacitor empacota o build local (dist/) dentro do app, que
// roda offline no celular, sem a Vercel. A pasta android/ é gerada na máquina de quem builda
// (`npx cap add android`) e não vai para o repositório.
const config: CapacitorConfig = {
  appId: 'com.atlaslite.app',
  appName: 'Atlas Lite',
  webDir: 'dist',
  // fundo da WebView enquanto o app carrega: a mesma noite índigo do app (sem clarão branco)
  backgroundColor: '#17142A',
  plugins: {
    // splash de abertura: noite índigo com o mascote (os recursos nativos saem de
    // `npm run apk:assets`, README-apk.md). Fica pouco tempo e some num fade curto, sem spinner.
    SplashScreen: {
      launchShowDuration: 400,
      launchAutoHide: true,
      launchFadeOutDuration: 250,
      backgroundColor: '#17142A',
      showSpinner: false,
      androidScaleType: 'CENTER_CROP',
    },
  },
}

export default config
