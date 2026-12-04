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

/**
 * Registra, desde já, cada transição que o palco começar (achado 8: a leitura não depende do momento): o tipo pelas
 * propriedades e a duração. Também conta, a cada quadro, se o esqueleto de carregamento chegou a aparecer.
 */
const recordStage = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __stage: { props: string[]; duration: number; hash: string; from: string }[]; __skeleton: number }
    w.__stage = []
    w.__skeleton = 0
    const seen = new WeakSet<Animation>()
    const tick = () => {
      const stage = document.querySelector('[data-page-stage]')
      for (const a of stage?.getAnimations() ?? []) {
        if (seen.has(a)) continue
        seen.add(a)
        const effect = a.effect as KeyframeEffect
        const props = [...new Set(effect.getKeyframes().flatMap((f) => Object.keys(f).filter((k) => !['offset', 'computedOffset', 'easing', 'composite'].includes(k))))].sort()
        // o deslocamento de partida (PR3 do APK): o lado de onde a tela entra
        const from = String(effect.getKeyframes()[0]?.transform ?? 'none')
        w.__stage.push({ props, duration: Number(effect.getTiming().duration), hash: location.hash, from })
      }
      const skeleton = document.querySelector<HTMLElement>('[role="status"][aria-label="Carregando"]')
      if (skeleton && Number(getComputedStyle(skeleton).opacity) > 0.05) w.__skeleton++
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
const recorded = (page: Page) => page.evaluate(() => (window as unknown as { __stage: { props: string[]; duration: number; hash: string; from: string }[] }).__stage)
const skeletonFrames = (page: Page) => page.evaluate(() => (window as unknown as { __skeleton: number }).__skeleton)
/**
 * As transições que o palco começou por causa de UMA navegação (ponto 3): marca o registro logo antes de navegar e só
 * conta o que veio depois, na tela de destino (amostras antigas da mesma tela não valem). Exige ao menos uma dentro de
 * um teto de espera e, passada a janela da transição, devolve todas as que essa navegação produziu, para a contagem
 * exata ficar com quem chama.
 */
async function stageMotionsOf(page: Page, navigate: () => Promise<unknown>, destination: RegExp) {
  const mark = await page.evaluate(() => (window as unknown as { __stage: unknown[] }).__stage.length)
  await navigate()
  const since = async () => (await recorded(page)).slice(mark).filter((a) => destination.test(a.hash))
  await expect.poll(async () => (await since()).length, { message: `uma transição para ${destination}`, timeout: 3000 }).toBeGreaterThan(0)
  // a janela de uma transição (≤ 250 ms) e mais um pouco: nenhuma outra pode chegar depois
  await page.waitForTimeout(400)
  const all = (await recorded(page)).slice(mark)
  expect(all.filter((a) => !destination.test(a.hash)), 'nenhuma transição em outra tela durante esta navegação').toEqual([])
  return all
}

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

test('abas em sequência rápida: uma transição por vez, curta, só opacidade e transform, sem animar o recipiente nem piscar o carregamento', async ({ page }) => {
  const errors = await open(page)
  await expect(page.getByRole('region', { name: /^(Agora|Em andamento)$/ })).toBeVisible()
  // cada aba uma vez, para as telas sob demanda já terem chegado
  for (const [name, heading] of [['Treinar', 'Banco olímpico'], ['Aprender', 'Aprender'], ['Evolução', 'Progresso'], ['Hoje', /./]] as const) {
    await tab(page, name).click()
    await expect(title(page, heading).first()).toBeVisible()
  }
  await startSampling(page)
  await recordStage(page)
  for (let round = 0; round < 3; round++) {
    for (const name of ['Treinar', 'Aprender', 'Evolução', 'Hoje']) await tab(page, name).click()
  }
  await expect(page.getByRole('region', { name: /^(Agora|Em andamento)$/ })).toBeVisible()
  await page.waitForTimeout(400)
  const seen = await sampled(page)
  expect(seen.frames).toBeGreaterThan(5)
  expect(seen.stage, 'nunca duas transições ao mesmo tempo no palco').toBeLessThanOrEqual(1)
  expect(seen.shell, 'o recipiente das telas não anima').toBe(0)
  // contado a cada quadro desde o primeiro toque (achado 8): nenhum quadro com o esqueleto à vista
  expect(await skeletonFrames(page), 'sem esqueleto de carregamento piscando em nenhum quadro').toBe(0)

  // a transição de uma troca de aba: exigida (até um teto de espera), ≤ 250 ms
  const tabMotions = await stageMotionsOf(page, () => tab(page, 'Treinar').click(), /^#\/treinar$/)
  expect(tabMotions.length, 'a troca de aba tem exatamente uma transição').toBe(1)
  expect(tabMotions[0].duration).toBeLessThanOrEqual(250)
  // substituição declarada (PR3 do APK, transições nativas): "só opacidade" vira "opacidade e um deslize horizontal
  // pequeno do lado da aba" — Hoje → Treinar, a aba à direita, entra da direita (tests/e2e/transicoes-nativas.e2e.ts)
  expect(tabMotions[0].props).toEqual(['opacity', 'transform'])
  expect(tabMotions[0].from).toMatch(/^translateX\((?:[1-9]|1\d|20)px\)$/)
  // e, terminada, nada fica aplicado no palco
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

test('achado 6: Treinar → Hoje → Semana sem esperar assentar: a Semana não herda a transição da troca de aba', async ({ page }) => {
  await open(page)
  await expect(page.getByRole('region', { name: /^(Agora|Em andamento)$/ })).toBeVisible()
  await tab(page, 'Treinar').click()
  await expect(title(page, 'Banco olímpico')).toBeVisible()
  await page.waitForTimeout(300)
  // registra, a cada quadro, quantas transições rodam no palco com a Semana na tela
  await page.evaluate(() => {
    const w = window as unknown as { __semana: number[] }
    w.__semana = []
    const tick = () => {
      // a Semana já desenhada (a URL muda antes de a tela nova renderizar)
      if (document.querySelector('main h1')?.textContent?.trim() === 'Semana') w.__semana.push(document.querySelector('[data-page-stage]')!.getAnimations().filter((a) => a.playState === 'running').length)
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  await tab(page, 'Hoje').click()
  await main(page).getByRole('link', { name: 'Semana', exact: true }).click()
  await expect(title(page, 'Semana')).toBeVisible()
  await page.waitForTimeout(300)
  const frames = await page.evaluate(() => (window as unknown as { __semana: number[] }).__semana)
  expect(frames.length).toBeGreaterThan(3)
  expect(Math.max(...frames), 'nenhum quadro da Semana com transição').toBe(0)
})

test('abrir a questão entra com um movimento curto; voltar volta da esquerda e devolve a lista no mesmo ponto', async ({ page }) => {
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

  await recordStage(page)
  // capturada por navegação, dentro de uma janela de espera (achado 8, ponto 3): não depende do momento da leitura
  const entering = await stageMotionsOf(page, async () => {
    await card.click()
    await expect(page.getByRole('region', { name: label, exact: true })).toBeVisible()
  }, /^#\/treinar\/[^?]+$/)
  expect(entering.length, 'abrir o detalhe tem exatamente uma transição').toBe(1)
  expect(entering[0].duration).toBeLessThanOrEqual(250)
  // 8ª rodada (substituição declarada): a entrada do detalhe esmaece sem deslocamento, para um toque começado durante
  // ela terminar no mesmo alvo (ver "nada se move sob o dedo" abaixo). PR3 do APK: aberta pelo cartão, a questão
  // continua só esmaecendo no palco — quem se move é o cartão crescendo até o cabeçalho (transicoes-nativas.e2e.ts)
  expect(entering[0].props, 'abrir o detalhe: só esmaecer').toEqual(['opacity'])

  const back = await stageMotionsOf(page, async () => {
    await page.getByRole('button', { name: 'Voltar a Treinar' }).click()
    await expect(title(page, 'Banco olímpico')).toBeVisible()
  }, /^#\/treinar\?busca=vestibular$/)
  expect(back.length, 'voltar tem exatamente uma transição').toBe(1)
  // substituição declarada (PR3 do APK, transições nativas): "voltar só esmaece" vira "voltar esmaece e desliza da
  // esquerda, só na horizontal" — nada que mexa na altura que a lista devolve (a asserção do mesmo ponto, abaixo, segue)
  expect(back[0].props, 'voltar: esmaece e volta da esquerda').toEqual(['opacity', 'transform'])
  expect(back[0].from, 'só na horizontal, da esquerda').toMatch(/^translateX\(-\d+px\)$/)
  expect(back[0].duration).toBeLessThanOrEqual(250)
  await expect.poll(async () => Math.abs((await at()) - top), { message: 'a lista volta no mesmo ponto (PR5a)', timeout: 8000 }).toBeLessThanOrEqual(2)
})

test('8ª rodada: durante a entrada de um detalhe, nada se move sob o dedo — um clique começado nela termina no mesmo alvo', async ({ page }) => {
  await open(page, '/#/treinar?busca=vestibular', empty)
  const card = page.locator('section[aria-labelledby="atlas-heading"]').getByRole('link', { name: /^Resolver: / }).first()
  await expect(card).toBeVisible()
  const label = (await card.getAttribute('aria-label'))!.replace(/^Resolver: /, '')
  // a posição do título da questão a cada quadro, do primeiro quadro em que ele aparece até a entrada terminar
  await page.evaluate((label) => {
    const w = window as unknown as { __tops: number[] }
    w.__tops = []
    const sample = () => {
      const heading = [...document.querySelectorAll('main h1')].find((h) => h.textContent?.trim() === label)
      const stage = document.querySelector('[data-page-stage]')
      if (heading) w.__tops.push(heading.getBoundingClientRect().top)
      if (!stage?.getAnimations().length && w.__tops.length > 3) return
      requestAnimationFrame(sample)
    }
    requestAnimationFrame(sample)
  }, label)
  await card.click()
  await expect(page.getByRole('region', { name: label, exact: true })).toBeVisible()
  await expect.poll(() => page.evaluate(() => (window as unknown as { __tops: number[] }).__tops.length)).toBeGreaterThan(3)
  const tops = await page.evaluate(() => (window as unknown as { __tops: number[] }).__tops)
  expect(Math.max(...tops) - Math.min(...tops), 'o conteúdo não se desloca durante a entrada').toBeLessThan(0.5)
})

test('abrir um grupo do Treinar abre espaço na hora: o que vem abaixo não pula depois do toque, e só o conteúdo esmaece', async ({ page }) => {
  await open(page, '/#/treinar', empty)
  const groups = page.locator('section[aria-labelledby="atlas-heading"] > ul > li > details')
  await expect(groups.nth(1)).toBeVisible()
  const index = await groups.evaluateAll((els) => els.findIndex((d, i) => !(d as HTMLDetailsElement).open && i < els.length - 1))
  expect(index, 'há um grupo fechado com outro abaixo').toBeGreaterThanOrEqual(0)
  const frames = await groups.nth(index).evaluate(async (details) => {
    const next = details.parentElement!.nextElementSibling!
    const before = next.getBoundingClientRect().top
    ;(details as HTMLDetailsElement).open = true
    const out: { top: number; opacity: number }[] = []
    const content = getComputedStyle(details, '::details-content')
    const transition = { property: content.transitionProperty, duration: parseFloat(content.transitionDuration) }
    for (let i = 0; i < 6; i++) {
      out.push({ top: next.getBoundingClientRect().top, opacity: Number(getComputedStyle(details, '::details-content').opacity) })
      await new Promise((resolve) => requestAnimationFrame(resolve))
    }
    return { before, out, transition }
  })
  expect(frames.out[0].top, 'o grupo seguinte desce já no mesmo quadro').toBeGreaterThan(frames.before)
  expect(new Set(frames.out.map((f) => f.top)).size, 'e não se mexe mais depois').toBe(1)
  // 9ª rodada (substituição declarada): o esmaecer provado sem depender do espaço entre os quadros. Antes, uma amostra
  // intermediária (0 < opacidade < 1) entre 6 quadros, que sob carga (quadros de mais de 180 ms) pode saltar de 0 a 1
  expect(frames.out[0].opacity, 'o conteúdo começa transparente: a transição de abrir começou').toBeLessThan(1)
  expect(frames.transition.property, 'o conteúdo esmaece pela opacidade').toBe('opacity')
  expect(frames.transition.duration, 'num tempo curto, maior que zero').toBeGreaterThan(0)
  expect(frames.transition.duration).toBeLessThanOrEqual(0.25)
  await expect.poll(() => groups.nth(index).evaluate((d) => getComputedStyle(d, '::details-content').opacity), { message: 'e termina inteiro' }).toBe('1')
})

/*
 * O teclado virtual, como o Chrome no Android o mostra no modo do app (`interactive-widget=resizes-visual`, o padrão): ele
 * se sobrepõe à página e encolhe só a área visível (`visualViewport`); a altura de layout (a janela) fica. A emulação do
 * Chromium não tem teclado: este script cobre a parte de baixo da área visível com um "teclado" de N px (9ª rodada; até a
 * 8ª, o teclado era simulado encolhendo a janela inteira, o que no Chrome é a janela mudando, não o teclado).
 */
const overlayKeyboard = () => {
  const viewport = window.visualViewport
  if (!viewport) return
  const real = Object.getOwnPropertyDescriptor(VisualViewport.prototype, 'height')!.get!
  let covered = 0
  // a cobertura em pixels de layout; com zoom (escala da página), a área visível a mede dividida pela escala
  Object.defineProperty(viewport, 'height', { configurable: true, get: () => Math.max(0, real.call(viewport) - covered / viewport.scale) })
  // `silent`: só prepara a cobertura, para o próximo `resize` de verdade (a janela mudando, girando) entregá-la no mesmo
  // evento, como o teclado abrindo no mesmo passo da rotação
  ;(window as unknown as { __keyboard: (px: number, silent?: boolean) => void }).__keyboard = (px: number, silent = false) => {
    covered = px
    if (!silent) viewport.dispatchEvent(new Event('resize'))
  }
}

/**
 * A tela: a janela (largura × altura de layout) e a área visível acima do teclado (`visible`; sem ela, teclado fechado).
 * Com a janela mudando (ou girando), a cobertura do teclado é preparada antes e chega no mesmo evento de `resize` que a
 * janela nova: um passo só, sem um instante intermediário com a janela nova e o teclado de antes (10ª rodada, achado 3).
 * Espera o app observar o passo (dois quadros e o ciclo do teclado) antes do seguinte, como num aparelho.
 */
async function at(page: Page, width: number, layout: number, visible = layout) {
  const now = page.viewportSize()
  const resize = !now || now.width !== width || now.height !== layout
  await page.evaluate(([px, silent]) => (window as unknown as { __keyboard: (px: number, silent?: boolean) => void }).__keyboard(px, silent), [layout - visible, resize] as const)
  if (resize) await page.setViewportSize({ width, height: layout })
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 0)))))
}

const bottomNav = (page: Page) => page.locator('nav.fixed[aria-label="Principal"]')
const hidden = async (nav: ReturnType<Page['locator']>, message: string) => {
  await expect(nav, message).toHaveAttribute('data-editing', 'true')
  expect(await nav.evaluate((el) => (el as HTMLElement).inert), message).toBe(true)
}
const shown = async (nav: ReturnType<Page['locator']>, message: string) => {
  await expect(nav, message).not.toHaveAttribute('data-editing', 'true')
  expect(await nav.evaluate((el) => (el as HTMLElement).inert), message).toBe(false)
}

test.describe('teclado virtual (aparelho de toque)', () => {
  test.use({ hasTouch: true })
  test.beforeEach(({ page }) => page.addInitScript(overlayKeyboard))

  /** o teclado abre: cobre a parte de baixo da área visível (sobra 470 px da janela de 844) */
  const keyboard = (page: Page, open: boolean) => at(page, 390, 844, open ? 470 : 844)

  test('na busca do Treinar: a barra de baixo sai da frente enquanto digita e volta depois, sem cobrir o campo', async ({ page }) => {
    await open(page, '/#/treinar', empty)
    await expect(title(page, 'Banco olímpico')).toBeVisible()
    // a barra de baixo (a lateral, do computador, também se chama "Principal")
    const nav = page.locator('nav.fixed[aria-label="Principal"]')
    const search = page.getByRole('searchbox', { name: 'Buscar problema' })
    await search.tap()
    await expect(search).toBeFocused()
    await keyboard(page, true)
    // teclado aberto com o campo focado: a barra sai da frente, sem receber toques nem foco
    await expect(nav).toHaveAttribute('data-editing', 'true')
    await search.pressSequentially('vestibular', { delay: 20 })
    await expect(search).toBeInViewport()
    expect(await nav.evaluate((el) => (el as HTMLElement).inert)).toBe(true)
    // achado 3: o teclado fecha e o campo continua focado: a barra volta mesmo assim, inteira e a postos
    await keyboard(page, false)
    await expect(search).toBeFocused()
    await expect(nav).not.toHaveAttribute('data-editing', 'true')
    await expect.poll(() => nav.evaluate((el) => getComputedStyle(el).opacity)).toBe('1')
    expect(await nav.evaluate((el) => (el as HTMLElement).inert)).toBe(false)
    expect(await nav.evaluate((el) => getComputedStyle(el).translate)).toMatch(/^(none|0px)$/)
    // e de novo: o teclado abre com o mesmo foco e a barra sai; com o campo sem foco, ela volta
    await keyboard(page, true)
    await expect(nav).toHaveAttribute('data-editing', 'true')
    await search.blur()
    await keyboard(page, false)
    await expect(nav).not.toHaveAttribute('data-editing', 'true')
    await expect(nav).toBeVisible()
    expect(await nav.evaluate((el) => (el as HTMLElement).inert)).toBe(false)
  })

  test('ponto 2: com o teclado aberto, mudar só a largura não faz a barra voltar', async ({ page }) => {
    await open(page, '/#/treinar', empty)
    await expect(title(page, 'Banco olímpico')).toBeVisible()
    const nav = page.locator('nav.fixed[aria-label="Principal"]')
    const search = page.getByRole('searchbox', { name: 'Buscar problema' })
    await search.tap()
    await keyboard(page, true)
    await expect(nav).toHaveAttribute('data-editing', 'true')
    // a largura muda (outra janela, outro modo de exibição), o teclado continua aberto e o campo focado
    await at(page, 430, 844, 470)
    await page.waitForTimeout(200)
    await expect(search).toBeFocused()
    await expect(nav, 'a barra continua fora da frente').toHaveAttribute('data-editing', 'true')
    expect(await nav.evaluate((el) => (el as HTMLElement).inert)).toBe(true)
    // o teclado fecha nessa largura: a barra volta, mesmo com o campo focado
    await at(page, 430, 844)
    await expect(nav).not.toHaveAttribute('data-editing', 'true')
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
    // 9ª rodada (reforço): à vista de verdade, acima do teclado sobreposto, e não só dentro da janela
    const aboveKeyboard = (el: Element) => el.getBoundingClientRect().bottom <= window.visualViewport!.offsetTop + window.visualViewport!.height
    await expect.poll(() => field.evaluate(aboveKeyboard), { message: 'o campo acima do teclado' }).toBe(true)
    await expect.poll(() => confer.evaluate(aboveKeyboard), { message: 'o "Conferir" acima do teclado' }).toBe(true)
    const bar = page.locator('[data-editing="true"]').filter({ has: page.getByRole('button', { name: /Registrar como foi/, includeHidden: true }) })
    if (await page.getByRole('button', { name: /Registrar como foi/, includeHidden: true }).count()) await expect(bar).toHaveCount(1)
    await confer.tap()
    await expect(item.getByRole('status')).toHaveText('Bateu!')
    await keyboard(page, false)
    await expect(page.locator('[data-editing="true"]')).toHaveCount(0)
  })

  test('10ª rodada, achado 2: num painel com rolagem própria (cadastro), o último campo sobe acima do teclado rolando o painel, sem mexer na página atrás', async ({ page }) => {
    await open(page, '/#/treinar', empty)
    await expect(title(page, 'Banco olímpico')).toBeVisible()
    await page.getByRole('button', { name: 'Cadastrar desafio' }).first().click()
    const dialog = page.getByRole('dialog', { name: 'Cadastrar desafio' })
    await expect(dialog).toBeVisible()
    await expect.poll(() => dialog.evaluate((el) => el.getAnimations().every((a) => a.playState === 'finished'))).toBe(true)
    // a rolagem do painel já no fim, e o campo "Técnicas" (o último) focado
    await dialog.evaluate((el) => el.scrollTo({ top: el.scrollHeight }))
    const techniques = dialog.getByRole('textbox', { name: /^Técnicas/ })
    await techniques.tap()
    await expect(techniques).toBeFocused()
    const pageScroll = await page.evaluate(() => window.scrollY)
    await keyboard(page, true)
    const aboveKeyboard = (el: Element) => el.getBoundingClientRect().bottom <= window.visualViewport!.offsetTop + window.visualViewport!.height
    await expect.poll(() => techniques.evaluate(aboveKeyboard), { message: 'o campo acima do teclado' }).toBe(true)
    expect(await techniques.evaluate((el) => el.getBoundingClientRect().top), 'e não acima da área visível').toBeGreaterThanOrEqual(0)
    expect(await page.evaluate(() => window.scrollY), 'a página atrás do painel não se mexeu').toBe(pageScroll)
    // o teclado fecha: o espaço extra no fim do painel some
    await keyboard(page, false)
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--keyboard-inset').trim())).toBe('0px')
  })
})

test.describe('teclado virtual na emulação móvel (rotação)', () => {
  test.use({ hasTouch: true, isMobile: true })
  test.beforeEach(({ page }) => page.addInitScript(overlayKeyboard))

  test('3ª rodada, ponto 2: retrato com teclado aberto → girar para paisagem ainda reduzida: a barra continua fora da frente', async ({ page }) => {
    await open(page, '/#/treinar', empty)
    await expect(title(page, 'Banco olímpico')).toBeVisible()
    const nav = page.locator('nav.fixed[aria-label="Principal"]')
    const search = page.getByRole('searchbox', { name: 'Buscar problema' })
    const orientation = () => page.evaluate(() => screen.orientation.type)
    expect(await orientation()).toMatch(/^portrait/)
    await search.tap()
    await at(page, 390, 844, 470)
    await expect(nav).toHaveAttribute('data-editing', 'true')
    // gira para paisagem pela primeira vez, com o teclado ainda aberto (a área visível já reduzida)
    await at(page, 740, 390, 220)
    expect(await orientation(), 'a emulação girou de fato').toMatch(/^landscape/)
    await page.waitForTimeout(200)
    await expect(search).toBeFocused()
    await expect(nav, 'a barra continua fora da frente').toHaveAttribute('data-editing', 'true')
    expect(await nav.evaluate((el) => (el as HTMLElement).inert)).toBe(true)
    // o teclado fecha em paisagem (a área visível cresce): a barra volta, com o foco mantido
    await at(page, 740, 390)
    await expect(nav).not.toHaveAttribute('data-editing', 'true')
    expect(await nav.evaluate((el) => (el as HTMLElement).inert)).toBe(false)
    // e o teclado abre de novo em paisagem: a barra sai
    await at(page, 740, 390, 220)
    await expect(nav).toHaveAttribute('data-editing', 'true')
    // volta ao retrato com o teclado aberto: a referência do retrato continua valendo
    await at(page, 390, 844, 470)
    expect(await orientation()).toMatch(/^portrait/)
    await expect(nav).toHaveAttribute('data-editing', 'true')
    await at(page, 390, 844)
    await expect(nav).not.toHaveAttribute('data-editing', 'true')
  })
})

test.describe('teclado virtual na emulação móvel (rotação fechando o teclado)', () => {
  test.use({ hasTouch: true, isMobile: true })
  test.beforeEach(({ page }) => page.addInitScript(overlayKeyboard))

  // [janela inicial, área visível com o teclado aberto, janela girada (teclado fechado)]
  for (const [from, open_, to] of [
    [{ width: 390, height: 844 }, 470, { width: 740, height: 390 }],
    [{ width: 740, height: 390 }, 220, { width: 390, height: 844 }],
  ] as const) {
    test(`4ª rodada, ponto 2: teclado aberto (${from.width}×${open_}) → girar e fechar o teclado no mesmo passo (${to.width}×${to.height}): a barra volta`, async ({ page }) => {
      await page.setViewportSize(from)
      await open(page, '/#/treinar', empty)
      await expect(title(page, 'Banco olímpico')).toBeVisible()
      const nav = page.locator('nav.fixed[aria-label="Principal"]')
      const search = page.getByRole('searchbox', { name: 'Buscar problema' })
      const orientation = () => page.evaluate(() => screen.orientation.type.split('-')[0])
      const start = await orientation()
      await search.tap()
      await at(page, from.width, from.height, open_)
      await expect(nav).toHaveAttribute('data-editing', 'true')
      // a primeira rotação e o teclado fechando juntos, com o foco mantido
      await at(page, to.width, to.height)
      expect(await orientation(), 'a emulação girou de fato').not.toBe(start)
      await expect(search).toBeFocused()
      await expect(nav, 'a barra volta').not.toHaveAttribute('data-editing', 'true')
      await expect.poll(() => nav.evaluate((el) => getComputedStyle(el).opacity)).toBe('1')
      expect(await nav.evaluate((el) => (el as HTMLElement).inert)).toBe(false)
    })
  }
})

test.describe('teclado virtual na emulação móvel (largura antes da rotação)', () => {
  test.use({ hasTouch: true, isMobile: true })
  test.beforeEach(({ page }) => page.addInitScript(overlayKeyboard))

  // [largura, altura de layout, área visível]
  type Step = readonly [number, number, number?]
  const go = (page: Page, [width, layout, visible]: Step) => at(page, width, layout, visible)

  for (const [name, steps] of [
    // a sequência do revisor: a largura muda com o teclado já aberto
    ['5ª rodada: largura muda com o teclado aberto e depois gira', [[390, 844, 470], [430, 844, 470]]],
    // o controle: a largura muda antes de o teclado abrir
    ['5ª rodada (controle): largura muda com o teclado fechado, o teclado abre e depois gira', [[430, 844], [430, 844, 470]]],
  ] as const) {
    test(`${name}: na rotação ainda reduzida a barra continua fora; com o teclado fechando em paisagem, volta`, async ({ page }) => {
      await open(page, '/#/treinar', empty)
      await expect(title(page, 'Banco olímpico')).toBeVisible()
      const nav = page.locator('nav.fixed[aria-label="Principal"]')
      const search = page.getByRole('searchbox', { name: 'Buscar problema' })
      const orientation = () => page.evaluate(() => screen.orientation.type.split('-')[0])
      expect(await orientation()).toBe('portrait')
      await search.tap()
      for (const step of steps) await go(page, step)
      await expect(nav, 'o teclado aberto no retrato').toHaveAttribute('data-editing', 'true')
      // gira com o teclado aberto: 260 px visíveis na janela de 430
      await at(page, 740, 430, 260)
      expect(await orientation()).toBe('landscape')
      await page.waitForTimeout(200)
      await expect(search).toBeFocused()
      await expect(nav, 'a barra continua fora da frente').toHaveAttribute('data-editing', 'true')
      expect(await nav.evaluate((el) => (el as HTMLElement).inert)).toBe(true)
      // o teclado fecha em paisagem (a altura cheia, 430): a barra volta, com o foco mantido
      await at(page, 740, 430)
      await expect(nav).not.toHaveAttribute('data-editing', 'true')
      expect(await nav.evaluate((el) => (el as HTMLElement).inert)).toBe(false)
    })
  }

  for (const [name, before, typing, rotated, closed] of [
    // a sequência exata do revisor: a paisagem registrada antes (740×390), o retrato alargado com o teclado aberto
    ['6ª rodada: volta à paisagem já registrada', [[740, 390], [390, 844]], [[390, 844, 470], [430, 844, 470]], [740, 430, 260], [740, 430]],
    // o sentido inverso: o retrato registrado antes (390×740), a paisagem alargada com o teclado aberto
    ['6ª rodada (inverso): volta ao retrato já registrado', [[390, 740], [740, 390]], [[740, 390, 230], [780, 390, 230]], [390, 780, 610], [390, 780]],
    // as mesmas, com a orientação de destino visitada já com a outra conhecida
    ['6ª rodada: volta à paisagem já registrada depois do retrato', [[390, 844], [740, 390], [390, 844]], [[390, 844, 470], [430, 844, 470]], [740, 430, 260], [740, 430]],
    ['6ª rodada (inverso): volta ao retrato já registrado depois da paisagem', [[740, 390], [390, 740], [740, 390]], [[740, 390, 230], [780, 390, 230]], [390, 780, 610], [390, 780]],
  ] as const) {
    test(`${name}: a largura muda com o teclado aberto e a rotação ainda reduzida mantém a barra fora; com o teclado fechando, volta`, async ({ page }) => {
      await page.setViewportSize({ width: before[0][0], height: before[0][1] })
      await open(page, '/#/treinar', empty)
      await expect(title(page, 'Banco olímpico')).toBeVisible()
      for (const step of before.slice(1)) await go(page, step)
      const nav = page.locator('nav.fixed[aria-label="Principal"]')
      const search = page.getByRole('searchbox', { name: 'Buscar problema' })
      const orientation = () => page.evaluate(() => screen.orientation.type.split('-')[0])
      const start = await orientation()
      await search.tap()
      for (const step of typing) await go(page, step)
      await expect(nav, 'o teclado aberto antes de girar').toHaveAttribute('data-editing', 'true')
      // volta à orientação já registrada com o teclado aberto: 170 px cobertos da janela de agora
      await go(page, rotated)
      expect(await orientation(), 'a emulação girou de fato').not.toBe(start)
      await page.waitForTimeout(200)
      await expect(search).toBeFocused()
      await expect(nav, 'a barra continua fora da frente').toHaveAttribute('data-editing', 'true')
      expect(await nav.evaluate((el) => (el as HTMLElement).inert)).toBe(true)
      // o teclado fecha (a altura cheia de agora): a barra volta, com o foco mantido
      await go(page, closed)
      await expect(search).toBeFocused()
      await expect(nav).not.toHaveAttribute('data-editing', 'true')
      expect(await nav.evaluate((el) => (el as HTMLElement).inert)).toBe(false)
    })
  }

  test('6ª rodada: rotações repetidas com larguras estáveis — o teclado aberto mantém a barra fora em cada giro, fechado ela volta', async ({ page }) => {
    await open(page, '/#/treinar', empty)
    await expect(title(page, 'Banco olímpico')).toBeVisible()
    const nav = page.locator('nav.fixed[aria-label="Principal"]')
    const search = page.getByRole('searchbox', { name: 'Buscar problema' })
    const orientation = () => page.evaluate(() => screen.orientation.type.split('-')[0])
    await search.tap()
    for (let round = 0; round < 3; round++) {
      await at(page, 390, 844, 470)
      await expect(nav, `retrato, teclado aberto (giro ${round})`).toHaveAttribute('data-editing', 'true')
      await at(page, 844, 390, 200)
      expect(await orientation()).toBe('landscape')
      await page.waitForTimeout(200)
      await expect(nav, `paisagem, teclado aberto (giro ${round})`).toHaveAttribute('data-editing', 'true')
      await at(page, 844, 390)
      await expect(nav, `paisagem, teclado fechado (giro ${round})`).not.toHaveAttribute('data-editing', 'true')
      await at(page, 844, 390, 200)
      await expect(nav).toHaveAttribute('data-editing', 'true')
      await at(page, 390, 844, 470)
      expect(await orientation()).toBe('portrait')
      await page.waitForTimeout(200)
      await expect(nav, `de volta ao retrato, teclado aberto (giro ${round})`).toHaveAttribute('data-editing', 'true')
      await at(page, 390, 844)
      await expect(nav, `retrato, teclado fechado (giro ${round})`).not.toHaveAttribute('data-editing', 'true')
      await expect(search).toBeFocused()
    }
  })

  /** Prepara a tela do Treinar emulada numa janela e devolve a barra, a busca e a orientação de agora. */
  const treinar = async (page: Page, width: number, height: number) => {
    await page.setViewportSize({ width, height })
    await open(page, '/#/treinar', empty)
    await expect(title(page, 'Banco olímpico')).toBeVisible()
    return {
      nav: bottomNav(page),
      search: page.getByRole('searchbox', { name: 'Buscar problema' }),
      orientation: () => page.evaluate(() => screen.orientation.type.split('-')[0]),
    }
  }

  for (const [name, waitBack] of [
    // a sequência do revisor: o campo perde o foco e a tela gira antes de a área visível voltar (o teclado fechando)
    ['7ª rodada, achado 1: o campo perde o foco e a tela gira antes de a área visível voltar', false],
    // o controle do revisor: a área visível volta a 740×390 antes de girar
    ['7ª rodada, achado 1 (controle): a área visível volta antes de girar', true],
  ] as const) {
    test(`${name}; na volta à paisagem com o teclado aberto, a barra continua fora`, async ({ page }) => {
      const { nav, search, orientation } = await treinar(page, 390, 844)
      await at(page, 740, 390)
      await search.tap()
      await at(page, 740, 390, 210)
      await hidden(nav, 'o teclado aberto em paisagem')
      // toca fora do campo: o teclado começa a fechar, mas a área visível ainda é a reduzida
      await search.blur()
      if (waitBack) await at(page, 740, 390)
      await at(page, 390, 844)
      expect(await orientation()).toBe('portrait')
      await search.tap()
      await at(page, 390, 844, 470)
      await at(page, 430, 844, 470)
      await hidden(nav, 'o teclado aberto no retrato alargado')
      await at(page, 740, 430, 260)
      expect(await orientation()).toBe('landscape')
      await page.waitForTimeout(200)
      await expect(search).toBeFocused()
      await hidden(nav, 'a barra continua fora da frente (170 px cobertos da janela de 430)')
      await at(page, 740, 430)
      await shown(nav, 'o teclado fechou: a barra volta')
    })
  }

  test('7ª rodada, achado 2: teclado fechado no retrato com o foco, girar com barras de 170 px e mudar só a largura: a barra fica visível', async ({ page }) => {
    const { nav, search, orientation } = await treinar(page, 570, 740)
    await search.tap()
    await at(page, 570, 740, 580)
    await hidden(nav, 'o teclado aberto no retrato')
    await at(page, 570, 740)
    await shown(nav, 'o teclado fechou com o foco mantido')
    // gira com o teclado fechado: a janela em paisagem fica 170 px abaixo da largura do retrato (as barras)
    await at(page, 740, 400)
    expect(await orientation()).toBe('landscape')
    await shown(nav, 'paisagem com o teclado fechado')
    await at(page, 730, 400)
    await page.waitForTimeout(200)
    await expect(search).toBeFocused()
    await shown(nav, 'só a largura mudou, com o teclado fechado: a barra continua visível')
    // perder o foco e focar de novo, na mesma altura: continua visível
    await search.blur()
    await search.tap()
    await page.waitForTimeout(200)
    await shown(nav, 'focado de novo, com o teclado fechado')
    // e o teclado abrindo nessa paisagem ainda tira a barra da frente
    await at(page, 730, 400, 230)
    await hidden(nav, 'o teclado aberto em paisagem')
  })

  test('7ª rodada, achado 3: a janela encolhe com o teclado aberto e a tela gira fechando o teclado: a barra volta', async ({ page }) => {
    const { nav, search, orientation } = await treinar(page, 740, 570)
    expect(await orientation()).toBe('landscape')
    await search.tap()
    await at(page, 740, 570, 400)
    await hidden(nav, 'o teclado aberto em paisagem')
    await at(page, 570, 740, 580)
    expect(await orientation()).toBe('portrait')
    await hidden(nav, 'girou para o retrato com o teclado aberto')
    await at(page, 390, 740, 580)
    await hidden(nav, 'o retrato estreitou com o teclado aberto')
    // volta à paisagem fechando o teclado: a janela agora tem 390 de altura, não os 570 de antes
    await at(page, 740, 390)
    expect(await orientation()).toBe('landscape')
    await page.waitForTimeout(200)
    await expect(search).toBeFocused()
    await shown(nav, 'o teclado fechou no giro: a barra volta')
    // e o teclado abrindo de novo tira a barra da frente
    await at(page, 740, 390, 220)
    await hidden(nav, 'o teclado aberto de novo')
  })

  test('7ª rodada, achado 3 (mesma orientação): a janela encolhe sem campo focado e o campo recebe o foco com o teclado fechado: a barra fica visível', async ({ page }) => {
    const { nav, search } = await treinar(page, 740, 570)
    // a janela encolhe (outro modo de janela), sem teclado e sem campo focado, e fica assim
    await at(page, 740, 390)
    await page.waitForTimeout(1200)
    await search.tap()
    await page.waitForTimeout(200)
    await expect(search).toBeFocused()
    await shown(nav, 'a altura de antes (570) não esconde a barra com o teclado fechado')
    await at(page, 740, 390, 220)
    await hidden(nav, 'o teclado aberto na janela menor')
    await at(page, 740, 390)
    await shown(nav, 'o teclado fechou')
  })

  test('8ª rodada, achado 1: a paisagem encolhe sem foco, o retrato reflete a mesma mudança: na volta à paisagem com o teclado aberto, a barra continua fora', async ({ page }) => {
    const { nav, search, orientation } = await treinar(page, 430, 740)
    await at(page, 740, 430)
    // a janela encolhe em paisagem, sem campo focado, e fica assim
    await at(page, 740, 390)
    await page.waitForTimeout(1250)
    await at(page, 390, 740)
    expect(await orientation()).toBe('portrait')
    await search.tap()
    await at(page, 390, 740, 470)
    await hidden(nav, 'o teclado aberto no retrato')
    // 220 visíveis na janela de 390: 170 px cobertos
    await at(page, 740, 390, 220)
    expect(await orientation()).toBe('landscape')
    await page.waitForTimeout(200)
    await expect(search).toBeFocused()
    await hidden(nav, 'a barra continua fora da frente')
    await at(page, 740, 390)
    await shown(nav, 'o teclado fechou: a barra volta')
  })

  test('8ª rodada, achado 1 (ampliação): a paisagem cresce sem foco, o retrato reflete a mesma mudança: girando com o teclado fechado, a barra volta', async ({ page }) => {
    const { nav, search, orientation } = await treinar(page, 390, 740)
    await at(page, 740, 390)
    // a janela cresce em paisagem, sem campo focado, e fica assim
    await at(page, 740, 560)
    await page.waitForTimeout(1250)
    await at(page, 560, 740)
    expect(await orientation()).toBe('portrait')
    await search.tap()
    await at(page, 560, 740, 580)
    await hidden(nav, 'o teclado aberto no retrato')
    // volta à paisagem fechando o teclado no giro: a janela tem 560
    await at(page, 740, 560)
    expect(await orientation()).toBe('landscape')
    await page.waitForTimeout(200)
    await expect(search).toBeFocused()
    await shown(nav, 'o teclado fechou no giro: a barra volta')
    // e o teclado abrindo nessa paisagem tira a barra da frente
    await at(page, 740, 560, 390)
    await hidden(nav, 'o teclado aberto em paisagem')
    await at(page, 740, 560)
    await shown(nav, 'o teclado fechou')
  })

  test('8ª rodada, achado 2 (a): primeira visita à paisagem, com barras de 170 px, girando com o teclado aberto que fecha no giro: a barra volta com o foco mantido', async ({ page }) => {
    const { nav, search, orientation } = await treinar(page, 570, 740)
    await search.tap()
    await at(page, 570, 740, 580)
    await hidden(nav, 'o teclado aberto no retrato')
    // gira e o teclado fecha no mesmo passo: a janela em paisagem tem 400 (170 px de barras abaixo da largura do retrato)
    await at(page, 740, 400)
    expect(await orientation()).toBe('landscape')
    await page.waitForTimeout(200)
    await expect(search).toBeFocused()
    await shown(nav, 'o teclado fechou no giro: a barra volta, com o foco mantido')
    // e o teclado reabrindo nessa paisagem tira a barra da frente
    await at(page, 740, 400, 230)
    await hidden(nav, 'o teclado aberto em paisagem')
    await at(page, 740, 400)
    await shown(nav, 'o teclado fechou')
  })

  for (const [name, keyboardBefore] of [
    ['8ª rodada, achado 2 (b): o teclado fechou com o foco mantido e depois a janela encolhe na mesma orientação', true],
    ['8ª rodada, achado 2 (b): o campo focado sem o teclado e depois a janela encolhe na mesma orientação', false],
  ] as const) {
    test(`${name}: a barra fica visível; um toque no campo reabre o teclado e a tira da frente`, async ({ page }) => {
      const { nav, search } = await treinar(page, 740, 570)
      await search.tap()
      if (keyboardBefore) {
        await at(page, 740, 570, 400)
        await hidden(nav, 'o teclado aberto')
        await at(page, 740, 570)
        await shown(nav, 'o teclado fechou, com o foco mantido')
      }
      // a janela encolhe (outro modo de janela) com o campo focado
      await page.waitForTimeout(2500)
      await at(page, 740, 390)
      await page.waitForTimeout(200)
      await expect(search).toBeFocused()
      await shown(nav, 'a janela encolheu com o teclado fechado: a barra continua visível')
      // um toque no campo focado reabre o teclado
      await search.tap()
      await at(page, 740, 390, 220)
      await hidden(nav, 'o teclado aberto na janela menor')
      await at(page, 740, 390)
      await shown(nav, 'o teclado fechou')
    })
  }

  test('8ª rodada, achado 2 (c): o campo perde o foco, a área continua reduzida por mais de 1 s e o foco volta: a barra continua fora', async ({ page }) => {
    const { nav, search } = await treinar(page, 390, 844)
    await at(page, 740, 390)
    await search.tap()
    await at(page, 740, 390, 210)
    await hidden(nav, 'o teclado aberto em paisagem')
    await search.blur()
    await shown(nav, 'sem campo focado, a barra volta')
    // a área continua reduzida (o teclado ainda ocupa os 180 px) por 1,2 s, e o foco volta ao campo
    await page.waitForTimeout(1200)
    await search.tap()
    await page.waitForTimeout(200)
    await hidden(nav, 'o foco voltou com o teclado ainda aberto: a barra continua fora')
    await at(page, 740, 390)
    await shown(nav, 'o teclado fechou: a barra volta')
  })

  test('9ª rodada, achado 1 (a): a janela cresce com o teclado aberto (layout 700 → 840, 250 px cobertos): a barra continua fora', async ({ page }) => {
    const { nav, search } = await treinar(page, 390, 700)
    await search.tap()
    await at(page, 390, 700, 450)
    await hidden(nav, 'o teclado aberto')
    // a janela cresce; o teclado continua cobrindo 250 px (a área visível vai de 450 a 590)
    await at(page, 390, 840, 590)
    await page.waitForTimeout(200)
    await expect(search).toBeFocused()
    await hidden(nav, 'a janela cresceu com o teclado aberto: a barra continua fora')
    await at(page, 390, 840)
    await shown(nav, 'o teclado fechou: a barra volta')
  })

  test('9ª rodada, achado 1 (b): a janela encolhe com o teclado aberto (844 → 650) e o teclado fecha: a barra volta na hora', async ({ page }) => {
    const { nav, search } = await treinar(page, 390, 844)
    await search.tap()
    await at(page, 390, 844, 470)
    await hidden(nav, 'o teclado aberto')
    // a janela encolhe; o teclado continua aberto (cobrindo os mesmos 374 px)
    await at(page, 390, 650, 276)
    await hidden(nav, 'a janela encolheu com o teclado aberto: a barra continua fora')
    // o teclado fecha, com o foco mantido e sem novo toque: layout e área visível iguais a 650
    await at(page, 390, 650)
    await expect(search).toBeFocused()
    await shown(nav, 'o teclado fechou: a barra volta na hora, sem esperar')
  })

  for (const [name, beforeRotation] of [
    // a sequência do revisor: o teclado abre no mesmo passo da rotação
    ['9ª rodada, achado 2: o teclado abre no mesmo passo da rotação', false],
    // o controle do revisor: o teclado abre antes de girar
    ['9ª rodada, achado 2 (controle): o teclado abre antes de girar', true],
  ] as const) {
    test(`${name}: a barra fica fora`, async ({ page }) => {
      const { nav, search, orientation } = await treinar(page, 390, 740)
      await at(page, 740, 390)
      await at(page, 390, 740)
      await search.tap()
      if (beforeRotation) {
        await at(page, 390, 740, 470)
        await hidden(nav, 'o teclado aberto no retrato')
      }
      await at(page, 740, 390, 200)
      expect(await orientation()).toBe('landscape')
      await page.waitForTimeout(200)
      await expect(search).toBeFocused()
      await hidden(nav, 'o teclado aberto na paisagem: a barra fora')
      await at(page, 740, 390)
      await shown(nav, 'o teclado fechou: a barra volta')
    })
  }

  test('10ª rodada, achado 1: um teclado compacto ainda aberto (170 → 150 → 140 → 151 px cobertos) mantém a barra fora; só fecha de verdade abaixo do corte', async ({ page }) => {
    const { nav, search } = await treinar(page, 740, 390)
    await search.tap()
    await at(page, 740, 390, 220)
    await hidden(nav, '170 px cobertos: teclado aberto')
    for (const covered of [150, 140, 151, 100, 61]) {
      await at(page, 740, 390, 390 - covered)
      await page.waitForTimeout(150)
      await expect(search).toBeFocused()
      await hidden(nav, `${covered} px cobertos, o teclado ainda aberto: a barra continua fora`)
    }
    // o teclado fecha (quase nada coberto): a barra volta, com o foco mantido
    await at(page, 740, 390, 350)
    await shown(nav, '40 px cobertos: teclado fechado')
    // e o corte continua separando: 50 px cobertos (uma linha de sugestões de teclado físico) não contam como teclado
    // abrindo (11ª rodada, substituição declarada: eram 120 px, quando o corte de entrada era 150; agora é 60)
    await at(page, 740, 390, 340)
    await page.waitForTimeout(150)
    await shown(nav, '50 px cobertos, com a barra de volta: não é teclado')
    await at(page, 740, 390, 230)
    await hidden(nav, '160 px cobertos: o teclado abriu de novo')
    // sem o foco, a barra volta na hora, mesmo com o teclado compacto ainda na tela
    await at(page, 740, 390, 260)
    await hidden(nav, '130 px cobertos, com o foco: ainda aberto')
    await search.blur()
    await shown(nav, 'sem o foco: a barra volta')
  })

  test('10ª rodada, achado 2: o formulário do item cabe acima do teclado (149,5 px visíveis em paisagem): o campo e o "Conferir" sobem juntos', async ({ page }) => {
    await page.setViewportSize({ width: 740, height: 390 })
    await open(page, `/#/treinar/${ITEMS}`, empty)
    const region = page.getByRole('region', { name: ITEMS_LABEL, exact: true })
    await expect(region.getByRole('heading', { level: 1, name: ITEMS_LABEL })).toBeVisible()
    const item = region.getByRole('group', { name: 'Item c', exact: true })
    const field = item.getByRole('textbox')
    const confer = item.getByRole('button', { name: 'Conferir', exact: true })
    const form = item.locator('form')
    // o formulário encostado no fim da janela, como quando a pessoa rola até ele
    await form.evaluate((el) => el.scrollIntoView({ block: 'end' }))
    await field.tap()
    await at(page, 740, 390, 149.5)
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect()
      const v = window.visualViewport!
      return r.top >= v.offsetTop && r.bottom <= v.offsetTop + v.height
    }
    expect(await form.evaluate((el) => el.getBoundingClientRect().height), 'o formulário cabe na área visível').toBeLessThanOrEqual(149.5 - 16)
    await expect.poll(() => field.evaluate(visible), { message: 'o campo à vista, acima do teclado' }).toBe(true)
    await expect.poll(() => confer.evaluate(visible), { message: 'e o "Conferir" também, inteiro' }).toBe(true)
  })

  test('11ª rodada, achado 1: um teclado compacto que abre cobrindo menos de 150 px (140) tira a barra da frente', async ({ page }) => {
    const { nav, search } = await treinar(page, 740, 390)
    await search.tap()
    await at(page, 740, 390, 250)
    await page.waitForTimeout(150)
    await expect(search).toBeFocused()
    await hidden(nav, '140 px cobertos desde a abertura: teclado aberto')
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--keyboard-inset').trim())).toBe('140px')
  })

  test('11ª rodada, achado 1: o foco volta com o teclado compacto ainda cobrindo 140 px: a barra continua fora', async ({ page }) => {
    const { nav, search } = await treinar(page, 740, 390)
    await search.tap()
    await at(page, 740, 390, 220)
    await hidden(nav, '170 px cobertos')
    await at(page, 740, 390, 250)
    await hidden(nav, '140 px cobertos, com o foco')
    await search.blur()
    await shown(nav, 'sem o foco: a barra volta')
    await search.tap()
    await page.waitForTimeout(150)
    await expect(search).toBeFocused()
    await hidden(nav, 'o foco de volta com 140 px cobertos: teclado aberto')
  })

  test('11ª rodada, achado 1: o corte é 60 px — com 60 px cobertos o teclado ainda conta como aberto; só abaixo, fechado', async ({ page }) => {
    const { nav, search } = await treinar(page, 740, 390)
    await search.tap()
    await at(page, 740, 390, 220)
    await hidden(nav, '170 px cobertos')
    for (const covered of [61, 60]) {
      await at(page, 740, 390, 390 - covered)
      await page.waitForTimeout(150)
      await hidden(nav, `${covered} px cobertos: ainda aberto`)
    }
    await at(page, 740, 390, 331)
    await shown(nav, '59 px cobertos: fechado')
    await at(page, 740, 390, 330)
    await hidden(nav, '60 px de novo: aberto')
  })

  test('11ª rodada, achado 3: o formulário do item cabe com folga real (140,5 px visíveis, formulário de ~125 px): o campo e o "Conferir" sobem juntos', async ({ page }) => {
    await page.setViewportSize({ width: 740, height: 390 })
    await open(page, `/#/treinar/${ITEMS}`, empty)
    const region = page.getByRole('region', { name: ITEMS_LABEL, exact: true })
    await expect(region.getByRole('heading', { level: 1, name: ITEMS_LABEL })).toBeVisible()
    const item = region.getByRole('group', { name: 'Item c', exact: true })
    const field = item.getByRole('textbox')
    const confer = item.getByRole('button', { name: 'Conferir', exact: true })
    const form = item.locator('form')
    await form.evaluate((el) => el.scrollIntoView({ block: 'end' }))
    await field.tap()
    await at(page, 740, 390, 140.5)
    const height = await form.evaluate((el) => el.getBoundingClientRect().height)
    expect(height, 'o formulário cabe na área visível').toBeLessThanOrEqual(140.5)
    expect(height, 'mas não com duas folgas inteiras de 8 px (o caso de borda)').toBeGreaterThan(140.5 - 16)
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect()
      const v = window.visualViewport!
      return r.top >= v.offsetTop && r.bottom <= v.offsetTop + v.height
    }
    await expect.poll(() => field.evaluate(visible), { message: 'o campo à vista, acima do teclado' }).toBe(true)
    await expect.poll(() => confer.evaluate(visible), { message: 'e o "Conferir" também, inteiro' }).toBe(true)
  })
})

test.describe('teclado virtual: a borda de 60 px com medida fracionária (12ª rodada, achado 1)', () => {
  test.use({ hasTouch: true, isMobile: true })
  test.beforeEach(({ page }) => page.addInitScript(overlayKeyboard))
  const inset = (page: Page) => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--keyboard-inset').trim())

  test('60,0 e 59,99998 px cobertos contam como teclado aberto (o inset acompanha, 60 px); 59,4 e 59, como fechado', async ({ page }) => {
    await open(page, '/#/treinar', empty)
    await expect(title(page, 'Banco olímpico')).toBeVisible()
    const nav = bottomNav(page)
    const search = page.getByRole('searchbox', { name: 'Buscar problema' })
    await search.tap()
    for (const covered of [60, 59.99998]) {
      await at(page, 390, 844, 844 - covered)
      await page.waitForTimeout(150)
      await expect(search).toBeFocused()
      await hidden(nav, `${covered} px cobertos: teclado aberto`)
      expect(await inset(page), `${covered} px cobertos: o inset acompanha`).toBe('60px')
    }
    for (const covered of [59.4, 59]) {
      await at(page, 390, 844, 844 - covered)
      await page.waitForTimeout(150)
      await shown(nav, `${covered} px cobertos: teclado fechado`)
      expect(await inset(page)).toBe('0px')
    }
    await at(page, 390, 844, 784)
    await hidden(nav, '60 px de novo: aberto')
  })

  test('com a página em 125% de zoom, 60 px cobertos ainda contam como teclado aberto', async ({ page }) => {
    await open(page, '/#/treinar', empty)
    await expect(title(page, 'Banco olímpico')).toBeVisible()
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1.25 })
    await expect.poll(() => page.evaluate(() => window.visualViewport!.scale)).toBeCloseTo(1.25, 5)
    const nav = bottomNav(page)
    const search = page.getByRole('searchbox', { name: 'Buscar problema' })
    await search.tap()
    await at(page, 390, 844, 784)
    await page.waitForTimeout(150)
    await expect(search).toBeFocused()
    await hidden(nav, '60 px cobertos com zoom: teclado aberto')
    expect(await inset(page)).toBe('60px')
    await at(page, 390, 844, 785)
    await shown(nav, '59 px cobertos com zoom: teclado fechado')
    await at(page, 390, 844, 783)
    await hidden(nav, '61 px cobertos com zoom: aberto')
  })

  for (const size of [{ width: 390, height: 844 }, { width: 430, height: 932 }]) {
    test(`13ª rodada, achado 2: 59,5 px cobertos alternando o zoom 100% → 125% → 200% → 125% → 100% (${size.width}×${size.height}): sempre aberto, inset 60; 59,4 px: sempre fechado`, async ({ page }) => {
      await page.setViewportSize(size)
      await open(page, '/#/treinar', empty)
      await expect(title(page, 'Banco olímpico')).toBeVisible()
      const cdp = await page.context().newCDPSession(page)
      const nav = bottomNav(page)
      const search = page.getByRole('searchbox', { name: 'Buscar problema' })
      await search.tap()
      for (const [covered, open_] of [[59.5, true], [59.4, false]] as const) {
        for (const zoom of [1, 1.25, 2, 1.25, 1]) {
          await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: zoom })
          await expect.poll(() => page.evaluate(() => window.visualViewport!.scale)).toBeCloseTo(zoom, 5)
          await at(page, size.width, size.height, size.height - covered)
          await page.waitForTimeout(150)
          await expect(search).toBeFocused()
          if (open_) {
            await hidden(nav, `${covered} px cobertos a ${zoom * 100}%: aberto`)
            expect(await inset(page), `${covered} px a ${zoom * 100}%: o inset`).toBe('60px')
          } else {
            await shown(nav, `${covered} px cobertos a ${zoom * 100}%: fechado`)
            expect(await inset(page)).toBe('0px')
          }
        }
      }
    })
  }

  for (const size of [{ width: 390, height: 844 }, { width: 430, height: 932 }]) {
    test(`14ª rodada, achado 3: 59,49 e 59,499 px cobertos alternando o zoom 100% → 125% → 200% → 125% → 100% (${size.width}×${size.height}): sempre fechado, sem oscilar`, async ({ page }) => {
      await page.setViewportSize(size)
      await open(page, '/#/treinar', empty)
      await expect(title(page, 'Banco olímpico')).toBeVisible()
      const cdp = await page.context().newCDPSession(page)
      const nav = bottomNav(page)
      const search = page.getByRole('searchbox', { name: 'Buscar problema' })
      await search.tap()
      for (const covered of [59.49, 59.499]) {
        for (const zoom of [1, 1.25, 2, 1.25, 1]) {
          await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: zoom })
          await expect.poll(() => page.evaluate(() => window.visualViewport!.scale)).toBeCloseTo(zoom, 5)
          await at(page, size.width, size.height, size.height - covered)
          await page.waitForTimeout(150)
          await expect(search).toBeFocused()
          await shown(nav, `${covered} px cobertos a ${zoom * 100}%: fechado`)
          expect(await inset(page), `${covered} px a ${zoom * 100}%: o inset`).toBe('0px')
        }
      }
      // e o mesmo valor do outro lado da borda, nos mesmos zooms: aberto
      for (const zoom of [1, 1.25, 2]) {
        await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: zoom })
        await expect.poll(() => page.evaluate(() => window.visualViewport!.scale)).toBeCloseTo(zoom, 5)
        await at(page, size.width, size.height, size.height - 59.5)
        await page.waitForTimeout(150)
        await hidden(nav, `59,5 px cobertos a ${zoom * 100}%: aberto`)
        expect(await inset(page)).toBe('60px')
      }
    })
  }

  for (const size of [{ width: 390, height: 844 }, { width: 430, height: 932 }]) {
    test(`15ª rodada, achado 3: em torno de 59,5 px (59,4995 a 59,50001, incluindo 59,49951), o estado não muda com o zoom em 100/125/200/125/150/175/100% (${size.width}×${size.height})`, async ({ page }) => {
      await page.setViewportSize(size)
      await open(page, '/#/treinar', empty)
      await expect(title(page, 'Banco olímpico')).toBeVisible()
      const cdp = await page.context().newCDPSession(page)
      const nav = bottomNav(page)
      const search = page.getByRole('searchbox', { name: 'Buscar problema' })
      await search.tap()
      for (const covered of [59.49951, 59.4995, 59.4999, 59.49999, 59.5, 59.50001]) {
        const open_ = covered >= 59.5
        for (const zoom of [1, 1.25, 2, 1.25, 1.5, 1.75, 1]) {
          await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: zoom })
          await expect.poll(() => page.evaluate(() => window.visualViewport!.scale)).toBeCloseTo(zoom, 5)
          await at(page, size.width, size.height, size.height - covered)
          await page.waitForTimeout(120)
          await expect(search).toBeFocused()
          if (open_) {
            await hidden(nav, `${covered} px a ${zoom * 100}%: aberto`)
            expect(await inset(page), `${covered} px a ${zoom * 100}%: o inset`).toBe('60px')
          } else {
            await shown(nav, `${covered} px a ${zoom * 100}%: fechado`)
            expect(await inset(page), `${covered} px a ${zoom * 100}%: o inset`).toBe('0px')
          }
        }
      }
    })
  }
})

