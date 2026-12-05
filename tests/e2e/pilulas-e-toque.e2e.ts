import { expect, test, type CDPSession, type Locator, type Page } from '@playwright/test'
import { expectIndicatorOver } from './helpers/indicator'

// PR3 do APK, rodada 2 (feedback de uso + revisão do Codex):
// - o indicador laranja deslizante, um componente só, em toda pílula: a barra de abas (toque e arraste), Hoje/Semana,
//   Esta/Próxima, Caminho/Habilidades;
// - o toque responde já: a tela atual começa a sair no instante da navegação (o caminho do "Começar"), sem esperar a
//   nova renderizar;
// - a direção de um POP pela posição real no histórico (achado A); a trava de toque com prazo (achado B);
// - o roteiro de Hoje: respiro embaixo do botão e abertura em accordion.
const NOW = new Date('2026-10-21T10:00:00')
const BEFORE = '2026-10-19T12:00:00.000Z'
const empty = { version: 1, records: {}, reviews: [], moduleOrigins: {}, customModules: [], customItems: [], settings: {} }
const knowledge = { declared: { 'cnt.pfc': { level: 'uso', at: BEFORE } }, flags: {}, watchedModules: {}, keepUnPractice: true }

/** a barra de abas de baixo (a lateral do computador também se chama "Principal") */
const TAB_BAR = 'nav.fixed[aria-label="Principal"]'
const main = (page: Page) => page.getByRole('main')
const bar = (page: Page) => page.getByRole('navigation', { name: 'Principal' }).last()
const tab = (page: Page, name: string) => bar(page).getByRole('link', { name, exact: true })
const title = (page: Page, name: string | RegExp) => main(page).getByRole('heading', { level: 1, name })

async function open(page: Page, url = '/#/', state: object = { ...empty, knowledge }) {
  await page.clock.setFixedTime(NOW)
  await page.addInitScript((state) => {
    if (localStorage.getItem('pr3-r2-seeded')) return
    localStorage.setItem('pr3-r2-seeded', '1')
    localStorage.setItem('atlas.state.v1', JSON.stringify(state))
  }, state)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(url)
  return errors
}

/** Espera tudo o que é finito terminar (entradas, indicador, saídas). */
const settle = (page: Page) =>
  page.evaluate(() => Promise.all(document.getAnimations().filter((a) => Number.isFinite(Number(a.effect?.getComputedTiming().endTime))).map((a) => a.finished.catch(() => undefined))))

/** A caixa do indicador de um recipiente (na tela). */
const indicatorBox = (container: Locator) =>
  container.evaluate((el) => {
    const r = el.querySelector('[data-sliding-indicator]')!.getBoundingClientRect()
    return { x: r.left, y: r.top, width: r.width, height: r.height }
  })
/** A caixa da forma acesa de um segmento: o `[data-pill]` dentro dele (o ícone da aba) ou o próprio segmento. */
const pillBox = (segment: Locator) =>
  segment.evaluate((el) => {
    const r = (el.querySelector('[data-pill]') ?? el).getBoundingClientRect()
    return { x: r.left, y: r.top, width: r.width, height: r.height }
  })
const box = async (locator: Locator) => (await locator.boundingBox())!
const centerX = (b: { x: number; width: number }) => b.x + b.width / 2

/** O indicador está sobre a forma acesa do segmento: a checagem comum (helpers/indicator), a mesma do identidade.e2e. */
const expectOver = (_container: Locator, segment: Locator) => expectIndicatorOver(segment)

/**
 * Registra, a cada quadro, a posição horizontal do indicador do recipiente e o instante (desde o toque) em que outras
 * coisas acontecem: a primeira animação do indicador, a saída da tela, a troca da aba acesa, a entrada da tela nova.
 */
