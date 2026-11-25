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

test('continuidade: Hoje → problema → registrar → próximo → voltar, com a sessão no mesmo estado', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await open(page)
  // o estado da sessão antes de sair de Hoje: o roteiro aberto, as linhas e o progresso
  await page.getByRole('button', { name: /^Ver o roteiro/ }).click()
  const rowsBefore = await roteiroRows(page)
  expect(rowsBefore.length).toBeGreaterThan(2)
  await expect(page.getByText(/^0 de \d+ feitas hoje$/)).toBeVisible()
  const total = Number((await page.getByText(/^0 de \d+ feitas hoje$/).textContent())!.match(/de (\d+)/)![1])
  const today = await page.evaluate(() => localStorage.getItem('atlas.today.v1'))

  // abrir: tela própria, com "Voltar à sessão" e o andamento da sessão à vista
  await page.getByRole('button', { name: `Começar: ${FIRST_PFC}` }).click()
  await expect(page).toHaveURL(/#\/treinar\/p-3\?de=hoje$/)
  const first = region(page, FIRST_PFC)
  await expect(first.getByRole('heading', { level: 1, name: FIRST_PFC })).toBeVisible()
  await expect(page.getByText(`Sessão · 0 de ${total}`, { exact: true })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Principal' }), 'tela imersiva: sem a barra de baixo no celular').toBeHidden()

  // registrar: retorno curto (aviso + "Registrado: …" na própria tela) e, depois, "Próximo da sessão"
  await first.getByRole('group', { name: /^Registrar tentativa/ }).getByRole('button', { name: 'Resolvi sozinho', exact: true }).click()
  await expect(page.getByText('Resolvi sozinho · registrado').first()).toBeVisible()
  await expect(first.getByText('Registrado: Resolvi sozinho', { exact: true })).toBeVisible()
  await expect(page.getByText(`Sessão · 1 de ${total}`, { exact: true })).toBeVisible()
  await first.getByRole('form', { name: 'Técnicas que usei' }).getByRole('button', { name: 'Pular' }).click()
  const next = page.getByRole('button', { name: `Próximo da sessão: ${NEXT_PFC}` })
  await expect(next).toBeInViewport()

  // próximo: o problema seguinte da sessão, na mesma tela
  await next.click()
  await expect(region(page, NEXT_PFC).getByRole('heading', { level: 1, name: NEXT_PFC })).toBeVisible()
  await expect(page.getByText(`Sessão · 1 de ${total}`, { exact: true })).toBeVisible()
  expect((await olympic(page)).attempts!.map((a) => [a.problemId, a.result])).toEqual([['p-3', 'sozinho']])

  // voltar: direto a Hoje (não ao problema anterior), com a sessão como estava, mais o problema feito
  await page.getByRole('button', { name: 'Voltar à sessão' }).click()
  await expect(page).toHaveURL(/#\/$/)
  await expect(page.getByRole('button', { name: 'Recolher o roteiro' }), 'o roteiro continua aberto').toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByText(`1 de ${total} feitas hoje`, { exact: true })).toBeVisible()
  await expect(page.getByText(new RegExp(`^Feitas hoje: ${FIRST_PFC}$`))).toBeVisible()
  const rowsAfter = await roteiroRows(page)
  expect(rowsAfter, 'as mesmas linhas, sem o problema feito').toEqual(rowsBefore.filter((row) => !row.startsWith(FIRST_PFC)))
  expect(await page.evaluate(() => localStorage.getItem('atlas.today.v1')), 'navegar não grava escolha da sessão').toBe(today)
  await expect(page.getByRole('button', { name: `Continuar: ${NEXT_PFC}` })).toBeVisible()
  expect(errors).toEqual([])
})

for (const [w, h] of [[390, 844], [360, 640]]) {
  test(`registro à vista sem rolar além do enunciado (${w}×${h})`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h })
    await open(page)
    await page.getByRole('button', { name: `Começar: ${FIRST_PFC}` }).click()
    const problem = region(page, FIRST_PFC)
    const statement = problem.getByRole('group', { name: 'Enunciado' })
    await expect(statement).toBeVisible()
    const access = page.getByRole('button', { name: 'Registrar como foi' })
    const register = problem.getByRole('group', { name: /^Registrar tentativa/ })
    // sem rolar: o atalho para o registro está na tela, inteiro, e o registro em si ainda não
    expect(await page.evaluate(() => window.scrollY)).toBe(0)
    await expect(access).toBeInViewport({ ratio: 1 })
    await expect(register).not.toBeInViewport()
    // rolando só até o fim do enunciado: o atalho continua à vista
    await statement.evaluate((el) => el.scrollIntoView({ block: 'end' }))
    await expect(access).toBeInViewport({ ratio: 1 })
    const box = (await access.boundingBox())!
    expect(box.y + box.height, 'inteiro dentro da tela').toBeLessThanOrEqual(h)
    // o atalho leva ao registro
    await access.click()
    await expect(register).toBeInViewport()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'sem rolagem lateral').toBeLessThanOrEqual(0)
  })
}