test.describe('teclado virtual em tela larga com toque (11ª rodada, achado 2)', () => {
  test.use({ hasTouch: true })
  test.beforeEach(({ page }) => page.addInitScript(overlayKeyboard))

  test('820×390 (md): o espaço do teclado vence o padding do painel, e "Técnicas" sobe acima dele rolando só o painel', async ({ page }) => {
    await page.setViewportSize({ width: 820, height: 390 })
    await open(page, '/#/treinar', empty)
    await expect(title(page, 'Banco olímpico')).toBeVisible()
    await page.getByRole('button', { name: 'Cadastrar desafio' }).first().click()
    const dialog = page.getByRole('dialog', { name: 'Cadastrar desafio' })
    await expect(dialog).toBeVisible()
    await expect.poll(() => dialog.evaluate((el) => el.getAnimations().every((a) => a.playState === 'finished'))).toBe(true)
    await dialog.evaluate((el) => el.scrollTo({ top: el.scrollHeight }))
    const techniques = dialog.getByRole('textbox', { name: /^Técnicas/ })
    await techniques.tap()
    await expect(techniques).toBeFocused()
    const pageScroll = await page.evaluate(() => window.scrollY)
    await at(page, 820, 390, 170)
    expect(await dialog.evaluate((el) => getComputedStyle(el).paddingBottom), 'o padding do painel: 24 px + os 220 px do teclado').toBe('244px')
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect()
      const v = window.visualViewport!
      return r.top >= v.offsetTop && r.bottom <= v.offsetTop + v.height
    }
    await expect.poll(() => techniques.evaluate(visible), { message: '"Técnicas" inteiro acima do teclado' }).toBe(true)
    expect(await page.evaluate(() => window.scrollY), 'a página atrás do painel não se mexeu').toBe(pageScroll)
    await at(page, 820, 390)
    await expect.poll(() => dialog.evaluate((el) => getComputedStyle(el).paddingBottom)).toBe('24px')
  })

  test('820×390 (md): numa tela com barra, o fim da página ganha o espaço do teclado aberto, além do padding de md', async ({ page }) => {
    await page.setViewportSize({ width: 820, height: 390 })
    await open(page, '/#/treinar', empty)
    await expect(title(page, 'Banco olímpico')).toBeVisible()
    const search = page.getByRole('searchbox', { name: 'Buscar problema' })
    await search.tap()
    await at(page, 820, 390, 170)
    await expect.poll(() => main(page).evaluate((el) => getComputedStyle(el).paddingBottom), { message: '64 px + os 220 px do teclado' }).toBe('284px')
    await at(page, 820, 390)
    await expect.poll(() => main(page).evaluate((el) => getComputedStyle(el).paddingBottom), { message: 'teclado fechado: 64 px' }).toBe('64px')
  })
})