const watch = (page: Page, container: string) =>
  page.evaluate((selector) => {
    const w = window as unknown as { __w: { xs: number[]; indicatorAt?: number; exitAt?: number; exit?: { from: string; to: string }; litAt?: number; enterAt?: number; down?: number; indicatorProps: string[]; created: Record<string, number>; slide?: { frames: string[]; duration: number } } }
    w.__w = { xs: [], indicatorProps: [], created: {} }
    // quando cada animação é criada (o código do app chama element.animate), independente de quando o próximo quadro sai
    const animate = Element.prototype.animate
    Element.prototype.animate = function (this: Element, keyframes, options) {
      const animation = animate.call(this, keyframes, options)
      const id = typeof options === 'object' ? options.id : undefined
      if (id && w.__w.down !== undefined && w.__w.created[id] === undefined) {
        w.__w.created[id] = performance.now() - w.__w.down
        if (id === 'page-exit') {
          const frames = (animation.effect as KeyframeEffect).getKeyframes()
          w.__w.exit = { from: String(frames[0].transform ?? 'none'), to: String(frames.at(-1)!.transform ?? 'none') }
        }
        if (id === 'indicator') w.__w.slide = { frames: (animation.effect as KeyframeEffect).getKeyframes().map((f) => String(f.transform)), duration: Number(animation.effect!.getTiming().duration) }
      }
      return animation
    }
    const lit = () => document.querySelector(`${selector} [aria-current="page"]`)?.textContent
    const firstLit = lit()
    document.addEventListener('pointerdown', () => (w.__w.down ??= performance.now()), true)
    const tick = (now: number) => {
      const el = document.querySelector<HTMLElement>(`${selector} [data-sliding-indicator]`)
      const at = w.__w.down
      if (el && at !== undefined) {
        w.__w.xs.push(el.getBoundingClientRect().left)
        const moving = el.getAnimations()
        if (moving.length && w.__w.indicatorAt === undefined) {
          w.__w.indicatorAt = now - at
          w.__w.indicatorProps = [...new Set(moving.flatMap((a) => (a.effect as KeyframeEffect).getKeyframes().flatMap((f) => Object.keys(f).filter((k) => !['offset', 'computedOffset', 'easing', 'composite'].includes(k)))))]
        }
        const leave = document.querySelector('[data-page-leave]')!.getAnimations()[0]
        if (leave && w.__w.exitAt === undefined) {
          w.__w.exitAt = now - at
          const frames = (leave.effect as KeyframeEffect).getKeyframes()
          w.__w.exit = { from: String(frames[0].transform ?? 'none'), to: String(frames.at(-1)!.transform ?? 'none') }
        }
        if (w.__w.litAt === undefined && lit() !== firstLit) w.__w.litAt = now - at
        if (w.__w.enterAt === undefined && document.querySelector('[data-page-stage]')!.getAnimations().some((a) => a.id === 'page-enter')) w.__w.enterAt = now - at
      }
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  }, container)
const watched = (page: Page) =>
  page.evaluate(() => (window as unknown as { __w: { xs: number[]; indicatorAt?: number; exitAt?: number; exit?: { from: string; to: string }; litAt?: number; enterAt?: number; down?: number; indicatorProps: string[]; created: Record<string, number>; slide?: { frames: string[]; duration: number } } }).__w)

/** A CPU de um celular modesto (4× mais lenta): a tela nova demora a renderizar, como no aparelho. */
async function slowCpu(page: Page) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
  return cdp
}

async function warmTabs(page: Page) {
  for (const [name, heading] of [['Treinar', 'Banco olímpico'], ['Aprender', 'Aprender'], ['Evolução', 'Progresso'], ['Hoje', /./]] as const) {
    await tab(page, name).click()
    await expect(title(page, heading).first()).toBeVisible()
  }
  await settle(page)
}

