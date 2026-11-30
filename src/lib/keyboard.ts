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

/** quanto da altura de layout precisa estar coberto para contar como teclado aberto (um teclado tem bem mais que isso) */
const KEYBOARD_MIN = 150

/** A altura de layout: a janela, que o teclado sobreposto não muda. */
const layoutHeight = () => Math.max(window.innerHeight, document.documentElement.clientHeight)

/** Quanto da altura de layout a área visível não mostra (o teclado sobreposto), já descontado o zoom de pinça. */
export function keyboardInset(): number {
  const viewport = window.visualViewport
  if (!viewport) return 0
  return Math.max(0, layoutHeight() - viewport.height * viewport.scale)
}

const focusedField = () => touchFirst() && isEditable(document.activeElement)

let editing = false
const listeners = new Set<() => void>()

function update() {
  const next = focusedField() && keyboardInset() > KEYBOARD_MIN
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

/** folga entre o bloco do campo e a borda da área visível (o teclado, embaixo) */
const REVEAL_MARGIN = 12

/**
 * Quando a área visível muda com um campo focado (o teclado abriu ou fechou), traz de volta à vista o bloco do campo:
 * o `[data-keep-visible]` ou o formulário em volta (o campo e o botão "Conferir", por exemplo), ou só o campo se o bloco
 * não couber. À vista quer dizer dentro da área visível, acima do teclado sobreposto (que a página não sabe que está lá:
 * para ela, a janela não mudou). Só a rolagem mínima, sem animação.
 */
export function useKeepFocusedVisible() {
  useEffect(() => {
    const viewport = window.visualViewport
    let timer = 0
    const reveal = () => {
      const field = document.activeElement
      if (!touchFirst() || !isEditable(field)) return
      const top = viewport?.offsetTop ?? 0
      const available = viewport?.height ?? window.innerHeight
      const block = field.closest<HTMLElement>('[data-keep-visible], form') ?? field
      const target = block.getBoundingClientRect().height <= available * 0.8 ? block : field
      // primeiro dentro da janela (e de qualquer recipiente com rolagem), depois acima do teclado
      target.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      const rect = target.getBoundingClientRect()
      const bottom = top + available - REVEAL_MARGIN
      if (rect.bottom > bottom) window.scrollBy({ top: rect.bottom - bottom, behavior: 'instant' })
      else if (rect.top < top + REVEAL_MARGIN) window.scrollBy({ top: rect.top - top - REVEAL_MARGIN, behavior: 'instant' })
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
