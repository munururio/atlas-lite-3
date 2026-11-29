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
  test('registrar e, sem sair, editar só um item: na recarga voltam só ele, sem as conferências da rodada encerrada', async ({ page }) => {
    await seed(page)
    await openItems(page)
    for (const label of ['a', 'b', 'c'] as const) await confer(page, label)
    for (const label of ['a', 'b', 'c']) await expect(item(page, label).getByRole('status')).toHaveText('Bateu!')
    await check(page).getByRole('button', { name: /^Conferir a solução/ }).click()
    await region(page).getByRole('group', { name: /^Registrar tentativa/ }).getByRole('button', { name: 'Resolvi sozinho', exact: true }).click()
    await expect(page.getByText('Resolvi sozinho · registrado').first()).toBeVisible()
    expect(await drafts(page), 'registrar apaga o rascunho').toEqual({})

    // sem sair da questão: a tela ainda mostra a rodada encerrada; só b) é editado
    await expect(item(page, 'a').getByRole('textbox')).toHaveValue('9')
    await item(page, 'b').getByRole('textbox').fill('100')
    await page.reload()
    await expect(item(page, 'b').getByRole('textbox'), 'o que foi editado depois do registro volta').toHaveValue('100')
    await expect(item(page, 'b').getByRole('status')).toHaveText('')
    for (const label of ['a', 'c']) {
      await expect(item(page, label).getByRole('textbox'), `${label}) era da rodada encerrada`).toHaveValue('')
      await expect(item(page, label).getByRole('status')).toHaveText('')
    }
    const saved = (await drafts(page))[ITEMS] as { values: string[]; checked: number[]; opened: boolean }
    expect(saved, 'nada da rodada encerrada no rascunho').toMatchObject({ values: ['', '100', ''], checked: [], opened: false })
  })

  test('registrar e só apertar "Conferir" num item da rodada encerrada não o devolve na recarga', async ({ page }) => {
    await seed(page)
    await openItems(page)
    await confer(page, 'a')
    await region(page).getByRole('group', { name: /^Registrar tentativa/ }).getByRole('button', { name: 'Resolvi sozinho', exact: true }).click()
    await expect(page.getByText('Resolvi sozinho · registrado').first()).toBeVisible()
    await item(page, 'a').getByRole('button', { name: 'Conferir', exact: true }).click()
    await page.reload()
    await expect(item(page, 'a').getByRole('textbox')).toHaveValue('')
    expect(await drafts(page)).toEqual({})
  })

  test('tentativa chegada de fora com a questão aberta (outra aba gravando o progresso): o texto antigo não volta', async ({ context, page }) => {
    await seed(page)
    await openItems(page)
    await confer(page, 'a')
    await expect.poll(async () => Object.keys(await drafts(page))).toEqual([ITEMS])

    // outra aba do mesmo progresso registra uma tentativa desta questão; esta aba recebe pelo armazenamento
    const other = await context.newPage()
    await other.clock.setFixedTime(NOW)
    await openItems(other)
    await region(other).getByRole('group', { name: /^Registrar tentativa/ }).getByRole('button', { name: 'Resolvi sozinho', exact: true }).click()
    await expect(other.getByText('Resolvi sozinho · registrado').first()).toBeVisible()
    await expect(region(page).getByRole('list').getByText('Resolvi sozinho'), 'a tentativa chegou a esta aba').toBeVisible()
    expect(await drafts(page), 'a troca de rodada apaga o rascunho').toEqual({})

    // aqui, só "Conferir" de novo no texto da rodada encerrada, e recarregar
    await item(page, 'a').getByRole('button', { name: 'Conferir', exact: true }).click()
    await page.reload()
    await expect(item(page, 'a').getByRole('textbox')).toHaveValue('')
  })
})

