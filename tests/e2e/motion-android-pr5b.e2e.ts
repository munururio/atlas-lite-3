import { expect, test, type Page } from '@playwright/test'

// PR5b — motion e acabamento Android: transições curtas e só de opacidade/transform, uma por vez; o painel fecha com o
// Voltar do sistema; o teclado não esconde campo nem botão; a barra de baixo nunca cobre o fim da tela, com o
// safe-area-inset contado uma vez só; e nada disso para quem pediu menos movimento.
const NOW = new Date('2026-10-21T10:00:00')
const BEFORE = '2026-10-19T12:00:00.000Z'
const empty = { version: 1, records: {}, reviews: [], moduleOrigins: {}, customModules: [], customItems: [], settings: {} }
const knowledge = { declared: { 'cnt.pfc': { level: 'uso', at: BEFORE } }, flags: {}, watchedModules: {}, keepUnPractice: true }
const ITEMS = 'p-5'
const ITEMS_LABEL = 'Olimpíada Exemplo 2006 · Nível 2 · 2ª fase · Questão 9'

const main = (page: Page) => page.getByRole('main')
const tab = (page: Page, name: string) => page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name, exact: true })
const title = (page: Page, name: string | RegExp) => main(page).getByRole('heading', { level: 1, name })

async function open(page: Page, url = '/#/', state: object = { ...empty, knowledge }) {
  await page.clock.setFixedTime(NOW)
  await page.addInitScript((state) => {
    if (localStorage.getItem('pr5b-seeded')) return
    localStorage.setItem('pr5b-seeded', '1')
    localStorage.setItem('atlas.state.v1', JSON.stringify(state))
  }, state)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(url)
  return errors
}

/** As animações do palco das telas agora: a duração e se mexem em algo além de opacidade e transform. */
const stageAnimations = (page: Page) =>
  page.locator('[data-page-stage]').evaluate((el) =>
    el.getAnimations().map((a) => {
      const effect = a.effect as KeyframeEffect
      const frames = effect.getKeyframes()
      const props = [...new Set(frames.flatMap((f) => Object.keys(f).filter((k) => !['offset', 'computedOffset', 'easing', 'composite'].includes(k))))]
      return { state: a.playState, duration: Number(effect.getTiming().duration), props }
    }),
  )