test.describe('teclado virtual: a altura de layout separa o teclado da janela (9ª rodada, achado 3)', () => {
  test.use({ hasTouch: true, isMobile: true })
  test.beforeEach(({ context }) => context.addInitScript(overlayKeyboard))

  /**
   * Cada par roda nas duas metades, em páginas novas: a mesma área visível, com a janela maior (o teclado cobre a
   * diferença: a barra sai da frente) e com a janela do tamanho da área visível (teclado fechado: a barra fica).
   */
  const pair = async (
    newPage: () => Promise<Page>,
    run: (page: Page, nav: ReturnType<Page['locator']>, search: ReturnType<Page['locator']>, keyboardOpen: boolean) => Promise<void>,
  ) => {
    for (const keyboardOpen of [true, false]) {
      const page = await newPage()
      await open(page, '/#/treinar', empty)
      await expect(title(page, 'Banco olímpico')).toBeVisible()
      const nav = bottomNav(page)
      const search = page.getByRole('searchbox', { name: 'Buscar problema' })
      await run(page, nav, search, keyboardOpen)
      await page.close()
    }
  }

  test('depois do toque no campo: 844/470 (teclado) esconde a barra; 470/470 (a janela) não', async ({ context }) => {
    await pair(async () => context.newPage(), async (page, nav, search, keyboardOpen) => {
      await page.setViewportSize({ width: 390, height: 844 })
      await search.tap()
      if (keyboardOpen) await at(page, 390, 844, 470)
      else await at(page, 390, 470)
      await page.waitForTimeout(200)
      await expect(search).toBeFocused()
      if (keyboardOpen) await hidden(nav, 'layout 844, visível 470: o teclado cobre 374 px')
      else await shown(nav, 'layout 470, visível 470: a janela encolheu, teclado fechado')
    })
  })

  test('no foco de volta: 390/210 (teclado ainda aberto) esconde a barra; 210/210 (a janela) não', async ({ context }) => {
    await pair(async () => context.newPage(), async (page, nav, search, keyboardOpen) => {
      await at(page, 740, 390)
      await search.tap()
      await at(page, 740, 390, 210)
      await hidden(nav, 'o teclado aberto em paisagem')
      await search.blur()
      // o teclado ainda cobre 180 px, ou ele fechou e a janela é que ficou com 210
      if (!keyboardOpen) await at(page, 740, 210)
      await page.waitForTimeout(1200)
      await search.tap()
      await page.waitForTimeout(200)
      if (keyboardOpen) await hidden(nav, 'layout 390, visível 210: o teclado cobre 180 px')
      else await shown(nav, 'layout 210, visível 210: teclado fechado')
    })
  })

  for (const visible of [370, 400]) {
    test(`no primeiro giro para a paisagem: 570/${visible} (teclado) esconde a barra; ${visible}/${visible} (a janela) não`, async ({ context }) => {
      await pair(async () => context.newPage(), async (page, nav, search, keyboardOpen) => {
        await at(page, 570, 740)
        await search.tap()
        await at(page, 570, 740, 580)
        await hidden(nav, 'o teclado aberto no retrato')
        if (keyboardOpen) await at(page, 800, 570, visible)
        else await at(page, 800, visible)
        expect(await page.evaluate(() => screen.orientation.type.split('-')[0])).toBe('landscape')
        await page.waitForTimeout(200)
        await expect(search).toBeFocused()
        if (keyboardOpen) await hidden(nav, `layout 570, visível ${visible}: o teclado cobre ${570 - visible} px`)
        else await shown(nav, `layout ${visible}, visível ${visible}: teclado fechado`)
      })
    })
  }
})