test('D1: depois de um resultado diferente de "sozinho", o "O que faltou?" aparece em destaque, à vista, com "Teoria" primeiro; o texto de Teoria segue D11', async ({ page }) => {
  await open(page)
  await page.getByRole('button', { name: `Começar: ${FIRST_PFC}` }).click()
  const problem = region(page, FIRST_PFC)
  await problem.getByRole('button', { name: 'Não soube começar', exact: true }).click()
  const missing = problem.getByRole('group', { name: 'O que faltou' })
  await expect(missing).toBeInViewport()
  await expect(missing.getByText('Registrado: Não soube começar', { exact: true })).toBeVisible()
  await expect(missing.getByText('O que faltou?', { exact: true })).toHaveCSS('font-weight', '700')
  // destaque: borda de acento, diferente do cartão comum
  expect(await missing.evaluate((el) => getComputedStyle(el).borderColor)).not.toBe(await problem.getByRole('group', { name: /^Registrar tentativa/ }).locator('button').first().evaluate((el) => getComputedStyle(el).borderColor))
  const options = await missing.getByRole('button', { pressed: false }).allTextContents()
  expect(options[0]).toBe('Teoria')
  // continua opcional: nada marcado sozinho
  expect((await olympic(page)).attempts![0]).not.toHaveProperty('missing')
  await missing.getByRole('button', { name: 'Teoria' }).click()
  await expect(missing.getByText(/^Se o problema era da sua faixa de trabalho, a aula do curso e uma Fixação entram antes do próximo problema desta habilidade/)).toBeVisible()
  await expect(missing.getByText(/Não entram se você tentar outro problema dela antes/)).toBeVisible()
  expect((await olympic(page)).attempts![0]).toMatchObject({ result: 'nao-comecei', missing: 'teoria' })
})

test('D3: com todos os itens batendo, "Resolvi sozinho" fica em destaque, sem ser escolhido nem gravado', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-19T10:00:00'))
  await page.goto('/#/treinar/p-22')
  const problem = region(page, PROBLEMA_COM_ITENS)
  const check = problem.getByRole('group', { name: 'Conferir resposta' })
  const solo = problem.getByRole('button', { name: 'Resolvi sozinho', exact: true })
  const fill = async (item: string, value: string) => {
    const box = check.getByRole('group', { name: `Item ${item}`, exact: true })
    await box.getByRole('textbox').fill(value)
    await box.getByRole('button', { name: 'Conferir', exact: true }).click()
  }
  const before = await saved(page)
  await fill('a', '66')
  await fill('b', '8')
  await expect(solo).not.toHaveAttribute('data-highlight', 'true')
  // um item errado: nada de destaque
  await fill('c', '8')
  await expect(solo).not.toHaveAttribute('data-highlight', 'true')
  // marcar "equivale à oficial" não é "Bateu!": também não destaca
  await check.getByRole('group', { name: 'Item c', exact: true }).getByRole('button', { name: 'Minha resposta equivale à oficial' }).click()
  await expect(solo).not.toHaveAttribute('data-highlight', 'true')
  await fill('c', '8 ou 16')
  await expect(solo).toHaveAttribute('data-highlight', 'true')
  // só destaque: não é marcado, nada é gravado e as outras opções continuam lá
  await expect(solo).not.toHaveAttribute('aria-pressed')
  expect(await saved(page)).toBe(before)
  await expect(problem.getByRole('button', { name: 'Não soube começar', exact: true })).toBeVisible()
  // editar um item tira o destaque
  await check.getByRole('group', { name: 'Item a', exact: true }).getByRole('textbox').fill('67')
  await expect(solo).not.toHaveAttribute('data-highlight', 'true')
})