/** Começa a contar, a cada quadro, quantas animações rodam ao mesmo tempo no palco e no recipiente acima dele. */
const startSampling = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __pr5b: { stage: number; shell: number; frames: number } }
    w.__pr5b = { stage: 0, shell: 0, frames: 0 }
    const tick = () => {
      const stage = document.querySelector('[data-page-stage]')
      const shell = document.querySelector('main > div')
      const running = (el: Element | null) => el?.getAnimations().filter((a) => a.playState === 'running').length ?? 0
      w.__pr5b.stage = Math.max(w.__pr5b.stage, running(stage))
      w.__pr5b.shell = Math.max(w.__pr5b.shell, running(shell))
      w.__pr5b.frames++
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
const sampled = (page: Page) => page.evaluate(() => (window as unknown as { __pr5b: { stage: number; shell: number; frames: number } }).__pr5b)

test('abas em sequência rápida: uma transição por vez, curta, só opacidade, sem animar o recipiente nem piscar o carregamento', async ({ page }) => {
  const errors = await open(page)
  await expect(page.getByRole('region', { name: /^(Agora|Em andamento)$/ })).toBeVisible()
  // cada aba uma vez, para as telas sob demanda já terem chegado
  for (const [name, heading] of [['Treinar', 'Banco olímpico'], ['Aprender', 'Aprender'], ['Evolução', 'Progresso'], ['Hoje', /./]] as const) {
    await tab(page, name).click()
    await expect(title(page, heading).first()).toBeVisible()
  }
  await startSampling(page)
  for (let round = 0; round < 3; round++) {
    for (const name of ['Treinar', 'Aprender', 'Evolução', 'Hoje']) await tab(page, name).click()
  }
  await expect(page.getByRole('region', { name: /^(Agora|Em andamento)$/ })).toBeVisible()
  await page.waitForTimeout(400)
  const seen = await sampled(page)
  expect(seen.frames).toBeGreaterThan(5)
  expect(seen.stage, 'nunca duas transições ao mesmo tempo no palco').toBeLessThanOrEqual(1)
  expect(seen.shell, 'o recipiente das telas não anima').toBe(0)
  await expect(page.getByRole('status', { name: 'Carregando' }), 'sem esqueleto de carregamento piscando').toHaveCount(0)

  // a transição de uma troca de aba: só opacidade, ≤ 250 ms
  await tab(page, 'Treinar').click()
  const animations = await stageAnimations(page)
  for (const a of animations) {
    expect(a.duration).toBeLessThanOrEqual(250)
    expect(a.props).toEqual(['opacity'])
  }
  // e, terminada, nada fica aplicado no palco
  await page.waitForTimeout(350)
  expect(await stageAnimations(page)).toEqual([])
  expect(await page.locator('[data-page-stage]').evaluate((el) => getComputedStyle(el).transform)).toBe('none')
  expect(errors).toEqual([])
})

test('Hoje ⇄ Semana não anima a tela inteira: o cabeçalho que as duas dividem fica parado', async ({ page }) => {
  await open(page)
  await expect(page.getByRole('region', { name: /^(Agora|Em andamento)$/ })).toBeVisible()
  await page.waitForTimeout(300)
  const header = main(page).getByRole('navigation', { name: 'Visualização' })
  const at = await header.boundingBox()
  await startSampling(page)
  for (let i = 0; i < 3; i++) {
    await main(page).getByRole('link', { name: 'Semana', exact: true }).click()
    await expect(title(page, 'Semana')).toBeVisible()
    expect(await header.boundingBox(), 'a alternância no mesmo lugar').toEqual(at)
    await main(page).getByRole('link', { name: 'Hoje', exact: true }).click()
    await expect(page.getByRole('region', { name: /^(Agora|Em andamento)$/ })).toBeVisible()
    expect(await header.boundingBox()).toEqual(at)
  }
  expect((await sampled(page)).stage, 'nenhuma transição de tela entre Hoje e Semana').toBe(0)
})

test('abrir a questão entra com um movimento curto; voltar só esmaece e devolve a lista no mesmo ponto', async ({ page }) => {
  await open(page, '/#/treinar?busca=vestibular', empty)
  const cards = page.locator('section[aria-labelledby="atlas-heading"]').getByRole('link', { name: /^Resolver: / })
  await expect(cards.first()).toBeVisible()
  const card = cards.nth(Math.floor((await cards.count()) / 2))
  const at = () => card.evaluate((el) => Math.round(el.getBoundingClientRect().top))
  await card.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await expect.poll(async () => { const before = await at(); await page.waitForTimeout(150); return (await at()) - before }).toBe(0)
  await card.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  const top = await at()
  const label = (await card.getAttribute('aria-label'))!.replace(/^Resolver: /, '')

  await card.click()
  await expect(page.getByRole('region', { name: label, exact: true })).toBeVisible()
  const entering = await stageAnimations(page)
  expect(entering.length, 'abrir o detalhe tem uma transição').toBe(1)
  expect(entering[0].duration).toBeLessThanOrEqual(250)
  expect(entering[0].props.sort()).toEqual(['opacity', 'transform'])

  await page.getByRole('button', { name: 'Voltar a Treinar' }).click()
  await expect(title(page, 'Banco olímpico')).toBeVisible()
  const back = await stageAnimations(page)
  for (const a of back) {
    expect(a.props, 'voltar só esmaece: nada que mexa na posição que a lista devolve').toEqual(['opacity'])
    expect(a.duration).toBeLessThanOrEqual(250)
  }
  await expect.poll(async () => Math.abs((await at()) - top), { message: 'a lista volta no mesmo ponto (PR5a)', timeout: 8000 }).toBeLessThanOrEqual(2)
})

test.describe('teclado virtual (aparelho de toque)', () => {
  test.use({ hasTouch: true })

  /** o teclado abre: a área visível encolhe (como no navegador que redimensiona com o teclado) */
  const keyboard = (page: Page, open: boolean) => page.setViewportSize({ width: 390, height: open ? 470 : 844 })

  test('na busca do Treinar: a barra de baixo sai da frente enquanto digita e volta depois, sem cobrir o campo', async ({ page }) => {
    await open(page, '/#/treinar', empty)
    await expect(title(page, 'Banco olímpico')).toBeVisible()
    // a barra de baixo (a lateral, do computador, também se chama "Principal")
    const nav = page.locator('nav.fixed[aria-label="Principal"]')
    const search = page.getByRole('searchbox', { name: 'Buscar problema' })
    await search.tap()
    await expect(search).toBeFocused()
    await expect(nav).toHaveAttribute('data-editing', 'true')
    await keyboard(page, true)
    await search.pressSequentially('vestibular', { delay: 20 })
    await expect(search).toBeInViewport()
    // a barra está fora da frente: não recebe toques nem foco
    expect(await nav.evaluate((el) => (el as HTMLElement).inert)).toBe(true)
    // teclado fechado: a barra volta
    await search.blur()
    await keyboard(page, false)
    await expect(nav).not.toHaveAttribute('data-editing', 'true')
    await expect(nav).toBeVisible()
    expect(await nav.evaluate((el) => (el as HTMLElement).inert)).toBe(false)
  })

  test('na resposta da questão: o campo e o "Conferir" ficam à vista e a barra fixa sai da frente', async ({ page }) => {
    await open(page, `/#/treinar/${ITEMS}`, empty)
    const region = page.getByRole('region', { name: ITEMS_LABEL, exact: true })
    await expect(region.getByRole('heading', { level: 1, name: ITEMS_LABEL })).toBeVisible()
    const item = region.getByRole('group', { name: 'Item c', exact: true })
    const field = item.getByRole('textbox')
    const confer = item.getByRole('button', { name: 'Conferir', exact: true })
    await field.scrollIntoViewIfNeeded()
    await field.tap()
    await keyboard(page, true)
    await field.pressSequentially('12345', { delay: 20 })
    await expect(field).toBeInViewport()
    await expect(confer, 'o botão de ação do campo também').toBeInViewport()
    const bar = page.locator('[data-editing="true"]').filter({ has: page.getByRole('button', { name: /Registrar como foi/, includeHidden: true }) })
    if (await page.getByRole('button', { name: /Registrar como foi/, includeHidden: true }).count()) await expect(bar).toHaveCount(1)
    await confer.tap()
    await expect(item.getByRole('status')).toHaveText('Bateu!')
    await keyboard(page, false)
    await expect(page.locator('[data-editing="true"]')).toHaveCount(0)
  })
})

test.describe('painel e o Voltar do sistema', () => {
  test('com o painel aberto, Voltar fecha o painel e fica na tela; o próximo Voltar sai dela; sem entrada a mais no histórico', async ({ page }) => {
    await open(page, '/#/', empty)
    await page.getByRole('heading', { level: 1 }).first().waitFor()
    await tab(page, 'Treinar').click()
    await expect(title(page, 'Banco olímpico')).toBeVisible()
    const length = await page.evaluate(() => history.length)
    await page.getByRole('button', { name: 'Cadastrar desafio' }).first().click()
    const dialog = page.getByRole('dialog', { name: 'Cadastrar desafio' })
    await expect(dialog).toBeVisible()
    expect(await page.evaluate(() => history.length), 'abrir o painel não cria entrada').toBe(length)

    await page.goBack()
    await expect(dialog, 'o Voltar fechou o painel').toHaveCount(0)
    await expect(page).toHaveURL((url) => url.hash === '#/treinar')
    await expect(title(page, 'Banco olímpico')).toBeVisible()
    expect(await page.evaluate(() => history.length)).toBe(length)
    // o foco volta ao botão que abriu o painel
    await expect(page.getByRole('button', { name: 'Cadastrar desafio' }).first()).toBeFocused()

    await page.goBack()
    await expect(page).toHaveURL((url) => url.hash === '#/')
  })

  test('teclado → painel → tela: com um campo do painel focado, Voltar fecha o painel; o seguinte sai da tela', async ({ page }) => {
    await open(page, '/#/', empty)
    await page.getByRole('heading', { level: 1 }).first().waitFor()
    await tab(page, 'Treinar').click()
    await page.getByRole('button', { name: 'Cadastrar desafio' }).first().click()
    const dialog = page.getByRole('dialog', { name: 'Cadastrar desafio' })
    await dialog.getByRole('textbox', { name: 'Ano' }).fill('2019')
    await expect(dialog.getByRole('textbox', { name: 'Ano' })).toBeFocused()
    await page.goBack()
    await expect(dialog).toHaveCount(0)
    await expect(title(page, 'Banco olímpico')).toBeVisible()
    await page.goBack()
    await expect(page).toHaveURL((url) => url.hash === '#/')
  })

  test('o painel sai com o caminho da entrada ao contrário, já sem receber toques nem leitores de tela', async ({ page }) => {
    await open(page, '/#/treinar', empty)
    await page.getByRole('button', { name: 'Cadastrar desafio' }).first().click()
    const dialog = page.getByRole('dialog', { name: 'Cadastrar desafio' })
    await expect(dialog).toBeVisible()
    // registra como o painel estava no instante em que começou a sair
    await page.evaluate(() => {
      const w = window as unknown as { __leaving?: { animation: string; backdrop: string; pointer: string; inert: boolean; hidden: string | null } }
      const observer = new MutationObserver(() => {
        const leaving = document.querySelector<HTMLElement>('[data-leaving]')
        if (!leaving || w.__leaving) return
        const panel = leaving.querySelector<HTMLElement>('[role="dialog"]')!
        const backdrop = leaving.querySelector<HTMLElement>('[aria-hidden="true"].absolute')!
        w.__leaving = {
          animation: getComputedStyle(panel).animationName,
          backdrop: getComputedStyle(backdrop).animationName,
          pointer: getComputedStyle(leaving).pointerEvents,
          inert: leaving.inert,
          hidden: leaving.getAttribute('aria-hidden'),
        }
      })
      observer.observe(document.body, { subtree: true, attributes: true, childList: true })
    })
    await dialog.getByRole('button', { name: 'Fechar' }).click()
    await expect(page.getByRole('dialog'), 'fora da árvore de acessibilidade na hora').toHaveCount(0)
    const leaving = await page.evaluate(() => (window as unknown as { __leaving?: unknown }).__leaving)
    expect(leaving, 'o painel saiu animando, sem receber toques nem foco').toEqual({ animation: 'sheet-out', backdrop: 'fade-out', pointer: 'none', inert: true, hidden: 'true' })
    await expect(page.locator('[data-leaving]'), 'e some logo depois').toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Cadastrar desafio' }).first(), 'o foco volta a quem abriu').toBeFocused()
  })
})

test.describe('menos movimento (prefers-reduced-motion)', () => {
  test.use({ reducedMotion: 'reduce' })

  test('nenhuma transição de tela, painel sem animação nem espera na saída, carregamento sem atraso e rolagem sem suavidade', async ({ page }) => {
    await open(page)
    await expect(page.getByRole('region', { name: /^(Agora|Em andamento)$/ })).toBeVisible()
    await startSampling(page)
    for (const name of ['Treinar', 'Aprender', 'Evolução', 'Hoje']) await tab(page, name).click()
    await expect(page.getByRole('region', { name: /^(Agora|Em andamento)$/ })).toBeVisible()
    expect((await sampled(page)).stage, 'nenhuma transição de tela').toBe(0)

    // abrir uma questão e voltar: nada no palco
    await tab(page, 'Treinar').click()
    await page.getByRole('searchbox', { name: 'Buscar problema' }).fill('vestibular')
    await page.locator('section[aria-labelledby="atlas-heading"]').getByRole('link', { name: /^Resolver: / }).first().click()
    expect(await stageAnimations(page)).toEqual([])
    await page.getByRole('button', { name: 'Voltar a Treinar' }).click()
    expect(await stageAnimations(page)).toEqual([])

    // o painel: as animações de CSS ficam com duração quase nula; fechar tira o painel na hora
    await page.getByRole('button', { name: 'Cadastrar desafio' }).first().click()
    const dialog = page.getByRole('dialog', { name: 'Cadastrar desafio' })
    expect(await dialog.evaluate((el) => parseFloat(getComputedStyle(el).animationDuration))).toBeLessThan(0.001)
    await dialog.getByRole('button', { name: 'Fechar' }).click()
    expect(await page.locator('[data-leaving]').count(), 'sem espera de saída').toBe(0)

    // as revelações e o carregamento tardio: sem duração nem atraso
    const css = await page.evaluate(() => {
      const probe = document.createElement('div')
      probe.className = 'animate-appear-late animate-reveal'
      document.body.append(probe)
      const style = getComputedStyle(probe)
      const out = { duration: parseFloat(style.animationDuration), delay: parseFloat(style.animationDelay) }
      probe.remove()
      return out
    })
    expect(css.duration).toBeLessThan(0.001)
    expect(css.delay).toBe(0)
  })

  test('Ponto de partida: "Concluir" com área sem resposta leva até ela sem rolagem suave', async ({ page }) => {
    await open(page, '/#/ponto-de-partida', empty)
    await expect(title(page, /Ponto de partida/)).toBeVisible()
    const button = main(page).getByRole('button', { name: /^(Concluir|Salvar)$/ })
    await button.scrollIntoViewIfNeeded()
    const before = await page.evaluate(() => window.scrollY)
    // a rolagem acontece no mesmo quadro do toque: lida logo depois, já está no destino
    const after = await button.evaluate((el) => {
      ;(el as HTMLButtonElement).click()
      return new Promise<number[]>((resolve) => requestAnimationFrame(() => {
        const first = window.scrollY
        setTimeout(() => resolve([first, window.scrollY]), 400)
      }))
    })
    expect(after[0], 'a rolagem já aconteceu').not.toBe(before)
    expect(after[0], 'e não continuou depois (não é suave)').toBe(after[1])
  })
})

test.describe('barra de baixo e safe area', () => {
  async function withInset(page: Page, bottom: number) {
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 24, bottom, left: 0, right: 0 } })
  }
  /** fim do conteúdo (sem a reserva), topo da barra e o fim de verdade do último elemento visível */
  const measure = (page: Page) =>
    page.evaluate(() => {
      window.scrollTo(0, document.documentElement.scrollHeight)
      const main = document.querySelector('main')!
      const contentEnd = main.getBoundingClientRect().bottom - parseFloat(getComputedStyle(main).paddingBottom)
      const bar = document.querySelector('nav.fixed[aria-label="Principal"] > div')!.getBoundingClientRect()
      let last = 0
      for (const el of main.querySelectorAll('*')) {
        // só o que se vê (fora de <details> fechados e de listas recolhidas)
        if (!el.checkVisibility({ contentVisibilityAuto: true, visibilityProperty: true })) continue
        const box = el.getBoundingClientRect()
        if (box.height > 0 && getComputedStyle(el).position !== 'fixed') last = Math.max(last, box.bottom)
      }
      const scrolls = document.documentElement.scrollHeight > window.innerHeight + 1
      return { contentEnd, last, barTop: bar.top, barBottom: bar.bottom, viewport: window.innerHeight, scrolls }
    })

  for (const inset of [0, 48]) {
    test(`nas telas principais, a barra nunca cobre o fim do conteúdo e o inset conta uma vez só (inset ${inset}px)`, async ({ page }) => {
      await withInset(page, inset)
      await open(page)
      await expect(page.getByRole('region', { name: /^(Agora|Em andamento)$/ })).toBeVisible()
      for (const [url, heading] of [['/#/', /./], ['/#/semana', 'Semana'], ['/#/treinar', 'Banco olímpico'], ['/#/aprender', 'Aprender'], ['/#/aprender/biblioteca', 'Biblioteca'], ['/#/evolucao', 'Progresso']] as const) {
        await page.goto(url)
        await expect(title(page, heading).first()).toBeVisible()
        await page.waitForTimeout(300)
        const m = await measure(page)
        expect(m.viewport - m.barBottom, `${url}: a barra fica acima do inset`).toBeGreaterThanOrEqual(inset + 11)
        expect(m.last, `${url}: o último conteúdo acima da barra`).toBeLessThanOrEqual(m.barTop)
        // rolada até o fim, a folga entre o fim do conteúdo e a barra é a mesma com ou sem inset (o inset não entra em
        // dobro); numa tela curta, que não rola, a folga só é maior
        if (m.scrolls) expect(Math.round(m.barTop - m.contentEnd), `${url}: folga de 48 px`).toBe(48)
        else expect(Math.round(m.barTop - m.contentEnd), `${url}: folga de pelo menos 48 px`).toBeGreaterThanOrEqual(48)
      }
    })
  }

  test('tela imersiva com rodapé fixo (questão): o rodapé encosta no fim da tela, acima do inset, sem cobrir o fim do conteúdo', async ({ page }) => {
    await withInset(page, 48)
    await open(page, `/#/treinar/${ITEMS}`, empty)
    const region = page.getByRole('region', { name: ITEMS_LABEL, exact: true })
    await expect(region.getByRole('heading', { level: 1, name: ITEMS_LABEL })).toBeVisible()
    // registrar mostra o rodapé fixo ("Escolher outro problema") até o fim da página
    await region.getByRole('group', { name: /^Registrar tentativa/ }).getByRole('button', { name: 'Resolvi sozinho', exact: true }).click()
    const action = page.getByRole('button', { name: 'Escolher outro problema' })
    await expect(action).toBeVisible()
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    await page.waitForTimeout(300)
    const m = await page.evaluate(() => {
      const button = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('Escolher outro problema'))!
      const footer = button.closest('div.sticky')!
      const section = document.querySelector('main section[aria-label]')!
      return { footerBottom: footer.getBoundingClientRect().bottom, footerTop: footer.getBoundingClientRect().top, buttonBottom: button.getBoundingClientRect().bottom, contentBottom: section.getBoundingClientRect().bottom, viewport: window.innerHeight }
    })
    expect(Math.abs(m.footerBottom - m.viewport), 'no fim da rolagem, o rodapé encosta no fim da tela').toBeLessThanOrEqual(1)
    expect(m.viewport - m.buttonBottom, 'o botão fica acima do inset').toBeGreaterThanOrEqual(48)
    expect(m.contentBottom, 'o rodapé não cobre o fim do conteúdo').toBeLessThanOrEqual(m.footerTop + 1)
  })
})
