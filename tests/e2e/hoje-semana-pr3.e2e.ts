import { expect, test, type Page } from '@playwright/test'

// PR3 (Hoje e Semana): os critérios de aceitação de plano de redesign viram testes.
// Relógio e estado do p4-plano-hoje.e2e.ts:26 (quarta, 21/10/2026 10:00; PFC declarado "Sei usar").
const NOW = new Date('2026-10-21T10:00:00')
const TODAY = '2026-10-21'
const BEFORE = '2026-10-19T12:00:00.000Z'
const FIRST_PFC = 'Olimpíada Exemplo 2005 · Nível 2 · 2ª fase · Questão 2'
const PFC = 'Princípio fundamental da contagem'

const empty = { version: 1, records: {}, reviews: [], moduleOrigins: {}, customModules: [], customItems: [], settings: {} }
const knowledge = { declared: { 'cnt.pfc': { level: 'uso', at: BEFORE } }, flags: {}, watchedModules: {}, keepUnPractice: true }
const week = ['2026-10-21', '2026-10-22', '2026-10-23', '2026-10-24', '2026-10-25', '2026-10-26', '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30', '2026-10-31', '2026-11-01']
const SCENARIOS = {
  vazio: empty,
  sessao: { ...empty, knowledge },
  'problema em andamento': { ...empty, knowledge, olympic: { problems: [], attempts: [], inProgress: { 'p-3': { pauses: ['2026-10-20T10:00:00.000Z'] } } } },
}

// Frases do topo (src/planner/greeting.ts, lista STUDY, 7 frases). A semente é a de TodayPage.tsx (greetingSeed):
// a visita gravada em sessionStorage['atlas.greeting'] entra num hash do dia. Aqui se acha a visita que cai em cada frase.
const STUDY_SIZE = 7
const SHORTEST = { index: 0, text: 'Vamos estudar?' }
const LONGEST = [
  { index: 2, text: 'Hoje tem matemática no cardápio.' },
  { index: 3, text: 'Bora contar umas possibilidades?' },
]
function visitFor(index: number, size: number, today = TODAY) {
  for (let visit = 0; visit < 997; visit++) {
    const seed = [...today].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 1_000_003, visit)
    if (seed % size === index) return visit
  }
  throw new Error('nenhuma visita leva a esta frase')
}

async function open(page: Page, state: object, greetingVisit?: number) {
  await page.clock.setFixedTime(NOW)
  await page.addInitScript(({ state, greetingVisit }) => {
    if (sessionStorage.getItem('pr3-seeded')) return
    sessionStorage.setItem('pr3-seeded', '1')
    localStorage.clear()
    localStorage.setItem('atlas.state.v1', JSON.stringify(state))
    if (greetingVisit !== undefined) sessionStorage.setItem('atlas.greeting', String(greetingVisit))
  }, { state, greetingVisit })
  await page.goto('/#/')
  await expect(page.getByRole('region', { name: /^(Agora|Em andamento|Próxima sessão|Plano da semana|Matemática|Sessão concluída)$/ })).toBeVisible()
}

const ACTION = /^(Começar|Continuar|Adiantar): /
const primary = (page: Page) => page.getByRole('main').getByRole('button', { name: ACTION }).or(page.getByRole('main').getByRole('link', { name: ACTION }))
// mede depois que a entrada da tela (animate-rise, 260 ms) e o pulo do mascote terminam: posição de repouso
// (as animações infinitas, como o brilho do anel em "Habilidade em foco", ficam de fora: não terminam nunca)
const settle = (page: Page) =>
  page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => Number.isFinite(Number(a.effect?.getComputedTiming().endTime)))
        .map((a) => a.finished.catch(() => undefined)),
    ),
  )
const h1 = (page: Page) => page.getByRole('main').getByRole('heading', { level: 1 })
const viewSwitch = (page: Page) => page.getByRole('navigation', { name: 'Visualização' })
const bottomNav = (page: Page) => page.getByRole('navigation', { name: 'Principal' }).last()

for (const [w, h] of [[360, 640], [390, 844]]) {
  test(`sem sessão na semana: a ação do estado vazio também fica inteira na tela (${w}×${h})`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h })
    await open(page, { ...empty, planner: { unavailable: week, postponed: {} } })
    await expect(page.getByText('Nenhuma sessão planejada', { exact: true })).toBeVisible()
    const button = page.getByRole('main').getByRole('link', { name: 'Ajustar a semana' })
    await settle(page)
    const box = (await button.boundingBox())!
    const nav = (await bottomNav(page).boundingBox())!
    expect(await page.evaluate(() => window.scrollY)).toBe(0)
    expect(box.y).toBeGreaterThanOrEqual(0)
    expect(box.y + box.height).toBeLessThanOrEqual(nav.y)
  })
}

for (const [w, h] of [[390, 844], [1280, 900]]) {
  test(`alternância Hoje/Semana com a mesma caixa nas duas telas (${w}×${h})`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h })
    // a frase mais longa: se a alternância dependesse do título, a caixa mudaria
    await open(page, SCENARIOS.sessao, visitFor(LONGEST[1].index, STUDY_SIZE))
    await settle(page)
    const today = (await viewSwitch(page).boundingBox())!
    await viewSwitch(page).getByRole('link', { name: 'Semana' }).click()
    await expect(h1(page)).toHaveText('Semana')
    await settle(page)
    const semana = (await viewSwitch(page).boundingBox())!
    for (const key of ['x', 'y', 'width', 'height'] as const) {
      expect(Math.abs(today[key] - semana[key]), `${key}: Hoje ${today[key]} × Semana ${semana[key]}`).toBeLessThanOrEqual(1)
    }
  })
}