test.describe('achado 2: progresso trocado ou zerado', () => {
  test('"Apagar progresso de matemática" apaga o rascunho, mesmo de questão sem tentativa', async ({ page }) => {
    await seed(page)
    await openItems(page)
    await confer(page, 'a')
    await page.goto('/#/configuracoes')
    await page.getByRole('button', { name: 'Apagar progresso de matemática' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Apagar progresso', exact: true }).click()
    await expect(page.getByText('Progresso de matemática apagado').first()).toBeVisible()
    expect(await drafts(page)).toEqual({})
    await openItems(page)
    await expect(item(page, 'a').getByRole('textbox')).toHaveValue('')
    await expect(item(page, 'a').getByRole('status')).toHaveText('')
  })

  test('restaurar um backup apaga o rascunho, mesmo com as mesmas tentativas nesta questão', async ({ page }, testInfo) => {
    await seed(page)
    await openItems(page)
    await confer(page, 'a')
    // o backup baixado não leva o rascunho, e tem as mesmas tentativas (nenhuma) desta questão
    await page.goto('/#/configuracoes')
    const downloading = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Baixar backup' }).click()
    const file = testInfo.outputPath('backup.json')
    await (await downloading).saveAs(file)
    expect(readFileSync(file, 'utf8'), 'o rascunho não vai para o backup').not.toContain('rascunho')
    expect(Object.keys(await drafts(page))).toEqual([ITEMS])
    const chooser = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: 'Restaurar', exact: true }).click()
    // o arquivo vai como conteúdo: o caminho de saída do teste tem acentos, que o seletor de arquivo não lê
    await (await chooser).setFiles({ name: 'backup.json', mimeType: 'application/json', buffer: readFileSync(file) })
    await page.getByRole('dialog').getByRole('button', { name: 'Restaurar', exact: true }).click()
    await expect(page.getByText('Backup restaurado').first()).toBeVisible()
    expect(await drafts(page)).toEqual({})
    await openItems(page)
    await expect(item(page, 'a').getByRole('textbox')).toHaveValue('')
  })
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

  test('aba B apaga o progresso; ao recarregar a aba A, nada da conferência de antes volta', async ({ context, page }) => {
    await conferredInTabA(page)
    const tabB = await context.newPage()
    await tabB.clock.setFixedTime(NOW)
    await tabB.goto('/#/configuracoes')
    await tabB.getByRole('button', { name: 'Apagar progresso de matemática' }).click()
    await tabB.getByRole('dialog').getByRole('button', { name: 'Apagar progresso', exact: true }).click()
    await expect(tabB.getByText('Progresso de matemática apagado').first()).toBeVisible()

    await page.reload()
    await expectNothingBack(page)
  })

  test('aba B restaura um backup sem tentativas; a aba A, ainda aberta, edita um item e recarrega: só ele volta, sem a solução', async ({ context, page }, testInfo) => {
    await conferredInTabA(page)
    const tabB = await context.newPage()
    await tabB.clock.setFixedTime(NOW)
    await tabB.goto('/#/configuracoes')
    const downloading = tabB.waitForEvent('download')
    await tabB.getByRole('button', { name: 'Baixar backup' }).click()
    const file = testInfo.outputPath('backup.json')
    await (await downloading).saveAs(file)
    expect(JSON.parse(readFileSync(file, 'utf8')).data['atlas.state.v1'].olympic?.attempts ?? [], 'backup sem tentativas').toEqual([])
    const chooser = tabB.waitForEvent('filechooser')
    await tabB.getByRole('button', { name: 'Restaurar', exact: true }).click()
    // o arquivo vai como conteúdo: o caminho de saída do teste tem acentos, que o seletor de arquivo não lê
    await (await chooser).setFiles({ name: 'backup.json', mimeType: 'application/json', buffer: readFileSync(file) })
    await tabB.getByRole('dialog').getByRole('button', { name: 'Restaurar', exact: true }).click()
    await expect(tabB.getByText('Backup restaurado').first()).toBeVisible()

    // a aba A, com a questão aberta, recebe a época nova: o que está na tela deixa de ser rascunho
    await expect.poll(async () => Object.keys(await drafts(page)), { message: 'o rascunho da aba A sai na hora' }).toEqual([])
    await item(page, 'b').getByRole('textbox').fill('100')
    await page.reload()
    await expect(item(page, 'b').getByRole('textbox'), 'o que foi editado depois volta').toHaveValue('100')
    await expect(item(page, 'b').getByRole('status')).toHaveText('')
    await expectNothingBack(page, ['a', 'c'])

    // e um recarregar simples depois disso continua sem nada de antes
    await page.reload()
    await expectNothingBack(page, ['a', 'c'])
  })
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

  test('achado 3 (retorno): busca da Biblioteca e filtro do módulo voltam depois de uma visita nova ao Aprender', async ({ page }) => {
    await seed(page)
    await page.goto('/#/aprender')
    await main(page).getByRole('link', { name: 'Biblioteca' }).click()
    const search = page.getByRole('searchbox', { name: 'Buscar módulo ou aula' })
    await search.fill('frações')
    await main(page).getByRole('link', { name: /^MOD-1\s*Módulo 1/ }).click()
    const filters = main(page).getByRole('group', { name: 'Filtrar' }).getByRole('button')
    await filters.nth(1).click()
    await expect(filters.nth(1)).toHaveAttribute('aria-pressed', 'true')
    await tab(page, 'Treinar').click()
    await expect(title(page, 'Banco olímpico')).toBeVisible()
    await tab(page, 'Aprender').click()
    await expect(title(page, 'Aprender')).toBeVisible()
    await page.goBack()
    await page.goBack()
    await expect(title(page, 'Módulo 1')).toBeVisible()
    await expect(filters.nth(1), 'o módulo volta com o filtro').toHaveAttribute('aria-pressed', 'true')
    await page.goBack()
    await expect(search, 'a Biblioteca volta com a busca').toHaveValue('frações')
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

  test('o foco que chega quando a devolução começa leva a página até o campo, e a lista não puxa de volta', async ({ page }) => {
    await openMidCard(page)
    // o foco vai para a busca assim que a lista desliga a ancoragem (o começo da devolução), como na reprodução
    await page.evaluate(() => {
      const observer = new MutationObserver(() => {
        if (document.documentElement.style.overflowAnchor !== 'none') return
        observer.disconnect()
        document.querySelector<HTMLInputElement>('input[type="search"]')?.focus()
      })
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] })
    })
    await page.getByRole('button', { name: 'Voltar a Treinar' }).click()
    const search = page.getByRole('searchbox', { name: 'Buscar problema' })
    await expect(search).toBeFocused()
    // passados vários quadros, o campo focado continua à vista
    await page.waitForTimeout(500)
    await expect(search).toBeInViewport()
    await expect(page.evaluate(() => document.documentElement.style.overflowAnchor), 'a ancoragem volta').resolves.toBe('')
  })

  test('com a altura acima do cartão mudada entre a ida e a volta, o cartão volta ao mesmo ponto da tela', async ({ page }) => {
    const { card, top } = await openMidCard(page)
    // 208 px a mais acima da lista quando ela voltar: a rolagem salva pelo roteador fica 208 px fora
    await page.addStyleTag({ content: 'section[aria-labelledby="atlas-heading"] { padding-top: 208px }' })
    await page.getByRole('button', { name: 'Voltar a Treinar' }).click()
    await expect.poll(async () => Math.abs((await card.evaluate((el) => Math.round(el.getBoundingClientRect().top))) - top), { timeout: 8000 }).toBeLessThanOrEqual(2)
  })
})
