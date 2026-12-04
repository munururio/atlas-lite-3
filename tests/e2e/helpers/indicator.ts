import { expect, type Locator } from '@playwright/test'

/**
 * A checagem geométrica do indicador deslizante (components/SlidingIndicator), a MESMA em todos os specs (revisão do
 * Codex r2): o indicador do recipiente do segmento está sobre a forma acesa dele — posição E tamanho (largura e altura),
 * ±1 px —, visível de verdade (opacidade 1, `visibility: visible`, exibido) e com a cor pedida.
 */
export const indicatorOver = (segment: Locator) =>
  segment.evaluate((el) => {
    // o recipiente é o ancestral que tem o indicador como filho direto
    let container: Element | null = el.parentElement
    while (container && !container.querySelector(':scope > [data-sliding-indicator]')) container = container.parentElement
    const indicator = container!.querySelector<HTMLElement>(':scope > [data-sliding-indicator]')!
    const shape = (el.querySelector('[data-pill]') ?? el).getBoundingClientRect()
    const box = indicator.getBoundingClientRect()
    const style = getComputedStyle(indicator)
    return {
      delta: Math.max(Math.abs(box.left - shape.left), Math.abs(box.top - shape.top), Math.abs(box.width - shape.width), Math.abs(box.height - shape.height)),
      opacity: style.opacity,
      visibility: style.visibility,
      display: style.display,
      color: style.backgroundColor,
    }
  })

export async function expectIndicatorOver(segment: Locator, color = 'rgb(255, 122, 51)') {
  await expect.poll(async () => (await indicatorOver(segment)).delta, { message: 'o indicador sobre a forma acesa (posição, largura e altura)' }).toBeLessThanOrEqual(1)
  const { opacity, visibility, display, color: painted } = await indicatorOver(segment)
  expect({ opacity, visibility, display: display === 'none' ? 'none' : 'shown', color: painted }, 'visível e com a cor do indicador').toEqual({ opacity: '1', visibility: 'visible', display: 'shown', color })
}