test('os "Desfazer" de sempre: registro devolve o andamento anterior; pausa desfaz só aquela pausa', async ({ page }) => {
  await open(page, { ...empty, knowledge, olympic: { problems: [], attempts: [], inProgress: { 'p-3': { pauses: ['2026-10-20T10:00:00.000Z'] } } } })
  await page.getByRole('button', { name: `Continuar: ${FIRST_PFC}` }).click()
  const problem = region(page, FIRST_PFC)
  // pausa: desfazer tira só a pausa nova
  await problem.getByRole('button', { name: 'Pausar', exact: true }).click()
  await expect(problem.getByText(/Em andamento · pausado 2 vezes/)).toBeVisible()
  await page.getByRole('button', { name: 'Desfazer', exact: true }).click()
  expect((await olympic(page)).inProgress!['p-3']).toEqual({ pauses: ['2026-10-20T10:00:00.000Z'] })
  await expect(page.getByRole('button', { name: /^Próximo da sessão/ }), 'nada feito nesta visita: sem "Próximo" ainda').toHaveCount(0)
  // registro: encerra o andamento; desfazer devolve o andamento anterior
  await problem.getByRole('button', { name: 'Tive uma ideia, mas não fechou', exact: true }).click()
  expect((await olympic(page)).inProgress ?? {}).toEqual({})
  await page.getByRole('button', { name: 'Desfazer', exact: true }).click()
  const after = await olympic(page)
  expect(after.attempts ?? []).toEqual([])
  expect(after.inProgress!['p-3']).toEqual({ pauses: ['2026-10-20T10:00:00.000Z'] })
  await expect(problem.getByRole('group', { name: 'O que faltou' }), 'o 2º toque some com o registro desfeito').toHaveCount(0)
})

test('Voltar devolve o contexto: Treinar com os filtros e o grupo abertos; Habilidade', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-19T10:00:00'))
  await page.goto('/#/treinar')
  await expect(page.getByText(/^Seleção do Atlas · \d+$/)).toBeVisible()
  await page.getByLabel('Fonte', { exact: true }).selectOption('vestibular exemplo')
  const group = page.locator('section[aria-labelledby="atlas-heading"] summary').filter({ hasText: 'Princípio fundamental da contagem' })
  const details = group.locator('xpath=..')
  if (!(await details.evaluate((d) => (d as HTMLDetailsElement).open))) await group.click()
  const count = await page.getByText(/^Seleção do Atlas · \d+$/).textContent()
  await details.getByRole('link', { name: /^Resolver: / }).first().click()
  await expect(page.getByRole('button', { name: 'Voltar a Treinar' })).toBeVisible()
  await page.getByRole('button', { name: 'Voltar a Treinar' }).click()
  await expect(page.getByLabel('Fonte', { exact: true })).toHaveValue('vestibular exemplo')
  await expect(page.getByText(count!, { exact: true })).toBeVisible()
  expect(await details.evaluate((d) => (d as HTMLDetailsElement).open), 'o grupo continua aberto').toBe(true)
  // aberto de novo pela barra (vindo de outra tela), o Treinar começa limpo, como sempre
  await page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Hoje' }).click()
  await page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Treinar' }).click()
  await expect(page.getByLabel('Fonte', { exact: true })).toHaveValue('')

  // Habilidade: "Resolver" abre a mesma tela, com a conferência, e "Voltar à habilidade" volta
  await page.goto('/#/habilidade/cnt.pfc')
  await page.getByRole('radiogroup', { name: 'Como você se avalia hoje' }).getByRole('radio', { name: 'Domino' }).click()
  await page.locator('section[aria-labelledby="challenge-heading"]').getByRole('link', { name: /^Resolver: / }).click()
  await expect(page.getByRole('main').getByRole('group', { name: 'Conferir resposta' }), 'o desafio da Habilidade ganha a conferência').toBeVisible()
  await page.getByRole('button', { name: 'Voltar à habilidade' }).click()
  await expect(page).toHaveURL(/#\/habilidade\/cnt\.pfc$/)
})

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
