import { expect, test, type Page } from '@playwright/test'

// PR3 do APK, rodada 4: o recolher de todo expansível anima (a parte à vista recolhe a curva inteira, e o que fecha só
// fecha no fim), o conteúdo não reaparece no fim do recolher (o "flick"), e o acesso secundário (agenda, configurações)
// fica na mesma posição em todas as abas.
const NOW = new Date('2026-10-21T10:00:00')
const BEFORE = '2026-10-19T12:00:00.000Z'
const empty = { version: 1, records: {}, reviews: [], moduleOrigins: {}, customModules: [], customItems: [], settings: {} }
const knowledge = { declared: { 'cnt.pfc': { level: 'uso', at: BEFORE } }, flags: {}, watchedModules: {}, keepUnPractice: true }

const main = (page: Page) => page.getByRole('main')

async function open(page: Page, url: string, state: object = empty) {
  await page.clock.setFixedTime(NOW)
  await page.addInitScript((state) => {
    if (localStorage.getItem('pr3-r4-seeded')) return
    localStorage.setItem('pr3-r4-seeded', '1')
    localStorage.setItem('atlas.state.v1', JSON.stringify(state))
  }, state)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(url)
  return errors
}

const settle = (page: Page) =>
  page.evaluate(() => Promise.all(document.getAnimations().filter((a) => Number.isFinite(Number(a.effect?.getComputedTiming().endTime))).map((a) => a.finished.catch(() => undefined))))

/** Um celular modesto: o React leva mais tempo para comitar o fechamento, o que deixava o "flick" à mostra. */
async function slowCpu(page: Page, rate = 4) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate })
}

interface Frame {
  /** quando o quadro foi desenhado (ms, `performance.now()` na página) */
  t: number
  /** a altura do expansível no quadro (0: fora da tela, já fechado) */
  height: number
  /** a opacidade do conteúdo no quadro */
  opacity: number
  /** o expansível ainda aberto no quadro (`<details>.open`, ou o conteúdo ainda no documento e visível) */
  open: boolean
}

/**
 * Grava, NA PÁGINA, cada quadro de agora em diante: a altura do expansível que `selector` acha (um `<details>`, ou o
 * bloco do accordion) e a opacidade de `content` (o que reapareceria no flick). Lido na página e não por leituras avulsas
 * do teste: no CI, o clique e cada leitura levam 60–250 ms, mais que a animação toda.
 */
