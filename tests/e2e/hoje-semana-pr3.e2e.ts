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
  for (const [name, state] of Object.entries(SCENARIOS)) {
    for (const phrase of [SHORTEST, ...LONGEST]) {
      test(`botão principal inteiro na tela, sem rolar: ${name}, ${w}×${h}, frase "${phrase.text}"`, async ({ page }) => {
        await page.setViewportSize({ width: w, height: h })
        await open(page, state, visitFor(phrase.index, STUDY_SIZE))
        await expect(h1(page), 'a frase fixada é a esperada').toHaveText(phrase.text)
        const button = primary(page)
        await expect(button).toHaveCount(1)
        await expect(button).toHaveAccessibleName(name === 'problema em andamento' ? `Continuar: ${FIRST_PFC}` : /^Começar: /)
        expect(await page.evaluate(() => window.scrollY), 'sem rolar').toBe(0)
        await settle(page)
        const box = (await button.boundingBox())!
        const nav = (await bottomNav(page).boundingBox())!
        expect(box.y, 'topo do botão dentro da tela').toBeGreaterThanOrEqual(0)
        expect(box.x).toBeGreaterThanOrEqual(0)
        expect(box.x + box.width).toBeLessThanOrEqual(w)
        // "inteiro dentro do viewport" e sem ficar embaixo da barra flutuante
        expect(box.y + box.height, 'fundo do botão acima da barra de navegação').toBeLessThanOrEqual(nav.y)
      })
    }
  }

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

  test(`cartão "Agora" a ${w}px: margem dos dois lados, mascote sem cobrir o selo nem o título, sem rolagem lateral`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h })
    await open(page, SCENARIOS.sessao)
    const card = page.getByRole('region', { name: 'Agora' })
    await settle(page)
    const box = (await card.boundingBox())!
    expect(box.x, 'margem à esquerda').toBeGreaterThanOrEqual(16)
    expect(w - (box.x + box.width), 'margem à direita').toBeGreaterThanOrEqual(16)
    const mascot = (await card.locator('img.mascot-hop').boundingBox())!
    expect(mascot.x + mascot.width, 'mascote dentro da tela').toBeLessThanOrEqual(w - 8)
    for (const target of [card.getByRole('heading', { name: 'Agora' }), card.getByText(PFC, { exact: true })]) {
      const t = (await target.boundingBox())!
      const overlaps = t.x < mascot.x + mascot.width && mascot.x < t.x + t.width && t.y < mascot.y + mascot.height && mascot.y < t.y + t.height
      expect(overlaps, 'o mascote não cobre o texto').toBe(false)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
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

test('trocar entre Hoje e Semana não reanima a tela inteira', async ({ page }) => {
  await open(page, SCENARIOS.sessao)
  // o recipiente das telas (o primeiro filho de <main>); desde o PR5b ele não leva mais a classe da animação de entrada,
  // que virou uma transição por navegação no palco dentro dele
  const wrapper = await page.locator('main > div').first().elementHandle()
  await viewSwitch(page).getByRole('link', { name: 'Semana' }).click()
  await expect(h1(page)).toHaveText('Semana')
  expect(await wrapper!.evaluate((el) => el.isConnected), 'o mesmo contêiner continua na tela').toBe(true)
  await viewSwitch(page).getByRole('link', { name: 'Hoje' }).click()
  await expect(page.getByRole('region', { name: 'Agora' })).toBeVisible()
  expect(await wrapper!.evaluate((el) => el.isConnected)).toBe(true)
})

test('sem prova na janela e sem revisão vencida, Hoje não mostra as seções de provas nem de revisões', async ({ page }) => {
  await page.clock.setFixedTime(NOW)
  await page.addInitScript(() => {
    if (sessionStorage.getItem('pr3-seeded')) return
    sessionStorage.setItem('pr3-seeded', '1')
    localStorage.clear()
    // uma prova fora da janela de preparação (7 dias por padrão) e uma revisão que ainda não venceu
    localStorage.setItem('atlas.exams.v1', JSON.stringify({ version: 1, imported: {}, created: [{ id: 'longe', subject: 'História', date: '2026-11-20', type: 'trimestral', difficulty: 'normal', done: false }] }))
    localStorage.setItem('atlas.state.v1', JSON.stringify({ version: 1, records: {}, reviews: [{ id: 'depois', itemId: 'mod-2.exemplo-01', dueAt: '2026-10-28T12:00:00.000Z' }], moduleOrigins: {}, customModules: [], customItems: [], settings: {} }))
  })
  await page.goto('/#/')
  await expect(page.getByRole('region', { name: 'Agora' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Provas', exact: true })).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Revisões', exact: true })).toHaveCount(0)
  await expect(page.getByText('Nenhuma prova marcada.')).toHaveCount(0)
  await expect(page.getByText('Nenhuma revisão marcada.')).toHaveCount(0)
  // as duas continuam a um toque: a prova na Agenda, a revisão em Aprender → Revisões
  await page.getByRole('navigation', { name: 'Acesso secundário' }).getByRole('link', { name: 'Agenda', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Próximas' }).getByRole('button', { name: /^História/ })).toBeVisible()
})

test('com prova na janela e revisão vencida, as duas seções aparecem em Hoje', async ({ page }) => {
  await page.clock.setFixedTime(NOW)
  await page.addInitScript(() => {
    if (sessionStorage.getItem('pr3-seeded')) return
    sessionStorage.setItem('pr3-seeded', '1')
    localStorage.clear()
    localStorage.setItem('atlas.exams.v1', JSON.stringify({ version: 1, imported: {}, created: [{ id: 'perto', subject: 'Geografia', date: '2026-10-26', type: 'trimestral', difficulty: 'normal', done: false }] }))
    localStorage.setItem('atlas.state.v1', JSON.stringify({ version: 1, records: {}, reviews: [{ id: 'vencida', itemId: 'mod-2.exemplo-01', dueAt: '2026-10-20T12:00:00.000Z' }], moduleOrigins: {}, customModules: [], customItems: [], settings: {} }))
  })
  await page.goto('/#/')
  await expect(page.getByRole('region', { name: 'Provas', exact: true }).getByRole('link', { name: /Geografia/ })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Revisões', exact: true }).getByRole('link', { name: '1 para revisar hoje' })).toBeVisible()
  // o atalho leva direto à fila de revisões
  await page.getByRole('region', { name: 'Revisões', exact: true }).getByRole('link', { name: '1 para revisar hoje' }).click()
  await expect(page).toHaveURL(/#\/revisao$/)
  await expect(h1(page)).toHaveText('Revisão')
})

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

for (const { name, state, before } of MESSAGES) {
  test(`toda mensagem do planejador que Hoje mostrava continua a 1 toque: ${name}`, async ({ page }) => {
    await open(page, state)
    const toggle = page.getByRole('button', { name: `Avisos do plano (${before.length})` })
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await toggle.click()
    const list = page.locator('#avisos-do-plano > p')
    await expect(list).toHaveText(before.map(presented))
    if (name === 'módulo sem habilidade') {
      await expect(page.locator('#avisos-do-plano')).not.toContainText('Trilha')
      await expect(page.locator('#avisos-do-plano').getByRole('link', { name: 'Seus módulos' })).toHaveAttribute('href', '#/aprender/biblioteca')
    }
  })
}

test('toda mensagem do planejador continua a 1 toque: "Só problemas hoje" ligado', async ({ page }) => {
  await open(page, { ...empty, knowledge })
  await page.getByRole('button', { name: /^Ver o roteiro/ }).click()
  await page.getByRole('button', { name: 'Só problemas hoje' }).click()
  await page.getByRole('button', { name: 'Avisos do plano (2)' }).click()
  await expect(page.locator('#avisos-do-plano > p')).toHaveText(['Só problemas hoje: 10 atividades do curso ficam para a próxima sessão.', NO_MATERIAL])
})

test('toda mensagem do planejador continua a 1 toque: semana sem sessão', async ({ page }) => {
  await open(page, { ...empty, planner: { unavailable: week, postponed: {} } })
  const card = page.getByRole('region', { name: 'Plano da semana' })
  // o motivo que antes vinha no cartão continua no cartão, sem toque
  await expect(card.getByText('Nenhum dia livre para matemática no resto desta semana.', { exact: true })).toBeVisible()
  await expect(card.getByRole('button', { name: /Ver todos os motivos/ }), 'só um motivo: nada a abrir').toHaveCount(0)
  await page.getByRole('button', { name: 'Avisos do plano (1)' }).click()
  await expect(page.locator('#avisos-do-plano > p')).toHaveText([NO_MATERIAL])
})

test('Semana mostra o aviso do módulo sem habilidade com o destino novo', async ({ page }) => {
  await open(page, { ...empty, customModules: [custom], customItems: [customItem] })
  await page.goto('/#/semana')
  await expect(page.getByRole('main').getByText(presented('Seu módulo UNX não está ligado a uma habilidade do Atlas: o plano não o agenda. Estude pela Trilha, em Materiais do curso.'))).toBeVisible()
  await expect(page.getByRole('main').getByText(/Estude pela Trilha/)).toHaveCount(0)
})

test('bloco "Agora": título descritivo (habilidade, faixa, tipo), o porquê curto e o roteiro recolhido a 1 toque', async ({ page }) => {
  await open(page, SCENARIOS.sessao)
  const now = page.getByRole('region', { name: 'Agora' })
  // a habilidade é o título; faixa e tipo logo abaixo; a referência da prova fica como linha secundária
  await expect(now.getByText(PFC, { exact: true })).toBeVisible()
  await expect(now.getByText('Sólido · Desafio olímpico · 18 min', { exact: true })).toBeVisible()
  await expect(now.getByText(FIRST_PFC, { exact: true })).toBeVisible()
  await expect(now.getByText(`${PFC} em Sólido, a faixa de trabalho.`, { exact: true }), 'o porquê do motor, sem texto novo').toBeVisible()
  // o roteiro começa recolhido, com o resumo à vista
  const roteiro = page.getByRole('region', { name: 'Roteiro de hoje' })
  await expect(roteiro.getByText('Sessão de hoje · obrigatória', { exact: true })).toBeVisible()
  await expect(roteiro.getByText(/^\d+ atividades pela frente$/)).toBeVisible()
  // PR3b, ponto 5: o tempo olímpico (explicação do planejador) saiu do resumo e fica dentro do roteiro, a 1 toque
  await expect(roteiro.getByText(/^Tempo olímpico: /), 'recolhido: o resumo sem a explicação do tempo').toHaveCount(0)
  const toggle = roteiro.getByRole('button', { name: /^Ver o roteiro \(\d+\)$/ })
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByRole('button', { name: new RegExp(`^${FIRST_PFC}`) }), 'recolhido: a lista não aparece').toHaveCount(0)
  await toggle.click()
  await expect(roteiro.getByRole('button', { name: 'Recolher o roteiro' })).toHaveAttribute('aria-expanded', 'true')
  await expect(roteiro.getByText(/^Tempo olímpico: /), 'aberto: o tempo olímpico à vista').toBeVisible()
  await expect(page.getByRole('button', { name: new RegExp(`^${FIRST_PFC}`) })).toBeVisible()
  await expect(roteiro.getByRole('region', { name: PFC })).toBeVisible()
})

test('o botão principal abre o problema em tela própria (D2), já à vista; voltar devolve a sessão como estava', async ({ page }) => {
  await open(page, SCENARIOS.sessao)
  await page.getByRole('button', { name: `Começar: ${FIRST_PFC}` }).click()
  const panel = page.getByRole('region', { name: FIRST_PFC })
  await expect(panel.getByRole('group', { name: 'Enunciado' })).toBeVisible()
  await expect(panel).toBeInViewport()
  // PR4a: o roteiro não precisa mais se abrir para mostrar o problema; voltando, ele está como foi deixado (recolhido)
  await page.getByRole('button', { name: 'Voltar à sessão' }).click()
  await expect(page.getByRole('button', { name: /^Ver o roteiro/ })).toHaveAttribute('aria-expanded', 'false')
})

test('pelo teclado: Enter em "Começar" leva o foco ao problema aberto, e o próximo Tab entra no painel', async ({ page }) => {
  for (const [w, h] of [[360, 640], [390, 844], [1280, 900]]) {
    await page.setViewportSize({ width: w, height: h })
    await open(page, SCENARIOS.sessao)
    await page.reload() // o mesmo cenário em cada tamanho, com o roteiro recolhido de novo
    const start = page.getByRole('button', { name: `Começar: ${FIRST_PFC}` })
    await start.focus()
    await page.keyboard.press('Enter')
    // PR4a (D2): o problema abre em tela própria; o título dele (h1) recebe o foco, no lugar da linha expandida do roteiro
    const title = page.getByRole('main').getByRole('heading', { level: 1, name: FIRST_PFC })
    await expect(title, `${w}px: o foco vai para o título do problema aberto`).toBeFocused()
    await expect(title, `${w}px: e ele está na tela`).toBeInViewport()
    await page.keyboard.press('Tab')
    const panel = page.getByRole('region', { name: FIRST_PFC })
    const insidePanel = await panel.evaluate((el) => el.contains(document.activeElement))
    expect(insidePanel, `${w}px: o Tab seguinte entra no painel do problema`).toBe(true)
    await expect(panel).toBeInViewport()
  }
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

test('"Só problemas hoje" ligado e sessão concluída: o controle continua à vista e desligar devolve o curso', async ({ page }) => {
  await open(page, SCENARIOS.sessao)
  await page.getByRole('button', { name: /^Ver o roteiro/ }).click()
  await page.getByRole('button', { name: 'Só problemas hoje' }).click()
  await expect(page.getByRole('button', { name: 'Só problemas hoje' })).toHaveAttribute('aria-pressed', 'true')
  // concluir a sessão de problemas: pausar conta como feito hoje (bater o tempo não é falha)
  for (let i = 0; i < 8; i++) {
    const next = primary(page)
    if (!(await next.count())) break
    const name = (await next.getAttribute('aria-label'))!.replace(/^(Começar|Continuar): /, '')
    await next.click()
    await page.getByRole('region', { name }).getByRole('group', { name: /Registrar tentativa/ }).getByRole('button', { name: 'Pausar', exact: true }).click()
    // PR4a (D2): o problema está em tela própria; de volta à sessão, ele não está mais na lista de hoje
    await page.getByRole('button', { name: 'Voltar à sessão' }).click()
    await expect(page.getByRole('region', { name }), `${name}: pausado sai da lista de hoje`).toHaveCount(0)
    await expect(page.getByRole('main').getByRole('button', { name: new RegExp(`^${name}`) }), `${name}: pausado sai da lista de hoje`).toHaveCount(0)
  }
  await expect(page.getByRole('region', { name: 'Sessão concluída' })).toBeVisible()
  expect(JSON.parse((await page.evaluate(() => localStorage.getItem('atlas.today.v1')))!).onlyProblems, 'a escolha continua gravada').toBe(true)
  // sem lista para abrir, o controle fica no resumo do roteiro, à vista
  const roteiro = page.getByRole('region', { name: 'Roteiro de hoje' })
  await expect(roteiro.getByRole('button', { name: /^Ver o roteiro/ })).toHaveCount(0)
  const toggle = roteiro.getByRole('button', { name: 'Só problemas hoje' })
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await toggle.click()
  // desligado: o curso que tinha ficado de fora volta para hoje
  await expect(page.getByRole('region', { name: 'Sessão concluída' })).toHaveCount(0)
  await expect(primary(page), 'há de novo uma próxima tarefa').toHaveCount(1)
  // o roteiro tem de novo o que abrir (ele pode estar aberto desde o começo do cenário)
  const list = roteiro.getByRole('button', { name: /^(Ver o roteiro \(\d+\)|Recolher o roteiro)$/ })
  await expect(list).toBeVisible()
  if ((await list.getAttribute('aria-expanded')) === 'false') await list.click()
  await expect(roteiro.getByRole('button', { name: 'Só problemas hoje' })).toHaveAttribute('aria-pressed', 'false')
  // PR3b: atividades do mesmo tipo ficam numa etapa recolhida; abertas, as linhas do curso aparecem
  const closed = roteiro.getByRole('button', { name: / \d+ atividades · \d+ min$/, expanded: false })
  while (await closed.count()) await closed.first().click()
  expect(await roteiro.getByRole('button', { name: /: marcar como concluída$/ }).count(), 'atividades do curso de volta na sessão').toBeGreaterThan(0)
  expect(JSON.parse((await page.evaluate(() => localStorage.getItem('atlas.today.v1'))) ?? '{}').onlyProblems ?? false, 'a escolha foi desfeita').toBe(false)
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

test('cores de destaque: a ação principal é a única pílula cheia de Hoje; o roteiro não usa o amarelo de destaque', async ({ page }) => {
  await open(page, SCENARIOS.sessao)
  const ink = 'rgb(27, 23, 48)'
  const cta = page.getByRole('button', { name: `Começar: ${FIRST_PFC}` })
  expect(await cta.evaluate((el) => getComputedStyle(el).backgroundImage), 'botão principal: pílula de tinta no cartão claro').toContain(ink)
  const toggle = page.getByRole('button', { name: /^Ver o roteiro/ })
  const look = await toggle.evaluate((el) => ({ bg: getComputedStyle(el).backgroundColor, image: getComputedStyle(el).backgroundImage }))
  expect(look.image, 'o roteiro não tem gradiente de destaque').toBe('none')
  expect(look.bg, 'nem o amarelo de destaque').not.toBe('rgb(255, 201, 74)')
})
