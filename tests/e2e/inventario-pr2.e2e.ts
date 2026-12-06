import { expect, test, type Locator, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import type { KnowledgeState } from '../../src/curriculum/knowledge'
import type { AtlasState } from '../../src/state/store'
import type { ExamState } from '../../src/state/agenda'

const WEDNESDAY = new Date('2026-10-21T10:00:00')
const BEFORE = '2026-10-19T12:00:00.000Z'
const PFC = 'Princípio fundamental da contagem'
const FIRST_PROBLEM = 'Olimpíada Exemplo 2005 · Nível 2 · 2ª fase · Questão 2'
const PRACTICE = 'mod-4.lista-1'
const knowledge: KnowledgeState = {
  declared: { 'cnt.pfc': { level: 'uso', at: BEFORE } },
  flags: {}, watchedModules: {}, keepUnPractice: true,
}
const exams: ExamState = {
  version: 1,
  imported: {},
  created: [{ id: 'local-inventario', subject: 'Geografia', date: '2026-10-26', type: 'trimestral', difficulty: 'normal', done: false }],
}

const main = (page: Page) => page.getByRole('main')
const link = (scope: Page | Locator, name: string | RegExp) => scope.getByRole('link', { name, exact: typeof name === 'string' })
const button = (scope: Page | Locator, name: string | RegExp) => scope.getByRole('button', { name, exact: typeof name === 'string' })
const region = (page: Page, name: string | RegExp) => main(page).getByRole('region', { name, exact: typeof name === 'string' })
const mainTab = (page: Page, name: string) => link(page.getByRole('navigation', { name: 'Principal' }), name)
const secondaryLink = (page: Page, name: string) => link(page.getByRole('navigation', { name: 'Acesso secundário' }), name)
const title = (page: Page, name: string | RegExp) => main(page).getByRole('heading', { level: 1, name })

async function seed(page: Page, progress: Partial<AtlasState> = {}, agenda?: ExamState) {
  await page.addInitScript(({ progress, agenda }) => {
    if (sessionStorage.getItem('inventory-seeded')) return
    sessionStorage.setItem('inventory-seeded', 'true')
    localStorage.setItem('atlas.state.v1', JSON.stringify({
      version: 1, records: {}, reviews: [], moduleOrigins: {}, customModules: [], customItems: [], settings: {}, ...progress,
    }))
    if (agenda) localStorage.setItem('atlas.exams.v1', JSON.stringify(agenda))
  }, { progress, agenda })
}

// O orçamento é para chegar à função. Interações dentro da tela são exercitadas
// quando necessárias para mostrar a próxima função do inventário, como o 2º toque.
async function fromToday(page: Page, url = '/') {
  await page.goto(`${url}#/`)
  let touches = 0
  return async (control: Locator) => {
    touches += 1
    expect(touches, 'toques a partir de Hoje').toBeLessThanOrEqual(3)
    await expect(control).toHaveAccessibleName(/\S/)
    await control.click()
  }
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(WEDNESDAY)
})

test('inventário de Semana: dias, Esta, Próxima, prévia e disponibilidade', async ({ page }) => {
  const touch = await fromToday(page)
  await touch(link(main(page), 'Semana'))
  await expect(title(page, 'Semana')).toBeVisible()
  await expect(button(main(page), 'Esta')).toHaveAttribute('aria-pressed', 'true')
  await touch(button(main(page), 'Próxima'))
  await expect(main(page).getByText(/^Prévia: supõe feito/)).toBeVisible()
  await expect(main(page).getByRole('switch', { name: /: disponível$/ })).toHaveCount(7)
  await touch(main(page).getByRole('switch', { name: 'Segunda 26: disponível' }))
  await expect(main(page).getByRole('switch', { name: 'Segunda 26: indisponível' })).toHaveAttribute('aria-checked', 'false')
})

test('inventário de Agenda: calendário, provas e folha', async ({ page }) => {
  await seed(page, {}, exams)
  const touch = await fromToday(page)
  await touch(secondaryLink(page, 'Agenda'))
  await expect(button(main(page), 'Mês anterior')).toBeVisible()
  await expect(button(main(page), 'Próximo mês')).toBeVisible()
  await expect(button(region(page, 'Próximas'), /^Geografia/)).toBeVisible()
  await touch(button(main(page), 'Nova prova'))
  await expect(page.getByRole('dialog', { name: 'Nova prova' })).toBeVisible()
})

test('inventário de Agenda: itens ignorados do calendário importado', async ({ page }) => {
  // O calendário real vem vazio. Sirva o mesmo app com o módulo de dados do Vite
  // acessível por URL para simular uma importação inválida só neste navegador.
  const { createServer } = await import('vite')
  const root = fileURLToPath(new URL('../../', import.meta.url))
  const server = await createServer({ root, server: { host: '127.0.0.1', port: 0, hmr: false } })
  try {
    await server.listen()
    const url = server.resolvedUrls?.local[0]
    if (!url) throw new Error('Endereço do servidor de teste indisponível')
    await page.route('**/src/data/schoolCalendar2026.json*', route => route.fulfill({
      contentType: 'text/javascript',
      body: 'export default { version: 1, exams: [{}] }',
    }))

    const touch = await fromToday(page, url)
    await touch(secondaryLink(page, 'Agenda'))
    await touch(main(page).locator('summary').filter({ hasText: '1 item do calendário importado foi ignorado' }))
    await expect(main(page).getByText('Item 1: falta o "id".', { exact: true })).toBeVisible()
  } finally {
    await server.close()
  }
})

test('inventário de Configurações: confirmação e escopo de apagar progresso', async ({ page }) => {
  const touch = await fromToday(page)
  await touch(secondaryLink(page, 'Configurações'))
  await touch(button(region(page, 'Seus dados'), 'Apagar progresso de matemática'))
  const reset = page.getByRole('dialog', { name: 'Apagar progresso' })
  await expect(reset).toContainText(/tentativas/i)
  await expect(reset).toContainText(/autoavaliação/i)
  await expect(reset).toContainText(/revisões/i)
  await expect(reset).toContainText(/agenda de provas e as preferências .* serão preservadas/i)
  await expect(reset).toContainText(/não pode ser desfeita/i)
})

test('inventário do Ponto de partida: abre de Configurações e volta depois de concluir', async ({ page }) => {
  const touch = await fromToday(page)
  await touch(secondaryLink(page, 'Configurações'))
  await touch(link(main(page), 'Ponto de partida'))
  await expect(title(page, 'Ponto de partida')).toBeVisible()
  await expect(main(page).getByRole('switch', { name: /^Exercícios do curso mesmo sabendo a teoria/ })).toBeVisible()
  for (const group of await main(page).getByRole('radiogroup').all()) {
    await group.getByRole('radio', { name: 'Não estudei', exact: true }).click()
  }
  await button(main(page), 'Concluir').click()
  await expect(title(page, 'Configurações')).toBeVisible()
})

test('inventário de Página não encontrada: endereço desconhecido com retorno acessível a Hoje', async ({ page }) => {
  const touch = await fromToday(page)
  // O endereço inexistente é digitado na barra do navegador.
  await page.goto('/#/rota-inexistente')
  await expect(main(page).getByText('Página não encontrada', { exact: true })).toBeVisible()
  await touch(link(main(page), 'Voltar para Hoje'))
  await expect(page).toHaveURL(url => url.hash === '#/')
})