const recordFrames = (page: Page, selector: string, content: string, count = 60) =>
  page.evaluate(
    ({ selector, content, count }) => {
      const w = window as unknown as { __frames: Frame[]; __finishes: { height: number; to: number; visible: boolean; ran: number }[]; __hooked?: boolean }
      w.__frames = []
      w.__finishes = []
      // o flick, sem depender de em que quadro o React comita: no instante em que um recolher termina (o evento `finish`,
      // antes de qualquer renderização que viria depois), o conteúdo ainda à vista não pode estar mais alto que o fim da
      // animação — se a animação não segura o fim, ele já voltou à altura inteira, e o quadro seguinte o desenha assim
      if (!w.__hooked) {
        w.__hooked = true
        const animate = Element.prototype.animate
        Element.prototype.animate = function (this: Element, keyframes, options) {
          const animation = animate.call(this, keyframes, options)
          const frames = Array.isArray(keyframes) ? keyframes : []
          const [from, to] = [parseFloat(String(frames[0]?.height)), parseFloat(String(frames.at(-1)?.height))]
          if (typeof options === 'object' && options.id === 'collapse' && to < from) {
            const el = this as HTMLElement
            const started = performance.now()
            animation.addEventListener('finish', () => {
              const visible = el.isConnected && el.getClientRects().length > 0 && !el.closest('details:not([open]), [hidden]')
              w.__finishes.push({ height: el.getBoundingClientRect().height, to, visible, ran: performance.now() - started })
            })
          }
          return animation
        }
      }
      const tick = () => {
        const el = document.querySelector<HTMLElement>(selector)
        const body = document.querySelector<HTMLElement>(content)
        // dentro de um <details> fechado, o conteúdo não é desenhado (mesmo com caixa no layout)
        const shown = !!body && body.getClientRects().length > 0 && !(el instanceof HTMLDetailsElement && !el.open)
        w.__frames.push({
          t: performance.now(),
          height: el ? el.getBoundingClientRect().height : 0,
          opacity: shown ? Number(getComputedStyle(body!).opacity) : 0,
          open: el instanceof HTMLDetailsElement ? el.open : shown,
        })
        if (w.__frames.length < count) requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    },
    { selector, content, count },
  )
const frames = async (page: Page, count = 60) => {
  await expect.poll(() => page.evaluate(() => (window as unknown as { __frames: unknown[] }).__frames.length), { timeout: 10_000 }).toBe(count)
  const finishes = await page.evaluate(() => (window as unknown as { __finishes: { height: number; to: number; visible: boolean; ran: number }[] }).__finishes)
  expect(finishes.length, 'o recolher terminou (o fim foi observado)').toBeGreaterThanOrEqual(1)
  for (const f of finishes) {
    expect(f.visible && f.height > f.to + 1, `no fim do recolher, o conteúdo não volta (${Math.round(f.height)} px à vista, o fim era ${f.to} px)`).toBe(false)
    // a animação do recolher correu de verdade, pelo relógio da página (sem depender de quantos quadros a máquina desenha)
    expect(f.ran, `o recolher durou a animação (≥ ${MIN_CLOSE_MS} ms dos 200 ms)`).toBeGreaterThanOrEqual(MIN_CLOSE_MS)
  }
  return page.evaluate(() => (window as unknown as { __frames: Frame[] }).__frames)
}

/** O recolher dura 200 ms (COLLAPSE_CLOSE): exige-se pelo menos 150 ms — folga de um quadro lento, longe de "na hora". */
const MIN_CLOSE_MS = 150

/**
 * O recolher, quadro a quadro: começa aberto, anima (quadros no meio do caminho, ainda aberto em todos, por pelo menos
 * 150 ms entre o último quadro aberto por inteiro e o primeiro fechado), nunca volta a crescer nem a reaparecer (sem
 * flick) e termina fechado.
 *
 * A exigência de animação é por TEMPO, e não por quantidade de quadros (CI da rodada 4): uma máquina lenta (o runner do
 * CI, com a CPU 4× mais lenta por cima) desenha poucos quadros em 200 ms — ali vieram 2 no meio do caminho, os dois
 * abertos —, e contar ≥ 4 media a máquina, não o produto. Fechar na hora continua reprovado: daria 0 quadros no meio do
 * caminho e uma animação de ~0 ms.
 */
function expectAnimatedClose(recorded: Frame[], name: string, viewport: number) {
  const start = recorded[0]
  const end = recorded.at(-1)!
  expect(start.open, `${name}: aberto antes do toque`).toBe(true)
  expect(end.open, `${name}: fechado no fim`).toBe(false)
  // do primeiro quadro que mudou em diante
  const first = recorded.findIndex((f) => Math.abs(f.height - start.height) > 0.5)
  expect(first, `${name}: o recolher começou`).toBeGreaterThan(0)
  const closing = recorded.slice(first)
  const middle = closing.filter((f) => f.height > end.height + 4 && f.height < start.height - 4)
  expect(middle.length, `${name}: recolhe aos poucos (quadros no meio do caminho)`).toBeGreaterThanOrEqual(2)
  expect(middle.every((f) => f.open), `${name}: aberto em todo quadro do recolher (só fecha no fim)`).toBe(true)
  // quanto o recolher levou na tela: do último quadro ainda aberto por inteiro ao primeiro já fechado
  const closedAt = closing.findIndex((f) => !f.open)
  expect(closedAt, `${name}: fecha dentro da gravação, depois do meio do caminho`).toBeGreaterThan(0)
  expect(closing.slice(0, closedAt).every((f) => f.open), `${name}: aberto até o quadro em que fecha`).toBe(true)
  const elapsed = closing[closedAt].t - recorded[first - 1].t
  expect(elapsed, `${name}: o recolher leva o tempo da animação (≥ ${MIN_CLOSE_MS} ms), não fecha na hora`).toBeGreaterThanOrEqual(MIN_CLOSE_MS)
  // a parte à vista recolhe a curva inteira: o primeiro quadro do recolher já não passa da tela (o que está abaixo da
  // borda sai sem ninguém ver), e ainda há bastante a recolher dali
  expect(closing[0].height, `${name}: só a parte à vista anima`).toBeLessThanOrEqual(viewport + 40)
  // sem flick: a altura e a opacidade do conteúdo nunca voltam a subir até fechar
  for (let i = 1; i < closing.length; i++) {
    expect(closing[i].height, `${name}: quadro ${first + i}, o conteúdo não reaparece (altura)`).toBeLessThanOrEqual(closing[i - 1].height + 0.5)
    expect(closing[i].opacity, `${name}: quadro ${first + i}, o conteúdo não reaparece (opacidade)`).toBeLessThanOrEqual(closing[i - 1].opacity + 0.01)
  }
}

test.describe('rodada 4: recolher animado em todo expansível, sem o conteúdo reaparecer', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
  })

  test('o roteiro de hoje (o accordion original) recolhe animado e não pisca no fim', async ({ page }) => {
    const errors = await open(page, '/#/')
    const button = main(page).locator('button[aria-controls="roteiro-lista"]').first()
    await expect(button).toBeVisible()
    await slowCpu(page)
    await button.click()
    await expect(button).toHaveAttribute('aria-expanded', 'true')
    await settle(page)
    await recordFrames(page, '[data-collapse]:has(#roteiro-lista)', '#roteiro-lista')
    await button.click()
    await expect(button).toHaveAttribute('aria-expanded', 'false')
    expectAnimatedClose(await frames(page), 'roteiro', 844)
    await expect(page.locator('#roteiro-lista')).toHaveCount(0)
    expect(errors).toEqual([])
  })

  test('um grupo do Treinar (<details>) recolhe animado: aberto até o fim, a parte à vista recolhe, sem piscar', async ({ page }) => {
    const errors = await open(page, '/#/treinar')
    const closed = page.locator('section[aria-labelledby="atlas-heading"] > ul > li > details:not([open])').first()
    await expect(closed).toBeVisible()
    await settle(page)
    const id = await closed.evaluate((el) => (el.id ||= 'grupo-r4'))
    const details = page.locator(`#${id}`)
    const summary = details.locator(':scope > summary')
    await slowCpu(page)
    await summary.click()
    await expect.poll(() => details.evaluate((d) => (d as HTMLDetailsElement).open)).toBe(true)
    await settle(page)
    // o grupo é bem mais alto que a tela (dezenas de cartões): o caso em que o recolher parecia instantâneo
    expect(await details.evaluate((d) => d.getBoundingClientRect().height)).toBeGreaterThan(844)
    await recordFrames(page, `#${id}`, `#${id} > div`)
    await summary.click()
    const recorded = await frames(page)
    expectAnimatedClose(recorded, 'grupo do Treinar', 844)
    expect(await details.evaluate((d) => (d as HTMLDetailsElement).open)).toBe(false)
    // e o esmaecer próprio do <details> não fica desligado depois
    expect(await details.getAttribute('data-accordion-running')).toBeNull()
    expect(errors).toEqual([])
  })

  test('ponto de partida: "Refinar por habilidade" recolhe animado e não pisca', async ({ page }) => {
    const errors = await open(page, '/#/ponto-de-partida', { ...empty, knowledge })
    const button = main(page).getByRole('button', { name: /^Refinar por habilidade/ }).first()
    await expect(button).toBeVisible()
    const card = button.locator('xpath=ancestor::div[contains(@class, "rounded-card")][1]')
    const id = await card.evaluate((el) => (el.id ||= 'cartao-r4'))
    await slowCpu(page)
    await button.click()
    await expect(button).toHaveAttribute('aria-expanded', 'true')
    await settle(page)
    await button.scrollIntoViewIfNeeded()
    await recordFrames(page, `#${id} [data-collapse]`, `#${id} [data-collapse]`)
    await button.click()
    await expect(button).toHaveAttribute('aria-expanded', 'false')
    expectAnimatedClose(await frames(page), 'Refinar por habilidade', 844)
    expect(errors).toEqual([])
  })

  test('Semana: "Mostrar menos" recolhe a lista animada até a prévia, sem os itens a mais reaparecerem', async ({ page }) => {
    await open(page, '/#/semana')
    const more = main(page).getByRole('button', { name: /^\+\d+ atividades$/ }).first()
    await expect(more).toBeVisible()
    const id = await more.locator('xpath=preceding-sibling::ul[1]').evaluate((el) => (el.id ||= 'lista-r4'))
    const list = page.locator(`#${id}`)
    const preview = await list.locator(':scope > li').count()
    await slowCpu(page)
    await more.click()
    await expect.poll(() => list.locator(':scope > li').count()).toBeGreaterThan(preview)
    await settle(page)
    await page.evaluate(() => {
      const w = window as unknown as { __list: [number, number, number][] }
      w.__list = []
    })
    await page.evaluate((id) => {
      const w = window as unknown as { __list: [number, number, number][] }
      const tick = () => {
        const el = document.getElementById(id)!
        w.__list.push([el.getBoundingClientRect().height, el.children.length, performance.now()])
        if (w.__list.length < 60) requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    }, id)
    await recordFrames(page, `#${id}`, `#${id}`)
    await main(page).getByRole('button', { name: 'Mostrar menos' }).first().click()
    // o fim do recolher (o mesmo cheque do flick dos outros expansíveis)
    await frames(page)
    await expect.poll(() => page.evaluate(() => (window as unknown as { __list: unknown[] }).__list.length), { timeout: 10_000 }).toBe(60)
    const recorded = await page.evaluate(() => (window as unknown as { __list: [number, number, number][] }).__list)
    const [start, end] = [recorded[0][0], recorded.at(-1)![0]]
    expect(recorded.at(-1)![1], 'no fim, só a prévia').toBe(preview)
    // por tempo, como nos outros: ≥ 2 quadros no meio do caminho e ≥ 150 ms do último quadro inteiro ao primeiro na prévia
    const middle = recorded.filter(([h]) => h > end + 4 && h < start - 4)
    expect(middle.length, 'recolhe aos poucos').toBeGreaterThanOrEqual(2)
    const began = recorded.findIndex(([h]) => h < start - 0.5)
    const ended = recorded.findIndex(([h], i) => i >= began && h <= end + 0.5)
    expect(began, 'o recolher começou').toBeGreaterThan(0)
    expect(recorded[ended][2] - recorded[began - 1][2], `o recolher leva o tempo da animação (≥ ${MIN_CLOSE_MS} ms)`).toBeGreaterThanOrEqual(MIN_CLOSE_MS)
    for (let i = 1; i < recorded.length; i++) expect(recorded[i][0], `quadro ${i}: a lista não volta a crescer`).toBeLessThanOrEqual(recorded[i - 1][0] + 0.5)
  })

  test.describe('com menos movimento', () => {
    test.use({ reducedMotion: 'reduce' })

    test('recolher fecha na hora, sem animação nenhuma (roteiro e grupo do Treinar)', async ({ page }) => {
      await open(page, '/#/')
      const button = main(page).locator('button[aria-controls="roteiro-lista"]').first()
      await button.click()
      await expect(page.locator('#roteiro-lista')).toBeVisible()
      await button.click()
      await expect(page.locator('#roteiro-lista')).toHaveCount(0)
      expect(await page.evaluate(() => document.getAnimations().filter((a) => (a as Animation & { id: string }).id === 'collapse').length)).toBe(0)

      await page.goto('/#/treinar')
      const first = page.locator('section[aria-labelledby="atlas-heading"] > ul > li > details:not([open])').first()
      await expect(first).toBeVisible()
      const id = await first.evaluate((el) => (el.id ||= 'grupo-r4-rm'))
      const summary = page.locator(`#${id} > summary`)
      await summary.click()
      await expect(page.locator(`#${id}`)).toHaveJSProperty('open', true)
      await summary.click()
      // na hora: já fechado na leitura seguinte, sem o accordion (as transições de CSS ficam em 0,01 ms pela regra global)
      expect(
        await page.locator(`#${id}`).evaluate((d) => [(d as HTMLDetailsElement).open, d.getAnimations({ subtree: true }).filter((a) => (a as Animation & { id: string }).id === 'collapse').length]),
      ).toEqual([false, 0])
    })
  })
})