for (const [w, h] of [[360, 640], [390, 844], [1280, 900]]) {
  test(`o h1 de Hoje e o de Semana começam na mesma altura (${w}×${h})`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h })
    await open(page, SCENARIOS.sessao, visitFor(LONGEST[0].index, STUDY_SIZE))
    await settle(page)
    const today = (await h1(page).boundingBox())!
    await page.goto('/#/semana')
    await expect(h1(page)).toHaveText('Semana')
    await settle(page)
    const semana = (await h1(page).boundingBox())!
    expect(Math.abs(today.y - semana.y), `Hoje ${today.y} × Semana ${semana.y}`).toBeLessThanOrEqual(1)
  })
}

// "Antes": a lista de avisos do planejador que Hoje mostrava na main 17b2a48 (PR2), capturada no mesmo relógio e estado.
// "Depois": tudo continua acessível em até 1 toque (o resumo "Avisos do plano"; no estado vazio, o motivo principal já
// aparece e os outros ficam em "Ver todos os motivos"). A única diferença de texto é a do módulo sem habilidade.
const custom = { id: 'm-x', code: 'UNX', title: 'Complemento', areaId: 'mb', origin: 'complement', prerequisites: [], custom: true }
const customItem = { id: 'm-x.a1', moduleId: 'm-x', title: 'Aula extra', type: 'aula', order: 1, custom: true }
const NO_MATERIAL = 'Princípio da casa dos pombos: sem material no curso. O treino depende de desafios no Banco olímpico.'
const MESSAGES = [
  { name: 'vazio', state: empty, before: [NO_MATERIAL] },
  { name: 'sessão', state: { ...empty, knowledge }, before: ['Sessão de 21/10: 3 atividades do curso não couberam depois do tempo olímpico. O curso não toma o tempo dos problemas.', NO_MATERIAL] },
  {
    name: 'módulo sem habilidade',
    state: { ...empty, customModules: [custom], customItems: [customItem] },
    before: [NO_MATERIAL, 'Seu módulo UNX não está ligado a uma habilidade do Atlas: o plano não o agenda. Estude pela Trilha, em Materiais do curso.'],
  },
]
// PR3b, ponto 2: em Hoje, o aviso de curso que não coube diz de que sessão fala; estes cenários são no dia da sessão (21/10)
const presented = (message: string) =>
  message.replace('Estude pela Trilha, em Materiais do curso.', 'Estude pela Biblioteca.').replace(/^Sessão de 21\/10: /, 'Sessão de hoje: ')

test('Semana mostra o aviso do módulo sem habilidade com o destino novo', async ({ page }) => {
  await open(page, { ...empty, customModules: [custom], customItems: [customItem] })
  await page.goto('/#/semana')
  await expect(page.getByRole('main').getByText(presented('Seu módulo UNX não está ligado a uma habilidade do Atlas: o plano não o agenda. Estude pela Trilha, em Materiais do curso.'))).toBeVisible()
  await expect(page.getByRole('main').getByText(/Estude pela Trilha/)).toHaveCount(0)
})

test('pelo teclado, com um problema seu cujo id tem aspas: Enter em "Continuar" leva o foco ao problema sem derrubar Hoje', async ({ page }) => {
  // ids de problemas seus vêm do usuário e do backup (o Atlas aceita aspas); nada pode montar seletor CSS com eles
  const ID = 'caderno-"A"'
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  await open(page, {
    ...empty,
    knowledge,
    olympic: {
      problems: [{ id: ID, origin: 'pessoal', source: { competition: 'Caderno', year: 2024, number: '"A"' }, url: 'https://example.org/prova', skills: ['cnt.pfc'], requires: [], difficulty: 1 }],
      attempts: [],
      inProgress: { [ID]: { pauses: ['2026-10-20T10:00:00.000Z'] } },
    },
  })
  const start = page.getByRole('region', { name: 'Em andamento' }).getByRole('button', { name: /^Continuar: / })
  await expect(start, 'o problema seu, em andamento, vem primeiro').toHaveCount(1)
  await start.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'Falha ao carregar a tela' }), 'Hoje não cai').toHaveCount(0)
  // PR4a (D2): o problema abre em tela própria (o id com aspas vai codificado no endereço); o foco está no título dele
  const title = page.getByRole('main').getByRole('heading', { level: 1 })
  await expect(title).toBeFocused()
  const label = (await title.textContent())!
  expect(label, 'é o problema seu').toContain('Caderno')
  const panel = page.getByRole('region', { name: label, exact: true })
  await expect(panel.getByRole('group', { name: /^Registrar tentativa/ }), 'o painel abriu').toBeVisible()
  await page.keyboard.press('Tab')
  expect(await panel.evaluate((el) => el.contains(document.activeElement)), 'o Tab seguinte entra no painel').toBe(true)
  expect(errors, 'sem erro no console').toEqual([])
})

test('estado vazio: o motivo principal, os outros a 1 toque, e a ação que o motivo pede', async ({ page }) => {
  // dias da semana todos indisponíveis: o motivo do motor é "nenhum dia livre", e a ação leva à Semana
  await open(page, { ...empty, planner: { unavailable: week, postponed: {} } })
  const card = page.getByRole('region', { name: 'Plano da semana' })
  await expect(card.getByText('Nenhuma sessão planejada', { exact: true })).toBeVisible()
  await expect(card.getByRole('link', { name: 'Ajustar a semana' })).toHaveAttribute('href', '#/semana')
  await card.getByRole('link', { name: 'Ajustar a semana' }).click()
  await expect(h1(page)).toHaveText('Semana')
})
