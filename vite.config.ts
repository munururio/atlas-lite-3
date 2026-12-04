import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { serviceWorkerPlugin } from './scripts/pwa/sw-plugin'

// base relativo: o build funciona aberto de qualquer subpasta (ex.: GitHub Pages)
export default defineConfig({
  base: './',
  // serviceWorkerPlugin: só no build, gera dist/sw.js (offline; README-apk.md)
  plugins: [react(), tailwindcss(), serviceWorkerPlugin()],
  // React e o roteador num pedaço próprio: mudam pouco e ficam em cache entre versões do app
  build: {
    rollupOptions: { output: { manualChunks: { react: ['react', 'react-dom', 'react-router'] } } },
  },
  server: { host: true },
  preview: { host: true },
})
