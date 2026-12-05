import { expect, test, type CDPSession, type Locator, type Page } from '@playwright/test'
import { expectIndicatorOver, indicatorOver } from './helpers/indicator'

// PR3 do APK, rodada 3: a revisão do Codex r2 (a saída que apagava a tela que ficou; o indicador ao redimensionar; o
// seletor Hoje/Semana cortado na troca; o arraste) e o feedback de uso (bolha que cresce ao segurar; toda troca de aba
// como Hoje → Treinar; todo expansível em accordion com a seta girando junto; as pílulas com o movimento da
// Esta/Próxima; agenda e configurações paradas na troca de tela; todo botão principal como o "Começar" do Hoje; os
// níveis e marcadores do ponto de partida).
const NOW = new Date('2026-10-21T10:00:00')
const BEFORE = '2026-10-19T12:00:00.000Z'
const empty = { version: 1, records: {}, reviews: [], moduleOrigins: {}, customModules: [], customItems: [], settings: {} }
const knowledge = { declared: { 'cnt.pfc': { level: 'uso', at: BEFORE } }, flags: {}, watchedModules: {}, keepUnPractice: true }
const EASE_OUT_SOFT = 'cubic-bezier(0.2, 0.7, 0.2, 1)'

const main = (page: Page) => page.getByRole('main')
const bar = (page: Page) => page.getByRole('navigation', { name: 'Principal' }).last()
const tab = (page: Page, name: string) => bar(page).getByRole('link', { name, exact: true })
const title = (page: Page, name: string | RegExp) => main(page).getByRole('heading', { level: 1, name })
const box = async (locator: Locator) => (await locator.boundingBox())!
const center = (b: { x: number; y: number; width: number; height: number }) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })

async function open(page: Page, url = '/#/', state: object = { ...empty, knowledge }) {
  await page.clock.setFixedTime(NOW)
  await page.addInitScript((state) => {
    if (localStorage.getItem('pr3-r3-seeded')) return
    localStorage.setItem('pr3-r3-seeded', '1')
    localStorage.setItem('atlas.state.v1', JSON.stringify(state))
  }, state)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(url)
  return errors
}

/** Espera tudo o que é finito terminar (entradas, saídas, indicador, accordion). */
const settle = (page: Page) =>
  page.evaluate(() => Promise.all(document.getAnimations().filter((a) => Number.isFinite(Number(a.effect?.getComputedTiming().endTime))).map((a) => a.finished.catch(() => undefined))))

async function slowCpu(page: Page, rate = 4) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate })
  return cdp
}

async function warmTabs(page: Page) {
  for (const [name, heading] of [['Treinar', 'Banco olímpico'], ['Aprender', 'Aprender'], ['Evolução', 'Progresso'], ['Hoje', /./]] as const) {
    await tab(page, name).click()
    await expect(title(page, heading).first()).toBeVisible()
  }
  await settle(page)
}

/** Registra as animações que o app cria (id, quadros, tempo) e, na saída da tela, a opacidade dela quando a entrada a encerra. */
const record = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __rec: { id: string; at: number; duration: number; easing: string; frames: Keyframe[]; cancelledAtOpacity?: string }[]; __t0: number }
    w.__rec = []
    w.__t0 = performance.now()
    document.addEventListener('pointerdown', () => (w.__t0 = performance.now()), true)
    const animate = Element.prototype.animate
    Element.prototype.animate = function (this: Element, keyframes, options) {
      const animation = animate.call(this, keyframes, options)
      const id = typeof options === 'object' ? (options.id ?? '') : ''
      const timing = animation.effect!.getTiming()
      const entry = { id, at: performance.now() - w.__t0, duration: Number(timing.duration), easing: String(timing.easing), frames: (animation.effect as KeyframeEffect).getKeyframes() } as (typeof w.__rec)[number]
      w.__rec.push(entry)
      if (id === 'page-exit') {
        const element = this as HTMLElement
        const cancel = animation.cancel.bind(animation)
        animation.cancel = () => {
          entry.cancelledAtOpacity = getComputedStyle(element).opacity
          cancel()
        }
      }
      return animation
    }
  })
const recorded = (page: Page) =>
  page.evaluate(() => (window as unknown as { __rec: { id: string; at: number; duration: number; easing: string; frames: Keyframe[]; cancelledAtOpacity?: string }[] }).__rec)
const resetRecord = (page: Page) => page.evaluate(() => ((window as unknown as { __rec: unknown[] }).__rec.length = 0))

