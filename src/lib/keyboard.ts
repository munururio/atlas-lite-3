import { useEffect, useSyncExternalStore } from 'react'

/*
 * Teclado virtual (PR5b). Num aparelho de toque, com um campo de texto focado e o teclado aberto, a barra de baixo e os
 * rodapés fixos (resolução, aula) saem do caminho, para não cobrirem o campo nem o botão de ação; com o teclado fechado,
 * eles voltam, mesmo com o campo ainda focado. E o bloco do campo (o campo e o botão dele) volta à vista quando a área
 * visível muda de tamanho. No computador (ponteiro fino) nada disso acontece: não há teclado na tela.
 *
 * Como saber se o teclado está aberto: o app declara `interactive-widget=resizes-visual` (index.html), o padrão do Chrome
 * no Android. Nesse modo o teclado se sobrepõe à página: ele encolhe só a área visível (`visualViewport`), e a altura de
 * layout (a janela) fica como está. A parte da altura de layout que a área visível não mostra é o teclado. Girar a tela,
 * mudar o tamanho da janela (tela dividida, dobrável, modo de janela) ou as barras do navegador mudam as duas alturas
 * juntas, e não contam como teclado; o zoom de pinça encolhe a área visível na mesma proporção da escala, e a escala o
 * desconta. Sem estado guardado, sem relógio: cada leitura decide sozinha.
 */

const EDITABLE =
  'input:not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]):not([type="color"]), textarea, [contenteditable=""], [contenteditable="true"]'

/** Um campo que abre o teclado ao receber o foco. */
export function isEditable(element: Element | null): element is HTMLElement {
  return element instanceof HTMLElement && element.matches(EDITABLE) && !(element as HTMLInputElement).readOnly && !(element as HTMLInputElement).disabled
}

const touchFirst = () => typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches

/**
 * Quanto da altura de layout precisa estar coberto para o teclado contar como aberto; abaixo disso, ele conta como fechado
 * (sem o foco, conta como fechado na hora). No modo `resizes-visual`, nada além do teclado cobre a área visível (barras
 * do navegador, rotação e janela mudam as duas alturas juntas): abaixo do corte ficam só a linha de sugestões de um
 * teclado físico, a barra de acessórios e arredondamentos. Um teclado, mesmo compacto, cobre bem mais. Um corte só, sem
 * faixa em que a barra possa piscar: um teclado compacto abrindo, encolhendo ou reabrindo no foco de volta segue aberto.
 */
const KEYBOARD_MIN = 60

/** A altura de layout: a janela, que o teclado sobreposto não muda. */
const layoutHeight = () => Math.max(window.innerHeight, document.documentElement.clientHeight)

/** Quanto da altura de layout a área visível não mostra (o teclado sobreposto), já descontado o zoom de pinça. */
/**
 * A altura cheia da área visível (sem teclado) como o Chromium a calcula: a altura de layout vezes o inverso da escala,
 * em ponto flutuante de 32 bits. Com zoom, ela tem um erro de alguns centésimos de milésimo (932 a 125% dá 745,6000366,
 * não 745,6): a altura visível que o navegador devolve tem o mesmo erro, e a diferença entre as duas fica exata.
 * Conferido em 390×844 e 430×932, a 100, 125, 150, 175 e 200%. Num motor que calcule de outro jeito, sobra um erro da
 * ordem de 10⁻⁵ px.
 */
const fullVisibleHeight = (scale: number) => Math.fround(layoutHeight() * Math.fround(1 / scale))

/**
 * Quanto da altura de layout a área visível não mostra (o teclado sobreposto), em pixels de layout, já descontado o zoom
 * de pinça (a escala). Em vez de arredondar a medida (o que só muda de lugar a borda em que ela oscila), o erro do zoom é
 * cancelado na origem (ver `fullVisibleHeight`): a mesma cobertura dá a mesma medida em qualquer zoom.
 */
export function keyboardInset(): number {
  const viewport = window.visualViewport
  if (!viewport) return 0
  return Math.max(0, (fullVisibleHeight(viewport.scale) - viewport.height) * viewport.scale)
}

const focusedField = () => touchFirst() && isEditable(document.activeElement)

let editing = false
const listeners = new Set<() => void>()

/**
 * A cobertura em pixels inteiros, metade para cima. A medida (ver `keyboardInset`) chega igual em qualquer zoom, a
 * menos de resíduos de cálculo da ordem de 10⁻¹³ px: o milionésimo de pixel os absorve. O corte e o `--keyboard-inset`
 * usam este mesmo valor.
 */
const wholePixels = (inset: number) => Math.floor(Math.round(inset * 1e6) / 1e6 + 0.5)

