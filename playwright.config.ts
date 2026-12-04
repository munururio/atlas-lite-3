import { defineConfig } from '@playwright/test'

// Testes e2e contra o build de produção (vite preview), num celular de 390 px.
// Sufixo .e2e.ts (não .spec.ts): o Vitest roda *.spec.ts por padrão e quebraria o `npm test`.
export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: '**/*.e2e.ts',
  // cada teste é um roteiro inteiro (o e6 leva ~15 s aqui); o padrão de 30 s fica justo num runner lento
  timeout: 60_000,
  // falha intermitente deve aparecer, não ser escondida
  retries: 0,
  forbidOnly: !!process.env.CI,
  // o relatório HTML é o que o CI envia quando um teste falha
  reporter: [['list'], ['html', { open: 'never' }]],
  webServer: {
    command: 'npm run build && npx vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
  use: {
    baseURL: 'http://localhost:4173/',
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    trace: 'retain-on-failure',
    // o build registra um service worker (offline): ele tiraria os pedidos do alcance de page.route e trocaria o
    // controlador da página no meio dos roteiros. Bloqueado por padrão; tests/e2e/offline-sw.e2e.ts o liga e testa
    serviceWorkers: 'block',
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
})