test.describe('rodada 4: agenda e configurações na mesma posição em todas as abas', () => {
  /** onde está o acesso secundário visível (e o lugar que a tela reservou para ele) */
  const position = (page: Page) =>
    page.evaluate(() => {
      const nav = [...document.querySelectorAll<HTMLElement>('nav[aria-label="Acesso secundário"]')].find((n) => n.offsetParent !== null)!
      const slot = document.querySelector('[data-secondary-slot]')!
      const [a, b] = [nav.getBoundingClientRect(), slot.getBoundingClientRect()]
      return { nav: [a.left, a.top + scrollY, a.width, a.height], slot: [b.left, b.top + scrollY] }
    })
  const title = (page: Page) => main(page).getByRole('heading', { level: 1 }).first()

  test('Hoje, Semana, Treinar, Aprender (as duas vistas), Evolução, Agenda e Configurações: os ícones no mesmo ponto, ao pixel', async ({ page }) => {
    const errors = await open(page, '/#/', { ...empty, knowledge })
    await expect(title(page)).toBeVisible()
    await settle(page)
    const reference = await position(page)
    for (const url of ['/#/semana', '/#/treinar', '/#/aprender', '/#/aprender?ver=habilidades', '/#/evolucao', '/#/agenda', '/#/configuracoes']) {
      await page.goto(url)
      await expect(title(page)).toBeVisible()
      await page.evaluate(() => window.scrollTo(0, 0))
      await settle(page)
      const now = await position(page)
      now.nav.forEach((v, i) => expect(Math.abs(v - reference.nav[i]), `${url}: o acesso no mesmo ponto que na Hoje (${['x', 'y', 'largura', 'altura'][i]})`).toBeLessThanOrEqual(0.5))
      now.slot.forEach((v, i) => expect(Math.abs(v - now.nav[i]), `${url}: sobre o lugar reservado pela tela`).toBeLessThanOrEqual(0.5))
    }
    expect(errors).toEqual([])
  })

  test('trocando de aba pela barra: o acesso não se move nem um quadro (nada de deslizar 6 px no Aprender)', async ({ page }) => {
    await open(page, '/#/', { ...empty, knowledge })
    await expect(title(page)).toBeVisible()
    await settle(page)
    await page.evaluate(() => {
      const w = window as unknown as { __tops: number[]; __stop: boolean }
      w.__tops = []
      w.__stop = false
      const tick = () => {
        const nav = [...document.querySelectorAll<HTMLElement>('nav[aria-label="Acesso secundário"]')].find((n) => n.offsetParent !== null)
        if (nav) w.__tops.push(nav.getBoundingClientRect().top)
        if (!w.__stop) requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
    const bar = page.getByRole('navigation', { name: 'Principal' }).last()
    for (const [tab, heading] of [['Aprender', 'Aprender'], ['Treinar', 'Banco olímpico'], ['Aprender', 'Aprender'], ['Evolução', 'Progresso'], ['Hoje', /./]] as const) {
      await bar.getByRole('link', { name: tab, exact: true }).click()
      await expect(main(page).getByRole('heading', { level: 1, name: heading }).first()).toBeVisible()
      await settle(page)
    }
    const tops = await page.evaluate(() => {
      const w = window as unknown as { __tops: number[]; __stop: boolean }
      w.__stop = true
      return w.__tops
    })
    expect(tops.length).toBeGreaterThan(10)
    expect(Math.max(...tops) - Math.min(...tops), 'a altura dos ícones nunca muda').toBeLessThanOrEqual(0.5)
  })
})