test.describe('barra de abas: o indicador desliza no toque, e a tela começa a sair já', () => {
  test('tocar numa aba: a pílula desliza (só transform) antes de a tela nova chegar, e a tela atual sai no mesmo instante', async ({ page }) => {
    const errors = await open(page)
    await warmTabs(page)
    const nav = bar(page)
    const hoje = await pillBox((tab(page, 'Hoje')))
    const treinar = await pillBox((tab(page, 'Treinar')))
    await expectOver(nav, tab(page, 'Hoje'))
    await slowCpu(page)
    await watch(page, TAB_BAR)
    await tab(page, 'Treinar').click()
    await expect(title(page, 'Banco olímpico')).toBeVisible()
    await settle(page)
    const w = await watched(page)
    // a resposta ao toque: o indicador e a saída da tela começam em poucos quadros, sem esperar a tela nova
    expect(w.indicatorAt, 'o indicador começou a deslizar').toBeDefined()
    expect(w.exitAt, 'a tela atual começou a sair').toBeDefined()
    expect(w.indicatorAt!, 'o indicador sai no toque (antes de a aba acender pelo roteador)').toBeLessThan(w.litAt!)
    expect(w.exitAt!, 'a saída começa antes de a tela nova entrar').toBeLessThan(w.enterAt!)
    // o app reage no próprio toque: a pílula e a saída são criadas em poucos ms (a tela nova só chega bem depois)
    expect(w.created.indicator, 'o deslize da pílula começa no toque').toBeLessThanOrEqual(50)
    expect(w.created['page-exit'], 'a saída da tela começa no toque').toBeLessThanOrEqual(50)
    // e aparecem no primeiro quadro que o navegador pinta depois dele; com a CPU 4× mais lenta, esse quadro pode atrasar
    // pela renderização da tela nova (uma tarefa longa), mas vem muito antes da tela nova
    expect(w.exitAt!, 'a saída aparece bem antes da tela nova').toBeLessThan(w.enterAt! / 2)
    expect(w.indicatorProps, 'só transform').toEqual(['transform'])
    // ir para a aba à direita: a tela atual sai pela esquerda
    expect(w.exit!.to).toMatch(/^translateX\(-\d+px\)$/)
    // deslizou mesmo, de uma aba à outra (no compositor: com a CPU lenta, o rAF pode não ver os quadros do meio)
    const offset = await nav.evaluate((el) => el.querySelector('[data-sliding-indicator]')!.parentElement!.getBoundingClientRect().left)
    const xOf = (t: string) => Number(/translate\(([-\d.]+)px/.exec(t)?.[1])
    expect(w.slide!.duration, 'deslize de verdade (não um salto)').toBeGreaterThanOrEqual(150)
    expect(Math.abs(xOf(w.slide!.frames[0]) - (hoje.x - offset)), 'parte de Hoje').toBeLessThanOrEqual(1)
    expect(Math.abs(xOf(w.slide!.frames.at(-1)!) - (treinar.x - offset)), 'chega em Treinar').toBeLessThanOrEqual(1)
    await expectOver(nav, tab(page, 'Treinar'))
    // a saída terminou junto com a entrada: nada aplicado na tela
    expect(await page.locator('[data-page-leave]').evaluate((el) => [el.getAnimations().length, getComputedStyle(el).opacity, getComputedStyle(el).transform])).toEqual([0, '1', 'none'])
    expect(await page.locator('[data-page-stage]').getAttribute('data-page-moving')).toBeNull()
    expect(errors).toEqual([])
  })

  test('voltar: a tela atual sai pela direita no instante do Voltar, e a anterior entra pela esquerda', async ({ page }) => {
    await open(page, '/#/aprender')
    await expect(title(page, 'Aprender')).toBeVisible()
    await main(page).getByRole('link', { name: 'Biblioteca' }).click()
    await expect(main(page).getByRole('button', { name: 'Voltar', exact: true })).toBeVisible()
    await settle(page)
    // num celular modesto, a tela anterior demora a montar: a saída aparece nesse meio-tempo
    await slowCpu(page)
    await watch(page, TAB_BAR)
    await main(page).getByRole('button', { name: 'Voltar', exact: true }).click()
    await expect(title(page, 'Aprender')).toBeVisible()
    await settle(page)
    const w = await watched(page)
    expect(w.created['page-exit'], 'a saída começa no Voltar').toBeLessThanOrEqual(50)
    expect(w.exit!.to, 'sai pela direita').toMatch(/^translateX\(\d+px\)$/)
    expect(w.created['page-exit']!, 'antes de a anterior entrar').toBeLessThan(w.created['page-enter']!)
  })
})

test.describe('barra de abas: arrastar o dedo leva a bolha junto', () => {
  test('arrastando com o ponteiro: a bolha segue o dedo e estica, a tela não troca; ao soltar, encaixa na aba mais perto e só então troca', async ({ page }) => {
    const errors = await open(page)
    await warmTabs(page)
    const nav = bar(page)
        const start = await pillBox((tab(page, 'Hoje')))
    const base = await indicatorBox(nav)
    const aprender = await pillBox((tab(page, 'Aprender')))
    const y = start.y + start.height / 2
    await page.mouse.move(centerX(start), y)
    await page.mouse.down()
    const widths: number[] = []
    // o dedo anda até um pouco além do centro de Aprender, em passos; a bolha acompanha a cada passo
    const target = centerX(aprender) + 6
    for (let i = 1; i <= 12; i++) {
      const x = centerX(start) + ((target - centerX(start)) * i) / 12
      await page.mouse.move(x, y)
      if (i < 2) continue // os primeiros px ainda são um toque (o arraste começa depois de 10 px)
      // o movimento do ponteiro chega alinhado aos quadros: espera o quadro dele
      await expect.poll(async () => Math.abs(centerX(await indicatorBox(nav)) - x), { message: `passo ${i}: o centro da bolha no dedo` }).toBeLessThanOrEqual(1.5)
      widths.push((await indicatorBox(nav)).width)
      expect(page.url(), 'a tela não troca durante o arraste').toMatch(/#\/$/)
    }
    expect(Math.max(...widths), 'a bolha estica/cresce no arraste').toBeGreaterThan(base.width * 1.05)
    await page.mouse.up()
    // ao soltar: encaixa em Aprender e a tela troca para lá (uma vez, com a transição)
    await expect(page).toHaveURL(/#\/aprender$/)
    await expect(title(page, 'Aprender')).toBeVisible()
    await settle(page)
    await expectOver(nav, tab(page, 'Aprender'))
    // o toque inicial (em Hoje) não virou um clique em nenhuma aba: uma entrada nova só no histórico
    expect(await page.evaluate(() => history.state?.idx)).toBe(5)
    expect(errors).toEqual([])
  })

  test('soltar perto da aba em que começou: encaixa de volta, sem trocar de tela', async ({ page }) => {
    await open(page)
    await warmTabs(page)
    const nav = bar(page)
    const hoje = await pillBox((tab(page, 'Hoje')))
    const treinar = await pillBox((tab(page, 'Treinar')))
    const y = hoje.y + hoje.height / 2
    await page.mouse.move(centerX(hoje), y)
    await page.mouse.down()
    // anda menos da metade do caminho até Treinar e solta
    await page.mouse.move(centerX(hoje) + (centerX(treinar) - centerX(hoje)) * 0.4, y, { steps: 6 })
    await page.mouse.up()
    await settle(page)
    await expectOver(nav, tab(page, 'Hoje'))
    expect(page.url()).toMatch(/#\/$/)
    await expect(page.getByRole('region', { name: /^(Agora|Em andamento)$/ })).toBeVisible()
  })

  test.describe('com o dedo (toque de verdade, pelo protocolo do navegador)', () => {
    test.use({ hasTouch: true, isMobile: true })

    async function touch(cdp: CDPSession, type: 'touchStart' | 'touchMove' | 'touchEnd', x: number, y: number) {
      await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
    }

    test('o arraste com o dedo não é tomado pelo navegador (touch-action): a bolha segue, e ao soltar a tela troca', async ({ page }) => {
      await open(page)
      await warmTabs(page)
      const cdp = await page.context().newCDPSession(page)
      const nav = bar(page)
      const hoje = await pillBox((tab(page, 'Hoje')))
      const evolucao = await pillBox((tab(page, 'Evolução')))
      const y = hoje.y + hoje.height / 2
      await touch(cdp, 'touchStart', centerX(hoje), y)
      const mid = (centerX(hoje) + centerX(evolucao)) / 2
      for (let i = 1; i <= 10; i++) await touch(cdp, 'touchMove', centerX(hoje) + ((mid - centerX(hoje)) * i) / 10, y)
      await expect.poll(async () => Math.abs(centerX(await indicatorBox(nav)) - mid), { message: 'a bolha no dedo, no meio da barra' }).toBeLessThanOrEqual(1.5)
      expect(page.url()).toMatch(/#\/$/)
      for (let i = 1; i <= 6; i++) await touch(cdp, 'touchMove', mid + ((centerX(evolucao) - mid) * i) / 6, y)
      await touch(cdp, 'touchEnd', centerX(evolucao), y)
      await expect(title(page, 'Progresso')).toBeVisible()
      await settle(page)
      await expectOver(nav, tab(page, 'Evolução'))
    })

    test('um toque simples continua um toque: a aba abre e a pílula desliza', async ({ page }) => {
      await open(page)
      await warmTabs(page)
      await tab(page, 'Treinar').tap()
      await expect(title(page, 'Banco olímpico')).toBeVisible()
      await settle(page)
      await expectOver(bar(page), tab(page, 'Treinar'))
    })
  })
})

test.describe('as outras pílulas: o mesmo indicador deslizante', () => {
  for (const scenario of [
    { name: 'Hoje/Semana', url: '/#/', container: (p: Page) => main(p).getByRole('navigation', { name: 'Visualização' }), from: 'Hoje', to: 'Semana', role: 'link' as const },
    { name: 'Esta/Próxima (Semana)', url: '/#/semana', container: (p: Page) => main(p).getByRole('group', { name: 'Qual semana' }), from: 'Esta', to: 'Próxima', role: 'button' as const },
    { name: 'Caminho/Habilidades (Aprender)', url: '/#/aprender', container: (p: Page) => main(p).getByRole('group', { name: 'Ver Aprender por' }), from: 'Caminho', to: 'Habilidades', role: 'button' as const },
  ]) {
    test(`${scenario.name}: o indicador desliza de um segmento ao outro, só com transform`, async ({ page }) => {
      const errors = await open(page, scenario.url)
      const container = scenario.container(page)
      await expect(container).toBeVisible()
      const segments = container.getByRole(scenario.role)
      const from = segments.filter({ hasText: scenario.from }).first()
      const to = segments.filter({ hasText: scenario.to }).first()
      await settle(page)
      await expectOver(container, from)
      const [a, b] = [await pillBox(from), await pillBox(to)]
      // a cada quadro, onde está o indicador e as propriedades das animações dele. O indicador é o que está na tela NAQUELE
      // quadro, achado de novo a cada quadro pelo rótulo do recipiente (rodada 4): no Hoje/Semana, a tela da Semana monta
      // o seletor dela no meio do deslize e continua de onde o da Hoje estava (`continuity`, rodada 3); amostrar só o
      // elemento da Hoje perdia o meio do caminho quando a Semana comitava cedo (falhava 2 em 8 vezes)
      await container.evaluate((el) => {
        const w = window as unknown as { __seg: { xs: number[]; props: string[] } }
        w.__seg = { xs: [], props: [] }
        const label = el.getAttribute('aria-label')!
        const tick = () => {
          const indicator = document.querySelector<HTMLElement>(`main [aria-label="${label}"] [data-sliding-indicator]`)
          if (indicator) {
            w.__seg.xs.push(indicator.getBoundingClientRect().left)
            for (const anim of indicator.getAnimations()) for (const f of (anim.effect as KeyframeEffect).getKeyframes()) for (const k of Object.keys(f)) if (!['offset', 'computedOffset', 'easing', 'composite'].includes(k) && !w.__seg.props.includes(k)) w.__seg.props.push(k)
          }
          requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
      })
      await to.click()
      await expectOver(container, to)
      await settle(page)
      const seen = await page.evaluate(() => (window as unknown as { __seg: { xs: number[]; props: string[] } }).__seg)
      expect(seen.props, 'só transform').toEqual(['transform'])
      const [lo, hi] = [Math.min(a.x, b.x), Math.max(a.x, b.x)]
      expect(seen.xs.some((x) => x > lo + 2 && x < hi - 2), 'passou pelo meio do caminho (deslizou, não pulou)').toBe(true)
      // o segmento aceso não pinta o próprio fundo: só o indicador é laranja
      expect(await to.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgba(0, 0, 0, 0)')
      expect(errors).toEqual([])
    })
  }
})

test.describe('achados do Codex', () => {
  test('A: depois de saltar para uma entrada anterior da mesma tela, o Avançar anima como ida (não como volta)', async ({ page }) => {
    await open(page, '/#/treinar')
    await expect(title(page, 'Banco olímpico')).toBeVisible()
    await tab(page, 'Aprender').click()
    await expect(title(page, 'Aprender')).toBeVisible()
    await tab(page, 'Treinar').click()
    await expect(title(page, 'Banco olímpico')).toBeVisible()
    await settle(page)
    // rodada 3 (revisão do Codex r2): um Voltar e um Avançar antes do salto, para as DUAS entradas do salto chegarem por
    // POP. Sem isso, o salto mudava o tipo da navegação (PUSH → POP) e até a r1 (que só acompanhava a posição quando a
    // tela ou o tipo mudavam) atualizava a posição de carona, e o teste passaria sem o achado A corrigido
    await page.goBack()
    await expect(title(page, 'Aprender')).toBeVisible()
    await settle(page)
    await page.goForward()
    await expect(title(page, 'Banco olímpico')).toBeVisible()
    await expect.poll(() => page.evaluate(() => history.state?.idx)).toBe(2)
    await settle(page)
    // de Treinar (entrada 2, por POP) para Treinar (entrada 0, por POP): a mesma tela e o mesmo tipo, sem transição
    await page.evaluate(() => history.go(-2))
    await expect.poll(() => page.evaluate(() => history.state?.idx)).toBe(0)
    await settle(page)
    // registra as entradas do palco
    await page.evaluate(() => {
      const w = window as unknown as { __enter: string[] }
      w.__enter = []
      const seen = new WeakSet<Animation>()
      const tick = () => {
        for (const a of document.querySelector('[data-page-stage]')!.getAnimations()) {
          if (seen.has(a)) continue
          seen.add(a)
          w.__enter.push(String((a.effect as KeyframeEffect).getKeyframes()[0].transform ?? 'none'))
        }
        requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
    // Avançar (entrada 1, Aprender): uma ida para a aba à direita de Treinar
    await page.goForward()
    await expect(title(page, 'Aprender')).toBeVisible()
    await settle(page)
    const enter = await page.evaluate(() => (window as unknown as { __enter: string[] }).__enter)
    expect(enter, 'uma entrada só, da direita (ida), e não da esquerda (volta)').toEqual(['translateX(16px)'])
  })

  test('B: a trava de toque sai no prazo mesmo se a animação de entrada nunca terminar', async ({ page }) => {
    await open(page, '/#/aprender')
    await expect(title(page, 'Aprender')).toBeVisible()
    await settle(page)
    // congela a entrada assim que ela começa (uma animação que não termina nem é cancelada)
    await page.evaluate(() => {
      const stage = document.querySelector('[data-page-stage]')!
      const w = window as unknown as { __frozen?: number; __released?: number }
      new MutationObserver(() => {
        const enter = stage.getAnimations().find((a) => a.id === 'page-enter')
        if (enter && w.__frozen === undefined && stage.hasAttribute('data-page-moving')) {
          enter.pause()
          w.__frozen = performance.now()
        }
        if (w.__frozen !== undefined && !stage.hasAttribute('data-page-moving') && w.__released === undefined) w.__released = performance.now()
      }).observe(stage, { attributes: true, attributeFilter: ['data-page-moving'] })
    })
    await main(page).getByRole('link', { name: 'Biblioteca' }).click()
    await expect.poll(() => page.evaluate(() => (window as unknown as { __released?: number }).__released), { message: 'a trava saiu', timeout: 3000 }).toBeDefined()
    const { held, state } = await page.evaluate(() => {
      const w = window as unknown as { __frozen: number; __released: number }
      return { held: w.__released - w.__frozen, state: document.querySelector('[data-page-stage]')!.getAnimations().find((a) => a.id === 'page-enter')?.playState }
    })
    expect(state, 'a entrada continua congelada: a trava não dependeu dela').toBe('paused')
    expect(held, 'a trava durou só o prazo (a duração da entrada + folga)').toBeLessThanOrEqual(600)
    // e o palco recebe toques de novo
    const back = main(page).getByRole('button', { name: 'Voltar', exact: true })
    const at = await box(back)
    expect(await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('[data-page-stage]'), { x: at.x + at.width / 2, y: at.y + at.height / 2 })).toBe(true)
  })
})

test.describe('roteiro de Hoje', () => {
  const button = (page: Page) => main(page).getByRole('button', { name: /^(Ver o roteiro \(\d+\)|Recolher o roteiro)$/ })
  const card = (page: Page) => page.getByRole('region', { name: 'Roteiro de hoje' })

  test('6a: o botão "Ver o roteiro" tem respiro embaixo, dentro do cartão', async ({ page }) => {
    await open(page)
    await expect(button(page)).toBeVisible()
    await settle(page)
    const [b, c] = [await box(button(page)), await box(card(page))]
    expect(c.y + c.height - (b.y + b.height), 'respiro entre o botão e a borda de baixo do cartão (como o de cima, 20 px)').toBeGreaterThanOrEqual(16)
  })

  test('6b: abrir e recolher como accordion — a altura cresce quadro a quadro, sem pulo, e volta', async ({ page }) => {
    const errors = await open(page)
    await expect(button(page)).toBeVisible()
    await settle(page)
    const closed = await box(card(page))
    // a altura do cartão a cada quadro, do toque até assentar
    const heights = (page: Page) =>
      page.evaluate(() => {
        const w = window as unknown as { __h: number[] }
        w.__h = []
        const region = document.querySelector('[aria-labelledby="roteiro-heading"]')!
        const tick = () => {
          w.__h.push(region.getBoundingClientRect().height)
          if (w.__h.length < 40) requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
      })
    await heights(page)
    await button(page).click()
    await expect(page.locator('#roteiro-lista')).toBeVisible()
    await settle(page)
    await expect.poll(() => page.evaluate(() => (window as unknown as { __h: number[] }).__h.length)).toBe(40)
    const opening = await page.evaluate(() => (window as unknown as { __h: number[] }).__h)
    const opened = await box(card(page))
    expect(opened.height).toBeGreaterThan(closed.height + 40)
    const middle = opening.filter((h) => h > closed.height + 4 && h < opened.height - 4)
    expect(middle.length, 'quadros com a altura no meio do caminho (não abriu de uma vez)').toBeGreaterThanOrEqual(3)
    for (let i = 1; i < opening.length; i++) expect(opening[i], 'nunca encolhe enquanto abre').toBeGreaterThanOrEqual(opening[i - 1] - 0.5)
    // nada fica aplicado no fim
    expect(await page.locator('[data-collapse]:has(#roteiro-lista)').evaluate((el) => [el.getAnimations().length, el.style.overflow])).toEqual([0, ''])

    await heights(page)
    await button(page).click()
    // recolhendo: sai da árvore de acessibilidade na hora, e da tela no fim
    await expect(page.locator('#roteiro-lista')).toBeHidden()
    await expect(page.locator('[data-collapse]:has(#roteiro-lista)')).toHaveCount(0)
    await expect.poll(() => page.evaluate(() => (window as unknown as { __h: number[] }).__h.length)).toBe(40)
    const closing = await page.evaluate(() => (window as unknown as { __h: number[] }).__h)
    expect(closing.filter((h) => h > closed.height + 4 && h < opened.height - 4).length, 'recolhe aos poucos').toBeGreaterThanOrEqual(2)
    expect(Math.abs((await box(card(page))).height - closed.height)).toBeLessThanOrEqual(1)
    expect(errors).toEqual([])
  })
})

test.describe('menos movimento (prefers-reduced-motion)', () => {
  test.use({ reducedMotion: 'reduce' })
  const button = (page: Page) => main(page).getByRole('button', { name: /^Ver o roteiro \(\d+\)$/ })

  test('pílulas, saída da tela e roteiro: tudo no lugar, sem animação; o arraste acompanha o dedo sem esticar e encaixa na hora', async ({ page }) => {
    const errors = await open(page)
    await expect(button(page)).toBeVisible()
    // registra qualquer animação de indicador, saída ou accordion
    await page.evaluate(() => {
      const w = window as unknown as { __anims: string[] }
      w.__anims = []
      const tick = () => {
        for (const a of document.getAnimations()) if (a.id === 'indicator' || a.id === 'page-exit' || a.id === 'collapse' || a.id === 'page-enter') w.__anims.push(a.id)
        requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
    await button(page).click()
    await expect(page.locator('#roteiro-lista')).toBeVisible()
    await main(page).getByRole('navigation', { name: 'Visualização' }).getByRole('link', { name: 'Semana' }).click()
    await expect(title(page, 'Semana')).toBeVisible()
    await expectOver(main(page).getByRole('navigation', { name: 'Visualização' }), main(page).getByRole('link', { name: 'Semana', exact: true }))
    await tab(page, 'Treinar').click()
    await expect(title(page, 'Banco olímpico')).toBeVisible()
    await expectOver(bar(page), tab(page, 'Treinar'))
    // arraste: acompanha o dedo, do tamanho de sempre
    const nav = bar(page)
    const base = await indicatorBox(nav)
    const from = await pillBox((tab(page, 'Treinar')))
    const to = await pillBox((tab(page, 'Evolução')))
    const y = from.y + from.height / 2
    await page.mouse.move(centerX(from), y)
    await page.mouse.down()
    await page.mouse.move((centerX(from) + centerX(to)) / 2, y, { steps: 8 })
    await expect.poll(async () => Math.abs(centerX(await indicatorBox(nav)) - (centerX(from) + centerX(to)) / 2)).toBeLessThanOrEqual(1.5)
    const dragging = await indicatorBox(nav)
    expect(Math.abs(dragging.width - base.width), 'sem esticar').toBeLessThanOrEqual(0.5)
    await page.mouse.move(centerX(to), y, { steps: 4 })
    await page.mouse.up()
    await expect(title(page, 'Progresso')).toBeVisible()
    await expectOver(bar(page), tab(page, 'Evolução'))
    expect(await page.evaluate(() => (window as unknown as { __anims: string[] }).__anims), 'nenhuma animação').toEqual([])
    expect(await page.locator('[data-page-stage]').getAttribute('data-page-moving')).toBeNull()
    expect(errors).toEqual([])
  })
})