test.describe('painel e o Voltar do sistema', () => {
  test('com o painel aberto, Voltar fecha o painel e fica na tela; o próximo Voltar sai dela; a entrada do painel é a única a mais', async ({ page }) => {
    await open(page, '/#/', empty)
    await page.getByRole('heading', { level: 1 }).first().waitFor()
    await tab(page, 'Treinar').click()
    await expect(title(page, 'Banco olímpico')).toBeVisible()
    const length = await page.evaluate(() => history.length)
    await page.getByRole('button', { name: 'Cadastrar desafio' }).first().click()
    const dialog = page.getByRole('dialog', { name: 'Cadastrar desafio' })
    await expect(dialog).toBeVisible()
    // 13ª rodada (substituição declarada; mudança de escopo): o painel de cadastro tem a
    // própria entrada no histórico, e é a única a mais
    expect(await page.evaluate(() => history.length), 'abrir o painel cria a entrada própria dele, uma só').toBe(length + 1)

    await page.goBack()
    await expect(dialog, 'o Voltar fechou o painel').toHaveCount(0)
    await expect(page).toHaveURL((url) => url.hash === '#/treinar')
    await expect(title(page, 'Banco olímpico')).toBeVisible()
    expect(await page.evaluate(() => history.length), 'o Voltar consumiu a entrada do painel (à frente, nenhuma outra)').toBe(length + 1)
    // o foco volta ao botão que abriu o painel
    await expect(page.getByRole('button', { name: 'Cadastrar desafio' }).first()).toBeFocused()

    await page.goBack()
    await expect(page).toHaveURL((url) => url.hash === '#/')
  })

  test('achado 1: cadastro aberto pela Habilidade — o Voltar fecha o painel sem apagar a entrada da Habilidade; recarregar não reabre', async ({ page }) => {
    // "Frações e operações" marcada como Domino: a Habilidade oferece "Cadastrar um desafio" (/treinar?nova=1&habilidade=…)
    await open(page, '/#/', { ...empty, knowledge: { ...knowledge, declared: { ...knowledge.declared, 'fun.fracoes': { level: 'domino', at: BEFORE } } } })
    await page.getByRole('heading', { level: 1 }).first().waitFor()
    // pelo próprio app (entradas do histórico criadas pelo roteador): Aprender → Habilidades → Frações e operações
    await tab(page, 'Aprender').click()
    await main(page).getByRole('button', { name: 'Habilidades', exact: true }).click()
    await main(page).getByRole('link', { name: /^Frações e operações/ }).click()
    await expect(title(page, 'Frações e operações')).toBeVisible()
    await main(page).getByRole('link', { name: 'Cadastrar um desafio' }).click()
    const dialog = page.getByRole('dialog', { name: 'Cadastrar desafio' })
    await expect(dialog).toBeVisible()
    await expect(page).toHaveURL(/#\/treinar\?nova=1&habilidade=fun\.fracoes$/)

    // 1º Voltar: consome a entrada do painel e fecha o painel; fica o Treinar, sem o pedido do formulário
    await page.goBack()
    await expect(dialog).toHaveCount(0)
    await expect(page).toHaveURL((url) => url.hash === '#/treinar')
    // recarregar logo depois: o painel não reabre
    await page.reload()
    await expect(title(page, 'Banco olímpico')).toBeVisible()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    // 2º Voltar: a Habilidade, intacta (a limpeza não caiu na entrada dela)
    await page.goBack()
    await expect(page).toHaveURL((url) => url.hash === '#/habilidade/fun.fracoes')
    await expect(title(page, 'Frações e operações')).toBeVisible()
  })

  test('ponto 1: dois Voltar seguidos no cadastro aberto pela Habilidade fecham o painel e dão um passo, sem sobrescrever nenhuma entrada', async ({ page }) => {
    await open(page, '/#/', { ...empty, knowledge: { ...knowledge, declared: { ...knowledge.declared, 'fun.fracoes': { level: 'domino', at: BEFORE } } } })
    await page.getByRole('heading', { level: 1 }).first().waitFor()
    await tab(page, 'Aprender').click()
    await main(page).getByRole('button', { name: 'Habilidades', exact: true }).click()
    await expect(page).toHaveURL((url) => url.hash === '#/aprender?ver=habilidades')
    await main(page).getByRole('link', { name: /^Frações e operações/ }).click()
    await expect(title(page, 'Frações e operações')).toBeVisible()
    await main(page).getByRole('link', { name: 'Cadastrar um desafio' }).click()
    const dialog = page.getByRole('dialog', { name: 'Cadastrar desafio' })
    await expect(dialog).toBeVisible()

    // dois Voltar de uma vez
    await page.evaluate(() => {
      history.back()
      history.back()
    })
    // 13ª rodada (substituição declarada): o 1º Voltar consome a entrada do painel (fecha o painel, fica o Treinar), o 2º
    // dá um passo de verdade: a Habilidade. Antes, os dois paravam no Treinar
    await expect(dialog).toHaveCount(0)
    await expect(page, 'fecha o painel e dá um passo: a Habilidade').toHaveURL((url) => url.hash === '#/habilidade/fun.fracoes')
    await page.waitForTimeout(600)
    await expect(page).toHaveURL((url) => url.hash === '#/habilidade/fun.fracoes')
    await expect(title(page, 'Frações e operações'), 'a tela acompanha a URL').toBeVisible()
    await page.reload()
    await expect(title(page, 'Frações e operações')).toBeVisible()
    // as entradas, intactas: atrás, o Aprender em Habilidades; à frente, o Treinar (sem o painel)
    await page.goBack()
    await expect(page).toHaveURL((url) => url.hash === '#/aprender?ver=habilidades')
    await expect(title(page, 'Aprender')).toBeVisible()
    await page.goForward()
    await expect(page).toHaveURL((url) => url.hash === '#/habilidade/fun.fracoes')
    await page.goForward()
    await expect(page).toHaveURL((url) => url.hash === '#/treinar')
    await expect(title(page, 'Banco olímpico')).toBeVisible()
    await expect(page.getByRole('dialog'), 'o Treinar, sem o painel').toHaveCount(0)
  })

  for (const [how, delay] of [['Escape', 18], ['Fechar', 36], ['Escape', 60], ['Fundo', 25]] as const) {
    test(`3ª rodada, ponto 1: dois Voltar e ${how} ${delay} ms depois do 2º retorno — fecha o painel, um passo, nenhuma entrada sobrescrita`, async ({ page }) => {
      await open(page, '/#/', { ...empty, knowledge: { ...knowledge, declared: { ...knowledge.declared, 'fun.fracoes': { level: 'domino', at: BEFORE } } } })
      await page.getByRole('heading', { level: 1 }).first().waitFor()
      await tab(page, 'Aprender').click()
      await main(page).getByRole('button', { name: 'Habilidades', exact: true }).click()
      await expect(page).toHaveURL((url) => url.hash === '#/aprender?ver=habilidades')
      await main(page).getByRole('link', { name: /^Frações e operações/ }).click()
      await expect(title(page, 'Frações e operações')).toBeVisible()
      await main(page).getByRole('link', { name: 'Cadastrar um desafio' }).click()
      const dialog = page.getByRole('dialog', { name: 'Cadastrar desafio' })
      await expect(dialog).toBeVisible()

      // dois Voltar de uma vez e, no meio da recomposição (contado do 2º popstate), o fechamento manual
      await page.evaluate(({ how, delay }) => {
        let pops = 0
        const onPop = () => {
          if (++pops !== 2) return
          window.removeEventListener('popstate', onPop)
          window.setTimeout(() => {
            if (how === 'Escape') document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
            else if (how === 'Fechar') document.querySelector<HTMLButtonElement>('[role="dialog"] button[aria-label="Fechar"]')?.click()
            else document.querySelector<HTMLElement>('[role="dialog"]')?.previousElementSibling?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
          }, delay)
        }
        window.addEventListener('popstate', onPop)
        history.back()
        history.back()
      }, { how, delay })

      // 13ª rodada (substituição declarada): o 1º Voltar fechou o painel, o 2º deu um passo; o fechamento pedido depois
      // não tem mais painel para fechar e não mexe no histórico. Antes, os dois paravam no Treinar
      await expect(dialog).toHaveCount(0)
      await expect(page, 'fecha o painel e dá um passo: a Habilidade').toHaveURL((url) => url.hash === '#/habilidade/fun.fracoes')
      await page.waitForTimeout(600)
      await expect(page).toHaveURL((url) => url.hash === '#/habilidade/fun.fracoes')
      await page.reload()
      await expect(title(page, 'Frações e operações')).toBeVisible()
      await page.goBack()
      await expect(page, 'Voltar: o Aprender em Habilidades, intacto').toHaveURL((url) => url.hash === '#/aprender?ver=habilidades')
      await expect(title(page, 'Aprender')).toBeVisible()
      await page.goForward()
      await expect(page, 'Avançar: a Habilidade').toHaveURL((url) => url.hash === '#/habilidade/fun.fracoes')
      await page.goForward()
      await expect(page, 'Avançar: o Treinar, intacto e sem o painel').toHaveURL((url) => url.hash === '#/treinar')
      await expect(page.getByRole('dialog')).toHaveCount(0)
    })
  }

  test('11ª rodada, achado 4: dois Voltar no primeiro instante do painel, com a CPU 6× mais lenta: fecha o painel e dá um passo, sem saltar entradas', async ({ page }) => {
    await open(page, '/#/', { ...empty, knowledge: { ...knowledge, declared: { ...knowledge.declared, 'fun.fracoes': { level: 'domino', at: BEFORE } } } })
    await page.getByRole('heading', { level: 1 }).first().waitFor()
    await tab(page, 'Aprender').click()
    await main(page).getByRole('button', { name: 'Habilidades', exact: true }).click()
    await expect(page).toHaveURL((url) => url.hash === '#/aprender?ver=habilidades')
    await main(page).getByRole('link', { name: /^Frações e operações/ }).click()
    await expect(title(page, 'Frações e operações')).toBeVisible()
    // assim que o painel entra na página (antes de qualquer quadro dele), dois Voltar de uma vez
    await page.evaluate(() => {
      const observer = new MutationObserver(() => {
        if (!document.querySelector('[role="dialog"]')) return
        observer.disconnect()
        history.back()
        history.back()
      })
      observer.observe(document.body, { childList: true, subtree: true })
    })
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 })
    await main(page).getByRole('link', { name: 'Cadastrar um desafio' }).click()
    const dialog = page.getByRole('dialog', { name: 'Cadastrar desafio' })
    // 13ª rodada, achado 3 (substituição declarada): fecha o painel e dá um passo, a Habilidade; nunca duas entradas
    // (o Aprender), nunca a URL longe da tela. Antes, a expectativa era ficar no Treinar
    await expect(dialog, 'o painel fechou').toHaveCount(0, { timeout: 10_000 })
    await expect(page, 'fecha o painel e dá um passo: a Habilidade, sem saltar para o Aprender').toHaveURL((url) => url.hash === '#/habilidade/fun.fracoes', { timeout: 10_000 })
    await page.waitForTimeout(600)
    expect(await page.evaluate(() => location.hash), 'assentado, na Habilidade').toBe('#/habilidade/fun.fracoes')
    await expect(title(page, 'Frações e operações'), 'a tela acompanha a URL').toBeVisible()
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
    await page.goBack()
    await expect(page, 'Voltar: o Aprender em Habilidades, intacto').toHaveURL((url) => url.hash === '#/aprender?ver=habilidades')
    await page.goForward()
    await page.goForward()
    await expect(page, 'à frente, o Treinar, intacto').toHaveURL((url) => url.hash === '#/treinar')
  })

  /** Do Hoje ao cadastro aberto pela Habilidade: Aprender em Habilidades → Frações e operações → "Cadastrar um desafio". */
  const toNewProblemFromSkill = async (page: Page) => {
    await open(page, '/#/', { ...empty, knowledge: { ...knowledge, declared: { ...knowledge.declared, 'fun.fracoes': { level: 'domino', at: BEFORE } } } })
    await page.getByRole('heading', { level: 1 }).first().waitFor()
    await tab(page, 'Aprender').click()
    await main(page).getByRole('button', { name: 'Habilidades', exact: true }).click()
    await expect(page).toHaveURL((url) => url.hash === '#/aprender?ver=habilidades')
    await main(page).getByRole('link', { name: /^Frações e operações/ }).click()
    await expect(title(page, 'Frações e operações')).toBeVisible()
  }

  for (const [when, label] of [['montagem', 'na montagem'], ['primeiro quadro', 'no primeiro quadro'], ['retorno à entrada', 'no retorno à entrada']] as const) {
    test(`13ª rodada, achado 1: dois Voltar rápidos ${label} do painel, com a CPU 6×: fecha o painel e dá um passo, nunca duas entradas, URL e tela juntas`, async ({ page }) => {
      await toNewProblemFromSkill(page)
      // os dois Voltar: na montagem (o painel acabou de entrar na página), no primeiro quadro dele, ou o 2º no instante em
      // que o 1º chega (o histórico de volta à entrada de baixo do painel)
      await page.evaluate((when) => {
        const w = window as unknown as { __opened?: number }
        const observer = new MutationObserver(() => {
          if (!document.querySelector('[role="dialog"]')) return
          observer.disconnect()
          w.__opened = (history.state as { idx?: number } | null)?.idx
          if (when === 'montagem') {
            history.back()
            history.back()
          } else if (when === 'primeiro quadro') {
            requestAnimationFrame(() => {
              history.back()
              history.back()
            })
          } else {
            window.addEventListener('popstate', () => history.back(), { once: true })
            history.back()
          }
        })
        observer.observe(document.body, { childList: true, subtree: true })
      }, when)
      const cdp = await page.context().newCDPSession(page)
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 })
      await main(page).getByRole('link', { name: 'Cadastrar um desafio' }).click()
      const dialog = page.getByRole('dialog', { name: 'Cadastrar desafio' })
      await expect(dialog, 'o painel fechou').toHaveCount(0, { timeout: 10_000 })
      await expect(page, 'fecha o painel e dá um passo: a Habilidade').toHaveURL((url) => url.hash === '#/habilidade/fun.fracoes', { timeout: 10_000 })
      // assentado (mais de um segundo depois), a URL, a entrada e a tela continuam juntas, na Habilidade
      await page.waitForTimeout(1500)
      const settled = await page.evaluate(() => ({
        hash: location.hash,
        idx: (history.state as { idx?: number } | null)?.idx,
        opened: (window as unknown as { __opened?: number }).__opened,
      }))
      expect(settled.hash, 'a URL, assentada').toBe('#/habilidade/fun.fracoes')
      expect(settled.idx, 'duas entradas abaixo da do painel (a dele e a do Treinar), nunca três').toBe(settled.opened! - 2)
      await expect(title(page, 'Frações e operações'), 'a tela é a da URL').toBeVisible()
      await expect(page.getByRole('dialog')).toHaveCount(0)
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
      await page.reload()
      await expect(title(page, 'Frações e operações'), 'recarregar mostra a mesma tela').toBeVisible()
      await page.goBack()
      await expect(page, 'atrás, o Aprender em Habilidades').toHaveURL((url) => url.hash === '#/aprender?ver=habilidades')
      await page.goForward()
      await page.goForward()
      await expect(page, 'à frente, o Treinar, sem o painel').toHaveURL((url) => url.hash === '#/treinar')
      await expect(title(page, 'Banco olímpico')).toBeVisible()
      await expect(page.getByRole('dialog')).toHaveCount(0)
    })
  }

  test('13ª rodada, achado 1: aberto pelo botão do Treinar, dois Voltar na montagem com a CPU 6×: fecha o painel e volta ao Hoje, um passo', async ({ page }) => {
    await open(page, '/#/', empty)
    await page.getByRole('heading', { level: 1 }).first().waitFor()
    await tab(page, 'Treinar').click()
    await expect(title(page, 'Banco olímpico')).toBeVisible()
    await page.evaluate(() => {
      const observer = new MutationObserver(() => {
        if (!document.querySelector('[role="dialog"]')) return
        observer.disconnect()
        history.back()
        history.back()
      })
      observer.observe(document.body, { childList: true, subtree: true })
    })
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 })
    await page.getByRole('button', { name: 'Cadastrar desafio' }).first().click()
    await expect(page.getByRole('dialog'), 'o painel fechou').toHaveCount(0, { timeout: 10_000 })
    await expect(page, 'fecha o painel e dá um passo: o Hoje').toHaveURL((url) => url.hash === '#/', { timeout: 10_000 })
    await page.waitForTimeout(1500)
    expect(await page.evaluate(() => location.hash), 'assentado, no Hoje').toBe('#/')
    await expect(page.getByRole('navigation', { name: 'Principal' }).first()).toBeVisible()
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
    await page.goForward()
    await expect(page, 'à frente, o Treinar').toHaveURL((url) => url.hash === '#/treinar')
    await expect(title(page, 'Banco olímpico')).toBeVisible()
  })

  for (const how of ['Fechar', 'Escape', 'Fundo', 'Fechar duas vezes'] as const) {
    test(`13ª rodada, órfã: fechar o painel sem o Voltar (${how}) consome a entrada dele; o Voltar seguinte dá um passo só`, async ({ page }) => {
      await open(page, '/#/', empty)
      await page.getByRole('heading', { level: 1 }).first().waitFor()
      await tab(page, 'Treinar').click()
      await expect(title(page, 'Banco olímpico')).toBeVisible()
      const base = await page.evaluate(() => ({ idx: (history.state as { idx?: number }).idx!, length: history.length }))
      await page.getByRole('button', { name: 'Cadastrar desafio' }).first().click()
      const dialog = page.getByRole('dialog', { name: 'Cadastrar desafio' })
      await expect(dialog).toBeVisible()
      expect(await page.evaluate(() => (history.state as { idx?: number }).idx), 'abrir criou a entrada do painel').toBe(base.idx + 1)
      if (how === 'Fechar') await dialog.getByRole('button', { name: 'Fechar' }).click()
      else if (how === 'Escape') await page.keyboard.press('Escape')
      else if (how === 'Fundo') await page.evaluate(() => document.querySelector<HTMLElement>('[role="dialog"]')?.previousElementSibling?.dispatchEvent(new MouseEvent('click', { bubbles: true })))
      else
        await page.evaluate(() => {
          const close = document.querySelector<HTMLButtonElement>('[role="dialog"] button[aria-label="Fechar"]')!
          close.click()
          close.click()
        })
      await expect(dialog, 'o painel fechou').toHaveCount(0)
      await expect(page).toHaveURL((url) => url.hash === '#/treinar')
      await expect.poll(() => page.evaluate(() => (history.state as { idx?: number }).idx), { message: 'fechar consumiu a entrada do painel: de volta à do Treinar' }).toBe(base.idx)
      await page.waitForTimeout(300)
      expect(await page.evaluate(() => (history.state as { idx?: number }).idx), 'uma entrada só, também com dois pedidos de fechar').toBe(base.idx)
      await page.goBack()
      await expect(page, 'o Voltar seguinte: o Hoje, um passo (nem preso no Treinar, nem dois passos)').toHaveURL((url) => url.hash === '#/')
    })
  }

  test('13ª rodada, órfã: o cadastro aberto pela Habilidade e ENVIADO consome a entrada do painel; o Voltar seguinte volta à Habilidade', async ({ page }) => {
    await toNewProblemFromSkill(page)
    await main(page).getByRole('link', { name: 'Cadastrar um desafio' }).click()
    const dialog = page.getByRole('dialog', { name: 'Cadastrar desafio' })
    await expect(dialog).toBeVisible()
    const opened = await page.evaluate(() => (history.state as { idx?: number }).idx!)
    await dialog.getByRole('textbox', { name: 'Ano' }).fill('2019')
    await dialog.getByRole('textbox', { name: 'Questão' }).fill('4')
    await dialog.getByRole('textbox', { name: 'Link da prova (https)' }).fill('https://example.org/prova.pdf')
    await dialog.getByRole('button', { name: 'Cadastrar', exact: true }).click()
    await expect(page.getByText('Desafio cadastrado').first()).toBeVisible()
    await expect(dialog, 'o envio fechou o painel').toHaveCount(0)
    await expect(page).toHaveURL((url) => url.hash === '#/treinar')
    await expect.poll(() => page.evaluate(() => (history.state as { idx?: number }).idx), { message: 'o envio consumiu a entrada do painel' }).toBe(opened - 1)
    await page.goBack()
    await expect(page, 'o Voltar seguinte: a Habilidade, um passo').toHaveURL((url) => url.hash === '#/habilidade/fun.fracoes')
    await expect(title(page, 'Frações e operações')).toBeVisible()
  })

  test.describe('um gesto, uma abertura; o painel reaberto fecha de novo (14ª rodada)', () => {
    test.use({ hasTouch: true })
    const idx = (page: Page) => page.evaluate(() => (history.state as { idx?: number } | null)?.idx ?? -1)
    const length = (page: Page) => page.evaluate(() => history.length)
    /** Dois toques no mesmo ponto, como um dedo: o 2º cai no que estiver ali (o mesmo controle, ou o painel recém-aberto). */
    const doubleTap = async (page: Page, target: ReturnType<Page['locator']>) => {
      await target.scrollIntoViewIfNeeded()
      const box = (await target.boundingBox())!
      const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
      await page.touchscreen.tap(x, y)
      await page.touchscreen.tap(x, y)
    }

    for (const gesture of ['clique duplo', 'toque duplo'] as const) {
      test(`achado 1: ${gesture} no botão do Treinar, com a CPU 6×: uma entrada de painel só; o 1º Voltar fecha, o 2º volta ao Hoje`, async ({ page }) => {
        await open(page, '/#/', empty)
        await page.getByRole('heading', { level: 1 }).first().waitFor()
        await tab(page, 'Treinar').click()
        await expect(title(page, 'Banco olímpico')).toBeVisible()
        const base = { idx: await idx(page), length: await length(page) }
        const cdp = await page.context().newCDPSession(page)
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 })
        const button = page.getByRole('button', { name: 'Cadastrar desafio' }).first()
        if (gesture === 'clique duplo') await button.dblclick()
        else await doubleTap(page, button)
        const dialog = page.getByRole('dialog', { name: 'Cadastrar desafio' })
        await expect(dialog, 'o painel abriu').toBeVisible({ timeout: 10_000 })
        await page.waitForTimeout(1000)
        await expect(dialog, 'e continua aberto (o 2º toque é o mesmo gesto)').toBeVisible()
        expect(await idx(page), 'uma entrada de painel só').toBe(base.idx + 1)
        expect(await length(page), 'uma entrada a mais no histórico, não duas').toBe(base.length + 1)
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
        await page.goBack()
        await expect(dialog, 'o 1º Voltar fecha o painel').toHaveCount(0)
        await expect(page).toHaveURL((url) => url.hash === '#/treinar')
        await page.goBack()
        await expect(page, 'o 2º Voltar volta ao Hoje').toHaveURL((url) => url.hash === '#/')
      })

      test(`achado 1: ${gesture} no link da Habilidade, com a CPU 6×: o Treinar e o painel, uma entrada cada; o 1º Voltar fecha, o 2º volta à Habilidade`, async ({ page }) => {
        await toNewProblemFromSkill(page)
        const base = { idx: await idx(page), length: await length(page) }
        const cdp = await page.context().newCDPSession(page)
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 })
        const link = main(page).getByRole('link', { name: 'Cadastrar um desafio' })
        if (gesture === 'clique duplo') await link.dblclick()
        else await doubleTap(page, link)
        const dialog = page.getByRole('dialog', { name: 'Cadastrar desafio' })
        await expect(dialog, 'o painel abriu').toBeVisible({ timeout: 10_000 })
        await page.waitForTimeout(1000)
        expect(await idx(page), 'o Treinar e o painel: duas entradas acima da Habilidade, não quatro').toBe(base.idx + 2)
        expect(await length(page)).toBe(base.length + 2)
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
        await page.goBack()
        await expect(dialog, 'o 1º Voltar fecha o painel').toHaveCount(0)
        await expect(page).toHaveURL((url) => url.hash === '#/treinar')
        await page.goBack()
        await expect(page, 'o 2º Voltar volta à Habilidade').toHaveURL((url) => url.hash === '#/habilidade/fun.fracoes')
        await expect(title(page, 'Frações e operações')).toBeVisible()
      })
    }

    for (const origin of ['botão', 'link'] as const) {
      for (const how of ['Fechar', 'Escape'] as const) {
        test(`achado 2: pelo ${origin}, ${how} → Avançar (reabre) → ${how}: o painel reaberto fecha de novo e consome a entrada dele`, async ({ page }) => {
          if (origin === 'botão') {
            await open(page, '/#/', empty)
            await page.getByRole('heading', { level: 1 }).first().waitFor()
            await tab(page, 'Treinar').click()
            await expect(title(page, 'Banco olímpico')).toBeVisible()
            await page.getByRole('button', { name: 'Cadastrar desafio' }).first().click()
          } else {
            await toNewProblemFromSkill(page)
            await main(page).getByRole('link', { name: 'Cadastrar um desafio' }).click()
          }
          const dialog = page.getByRole('dialog', { name: 'Cadastrar desafio' })
          await expect(dialog).toBeVisible()
          const panel = await idx(page)
          const close = async () => {
            if (how === 'Fechar') await dialog.getByRole('button', { name: 'Fechar' }).click()
            else await page.keyboard.press('Escape')
          }
          await close()
          await expect(dialog, `${how}: fechou`).toHaveCount(0)
          await expect.poll(() => idx(page)).toBe(panel - 1)
          await page.goForward()
          await expect(dialog, 'o Avançar reabriu o painel (a entrada dele)').toBeVisible()
          expect(await idx(page)).toBe(panel)
          await close()
          await expect(dialog, `${how} de novo: o painel reaberto fecha`).toHaveCount(0)
          await expect.poll(() => idx(page), { message: 'e consome a entrada dele de novo' }).toBe(panel - 1)
          await page.goBack()
          await expect(page, 'o Voltar seguinte: um passo').toHaveURL((url) => url.hash === (origin === 'botão' ? '#/' : '#/habilidade/fun.fracoes'))
        })
      }
    }

    test('achado 2: pelo link, Fechar → Avançar (reabre) → ENVIO: grava uma vez, fecha o painel e consome a entrada; o Voltar volta à Habilidade', async ({ page }) => {
      await toNewProblemFromSkill(page)
      await main(page).getByRole('link', { name: 'Cadastrar um desafio' }).click()
      const dialog = page.getByRole('dialog', { name: 'Cadastrar desafio' })
      await expect(dialog).toBeVisible()
      const panel = await idx(page)
      await dialog.getByRole('button', { name: 'Fechar' }).click()
      await expect(dialog).toHaveCount(0)
      await page.goForward()
      await expect(dialog, 'o Avançar reabriu o painel').toBeVisible()
      await dialog.getByRole('textbox', { name: 'Ano' }).fill('2019')
      await dialog.getByRole('textbox', { name: 'Questão' }).fill('4')
      await dialog.getByRole('textbox', { name: 'Link da prova (https)' }).fill('https://example.org/prova.pdf')
      await dialog.getByRole('button', { name: 'Cadastrar', exact: true }).click()
      await expect(page.getByText('Desafio cadastrado').first()).toBeVisible()
      await expect(dialog, 'o envio fechou o painel reaberto').toHaveCount(0)
      await expect.poll(() => idx(page), { message: 'e consumiu a entrada dele' }).toBe(panel - 1)
      const saved = JSON.parse((await page.evaluate(() => localStorage.getItem('atlas.state.v1'))) ?? '{}')
      expect(saved.olympic.problems.length, 'gravado uma vez').toBe(1)
      await page.goBack()
      await expect(page, 'o Voltar seguinte: a Habilidade').toHaveURL((url) => url.hash === '#/habilidade/fun.fracoes')
    })

    for (const gesture of ['toque', 'clique'] as const) {
      test(`15ª rodada, achado 1: com a tela do Treinar ainda carregando, um 2º ${gesture} no link 750 ms depois não cria outras entradas`, async ({ page }) => {
        await toNewProblemFromSkill(page)
        // só a tela do Treinar chega devagar: o link continua na tela até ela montar
        let release!: () => void
        const held = new Promise<void>((resolve) => (release = resolve))
        await page.route(/\/assets\/BankPage-[\w-]+\.js$/, async (route) => {
          await held
          await route.continue()
        })
        const base = { idx: await idx(page), length: await length(page) }
        const link = main(page).getByRole('link', { name: 'Cadastrar um desafio' })
        const hit = () => (gesture === 'toque' ? link.tap() : link.click())
        await hit()
        await page.waitForTimeout(750)
        await expect(link, 'o link ainda na tela (o Treinar carregando)').toBeVisible()
        await hit()
        release()
        const dialog = page.getByRole('dialog', { name: 'Cadastrar desafio' })
        await expect(dialog, 'o painel abriu').toBeVisible({ timeout: 10_000 })
        await page.waitForTimeout(800)
        expect(await idx(page), 'o Treinar e o painel: duas entradas acima da Habilidade, não quatro').toBe(base.idx + 2)
        expect(await length(page)).toBe(base.length + 2)
        await page.goBack()
        await expect(dialog, 'o 1º Voltar fecha o painel').toHaveCount(0)
        await expect(page).toHaveURL((url) => url.hash === '#/treinar')
        await page.goBack()
        await expect(page, 'o 2º Voltar volta à Habilidade').toHaveURL((url) => url.hash === '#/habilidade/fun.fracoes')
        await expect(title(page, 'Frações e operações')).toBeVisible()
      })
    }

    for (const [gesture, back] of [['toque', 'dois Voltar'], ['clique', 'dois Voltar'], ['toque', 'history.go(-2)'], ['clique', 'history.go(-2)']] as const) {
      test(`16ª rodada: ${gesture} no link, ${back} com o Treinar ainda carregando, a tela liberada e um novo ${gesture}: o painel abre`, async ({ page }) => {
        await toNewProblemFromSkill(page)
        let release!: () => void
        const held = new Promise<void>((resolve) => (release = resolve))
        await page.route(/\/assets\/BankPage-[\w-]+\.js$/, async (route) => {
          await held
          await route.continue()
        })
        const base = { idx: await idx(page), length: await length(page) }
        const link = main(page).getByRole('link', { name: 'Cadastrar um desafio' })
        const hit = () => (gesture === 'toque' ? link.tap() : link.click())
        await hit()
        // as duas entradas (o Treinar e o painel) já no histórico, a tela do Treinar ainda pendente
        await expect.poll(() => idx(page)).toBe(base.idx + 2)
        // de volta à Habilidade antes de o Treinar chegar
        const popped = () => page.evaluate(() => new Promise<void>((resolve) => window.addEventListener('popstate', () => resolve(), { once: true })))
        if (back === 'dois Voltar') {
          for (let i = 0; i < 2; i++) {
            const done = popped()
            await page.evaluate(() => history.back())
            await done
          }
        } else {
          const done = popped()
          await page.evaluate(() => history.go(-2))
          await done
        }
        await expect.poll(() => idx(page), { message: 'de volta à entrada da Habilidade' }).toBe(base.idx)
        await expect(page).toHaveURL((url) => url.hash === '#/habilidade/fun.fracoes')
        release()
        await page.waitForTimeout(500)
        await expect(title(page, 'Frações e operações'), 'a Habilidade na tela').toBeVisible()
        // o link responde de novo: o painel abre, com uma entrada para o Treinar e uma para o painel
        await hit()
        const dialog = page.getByRole('dialog', { name: 'Cadastrar desafio' })
        await expect(dialog, 'o painel abre').toBeVisible({ timeout: 10_000 })
        await page.waitForTimeout(500)
        expect(await idx(page), 'o Treinar e o painel, duas entradas acima da Habilidade').toBe(base.idx + 2)
        expect(await length(page), 'as entradas canceladas foram substituídas, não somadas').toBe(base.length + 2)
        await page.goBack()
        await expect(dialog, 'o 1º Voltar fecha o painel').toHaveCount(0)
        await expect(page).toHaveURL((url) => url.hash === '#/treinar')
        await page.goBack()
        await expect(page, 'o 2º Voltar volta à Habilidade').toHaveURL((url) => url.hash === '#/habilidade/fun.fracoes')
      })
    }

    test('15ª rodada, achado 2: um grupo aberto no Treinar, o painel aberto, RECARREGAR e Voltar uma vez: o grupo continua aberto', async ({ page }) => {
      await open(page, '/#/', empty)
      await page.getByRole('heading', { level: 1 }).first().waitFor()
      await tab(page, 'Treinar').click()
      await expect(title(page, 'Banco olímpico')).toBeVisible()
      const group = page.locator('section[aria-labelledby="atlas-heading"] > ul > li > details').filter({ has: page.locator(':scope > summary', { hasText: 'Princípio fundamental da contagem' }) }).first()
      if (!(await group.evaluate((d) => (d as HTMLDetailsElement).open))) await group.locator(':scope > summary').click()
      await expect.poll(() => group.evaluate((d) => (d as HTMLDetailsElement).open), { message: 'o grupo aberto' }).toBe(true)
      await page.getByRole('button', { name: 'Cadastrar desafio' }).first().click()
      const dialog = page.getByRole('dialog', { name: 'Cadastrar desafio' })
      await expect(dialog).toBeVisible()
      await page.reload()
      await expect(dialog, 'recarregado na entrada do painel: o painel aberto').toBeVisible()
      await page.goBack()
      await expect(dialog, 'o Voltar fecha o painel').toHaveCount(0)
      await expect(page).toHaveURL((url) => url.hash === '#/treinar')
      await expect(title(page, 'Banco olímpico')).toBeVisible()
      await expect.poll(() => group.evaluate((d) => (d as HTMLDetailsElement).open), { message: 'o grupo continua aberto' }).toBe(true)
      // e o salto da 14ª rodada continua valendo depois disso: painel aberto, duas entradas de uma vez, Avançar
      await page.getByRole('button', { name: 'Cadastrar desafio' }).first().click()
      await expect(dialog).toBeVisible()
      await page.evaluate(() => history.go(-2))
      await expect(page).toHaveURL((url) => url.hash === '#/')
      await page.goForward()
      await expect(title(page, 'Banco olímpico')).toBeVisible()
      await expect.poll(() => group.evaluate((d) => (d as HTMLDetailsElement).open), { message: 'depois do salto, o grupo continua aberto' }).toBe(true)
    })

    test('achado 4: um grupo aberto no Treinar, o painel aberto e um salto de duas entradas (history.go(-2)): na volta ao Treinar, o grupo continua aberto', async ({ page }) => {
      await open(page, '/#/', empty)
      await page.getByRole('heading', { level: 1 }).first().waitFor()
      await tab(page, 'Treinar').click()
      await expect(title(page, 'Banco olímpico')).toBeVisible()
      const group = page.locator('section[aria-labelledby="atlas-heading"] > ul > li > details').filter({ has: page.locator(':scope > summary', { hasText: 'Princípio fundamental da contagem' }) }).first()
      if (!(await group.evaluate((d) => (d as HTMLDetailsElement).open))) await group.locator(':scope > summary').click()
      await expect.poll(() => group.evaluate((d) => (d as HTMLDetailsElement).open), { message: 'o grupo aberto' }).toBe(true)
      await page.getByRole('button', { name: 'Cadastrar desafio' }).first().click()
      await expect(page.getByRole('dialog', { name: 'Cadastrar desafio' })).toBeVisible()
      await page.evaluate(() => history.go(-2))
      await expect(page, 'o salto: o Hoje').toHaveURL((url) => url.hash === '#/')
      await page.goForward()
      await expect(page).toHaveURL((url) => url.hash === '#/treinar')
      await expect(title(page, 'Banco olímpico')).toBeVisible()
      await expect.poll(() => group.evaluate((d) => (d as HTMLDetailsElement).open), { message: 'na volta, o grupo continua aberto' }).toBe(true)
    })
  })

  for (const delay of [0, 18, 36, 60]) {
    test(`4ª rodada, ponto 1: sessão iniciada direto no Aprender, dois Voltar e o ENVIO do cadastro ${delay} ms depois do 2º retorno — fecha o painel, um passo, nada salvo, nada sobrescrito`, async ({ page }) => {
      // a primeira entrada da sessão é o Aprender em Habilidades (só índice 0, sem chave do roteador)
      const errors = await open(page, '/#/aprender?ver=habilidades', { ...empty, knowledge: { ...knowledge, declared: { ...knowledge.declared, 'fun.fracoes': { level: 'domino', at: BEFORE } } } })
      await expect(title(page, 'Aprender')).toBeVisible()
      expect(await page.evaluate(() => history.state as unknown)).toEqual({ idx: 0 })
      await main(page).getByRole('link', { name: /^Frações e operações/ }).click()
      await expect(title(page, 'Frações e operações')).toBeVisible()
      await main(page).getByRole('link', { name: 'Cadastrar um desafio' }).click()
      const dialog = page.getByRole('dialog', { name: 'Cadastrar desafio' })
      await expect(dialog).toBeVisible()
      await dialog.getByRole('textbox', { name: 'Ano' }).fill('2019')
      await dialog.getByRole('textbox', { name: 'Questão' }).fill('4')
      await dialog.getByRole('textbox', { name: 'Link da prova (https)' }).fill('https://example.org/prova.pdf')

      // dois Voltar de uma vez e, no meio da recomposição (contado do 2º popstate), o envio do formulário válido
      await page.evaluate((delay) => {
        let pops = 0
        const onPop = () => {
          if (++pops !== 2) return
          window.removeEventListener('popstate', onPop)
          window.setTimeout(() => document.querySelector<HTMLFormElement>('[role="dialog"] form')?.requestSubmit(), delay)
        }
        window.addEventListener('popstate', onPop)
        history.back()
        history.back()
      }, delay)

      // 13ª rodada (substituição declarada): o 1º Voltar fechou o painel e o 2º deu um passo; o envio pedido depois não tem
      // mais formulário: nada salvo, nada gravado no histórico. Antes, o envio no meio da recomposição salvava uma vez
      await expect(dialog).toHaveCount(0)
      await expect(page, 'fecha o painel e dá um passo: a Habilidade').toHaveURL((url) => url.hash === '#/habilidade/fun.fracoes')
      await page.waitForTimeout(600)
      await expect(page).toHaveURL((url) => url.hash === '#/habilidade/fun.fracoes')
      const saved = JSON.parse((await page.evaluate(() => localStorage.getItem('atlas.state.v1'))) ?? '{}')
      expect(saved.olympic?.problems?.length ?? 0, 'nada foi salvo (o formulário já tinha fechado), e nunca duas vezes').toBe(0)
      await page.reload()
      await expect(title(page, 'Frações e operações')).toBeVisible()
      await page.goBack()
      await expect(page, 'Voltar: a entrada inicial, o Aprender em Habilidades, intacta').toHaveURL((url) => url.hash === '#/aprender?ver=habilidades')
      await expect(title(page, 'Aprender')).toBeVisible()
      await page.goForward()
      await page.goForward()
      await expect(page, 'à frente, o Treinar, intacto e sem o painel').toHaveURL((url) => url.hash === '#/treinar')
      await expect(page.getByRole('dialog')).toHaveCount(0)
      expect(errors).toEqual([])
    })
  }

  test('achado 2: logo depois de um Voltar do app, o Voltar do sistema com o painel aberto ainda só fecha o painel', async ({ page }) => {
    await open(page, '/#/', empty)
    await page.getByRole('heading', { level: 1 }).first().waitFor()
    await tab(page, 'Treinar').click()
    await page.getByRole('searchbox', { name: 'Buscar problema' }).fill('vestibular')
    await page.locator('section[aria-labelledby="atlas-heading"]').getByRole('link', { name: /^Resolver: / }).first().click()
    // o Voltar do app (botão da questão) e, em menos de um segundo, o painel e o Voltar do sistema
    await page.getByRole('button', { name: 'Voltar a Treinar' }).click()
    await expect(title(page, 'Banco olímpico')).toBeVisible()
    await page.getByRole('button', { name: 'Cadastrar desafio' }).first().click()
    const dialog = page.getByRole('dialog', { name: 'Cadastrar desafio' })
    await expect(dialog).toBeVisible()
    await page.goBack()
    await expect(dialog, 'o painel fechou').toHaveCount(0)
    await expect(page, 'e a tela ficou').toHaveURL(/#\/treinar\?busca=vestibular$/)
    await expect(title(page, 'Banco olímpico')).toBeVisible()
  })

  test('achado 2: o Avançar do navegador não é interceptado: depois de o Voltar fechar o painel, o Avançar segue o histórico e o reabre', async ({ page }) => {
    await open(page, '/#/', empty)
    await page.getByRole('heading', { level: 1 }).first().waitFor()
    await tab(page, 'Treinar').click()
    await expect(title(page, 'Banco olímpico')).toBeVisible()
    // 13ª rodada (substituição declarada): abrir o painel é uma navegação (a entrada própria dele), que descarta as
    // entradas à frente, como qualquer outra; antes, com o painel sem entrada, o Avançar ia à Evolução. O que o teste
    // garante continua: o Avançar não é interceptado
    await page.getByRole('button', { name: 'Cadastrar desafio' }).first().click()
    const dialog = page.getByRole('dialog', { name: 'Cadastrar desafio' })
    await expect(dialog).toBeVisible()
    await page.goBack()
    await expect(dialog, 'o Voltar fechou o painel').toHaveCount(0)
    await page.goForward()
    await expect(dialog, 'o Avançar seguiu o histórico: a entrada do painel, aberto').toBeVisible()
    await expect(page).toHaveURL((url) => url.hash === '#/treinar')
    await page.goBack()
    await expect(dialog).toHaveCount(0)
    await expect(title(page, 'Banco olímpico')).toBeVisible()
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

  test('achado 5: abrir uma prévia do Treinar não esmaece (o conteúdo do <details> também obedece)', async ({ page }) => {
    await open(page, '/#/treinar?busca=vestibular', empty)
    const preview = page.locator('section[aria-labelledby="atlas-heading"] details').first()
    await expect(preview).toBeVisible()
    const { samples, durations } = await preview.evaluate(async (details) => {
      const style = () => getComputedStyle(details, '::details-content')
      ;(details as HTMLDetailsElement).open = true
      // a 1ª amostra no mesmo instante da abertura (o pior caso: o recálculo de estilo que começaria uma transição) e
      // depois a cada quadro
      const samples = [Number(style().opacity)]
      const durations = [style().transitionDuration]
      for (let i = 0; i < 6; i++) {
        await new Promise((resolve) => requestAnimationFrame(resolve))
        samples.push(Number(style().opacity))
        durations.push(style().transitionDuration)
      }
      return { samples, durations }
    })
    // sem transição nenhuma: duração zero e opacidade 1 desde o instante da abertura (nem o 0 de uma transição curta)
    expect(durations.every((d) => d.split(',').every((part) => parseFloat(part) === 0)), `sem transição: ${durations.join(' ')}`).toBe(true)
    expect(samples.every((opacity) => opacity === 1), `sem opacidades intermediárias: ${samples.join(' ')}`).toBe(true)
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

  for (const inset of [0, 48]) {
    test(`achado 4: a aula curta cabe na tela, sem rolagem sobrando (inset ${inset}px), com o rodapé encostado no fim`, async ({ page }) => {
      await withInset(page, inset)
      await open(page, '/#/estudar/mod-2.exemplo-01', empty)
      await expect(page.getByRole('button', { name: 'Concluí' })).toBeVisible()
      await page.waitForTimeout(300)
      const m = await page.evaluate(() => {
        const button = [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Concluí')!
        const footer = button.closest('div.sticky')!
        return {
          extra: document.documentElement.scrollHeight - window.innerHeight,
          footerBottom: footer.getBoundingClientRect().bottom,
          lastBottom: [...footer.querySelectorAll('button')].reduce((max, b) => Math.max(max, b.getBoundingClientRect().bottom), 0),
          viewport: window.innerHeight,
        }
      })
      expect(m.extra, 'sem rolagem sobrando').toBeLessThanOrEqual(1)
      expect(Math.abs(m.footerBottom - m.viewport), 'o rodapé encosta no fim da tela').toBeLessThanOrEqual(1)
      expect(m.viewport - m.lastBottom, 'os botões acima do inset').toBeGreaterThanOrEqual(inset)
    })
  }

  test('achado 7: a escala de toque e o deslocamento da barra animam (scale/translate na transição), na faixa 0,97–0,98', async ({ page }) => {
    await open(page, '/#/semana')
    await expect(title(page, 'Semana')).toBeVisible()
    // os elementos medidos já na tela (o segmento só aparece com o banco carregado)
    await expect(main(page).getByRole('button', { name: 'Próxima', exact: true })).toBeVisible()
    await expect(page.locator('nav.fixed[aria-label="Principal"] a span').first()).toBeAttached()
    const checks = await page.evaluate(() => {
      const props = (el: Element) => getComputedStyle(el).transitionProperty.split(',').map((p) => p.trim())
      const segment = [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Próxima')!
      const navPill = document.querySelector('nav.fixed[aria-label="Principal"] a span')!
      const nav = document.querySelector('nav.fixed[aria-label="Principal"]')!
      const icon = document.querySelector('button[aria-label][title]')!
      return { segment: props(segment), navPill: props(navPill), nav: props(nav), icon: props(icon) }
    })
    for (const [name, list] of Object.entries(checks)) {
      expect(list, `${name}: anima a escala`).toContain('scale')
      expect(list, `${name}: anima o deslocamento`).toContain('translate')
    }
    // as escalas de pressão nas regras de CSS do app (também dentro das camadas do Tailwind): 0,97 e 0,98 nos controles;
    // 0,90 só nos botões redondos de marcar como concluída (Hoje, Agenda, módulo), um toque à parte que já existia
    const scales = await page.evaluate(() => {
      const found = new Set<string>()
      const walk = (rules: CSSRuleList) => {
        for (const rule of rules) {
          if ('cssRules' in rule && (rule as CSSGroupingRule).cssRules) walk((rule as CSSGroupingRule).cssRules)
          const style = rule as CSSStyleRule
          // a exceção conhecida (scale-90, os botões de concluir) sai pelo seletor; qualquer outra entra com o valor
          if (style.selectorText?.includes(':active') && style.style?.scale && !style.selectorText.includes('scale-90')) found.add(style.style.scale)
        }
      }
      for (const sheet of document.styleSheets) walk(sheet.cssRules)
      return [...found].sort()
    })
    expect(scales, 'nenhuma outra intensidade (como a antiga 0,95)').toEqual(['0.97', '0.98'])
  })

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