function update() {
  // o corte vale para o mesmo valor que vai para o `--keyboard-inset`
  const inset = wholePixels(keyboardInset())
  const next = focusedField() && inset >= KEYBOARD_MIN
  // o espaço que o teclado cobre, para quem rola (a página, um painel) poder trazer o último campo para acima dele
  document.documentElement.style.setProperty('--keyboard-inset', next ? `${inset}px` : '0px')
  if (next === editing) return
  editing = next
  listeners.forEach((listener) => listener())
}

// a saída do foco chega antes da entrada no próximo campo: espera um instante para não piscar entre dois campos
let pending = 0
const settle = () => {
  window.clearTimeout(pending)
  pending = window.setTimeout(update, 0)
}

function subscribe(listener: () => void) {
  if (!listeners.size) {
    document.addEventListener('focusin', settle)
    document.addEventListener('focusout', settle)
    // o teclado abre e fecha mudando a área visível; a janela, mudando a de layout (e as duas, numa rotação)
    window.visualViewport?.addEventListener('resize', settle)
    window.addEventListener('resize', settle)
  }
  listeners.add(listener)
  update()
  return () => {
    listeners.delete(listener)
    if (!listeners.size) {
      document.removeEventListener('focusin', settle)
      document.removeEventListener('focusout', settle)
      window.visualViewport?.removeEventListener('resize', settle)
      window.removeEventListener('resize', settle)
    }
  }
}

/** Num aparelho de toque, um campo de texto tem o foco e o teclado virtual está aberto. */
export function useEditing(): boolean {
  return useSyncExternalStore(subscribe, () => editing, () => false)
}

/** a folga desejada entre o bloco do campo e as bordas do que está à vista (menor, se o bloco só couber assim) */
const REVEAL_MARGIN = 8

/** O recipiente com rolagem própria mais próximo (um painel, um diálogo); sem nenhum, quem rola é a página. */
function scrollingParent(element: HTMLElement): HTMLElement | null {
  for (let node = element.parentElement; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node)
    if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight) return node
  }
  return null
}

/**
 * Quando a área visível muda com um campo focado (o teclado abriu ou fechou), traz o bloco do campo para o que está à
 * vista de verdade: a área visível acima do teclado sobreposto (que a página não sabe que está lá: para ela, a janela
 * não mudou), e dentro do recipiente com rolagem própria, se o campo estiver num (um painel). O bloco é o
 * `[data-keep-visible]` ou o formulário em volta (o campo e o botão "Conferir", por exemplo), quando ele cabe inteiro
 * no que está à vista; senão, só o campo. Rola quem contém o campo (o painel, ou a página), nunca a página atrás de um
 * painel, e só o mínimo, sem animação.
 */
export function useKeepFocusedVisible() {
  useEffect(() => {
    const viewport = window.visualViewport
    let timer = 0
    const reveal = () => {
      const field = document.activeElement
      if (!touchFirst() || !isEditable(field)) return
      const container = scrollingParent(field)
      const bounds = container?.getBoundingClientRect()
      const top = viewport?.offsetTop ?? 0
      // o que está à vista: a área visível acima do teclado, e dentro do painel, se houver um
      const visibleTop = Math.max(top, bounds?.top ?? -Infinity)
      const visibleBottom = Math.min(top + (viewport?.height ?? window.innerHeight), bounds?.bottom ?? Infinity)
      const block = field.closest<HTMLElement>('[data-keep-visible], form')
      const space = visibleBottom - visibleTop
      const fits = block && (!container || container.contains(block)) && block.getBoundingClientRect().height <= space
      const rect = (fits ? block : field).getBoundingClientRect()
      // a folga nas bordas sai da sobra: até REVEAL_MARGIN, sem deixar de caber por causa dela
      const margin = Math.max(0, Math.min(REVEAL_MARGIN, (space - rect.height) / 2))
      // o fim do bloco acima do teclado; e, se não der as duas coisas, o começo dele à vista
      let delta = Math.max(0, rect.bottom - (visibleBottom - margin))
      if (rect.top - delta < visibleTop + margin) delta = rect.top - (visibleTop + margin)
      if (Math.abs(delta) < 1) return
      if (container) container.scrollBy({ top: delta, behavior: 'instant' })
      else window.scrollBy({ top: delta, behavior: 'instant' })
    }
    // o teclado anima: espera a área visível assentar antes de medir
    const later = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(reveal, 80)
    }
    viewport?.addEventListener('resize', later)
    window.addEventListener('resize', later)
    return () => {
      window.clearTimeout(timer)
      viewport?.removeEventListener('resize', later)
      window.removeEventListener('resize', later)
    }
  }, [])
}
