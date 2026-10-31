import { defineConfig } from 'vitest/config'

// Testes de firestore.rules no emulador do Firestore (npm run test:rules).
// Sufixo .rules.ts: o `npm test` não os pega (precisam do emulador rodando).
export default defineConfig({
  test: {
    include: ['tests/rules/**/*.rules.ts'],
    environment: 'node',
    testTimeout: 30_000,
    hookTimeout: 60_000,
    fileParallelism: false,
  },
})
