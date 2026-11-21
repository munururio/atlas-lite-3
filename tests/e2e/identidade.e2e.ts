import { expect, test, type Page } from '@playwright/test'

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
  expect(await bar.getByRole('link', { name: 'Hoje' }).locator('span').first().evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(255, 122, 51)')
  // sem rolagem horizontal com o mascote na borda do cartão
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})

test('foco visível: âmbar no fundo escuro e tinta dentro do cartão claro', async ({ page }) => {
  await openToday(page)
  const outline = (name: string) => page.getByRole('link', { name }).first().evaluate((el) => {
    const s = getComputedStyle(el)
    return { color: s.outlineColor, width: s.outlineWidth, style: s.outlineStyle }
  })
  const progresso = page.getByRole('link', { name: 'Progresso' })
  await progresso.focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  await expect(progresso).toBeFocused()
  // poll: transition-colors também anima a cor do contorno (150 ms)
  await expect.poll(() => outline('Progresso')).toEqual({ color: AMBER, width: '3px', style: 'solid' })

  // "Só problemas hoje" fica no cartão claro: o anel ali é escuro (o âmbar sumiria no pêssego)
  const onlyProblems = page.getByRole('button', { name: 'Só problemas hoje' })
  await onlyProblems.focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  await expect(onlyProblems).toBeFocused()
  await expect.poll(() => onlyProblems.evaluate((el) => ({ color: getComputedStyle(el).outlineColor, width: getComputedStyle(el).outlineWidth }))).toEqual({ color: INK, width: '3px' })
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
