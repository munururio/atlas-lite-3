import { expect, test, type Page } from '@playwright/test'

// PR3 do APK — transições nativas entre telas. O eixo horizontal é o da navegação: abrir um detalhe traz a tela da
// direita, voltar (o botão do app, o do sistema) traz a anterior da esquerda, as abas vêm do lado em que estão na barra;
// a aula entra pelo "Começar" do Hoje continuando a subida da saída dele; a questão aberta pelo cartão cresce dele. Tudo
// só em opacidade e transform, uma transição por vez, o palco sem receber toques enquanto se move, sem rolagem lateral,
// nada aplicado no fim, e nada disso para quem pediu menos movimento.
const NOW = new Date('2026-10-21T10:00:00')
const BEFORE = '2026-10-19T12:00:00.000Z'
const empty = { version: 1, records: {}, reviews: [], moduleOrigins: {}, customModules: [], customItems: [], settings: {} }
const knowledge = { declared: { 'cnt.pfc': { level: 'uso', at: BEFORE } }, flags: {}, watchedModules: {}, keepUnPractice: true }
const ACTION = /^(Começar|Continuar): /

const main = (page: Page) => page.getByRole('main')
const tab = (page: Page, name: string) => page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name, exact: true })
const title = (page: Page, name: string | RegExp) => main(page).getByRole('heading', { level: 1, name })
const listCards = (page: Page) => page.locator('section[aria-labelledby="atlas-heading"]').getByRole('link', { name: /^Resolver: / })

async function open(page: Page, url = '/#/', state: object = { ...empty, knowledge }) {
  await page.clock.setFixedTime(NOW)
  await page.addInitScript((state) => {
    if (localStorage.getItem('pr3-nativas-seeded')) return
    localStorage.setItem('pr3-nativas-seeded', '1')
    localStorage.setItem('atlas.state.v1', JSON.stringify(state))
  }, state)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(url)
  return errors
}

interface StageMotion {
  hash: string
  props: string[]
  from: string
  duration: number
}
interface Ghost {
  props: string[]
  frames: { top: number; left: number; width: number; height: number; opacity: number }[]
}
interface Seen {
  stage: StageMotion[]
  ghosts: Ghost[]
  /** quadros com o palco em movimento, e quantos deles deixariam um toque cair dentro do palco */
  moving: number
  movingHits: number
  /** quadros com rolagem lateral na página */
  overflow: number
  /** animações, em algum quadro, em elementos dentro da lista do Treinar */
  listAnimations: number
  /** a saída do Hoje (no `[data-today-root]`), com a URL em que ela começou */
  exits: { hash: string; from: string; to: string }[]
}

