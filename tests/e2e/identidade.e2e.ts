import { expect, test, type Locator, type Page } from '@playwright/test'

/** A pílula acesa da barra: a cor do indicador deslizante e se ele está sobre o ícone da aba (o `[data-pill]`). */
const pillUnder = (tab: Locator) =>
  tab.evaluate((link) => {
    const indicator = link.parentElement!.querySelector<HTMLElement>('[data-sliding-indicator]')!
    const icon = link.querySelector<HTMLElement>('[data-pill]')!.getBoundingClientRect()
    const pill = indicator.getBoundingClientRect()
    const over = Math.abs(pill.left - icon.left) < 1 && Math.abs(pill.top - icon.top) < 1 && Math.abs(pill.width - icon.width) < 1 && Number(getComputedStyle(indicator).opacity) === 1
    return { color: getComputedStyle(indicator).backgroundColor, over }
  })

// PR1b: a identidade aplicada (noite índigo, cartão claro, Sora, foco visível) e o respeito a menos movimento.
const NIGHT = 'rgb(23, 20, 42)'
const AMBER = 'rgb(255, 201, 74)'
const INK = 'rgb(27, 23, 48)'

async function openToday(page: Page) {
  await page.clock.setFixedTime(new Date('2026-10-21T10:00:00'))
  await page.goto('/#/')
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await expect(page.getByText('Sessão de hoje · obrigatória').first()).toBeVisible()
}

const mascot = (page: Page) => page.locator('img.mascot-hop')

test('tema escuro: theme-color, color-scheme, fundo e a fonte Sora carregada', async ({ page }) => {
  await openToday(page)
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#17142A')
  await expect(page.locator('meta[name="color-scheme"]')).toHaveAttribute('content', 'dark')
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(NIGHT)
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe('dark')
  // uma família só: o texto e os títulos usam Sora, e o arquivo dela chegou
  expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toMatch(/^"?Sora Variable"?/)
  await expect.poll(() => page.evaluate(async () => { await document.fonts.ready; return document.fonts.check('700 16px "Sora Variable"') })).toBe(true)
  // o mascote é decoração: fora da árvore de acessibilidade, sem texto alternativo
  await expect(mascot(page)).toHaveCount(1)
  await expect(mascot(page)).toHaveAttribute('alt', '')
  expect(await mascot(page).evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true)
  // barra flutuante: uma aba acesa só, com a pílula brasa atrás do ícone (texto escuro, 6,67:1)
  const bar = page.getByRole('navigation', { name: 'Principal' }).last()
  await expect(bar.locator('a[data-active="true"]')).toHaveCount(1)
  await expect(bar.getByRole('link', { name: 'Hoje' })).toHaveAttribute('data-active', 'true')
  // substituição declarada (PR3 do APK, rodada 2): a pílula brasa é o indicador deslizante da barra, sobre o ícone da
  // aba acesa (antes, o fundo do próprio ícone)
  expect(await pillUnder(bar.getByRole('link', { name: 'Hoje' }))).toEqual({ color: 'rgb(255, 122, 51)', over: true })
  // sem rolagem horizontal com o mascote na borda do cartão
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})

test('foco visível: âmbar no fundo escuro e tinta dentro do cartão claro', async ({ page }) => {
  await openToday(page)
  const evolution = page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Evolução', exact: true })
  const outline = () => evolution.evaluate((el) => {
    const s = getComputedStyle(el)
    return { color: s.outlineColor, width: s.outlineWidth, style: s.outlineStyle }
  })
  await evolution.focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  await expect(evolution).toBeFocused()
  // poll: transition-colors também anima a cor do contorno (150 ms)
  await expect.poll(outline).toEqual({ color: AMBER, width: '3px', style: 'solid' })

  // dentro do cartão claro o anel é escuro (o âmbar sumiria no pêssego). PR3: "Só problemas hoje" saiu do cartão claro
  // (foi para o roteiro, escuro); o controle do cartão claro agora é o botão principal do bloco "Agora"
  const main = page.getByRole('region', { name: 'Agora' }).getByRole('link', { name: /^Começar: / })
  await main.focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  await expect(main).toBeFocused()
  await expect.poll(() => main.evaluate((el) => ({ color: getComputedStyle(el).outlineColor, width: getComputedStyle(el).outlineWidth }))).toEqual({ color: INK, width: '3px' })
  // e no roteiro (fundo escuro) o mesmo controle de antes volta a ter o anel âmbar
  await page.getByRole('button', { name: /^Ver o roteiro/ }).click()
  const onlyProblems = page.getByRole('button', { name: 'Só problemas hoje' })
  await onlyProblems.focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  await expect(onlyProblems).toBeFocused()
  await expect.poll(() => onlyProblems.evaluate((el) => ({ color: getComputedStyle(el).outlineColor, width: getComputedStyle(el).outlineWidth }))).toEqual({ color: AMBER, width: '3px' })
})

