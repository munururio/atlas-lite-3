import { expect, test, type Page } from '@playwright/test'

// PR4a — espaço de resolução compartilhado (decisões D1, D2, D3 e D11). Relógio e estado do p4-plano-hoje.e2e.ts:26
// (quarta 21/10/2026 10:00; PFC declarado "Sei usar"), para a sessão de hoje ter problemas.
const NOW = new Date('2026-10-21T10:00:00')
const BEFORE = '2026-10-19T12:00:00.000Z'
const FIRST_PFC = 'Olimpíada Exemplo 2005 · Nível 2 · 2ª fase · Questão 2'
const NEXT_PFC = 'Olimpíada Exemplo 2007 · Nível 1 · 1ª fase · Questão 23'
const PROBLEMA_COM_ITENS = 'Olimpíada Exemplo 2010 · Nível 2 · 2ª fase · Questão 8'
const empty = { version: 1, records: {}, reviews: [], moduleOrigins: {}, customModules: [], customItems: [], settings: {} }
const knowledge = { declared: { 'cnt.pfc': { level: 'uso', at: BEFORE } }, flags: {}, watchedModules: {}, keepUnPractice: true }

const saved = (page: Page) => page.evaluate(() => localStorage.getItem('atlas.state.v1'))
const olympic = async (page: Page) => (JSON.parse((await saved(page)) ?? '{}').olympic ?? {}) as {
  attempts?: Array<{ problemId: string; result: string }>
  inProgress?: Record<string, { pauses: string[]; help?: string }>
}
const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true })
const roteiroRows = (page: Page) =>
  page.getByRole('region', { name: 'Roteiro de hoje' }).locator('section[aria-label] li button').evaluateAll((els) => els.map((el) => el.textContent?.trim() ?? ''))

async function open(page: Page, state: object = { ...empty, knowledge }) {
  await page.clock.setFixedTime(NOW)
  await page.addInitScript((state) => {
    if (sessionStorage.getItem('pr4a-seeded')) return
    sessionStorage.setItem('pr4a-seeded', '1')
    localStorage.clear()
    localStorage.setItem('atlas.state.v1', JSON.stringify(state))
  }, state)
  await page.goto('/#/')
  await expect(page.getByRole('region', { name: /^(Agora|Em andamento)$/ })).toBeVisible()
}

test('endereço direto (favorito) sem histórico: Voltar leva ao contexto lógico; problema que não existe diz isso', async ({ page }) => {
  await page.clock.setFixedTime(NOW)
  await page.goto('/#/treinar/p-3?de=habilidade&habilidade=cnt.pfc')
  await page.getByRole('button', { name: 'Voltar à habilidade' }).click()
  await expect(page).toHaveURL(/#\/habilidade\/cnt\.pfc$/)
  await page.goto('/#/treinar/nao-existe')
  await expect(page.getByText('Este problema não está mais no banco.')).toBeVisible()
  await page.getByRole('button', { name: 'Voltar a Treinar' }).click()
  await expect(page).toHaveURL(/#\/treinar$/)
})
