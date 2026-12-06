import { expect, test, type Locator, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'

// PR5a, rodada de correção da revisão cruzada: os 5 achados, cada um como o revisor reproduziu no build de produção.
const NOW = new Date('2026-10-21T10:00:00')
const empty = { version: 1, records: {}, reviews: [], moduleOrigins: {}, customModules: [], customItems: [], settings: {} }

const ITEMS = 'p-5' // discursiva, itens a) 9 · b) 64 · c) 12345
const ITEMS_LABEL = 'Olimpíada Exemplo 2006 · Nível 2 · 2ª fase · Questão 9'
const ANSWERS = { a: '9', b: '64', c: '12345' } as const

const main = (page: Page) => page.getByRole('main')
const tab = (page: Page, name: string) => page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name, exact: true })
const title = (page: Page, name: string | RegExp) => main(page).getByRole('heading', { level: 1, name })
const pressed = (scope: Page | Locator, name: string) => scope.getByRole('button', { name, exact: true })
const region = (page: Page) => page.getByRole('region', { name: ITEMS_LABEL, exact: true })
const check = (page: Page) => region(page).getByRole('group', { name: 'Conferir resposta' })
const item = (page: Page, label: string) => check(page).getByRole('group', { name: `Item ${label}`, exact: true })
const drafts = async (page: Page) => JSON.parse((await page.evaluate(() => sessionStorage.getItem('atlas.resolucao.rascunho'))) ?? '{}') as Record<string, unknown>

async function seed(page: Page, state: object = empty) {
  await page.clock.setFixedTime(NOW)
  await page.addInitScript((state) => {
    if (localStorage.getItem('pr5a-revisao')) return
    localStorage.setItem('pr5a-revisao', '1')
    localStorage.setItem('atlas.state.v1', JSON.stringify(state))
  }, state)
}

async function confer(page: Page, label: keyof typeof ANSWERS, value: string = ANSWERS[label]) {
  await item(page, label).getByRole('textbox').fill(value)
  await item(page, label).getByRole('button', { name: 'Conferir', exact: true }).click()
}

async function openItems(page: Page) {
  await page.goto(`/#/treinar/${ITEMS}`)
  await expect(region(page).getByRole('heading', { level: 1, name: ITEMS_LABEL })).toBeVisible()
}

test.describe('achado 1: rascunho de rodada encerrada', () => {
})

test.describe('achado 2: progresso trocado ou zerado', () => {
})

test.describe('ressalva 1: apagar ou restaurar em outra aba do mesmo navegador', () => {
  /** aba A: questão sem tentativas com os três itens conferidos ("Bateu!") e a solução aberta como conferência */
  async function conferredInTabA(page: Page) {
    await seed(page)
    await openItems(page)
    for (const label of ['a', 'b', 'c'] as const) await confer(page, label)
    await check(page).getByRole('button', { name: /^Conferir a solução/ }).click()
    await expect(check(page).getByRole('button', { name: 'Ocultar a solução' })).toBeVisible()
    await expect.poll(async () => Object.keys(await drafts(page))).toEqual([ITEMS])
  }
  /** nada da conferência de antes: sem texto, sem "Bateu!" e sem a solução liberada */
  async function expectNothingBack(page: Page, labels: string[] = ['a', 'b', 'c']) {
    for (const label of labels) {
      await expect(item(page, label).getByRole('textbox'), `${label}) vazio`).toHaveValue('')
      await expect(item(page, label).getByRole('status'), `${label}) sem conferência`).toHaveText('')
    }
    await expect(check(page).getByRole('button', { name: /^Conferir a solução/ }), 'a solução não fica liberada').toHaveCount(0)
    await expect(check(page).getByText(/^A solução abre como conferência quando você preenche/)).toBeVisible()
  }
})

test.describe('achados 3 e 4: memória por entrada do histórico', () => {
  test('achado 3 (visita): Semana/Próxima → Treinar → Hoje pela barra → Voltar 2× devolve "Próxima" à entrada antiga', async ({ page }) => {
    await seed(page)
    await page.goto('/#/')
    await main(page).getByRole('link', { name: 'Semana', exact: true }).click()
    await pressed(main(page), 'Próxima').click()
    await expect(pressed(main(page), 'Próxima')).toHaveAttribute('aria-pressed', 'true')
    await tab(page, 'Treinar').click()
    await expect(title(page, 'Banco olímpico')).toBeVisible()
    await tab(page, 'Hoje').click()
    await main(page).getByRole('link', { name: 'Semana', exact: true }).click()
    await expect(pressed(main(page), 'Esta'), 'visita nova: "Esta"').toHaveAttribute('aria-pressed', 'true')
    await page.goBack()
    await page.goBack()
    await expect(title(page, 'Banco olímpico')).toBeVisible()
    await page.goBack()
    await expect(title(page, 'Semana')).toBeVisible()
    await expect(pressed(main(page), 'Próxima'), 'a entrada antiga continua com "Próxima"').toHaveAttribute('aria-pressed', 'true')
  })

  test('achado 4: rota colada e hash editado não impedem a próxima entrada limpa pela barra', async ({ page }) => {
    await seed(page)
    await page.goto('/#/semana')
    await pressed(main(page), 'Próxima').click()
    await expect(pressed(main(page), 'Próxima')).toHaveAttribute('aria-pressed', 'true')
    await page.evaluate(() => { location.hash = '#/treinar' })
    await expect(title(page, 'Banco olímpico')).toBeVisible()
    await tab(page, 'Hoje').click()
    await main(page).getByRole('link', { name: 'Semana', exact: true }).click()
    await expect(pressed(main(page), 'Esta'), 'entrada limpa: "Esta"').toHaveAttribute('aria-pressed', 'true')
  })
})

test.describe('achado 5: a devolução da rolagem do Treinar não disputa com o foco', () => {
  async function openMidCard(page: Page) {
    await seed(page)
    await page.goto('/#/treinar?busca=vestibular')
    await expect(title(page, 'Banco olímpico')).toBeVisible()
    const cards = page.locator('section[aria-labelledby="atlas-heading"]').getByRole('link', { name: /^Resolver: / })
    await expect(cards.first()).toBeVisible()
    const card = cards.nth(Math.floor((await cards.count()) / 2))
    await card.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    // mede com a página parada (a lista termina de chegar e de assentar depois do primeiro desenho)
    const at = () => card.evaluate((el) => Math.round(el.getBoundingClientRect().top))
    await expect.poll(async () => { const before = await at(); await page.waitForTimeout(150); return (await at()) - before }).toBe(0)
    await card.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    const top = await at()
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(400)
    const label = (await card.getAttribute('aria-label'))!.replace(/^Resolver: /, '')
    await card.click()
    await expect(page.getByRole('region', { name: label, exact: true })).toBeVisible()
    return { card, top }
  }
})