test.describe('com menos movimento (prefers-reduced-motion: reduce)', () => {
  test.use({ reducedMotion: 'reduce' })

  test('nada se move: o mascote não pula e as animações e transições ficam instantâneas', async ({ page }) => {
    await openToday(page)
    expect(await mascot(page).evaluate((el) => getComputedStyle(el).animationName)).toBe('none')
    // a entrada da tela (animate-rise) e qualquer outra animação viram 0,01 ms
    const durations = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('main *, nav *')].flatMap((el) => {
        const s = getComputedStyle(el)
        return [s.animationDuration, s.transitionDuration].flatMap((v) => v.split(',').map((d) => parseFloat(d) * (d.trim().endsWith('ms') ? 1 : 1000)))
      }),
    )
    expect(Math.max(...durations)).toBeLessThanOrEqual(0.02)
    await expect.poll(() => page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length)).toBe(0)
  })
})

test.describe('sem preferência de movimento', () => {
  test.use({ reducedMotion: 'no-preference' })

  test('o mascote chega com um pulo curto (o teste acima mede algo real)', async ({ page }) => {
    await openToday(page)
    expect(await mascot(page).evaluate((el) => getComputedStyle(el).animationName)).toBe('mascot-hop')
    expect(await mascot(page).evaluate((el) => getComputedStyle(el).animationDuration)).toBe('0.7s')
  })
})

test('destinos ativos e pílula sem diferenciar maiúsculas, como o roteador', async ({ page }) => {
  await openToday(page)
  const bar = page.getByRole('navigation', { name: 'Principal' }).last()
  for (const [path, name] of [['/#/TREINAR', 'Treinar'], ['/#/APRENDER', 'Aprender'], ['/#/Evolucao', 'Evolução']]) {
    await page.goto(path)
    const tab = bar.getByRole('link', { name })
    await expect(tab, `${path}: a tela abre e o roteador marca a aba`).toHaveAttribute('aria-current', 'page')
    await expect(tab, `${path}: a aba fica acesa`).toHaveAttribute('data-active', 'true')
    await expect(bar.locator('a[data-active="true"]'), `${path}: só uma aba acesa`).toHaveCount(1)
    // poll: a pílula desliza até a aba (substituição declarada, rodada 2: o indicador deslizante, e não o fundo do ícone)
    await expect.poll(() => pillUnder(tab), `${path}: com a pílula`).toEqual({ color: 'rgb(255, 122, 51)', over: true })
  }
  const secondary = page.getByRole('navigation', { name: 'Acesso secundário' })
  for (const path of ['/#/AGENDA', '/#/Agenda']) {
    await page.goto(path)
    const agenda = secondary.getByRole('link', { name: 'Agenda', exact: true })
    await expect(agenda, `${path}: a tela abre e o roteador marca o acesso`).toHaveAttribute('aria-current', 'page')
    await expect(agenda, `${path}: Agenda fica ativa`).toHaveAttribute('data-active', 'true')
    await expect(secondary.locator('a[data-active="true"]'), `${path}: só um acesso secundário ativo`).toHaveCount(1)
  }
})

test('Semana: o dia indisponível não é atenuado; o interruptor e o rótulo continuam com contraste', async ({ page }) => {
  await openToday(page)
  await page.goto('/#/semana')
  const toggle = page.getByRole('switch', { name: /: disponível$/ }).last()
  const name = (await toggle.getAttribute('aria-label'))!.replace(': disponível', '')
  await toggle.click()
  const off = page.getByRole('switch', { name: `${name}: indisponível` })
  await expect(off).toHaveAttribute('aria-checked', 'false')
  await expect(off).toHaveText('Indisponível')
  // nenhum ancestral com opacidade: o rótulo fica em 7,02:1 e a borda do trilho em 5,34:1 sobre o fundo (tabela do contraste)
  await page.mouse.move(0, 0) // sem o ponteiro em cima (hover clareia o rótulo)
  const look = () => off.evaluate((el) => {
    let opacity = 1
    for (let n: Element | null = el; n; n = n.parentElement) opacity *= Number(getComputedStyle(n).opacity)
    const card = el.closest('li')!
    return {
      opacity,
      card: getComputedStyle(card).backgroundColor,
      border: getComputedStyle(card).borderStyle,
      label: getComputedStyle(el).color,
      track: getComputedStyle(el.querySelector('span')!).borderColor,
    }
  })
  // poll: as cores do trilho e do rótulo têm transição curta
  await expect.poll(look).toEqual({ opacity: 1, card: NIGHT, border: 'dashed', label: 'rgb(164, 157, 198)', track: 'rgb(142, 134, 184)' })
})

test('Hoje: com nenhuma atividade feita, a barra de progresso fica vazia', async ({ page }) => {
  await openToday(page)
  await expect(page.getByText(/^\d+ atividades pela frente$/).first()).toBeVisible()
  const bar = page.getByRole('region', { name: 'Roteiro de hoje' }).getByRole('progressbar', { name: 'Progresso da sessão de hoje' })
  await expect(bar).toHaveCount(1)
  await expect(bar.locator(':scope > div')).toHaveCSS('width', '0px')
})