/** A duração do deslize do indicador para uma distância: a curva da Esta/Próxima, a duração pela raiz cúbica do passo. */
const slideDuration = (distance: number) => Math.round(Math.min(340, Math.max(220, 220 * Math.cbrt(distance / 50))))
const translateX = (frame: Keyframe) => Number(/translate\(([-\d.]+)px/.exec(String(frame.transform))?.[1])

test.describe('Codex r2, bloqueante: a saída nunca apaga a tela que continua aberta', () => {
  test('ida e volta rápida na barra (Hoje → Treinar → Hoje antes de o Treinar chegar): a Hoje fica inteira e recebe toques', async ({ page }) => {
    const errors = await open(page)
    await warmTabs(page)
    // num celular modesto o Treinar demora a montar: o segundo toque chega antes dele
    await slowCpu(page, 6)
    await page.evaluate(() => {
      const w = window as unknown as { __sawBank: boolean }
      w.__sawBank = false
      const tick = () => {
        if ([...document.querySelectorAll('main h1')].some((h) => h.textContent === 'Banco olímpico')) w.__sawBank = true
        requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
    const [treinar, hoje] = [center(await box(tab(page, 'Treinar'))), center(await box(tab(page, 'Hoje')))]
    await page.mouse.click(treinar.x, treinar.y)
    await page.mouse.click(hoje.x, hoje.y)
    await expect(page).toHaveURL(/#\/$/)
    await settle(page)
    expect(await page.evaluate(() => (window as unknown as { __sawBank: boolean }).__sawBank), 'o cenário: o Treinar nunca chegou a montar').toBe(false)
    // nada da saída ficou na Hoje: inteira (sem opacidade zero preenchida), sem animação, e o palco recebe toques
    expect(await page.locator('[data-page-leave]').evaluate((el) => [el.getAnimations().length, getComputedStyle(el).opacity, getComputedStyle(el).transform])).toEqual([0, '1', 'none'])
    expect(await page.locator('[data-page-stage]').getAttribute('data-page-moving')).toBeNull()
    const heading = title(page, /./).first()
    const at = center(await box(heading))
    expect(await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('[data-page-stage]'), at), 'um toque na Hoje cai na Hoje').toBe(true)
    // e um toque de verdade funciona: o roteiro abre
    const button = main(page).locator('button[aria-controls="roteiro-lista"]').first()
    await expect(button).toHaveAttribute('aria-expanded', 'false')
    await button.click()
    await expect(button).toHaveAttribute('aria-expanded', 'true')
    expect(errors).toEqual([])
  })
})

test.describe('item 2: toda troca de aba como Hoje → Treinar (a referência)', () => {
  test('a tela nova só toma o lugar quando a saída da atual já quase terminou (um cruzamento inteiro, sem piscar)', async ({ page }) => {
    const errors = await open(page)
    await warmTabs(page)
    await record(page)
    for (const [from, to, heading] of [['Hoje', 'Treinar', 'Banco olímpico'], ['Treinar', 'Aprender', 'Aprender'], ['Aprender', 'Evolução', 'Progresso'], ['Evolução', 'Hoje', /./]] as const) {
      await resetRecord(page)
      await tab(page, to).click()
      await expect(title(page, heading).first()).toBeVisible()
      await settle(page)
      const rec = await recorded(page)
      const exit = rec.find((r) => r.id === 'page-exit')!
      const enter = rec.find((r) => r.id === 'page-enter')!
      expect(exit, `${from} → ${to}: a saída`).toBeDefined()
      expect(enter, `${from} → ${to}: a entrada`).toBeDefined()
      // antes da rodada 3, as abas leves passavam a vez em 20–50 ms, com a saída ainda em ~0,9 de opacidade, e a entrada
      // pulava para 0,35; a referência passa em ~100 ms, com a saída em ~0,3
      expect(Number(exit.cancelledAtOpacity), `${from} → ${to}: a saída já tinha esmaecido quando a entrada veio`).toBeLessThanOrEqual(0.65)
      expect(enter.at - exit.at, `${from} → ${to}: a passagem perto do fim da saída (120 ms)`).toBeGreaterThanOrEqual(70)
      expect(Number(enter.frames[0].opacity), `${from} → ${to}: a entrada continua do ponto em que a saída deixou`).toBe(0.35)
      expect([exit.duration, exit.easing, enter.duration, enter.easing], 'a mesma curva e o mesmo tempo em todas').toEqual([120, 'ease-in', 180, EASE_OUT_SOFT])
    }
    expect(errors).toEqual([])
  })
})

test.describe('as pílulas', () => {
  test('item 4: todas com o movimento da Esta/Próxima (a referência): a mesma curva, a duração proporcional ao passo', async ({ page }) => {
    await open(page, '/#/semana')
    const which = main(page).getByRole('group', { name: 'Qual semana' })
    await expect(which).toBeVisible()
    await settle(page)
    await record(page)
    const slide = async () => {
      await settle(page)
      const rec = (await recorded(page)).filter((r) => r.id === 'indicator')
      expect(rec.length, 'um deslize').toBeGreaterThanOrEqual(1)
      const { frames, duration, easing } = rec[0]
      return { distance: Math.abs(translateX(frames.at(-1)!) - translateX(frames[0])), duration, easing }
    }
    // a referência: Esta → Próxima, 50 px em 220 ms
    await which.getByRole('button', { name: 'Próxima' }).click()
    const reference = await slide()
    expect(reference).toEqual({ distance: 50, duration: 220, easing: EASE_OUT_SOFT })
    // Semana → Hoje (115 px), Hoje → Treinar na barra (90 px), Caminho → Habilidades (170 px)
    for (const [name, act] of [
      ['Hoje/Semana', () => main(page).getByRole('navigation', { name: 'Visualização' }).getByRole('link', { name: 'Hoje' }).click()],
      ['barra de abas', () => tab(page, 'Aprender').click()],
      ['Caminho/Habilidades', () => main(page).getByRole('group', { name: 'Ver Aprender por' }).getByRole('button', { name: 'Habilidades' }).click()],
    ] as const) {
      await settle(page)
      await resetRecord(page)
      await act()
      const { distance, duration, easing } = await slide()
      expect(easing, `${name}: a curva da referência`).toBe(reference.easing)
      expect(duration, `${name}: ${Math.round(distance)} px, a duração proporcional`).toBe(slideDuration(distance))
      expect(duration, `${name}: passo maior que o da referência, um pouco mais longo`).toBeGreaterThan(reference.duration)
    }
  })

  test('Codex r2 (3): Hoje → Semana não corta o deslize: o seletor da Semana continua do ponto em que o da Hoje estava', async ({ page }) => {
    await open(page)
    // a Semana já carregada uma vez (a troca é a de todo dia)
    const views = () => main(page).getByRole('navigation', { name: 'Visualização' })
    await views().getByRole('link', { name: 'Semana' }).click()
    await expect(title(page, 'Semana')).toBeVisible()
    await views().getByRole('link', { name: 'Hoje' }).click()
    await expect(views().getByRole('link', { name: 'Hoje' })).toHaveAttribute('aria-current', 'page')
    await settle(page)
    const [start, end] = [await box(views().getByRole('link', { name: 'Hoje' })), await box(views().getByRole('link', { name: 'Semana' }))]
    // a cada quadro: qual elemento é o indicador (a Hoje e a Semana montam cada uma o seu) e onde ele está
    await page.evaluate(() => {
      const w = window as unknown as { __samples: { element: number; left: number }[] }
      w.__samples = []
      const ids = new WeakMap<Element, number>()
      let next = 0
      const tick = () => {
        const indicator = document.querySelector('nav[aria-label="Visualização"] [data-sliding-indicator]')
        if (indicator) {
          if (!ids.has(indicator)) ids.set(indicator, next++)
          w.__samples.push({ element: ids.get(indicator)!, left: indicator.getBoundingClientRect().left })
        }
        if (w.__samples.length < 60) requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
    await views().getByRole('link', { name: 'Semana' }).click()
    await expect(title(page, 'Semana')).toBeVisible()
    await settle(page)
    await expect.poll(() => page.evaluate(() => (window as unknown as { __samples: unknown[] }).__samples.length)).toBe(60)
    const samples = await page.evaluate(() => (window as unknown as { __samples: { element: number; left: number }[] }).__samples)
    const first = samples.findIndex((s) => s.element !== samples[0].element)
    expect(first, 'o seletor foi trocado no meio (a Semana montou o seu)').toBeGreaterThan(0)
    const handed = samples[first].left
    // a nova instância não nasce no destino nem volta ao começo: continua de onde a anterior estava
    expect(handed, 'continua no meio do caminho (não nasce já em Semana)').toBeLessThan(end.x - 2)
    expect(handed, 'e não recomeça de Hoje').toBeGreaterThanOrEqual(samples[first - 1].left - 0.5)
    expect(handed).toBeGreaterThan(start.x + 0.5)
    for (let i = 1; i < samples.length; i++) expect(samples[i].left, 'sempre para o mesmo lado, sem voltar').toBeGreaterThanOrEqual(samples[i - 1].left - 0.5)
    await expectIndicatorOver(views().getByRole('link', { name: 'Semana' }))
  })

  test('Codex r2 (2): redimensionar ou girar no meio do deslize: o indicador termina na aba certa, e acompanha depois', async ({ page }) => {
    await open(page)
    await warmTabs(page)
    await tab(page, 'Treinar').click()
    // a tela gira (mais larga, ainda celular) enquanto a pílula desliza
    await page.setViewportSize({ width: 700, height: 844 })
    await expect(title(page, 'Banco olímpico')).toBeVisible()
    await settle(page)
    await expectIndicatorOver(tab(page, 'Treinar'))
    // e de volta, parado
    await page.setViewportSize({ width: 390, height: 844 })
    await expectIndicatorOver(tab(page, 'Treinar'))
    // um controle segmentado também
    await page.goto('/#/semana')
    const which = main(page).getByRole('group', { name: 'Qual semana' })
    await expect(which).toBeVisible()
    await settle(page)
    await which.getByRole('button', { name: 'Próxima' }).click()
    await page.setViewportSize({ width: 600, height: 844 })
    await settle(page)
    await expectIndicatorOver(which.getByRole('button', { name: 'Próxima' }))
  })

  test('item 1: segurar o dedo na bolha a faz crescer por igual (largura e altura), sem trocar de tela; soltar a devolve', async ({ page }) => {
    await open(page)
    await warmTabs(page)
    const hoje = tab(page, 'Hoje')
    const pill = await hoje.evaluate((el) => {
      const r = el.querySelector('[data-pill]')!.getBoundingClientRect()
      return { x: r.left, y: r.top, width: r.width, height: r.height }
    })
    const indicator = () => bar(page).evaluate((el) => {
      const r = el.querySelector('[data-sliding-indicator]')!.getBoundingClientRect()
      return { x: r.left, y: r.top, width: r.width, height: r.height }
    })
    const c = center(pill)
    await page.mouse.move(c.x, c.y)
    await page.mouse.down()
    // segurando, sem mexer: cresce já
    await expect.poll(async () => (await indicator()).width / pill.width, { message: 'mais larga' }).toBeGreaterThan(1.1)
    await settle(page)
    const held = await indicator()
    const [sx, sy] = [held.width / pill.width, held.height / pill.height]
    expect(sx, 'cresce de verdade').toBeGreaterThan(1.1)
    expect(Math.abs(sx - sy), 'por igual: a mesma escala na largura e na altura').toBeLessThan(0.01)
    expect(Math.abs(center(held).x - c.x), 'a partir do centro (horizontal)').toBeLessThanOrEqual(1)
    expect(Math.abs(center(held).y - c.y), 'a partir do centro (vertical)').toBeLessThanOrEqual(1)
    expect(page.url()).toMatch(/#\/$/)
    await page.mouse.up()
    await settle(page)
    await expectIndicatorOver(hoje)
    expect(page.url()).toMatch(/#\/$/)
  })

  test.describe('com o dedo (toque de verdade, pelo protocolo do navegador)', () => {
    test.use({ hasTouch: true, isMobile: true })
    const touch = (cdp: CDPSession, type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', x: number, y: number) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' || type === 'touchCancel' ? [] : [{ x, y }] })

    test('item 1 no dedo: segurar a bolha a faz crescer por igual; soltar a devolve', async ({ page }) => {
      await open(page)
      await warmTabs(page)
      const cdp = await page.context().newCDPSession(page)
      const hoje = tab(page, 'Hoje')
      const pill = await hoje.evaluate((el) => {
        const r = el.querySelector('[data-pill]')!.getBoundingClientRect()
        return { width: r.width, height: r.height, x: r.left + r.width / 2, y: r.top + r.height / 2 }
      })
      await touch(cdp, 'touchStart', pill.x, pill.y)
      await expect.poll(() => bar(page).evaluate((el) => el.querySelector('[data-sliding-indicator]')!.getBoundingClientRect().height), { message: 'mais alta também' }).toBeGreaterThan(pill.height * 1.1)
      await touch(cdp, 'touchEnd', pill.x, pill.y)
      await settle(page)
      await expectIndicatorOver(hoje)
    })

    test('Codex r2 (4a): um arraste cancelado pelo sistema não troca de tela, e o Enter seguinte numa aba vale', async ({ page }) => {
      await open(page)
      await warmTabs(page)
      const cdp = await page.context().newCDPSession(page)
      const [hoje, aprender] = [center(await box(tab(page, 'Hoje'))), center(await box(tab(page, 'Aprender')))]
      await touch(cdp, 'touchStart', hoje.x, hoje.y)
      for (let i = 1; i <= 8; i++) await touch(cdp, 'touchMove', hoje.x + ((aprender.x - hoje.x) * i) / 8, hoje.y)
      await touch(cdp, 'touchCancel', aprender.x, aprender.y)
      await settle(page)
      expect(page.url(), 'cancelado: fica onde estava').toMatch(/#\/$/)
      await expectIndicatorOver(tab(page, 'Hoje'))
      // o teclado: Enter na aba Treinar abre o Treinar (nada de clique engolido sobrando do arraste)
      await tab(page, 'Treinar').focus()
      await page.keyboard.press('Enter')
      await expect(title(page, 'Banco olímpico')).toBeVisible()
    })
  })

  test('Codex r2 (4a): o ponteiro que sai da barra antes de virar arraste é esquecido (a bolha volta, nada troca)', async ({ page }) => {
    await open(page)
    await warmTabs(page)
    const hoje = center(await box(tab(page, 'Hoje')))
    await page.mouse.move(hoje.x, hoje.y)
    await page.mouse.down()
    // sobe, para fora da barra (mais vertical que horizontal: não é arraste)
    await page.mouse.move(hoje.x + 4, hoje.y - 200, { steps: 6 })
    await page.mouse.up()
    await settle(page)
    expect(page.url()).toMatch(/#\/$/)
    await expectIndicatorOver(tab(page, 'Hoje'))
  })

  for (const width of [390, 480]) test(`item 7 (${width} px): o nível do ponto de partida é um trilho com o indicador deslizante; os marcadores, interruptores alinhados à grade`, async ({ page }) => {
    {
      await page.setViewportSize({ width, height: 900 })
      await open(page, '/#/ponto-de-partida')
      const card = main(page).locator('div[class*="rounded-card"]').filter({ has: page.getByRole('heading', { name: 'Fundamentos' }) })
      const levels = card.getByRole('radiogroup').first()
      await expect(levels).toBeVisible()
      // um só escolhido, marcado pelo indicador (a mesma pílula do app), deslizando de um nível ao outro
      await levels.getByRole('radio', { name: 'Sei a teoria' }).click()
      await settle(page)
      const violet = (await indicatorOver(levels.getByRole('radio', { name: 'Sei a teoria' }))).color
      await expectIndicatorOver(levels.getByRole('radio', { name: 'Sei a teoria' }), violet)
      await record(page)
      await levels.getByRole('radio', { name: 'Sei usar' }).click()
      await settle(page)
      const moves = (await recorded(page)).filter((r) => r.id === 'indicator')
      expect(moves.length, 'deslizou').toBeGreaterThanOrEqual(1)
      expect(moves.every((m) => m.frames.every((f) => Object.keys(f).every((k) => ['transform', 'offset', 'computedOffset', 'easing', 'composite'].includes(k)))), 'só transform').toBe(true)
      await expectIndicatorOver(levels.getByRole('radio', { name: 'Sei usar' }), violet)
      await expect(levels.getByRole('radio', { checked: true })).toHaveCount(1)
      // os marcadores se combinam (e não mexem no nível)
      const difficulty = card.getByRole('button', { name: 'Tenho dificuldade', exact: true })
      const deepen = card.getByRole('button', { name: 'Quero aprofundar', exact: true })
      await difficulty.click()
      await deepen.click()
      await expect(difficulty).toHaveAttribute('aria-pressed', 'true')
      await expect(deepen).toHaveAttribute('aria-pressed', 'true')
      await expect(levels.getByRole('radio', { name: 'Sei usar' })).toHaveAttribute('aria-checked', 'true')
      // a grade: os marcadores do mesmo tamanho entre si e da altura dos níveis, alinhados às colunas do trilho
      const radios = await levels.getByRole('radio').evaluateAll((els) => els.map((el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, height: r.height } }))
      const [d, p] = [await box(difficulty), await box(deepen)]
      expect(Math.abs(d.width - p.width), 'larguras iguais').toBeLessThanOrEqual(1)
      expect(Math.abs(d.height - radios[0].height), 'a altura dos níveis').toBeLessThanOrEqual(1)
      expect(Math.abs(p.height - d.height)).toBeLessThanOrEqual(1)
      // com 4 colunas, cada marcador cobre duas; com 2 (celular estreito), uma
      const columns = radios.filter((r) => Math.abs(r.top - radios[0].top) <= 1).length
      const firstSpan = columns >= 4 ? radios[1] : radios[0]
      const lastStart = columns >= 4 ? radios[2] : radios[1]
      expect(Math.abs(d.x - radios[0].left), `${width}px: o primeiro marcador começa na primeira coluna`).toBeLessThanOrEqual(1)
      expect(Math.abs(d.x + d.width - firstSpan.right), `${width}px: e termina no fim da coluna dele`).toBeLessThanOrEqual(1)
      expect(Math.abs(p.x - lastStart.left), `${width}px: o segundo começa na coluna seguinte`).toBeLessThanOrEqual(1)
    }
  })
})

test.describe('item 3 e 8: todo expansível abre e recolhe em accordion, com a seta girando junto', () => {
  /** A altura de `selector` a cada quadro (40 quadros), a partir de agora. */
  const heights = (page: Page, selector: string) =>
    page.evaluate((selector) => {
      const w = window as unknown as { __h: number[] }
      w.__h = []
      const tick = () => {
        const el = document.querySelector(selector)
        w.__h.push(el ? el.getBoundingClientRect().height : 0)
        if (w.__h.length < 40) requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    }, selector)
  const heightsDone = async (page: Page) => {
    await expect.poll(() => page.evaluate(() => (window as unknown as { __h: number[] }).__h.length)).toBe(40)
    return page.evaluate(() => (window as unknown as { __h: number[] }).__h)
  }
  /** a seta: o giro e a transição dela agora */
  const chevron = (locator: Locator) =>
    locator.locator('[data-expand-chevron]').first().evaluate((el) => {
      const style = getComputedStyle(el)
      return { state: el.getAttribute('data-expand-chevron'), rotate: style.rotate, duration: style.transitionDuration, easing: style.transitionTimingFunction }
    })
  const grows = (h: number[]) => {
    const [low, high] = [Math.min(...h), Math.max(...h)]
    return { middle: h.filter((x) => x > low + 4 && x < high - 4).length, monotonic: h.every((x, i) => i === 0 || x >= h[i - 1] - 0.5) }
  }

  test('Treinar: um grupo da Seleção do Atlas (um <details>) abre e recolhe em accordion; a seta gira no mesmo tempo', async ({ page }) => {
    const errors = await open(page, '/#/treinar', empty)
    const closed = page.locator('section[aria-labelledby="atlas-heading"] > ul > li > details:not([open])').first()
    await expect(closed).toBeVisible()
    await settle(page)
    const id = await closed.evaluate((el) => (el.id ||= 'grupo-r3'))
    const details = page.locator(`#${id}`)
    const summary = details.locator(':scope > summary')
    expect(await chevron(summary)).toMatchObject({ state: 'closed', duration: '0.2s', easing: 'ease-in' })
    await heights(page, `#${id}`)
    await summary.click()
    expect(await chevron(summary), 'abrindo: meia volta em 260 ms, na curva suave (a do accordion)').toMatchObject({ state: 'open', duration: '0.26s', easing: EASE_OUT_SOFT })
    const opening = grows(await heightsDone(page))
    expect(opening.middle, 'a altura passa pelo meio do caminho, quadro a quadro').toBeGreaterThanOrEqual(3)
    expect(opening.monotonic, 'sem pulo para trás').toBe(true)
    await settle(page)
    expect(await details.evaluate((d) => (d as HTMLDetailsElement).open)).toBe(true)
    expect((await chevron(summary)).rotate).toBe('180deg')
    // recolher: a seta volta já, o conteúdo encolhe, e só no fim o <details> fecha
    // (rodada 4: o "aberto durante o recolher" é lido NA PÁGINA, a cada quadro do recolher, e não numa leitura avulsa
    // depois do clique — no CI, o clique e as leituras levam 100–250 ms, e a leitura avulsa caía depois do fim dos 200 ms
    // da animação; a exigência ficou mais forte: aberto em TODO quadro intermediário, não num instante)
    const id2 = id
    await page.evaluate((id) => {
      const w = window as unknown as { __closing: [number, boolean][] }
      w.__closing = []
      const tick = () => {
        const el = document.getElementById(id) as HTMLDetailsElement
        w.__closing.push([el.getBoundingClientRect().height, el.open])
        if (w.__closing.length < 60) requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    }, id2)
    await summary.click()
    expect(await chevron(summary)).toMatchObject({ state: 'closed', duration: '0.2s', easing: 'ease-in' })
    await expect.poll(() => page.evaluate(() => (window as unknown as { __closing: unknown[] }).__closing.length)).toBe(60)
    const frames = await page.evaluate(() => (window as unknown as { __closing: [number, boolean][] }).__closing)
    const closedHeight = frames.at(-1)![0]
    const openHeight = frames[0][0]
    const middle = frames.filter(([h]) => h > closedHeight + 4 && h < openHeight - 4)
    expect(middle.length, 'recolhe aos poucos').toBeGreaterThanOrEqual(2)
    expect(middle.every(([, open]) => open), 'ainda aberto durante o recolher (em todo quadro intermediário)').toBe(true)
    await expect.poll(() => details.evaluate((d) => (d as HTMLDetailsElement).open)).toBe(false)
    expect(errors).toEqual([])
  })

  test('Ponto de partida: "Refinar por habilidade" e "Já fiz no curso" abrem em accordion, com a seta', async ({ page }) => {
    const errors = await open(page, '/#/ponto-de-partida')
    for (const name of [/^Refinar por habilidade/, /^Já fiz no curso/]) {
      const button = main(page).getByRole('button', { name }).first()
      await expect(button).toBeVisible()
      await button.scrollIntoViewIfNeeded()
      await settle(page)
      const card = button.locator('xpath=ancestor::div[contains(@class, "rounded-card")][1]')
      const id = await card.evaluate((el) => (el.id ||= `cartao-${Math.random().toString(36).slice(2)}`))
      await heights(page, `#${id}`)
      await button.click()
      await expect(button).toHaveAttribute('aria-expanded', 'true')
      expect(await chevron(button)).toMatchObject({ state: 'open', duration: '0.26s', easing: EASE_OUT_SOFT })
      const opening = grows(await heightsDone(page))
      expect(opening.middle, `${name}: abre quadro a quadro`).toBeGreaterThanOrEqual(3)
      expect(opening.monotonic).toBe(true)
      await settle(page)
      await button.click()
      await expect(button).toHaveAttribute('aria-expanded', 'false')
      expect(await chevron(button)).toMatchObject({ state: 'closed', duration: '0.2s', easing: 'ease-in' })
      await settle(page)
    }
    expect(errors).toEqual([])
  })

  test('Semana: "+N atividades" mostra o resto na mesma lista, em accordion; "Mostrar menos" recolhe', async ({ page }) => {
    await open(page, '/#/semana')
    const more = main(page).getByRole('button', { name: /^\+\d+ atividades$/ }).first()
    await expect(more).toBeVisible()
    await settle(page)
    const id = await more.locator('xpath=preceding-sibling::ul[1]').evaluate((el) => (el.id ||= 'lista-r3'))
    const list = page.locator(`#${id}`)
    const rows = await list.locator(':scope > li').count()
    await heights(page, `#${id}`)
    await more.click()
    const opening = grows(await heightsDone(page))
    expect(opening.middle, 'cresce quadro a quadro').toBeGreaterThanOrEqual(3)
    expect(opening.monotonic).toBe(true)
    expect(await list.locator(':scope > li').count(), 'a mesma lista, com os itens a mais').toBeGreaterThan(rows)
    await settle(page)
    const less = main(page).getByRole('button', { name: 'Mostrar menos' }).first()
    await heights(page, `#${id}`)
    await less.click()
    const closing = await heightsDone(page)
    expect(closing.filter((x) => x > Math.min(...closing) + 4 && x < Math.max(...closing) - 4).length, 'recolhe aos poucos').toBeGreaterThanOrEqual(2)
    await expect.poll(() => list.locator(':scope > li').count()).toBe(rows)
  })

  test('auditoria: toda seta de expansível do app gira com o tempo e a curva do accordion', async ({ page }) => {
    // as telas com expansíveis de seta: Hoje (roteiro), Treinar (grupos e enunciados), ponto de partida
    for (const url of ['/#/', '/#/treinar', '/#/ponto-de-partida']) {
      await open(page, url)
      await expect(page.locator('[data-expand-chevron]').first()).toBeAttached()
      const all = await page.locator('[data-expand-chevron]').evaluateAll((els) => els.map((el) => {
        const style = getComputedStyle(el)
        return { state: el.getAttribute('data-expand-chevron'), property: style.transitionProperty, duration: style.transitionDuration }
      }))
      expect(all.length, `${url}: há setas`).toBeGreaterThan(0)
      for (const c of all) {
        expect(c.property, `${url}: a seta transiciona o giro`).toMatch(/rotate|transform/)
        expect(c.duration, `${url}: no tempo do accordion`).toBe(c.state === 'open' ? '0.26s' : '0.2s')
      }
      await page.evaluate(() => localStorage.clear())
    }
  })
})

test.describe('item 5: agenda e configurações não recarregam com a tela', () => {
  test('o acesso secundário é um só, fora do palco: o mesmo elemento, parado no lugar, de tela em tela', async ({ page }) => {
    const errors = await open(page)
    const visible = () => page.getByRole('navigation', { name: 'Acesso secundário' })
    await expect(visible()).toBeVisible()
    await settle(page)
    // marca o elemento e registra, a cada quadro, se algo acima dele anima e se ele está sobre o lugar da tela
    await page.evaluate(() => {
      const w = window as unknown as { __nav: Element; __moved: string[]; __off: number }
      w.__nav = [...document.querySelectorAll('nav[aria-label="Acesso secundário"]')].find((n) => (n as HTMLElement).offsetParent !== null)!
      w.__moved = []
      w.__off = 0
      const tick = () => {
        for (let el: Element | null = w.__nav; el; el = el.parentElement)
          for (const a of el.getAnimations()) if (a.playState === 'running' && (a as Animation & { id: string }).id !== 'secondary-glide' && (a as Animation & { id: string }).id !== 'secondary-appear') w.__moved.push((a as Animation & { id: string }).id || el.tagName)
        requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
    expect(await page.evaluate(() => !!(window as unknown as { __nav: Element }).__nav.closest('[data-page-stage]')), 'fora do palco que anima as telas').toBe(false)
    const steps: [string, () => Promise<unknown>, string | RegExp][] = [
      ['Configurações', () => visible().getByRole('link', { name: 'Configurações', exact: true }).click(), 'Configurações'],
      ['Agenda', () => visible().getByRole('link', { name: 'Agenda', exact: true }).click(), 'Agenda'],
      ['Treinar', () => tab(page, 'Treinar').click(), 'Banco olímpico'],
      ['Hoje', () => tab(page, 'Hoje').click(), /./],
    ]
    for (const [name, go, heading] of steps) {
      await go()
      await expect(title(page, heading).first()).toBeVisible()
      await settle(page)
      expect(await page.evaluate(() => {
        const w = window as unknown as { __nav: Element }
        const now = [...document.querySelectorAll('nav[aria-label="Acesso secundário"]')].find((n) => (n as HTMLElement).offsetParent !== null)
        return now === w.__nav
      }), `${name}: o mesmo elemento (não remontou)`).toBe(true)
      const [slot, nav] = await page.evaluate(() => {
        const r = (el: Element | null) => { const b = el!.getBoundingClientRect(); return [b.left, b.top, b.width, b.height] }
        return [r(document.querySelector('[data-secondary-slot]')), r((window as unknown as { __nav: Element }).__nav)]
      })
      slot.forEach((v, i) => expect(Math.abs(v - nav[i]), `${name}: sobre o lugar reservado pela tela`).toBeLessThanOrEqual(1))
    }
    expect(await page.evaluate(() => (window as unknown as { __moved: string[] }).__moved), 'nenhuma transição de tela passou por ele').toEqual([])
    expect(errors).toEqual([])
  })
})

test.describe('item 6: todo botão principal leva adiante como o "Começar" do Hoje', () => {
  test('o "Começar" do Aprender (ponto de partida): a mesma pressão e a mesma saída subindo, com a próxima tela subindo', async ({ page }) => {
    const errors = await open(page, '/#/', empty)
    await settle(page)
    await record(page)
    // a referência: o "Começar" do Hoje
    const hojeButton = main(page).getByRole('region', { name: 'Agora' }).getByRole('link', { name: /^Começar: / })
    await expect(hojeButton).toBeVisible()
    const pressed = async (button: Locator) => {
      const c = center(await box(button))
      await page.mouse.move(c.x, c.y)
      await page.mouse.down()
      await expect.poll(() => button.evaluate((el) => getComputedStyle(el).scale)).toBe('0.97')
      const look = await button.evaluate((el) => ({ scale: getComputedStyle(el).scale, filter: getComputedStyle(el).filter }))
      return look
    }
    const reference = await pressed(hojeButton)
    await page.mouse.up()
    await expect(page).toHaveURL(/#\/estudar\//)
    await settle(page)
    const hoje = await recorded(page)
    const hojeExit = hoje.find((r) => r.frames.at(-1)?.transform === 'translateY(-6px)')!
    const hojeEnter = hoje.find((r) => r.id === 'page-enter')!
    expect(hojeExit, 'o Hoje sobe esmaecendo').toBeDefined()
    // o "Começar" do Aprender › Habilidades
    await page.goto('/#/aprender?ver=habilidades')
    const start = main(page).getByRole('link', { name: 'Começar', exact: true })
    await expect(start).toBeVisible()
    await settle(page)
    await resetRecord(page)
    expect(await pressed(start), 'a mesma pressão').toEqual(reference)
    await page.mouse.up()
    await expect(title(page, /Ponto de partida/)).toBeVisible()
    await settle(page)
    const aprender = await recorded(page)
    const exit = aprender.find((r) => r.id === 'page-exit')!
    const enter = aprender.find((r) => r.id === 'page-enter')!
    expect([exit.frames.at(-1)!.transform, exit.frames.at(-1)!.opacity, exit.duration], 'a mesma saída do Hoje').toEqual([hojeExit.frames.at(-1)!.transform, hojeExit.frames.at(-1)!.opacity, hojeExit.duration])
    expect([enter.frames[0].transform, enter.duration], 'a mesma entrada, subindo').toEqual([hojeEnter.frames[0].transform, hojeEnter.duration])
    expect(enter.frames[0].transform).toBe('translateY(8px)')
    expect(errors).toEqual([])
  })
})

test.describe('menos movimento (prefers-reduced-motion), nos caminhos novos', () => {
  test.use({ reducedMotion: 'reduce' })

  test('bolha, troca de aba, seletor Hoje/Semana, accordion, setas e botão principal: tudo no lugar, sem animação', async ({ page }) => {
    const errors = await open(page)
    await expect(tab(page, 'Hoje')).toBeVisible()
    await record(page)
    // segurar a bolha: não cresce
    const hoje = center(await box(tab(page, 'Hoje')))
    await page.mouse.move(hoje.x, hoje.y)
    await page.mouse.down()
    await page.mouse.up()
    await expectIndicatorOver(tab(page, 'Hoje'))
    // trocar de aba, Hoje ⇄ Semana, abrir um grupo do Treinar e um expansível com seta
    await tab(page, 'Treinar').click()
    await expect(title(page, 'Banco olímpico')).toBeVisible()
    const summary = page.locator('section[aria-labelledby="atlas-heading"] > ul > li > details:not([open]) > summary').first()
    await summary.click()
    const rotate = await summary.locator('[data-expand-chevron]').evaluate((el) => parseFloat(getComputedStyle(el).transitionDuration))
    expect(rotate, 'a seta vira na hora').toBeLessThan(0.001)
    await tab(page, 'Hoje').click()
    await main(page).getByRole('navigation', { name: 'Visualização' }).getByRole('link', { name: 'Semana' }).click()
    await expect(title(page, 'Semana')).toBeVisible()
    await page.goto('/#/aprender?ver=habilidades')
    await main(page).getByRole('link', { name: 'Começar', exact: true }).click()
    await expect(title(page, /Ponto de partida/)).toBeVisible()
    await main(page).getByRole('button', { name: /^Refinar por habilidade/ }).first().click()
    const ids = (await recorded(page)).map((r) => r.id || 'sem id')
    expect(ids, 'nenhuma animação: bolha, saída, entrada, indicador, accordion').toEqual([])
    expect(errors).toEqual([])
  })
})
