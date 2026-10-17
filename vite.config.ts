import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// base relativo: o build funciona aberto de qualquer subpasta (ex.: GitHub Pages)
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  server: { host: true },
  preview: { host: true },
})