/** Registra, a cada quadro e desde já, o que as navegações seguintes fizerem no palco, no fantasma e na página. */
const record = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __nav: Seen }
    w.__nav = { stage: [], ghosts: [], moving: 0, movingHits: 0, overflow: 0, listAnimations: 0, exits: [] }
    const seen = new WeakSet<Animation>()
    const ghosts = new Map<Element, Ghost>()
    const propsOf = (effect: KeyframeEffect) =>
      [...new Set(effect.getKeyframes().flatMap((f) => Object.keys(f).filter((k) => !['offset', 'computedOffset', 'easing', 'composite'].includes(k))))].sort()
    const tick = () => {
      const stage = document.querySelector<HTMLElement>('[data-page-stage]')
      for (const a of stage?.getAnimations() ?? []) {
        if (seen.has(a)) continue
        seen.add(a)
        const effect = a.effect as KeyframeEffect
        w.__nav.stage.push({ hash: location.hash, props: propsOf(effect), from: String(effect.getKeyframes()[0]?.transform ?? 'none'), duration: Number(effect.getTiming().duration) })
      }
      for (const a of document.querySelector('[data-today-root]')?.getAnimations() ?? []) {
        if (seen.has(a)) continue
        seen.add(a)
        const frames = (a.effect as KeyframeEffect).getKeyframes()
        w.__nav.exits.push({ hash: location.hash, from: String(frames[0]?.transform ?? 'none'), to: String(frames.at(-1)?.transform ?? 'none') })
      }
      for (const el of document.querySelectorAll<HTMLElement>('[data-morph-ghost]')) {
        let ghost = ghosts.get(el)
        if (!ghost) {
          ghost = { props: el.getAnimations().flatMap((a) => propsOf(a.effect as KeyframeEffect)), frames: [] }
          ghosts.set(el, ghost)
          w.__nav.ghosts.push(ghost)
        }
        const r = el.getBoundingClientRect()
        ghost.frames.push({ top: r.top, left: r.left, width: r.width, height: r.height, opacity: Number(getComputedStyle(el).opacity) })
      }
      if (stage?.hasAttribute('data-page-moving')) {
        w.__nav.moving++
        // onde cairia um toque no meio da tela (e no meio do primeiro link do palco, se houver)
        const link = stage.querySelector('a, button')?.getBoundingClientRect()
        const points = [[innerWidth / 2, innerHeight / 2], ...(link ? [[link.left + link.width / 2, link.top + link.height / 2]] : [])]
        if (points.some(([x, y]) => stage.contains(document.elementFromPoint(x, y)))) w.__nav.movingHits++
      }
      const root = document.scrollingElement!
      if (root.scrollWidth > root.clientWidth) w.__nav.overflow++
      const list = document.querySelector('section[aria-labelledby="atlas-heading"]')
      if (list) w.__nav.listAnimations += document.getAnimations().filter((a) => list.contains((a.effect as KeyframeEffect | null)?.target ?? null)).length
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
const seen = (page: Page) => page.evaluate(() => (window as unknown as { __nav: Seen }).__nav)

/**
 * As transições do palco produzidas por uma navegação: espera (até um teto) uma na tela de destino e, passada a janela
 * da transição, devolve todas as que vieram desde a marca (nenhuma em outra tela).
 */
async function motionsOf(page: Page, navigate: () => Promise<unknown>, destination: RegExp) {
  const mark = (await seen(page)).stage.length
  await navigate()
  await expect.poll(async () => (await seen(page)).stage.slice(mark).filter((m) => destination.test(m.hash)).length, { message: `uma transição para ${destination}`, timeout: 4000 }).toBeGreaterThan(0)
  await page.waitForTimeout(400)
  const all = (await seen(page)).stage.slice(mark)
  expect(all.filter((m) => !destination.test(m.hash)), 'nenhuma transição em outra tela').toEqual([])
  return all
}

/** Terminada a transição: nada aplicado no palco, nem toque bloqueado, nem fantasma sobrando. */
async function settled(page: Page) {
  const stage = page.locator('[data-page-stage]')
  await expect.poll(() => stage.evaluate((el) => el.getAnimations().length)).toBe(0)
  expect(await stage.evaluate((el) => getComputedStyle(el).transform)).toBe('none')
  expect(await stage.evaluate((el) => getComputedStyle(el).opacity)).toBe('1')
  expect(await stage.getAttribute('data-page-moving'), 'o palco volta a receber toques').toBeNull()
  await expect(page.locator('[data-morph-ghost]')).toHaveCount(0)
}

const slideX = (from: string) => {
  const match = /^translateX\((-?\d+(?:\.\d+)?)px\)$/.exec(from)
  expect(match, `só um deslize horizontal: "${from}"`).not.toBeNull()
  return Number(match![1])
}

test('abas: cada uma vem do lado em que está na barra, com um deslize curto e só horizontal', async ({ page }) => {
  const errors = await open(page)
  await expect(page.getByRole('region', { name: /^(Agora|Em andamento)$/ })).toBeVisible()
  // cada aba uma vez, para as telas sob demanda já terem chegado
  for (const [name, heading] of [['Treinar', 'Banco olímpico'], ['Aprender', 'Aprender'], ['Evolução', 'Progresso'], ['Hoje', /./]] as const) {
    await tab(page, name).click()
    await expect(title(page, heading).first()).toBeVisible()
  }
  await settled(page)
  await record(page)
  const toEvolucao = await motionsOf(page, () => tab(page, 'Evolução').click(), /^#\/evolucao$/)
  expect(toEvolucao).toHaveLength(1)
  expect(toEvolucao[0].props).toEqual(['opacity', 'transform'])
  expect(toEvolucao[0].duration).toBeLessThanOrEqual(250)
  const right = slideX(toEvolucao[0].from)
  expect(right, 'Hoje → Evolução: a aba à direita entra da direita').toBeGreaterThan(0)
  expect(right).toBeLessThanOrEqual(20)
  await settled(page)

  const toTreinar = await motionsOf(page, () => tab(page, 'Treinar').click(), /^#\/treinar$/)
  expect(toTreinar).toHaveLength(1)
  expect(slideX(toTreinar[0].from), 'Evolução → Treinar: a aba à esquerda entra da esquerda, o mesmo deslize').toBe(-right)
  await settled(page)

  const s = await seen(page)
  expect(s.moving, 'o palco ficou um tempo sem receber toques').toBeGreaterThan(0)
  expect(s.movingHits, 'nenhum toque cairia na tela que desliza').toBe(0)
  expect(s.overflow, 'nenhum quadro com rolagem lateral').toBe(0)
  expect(errors).toEqual([])
})

test('abrir um detalhe vem da direita; Voltar (do sistema e do app) volta da esquerda; Avançar vai de novo para a direita', async ({ page }) => {
  const errors = await open(page, '/#/aprender')
  await expect(title(page, 'Aprender')).toBeVisible()
  // a abertura do app (`first`) termina antes de gravar: só contam as transições das navegações abaixo
  await settled(page)
  await record(page)
  const library = main(page).getByRole('link', { name: 'Biblioteca' })

  const enter = await motionsOf(page, async () => {
    await library.click()
    await expect(page).toHaveURL(/#\/aprender\/biblioteca$/)
  }, /^#\/aprender\/biblioteca$/)
  expect(enter).toHaveLength(1)
  expect(enter[0].props).toEqual(['opacity', 'transform'])
  expect(enter[0].duration).toBeLessThanOrEqual(250)
  const distance = slideX(enter[0].from)
  expect(distance, 'abrir: da direita').toBeGreaterThan(0)
  expect(distance).toBeLessThanOrEqual(40)
  await settled(page)

  // o Voltar do sistema (o do Android, o do navegador): o mesmo caminho ao contrário
  const systemBack = await motionsOf(page, async () => {
    await page.goBack()
    await expect(title(page, 'Aprender')).toBeVisible()
  }, /^#\/aprender$/)
  expect(systemBack).toHaveLength(1)
  expect(slideX(systemBack[0].from), 'voltar: da esquerda').toBe(-distance)
  await settled(page)

  // o Avançar do navegador é uma ida, não uma volta
  const forward = await motionsOf(page, async () => {
    await page.goForward()
    await expect(page).toHaveURL(/#\/aprender\/biblioteca$/)
  }, /^#\/aprender\/biblioteca$/)
  expect(slideX(forward[0].from), 'avançar: da direita').toBe(distance)
  await settled(page)

  // o Voltar do app: igual ao do sistema
  const appBack = await motionsOf(page, async () => {
    await main(page).getByRole('button', { name: 'Voltar', exact: true }).click()
    await expect(title(page, 'Aprender')).toBeVisible()
  }, /^#\/aprender$/)
  expect(appBack).toHaveLength(1)
  expect(slideX(appBack[0].from)).toBe(-distance)
  await settled(page)

  const s = await seen(page)
  expect(s.moving).toBeGreaterThan(0)
  expect(s.movingHits, 'durante a entrada, nenhum toque cai na tela que desliza (8ª rodada)').toBe(0)
  expect(s.overflow, 'nenhum quadro com rolagem lateral').toBe(0)
  expect(errors).toEqual([])
})

test('Voltar sem tela anterior no histórico (o app aberto direto no detalhe) também volta da esquerda', async ({ page }) => {
  await open(page, '/#/aprender/biblioteca')
  await expect(main(page).getByRole('button', { name: 'Voltar', exact: true })).toBeVisible()
  await settled(page)
  await record(page)
  const back = await motionsOf(page, async () => {
    await main(page).getByRole('button', { name: 'Voltar', exact: true }).click()
    await expect(title(page, 'Aprender')).toBeVisible()
  }, /^#\/aprender$/)
  expect(back).toHaveLength(1)
  expect(slideX(back[0].from), 'troca a tela no lugar, mas com a transição de voltar').toBeLessThan(0)
  await settled(page)
})

test('a questão aberta pelo cartão do Treinar cresce dele até o cabeçalho; o palco só esmaece por baixo', async ({ page }) => {
  const errors = await open(page, '/#/treinar?busca=vestibular', empty)
  const cards = listCards(page)
  await expect(cards.first()).toBeVisible()
  const link = cards.nth(1)
  await link.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await page.waitForTimeout(300)
  await settled(page)
  const card = link.locator('xpath=ancestor::*[@data-morph-source][1]')
  const from = (await card.boundingBox())!
  const label = (await link.getAttribute('aria-label'))!.replace(/^Resolver: /, '')
  await record(page)

  const motions = await motionsOf(page, async () => {
    await link.click()
    await expect(page.getByRole('region', { name: label, exact: true })).toBeVisible()
  }, /^#\/treinar\/[^?]+$/)
  expect(motions).toHaveLength(1)
  expect(motions[0].props, 'o palco só esmaece: quem se move é o cartão').toEqual(['opacity'])
  await settled(page)

  const header = page.locator('[data-morph-target]')
  const to = (await header.boundingBox())!
  const { ghosts, overflow } = await seen(page)
  expect(ghosts, 'um fantasma do cartão, um só').toHaveLength(1)
  const [ghost] = ghosts
  expect(ghost.props, 'só transform e opacidade').toEqual(['opacity', 'transform'])
  expect(ghost.frames.length).toBeGreaterThan(2)
  const first = ghost.frames[0]
  const last = ghost.frames.at(-1)!
  const near = (a: { top: number; left: number; width: number; height: number }, b: { y: number; x: number; width: number; height: number }, tolerance: number) =>
    Math.max(Math.abs(a.top - b.y), Math.abs(a.left - b.x), Math.abs(a.width - b.width), Math.abs(a.height - b.height)) <= tolerance
  expect(near(first, from, 24), `começa no cartão: ${JSON.stringify(first)} × ${JSON.stringify(from)}`).toBe(true)
  expect(near(last, to, 24), `termina no cabeçalho: ${JSON.stringify(last)} × ${JSON.stringify(to)}`).toBe(true)
  expect(first.opacity).toBe(1)
  expect(overflow).toBe(0)
  expect(errors).toEqual([])
})

test('"Começar" no Hoje: a tela sobe esmaecendo e a aula entra continuando a subida', async ({ page }) => {
  const errors = await open(page)
  const start = main(page).getByRole('button', { name: ACTION }).or(main(page).getByRole('link', { name: ACTION }))
  await expect(start).toBeVisible()
  // a entrada escalonada do Hoje termina antes do toque
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => Number.isFinite(Number(a.effect?.getComputedTiming().endTime))).map((a) => a.finished)))
  await settled(page)
  await record(page)
  const motions = await motionsOf(page, () => start.click(), /^#\/(treinar|estudar)\//)
  expect(motions).toHaveLength(1)
  expect(motions[0].props).toEqual(['opacity', 'transform'])
  expect(motions[0].from, 'a aula sobe 8 px, como a entrada do Hoje').toBe('translateY(8px)')
  const { exits } = await seen(page)
  expect(exits, 'a saída do Hoje, uma vez, ainda no Hoje').toEqual([{ hash: '#/', from: 'none', to: 'translateY(-6px)' }])
  await settled(page)
  expect(errors).toEqual([])
})

test('Treinar com a lista inteira (341 problemas): a troca de aba anima só o palco, nenhum cartão da lista', async ({ page }) => {
  await open(page, '/#/', empty)
  const problems = page.locator('[data-problem-id]')
  await tab(page, 'Treinar').click()
  await expect(title(page, 'Banco olímpico')).toBeVisible()
  await expect.poll(() => problems.count()).toBeGreaterThan(300)
  await tab(page, 'Hoje').click()
  await expect(page.getByRole('navigation', { name: 'Visualização' })).toBeVisible()
  await settled(page)
  await record(page)
  const motions = await motionsOf(page, async () => {
    await tab(page, 'Treinar').click()
    await expect(title(page, 'Banco olímpico')).toBeVisible()
  }, /^#\/treinar$/)
  expect(motions, 'uma transição só, no palco inteiro').toHaveLength(1)
  await settled(page)
  expect(await problems.count()).toBeGreaterThan(300)
  const s = await seen(page)
  expect(s.listAnimations, 'nenhuma animação dentro da lista').toBe(0)
  expect(s.overflow).toBe(0)
  // cada cartão leva só um atributo para o crescimento da questão (um ouvinte só, no documento)
  expect(await page.locator('[data-morph-source]').count()).toBe(await problems.count())
})

test.describe('menos movimento (prefers-reduced-motion)', () => {
  test.use({ reducedMotion: 'reduce' })

  test('nenhuma transição nem fantasma, e o palco nunca deixa de receber toques: abas, detalhe, voltar, cartão e "Começar"', async ({ page }) => {
    const errors = await open(page)
    const start = main(page).getByRole('button', { name: ACTION }).or(main(page).getByRole('link', { name: ACTION }))
    await expect(start).toBeVisible()
    await record(page)
    await start.click()
    await expect(page).toHaveURL(/#\/(treinar|estudar)\//)
    await page.goBack()
    await expect(start).toBeVisible()
    await tab(page, 'Evolução').click()
    await expect(title(page, 'Progresso')).toBeVisible()
    await tab(page, 'Aprender').click()
    await main(page).getByRole('link', { name: 'Biblioteca' }).click()
    await main(page).getByRole('button', { name: 'Voltar', exact: true }).click()
    await expect(title(page, 'Aprender')).toBeVisible()
    await tab(page, 'Treinar').click()
    await page.getByRole('searchbox', { name: 'Buscar problema' }).fill('vestibular')
    await listCards(page).first().click()
    await expect(page.locator('[data-morph-target]')).toBeVisible()
    await page.waitForTimeout(300)
    const s = await seen(page)
    expect(s.stage, 'nenhuma transição de tela').toEqual([])
    expect(s.ghosts, 'nenhum fantasma').toEqual([])
    expect(s.exits, 'nenhuma saída animada').toEqual([])
    expect(s.moving, 'o palco nunca bloqueia toques').toBe(0)
    expect(errors).toEqual([])
  })
})
