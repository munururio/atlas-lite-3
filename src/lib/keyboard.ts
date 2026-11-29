import { useEffect, useSyncExternalStore } from 'react'

/*
 * Teclado virtual (PR5b). Num aparelho de toque, enquanto um campo de texto tem o foco, o teclado está (ou vai estar)
 * aberto: a barra de baixo e os rodapés fixos (resolução, aula) saem do caminho, para não cobrirem o campo nem o botão
 * de ação quando o navegador encolhe a área visível; e o bloco do campo (o campo e o botão dele) volta à vista quando a
 * área visível muda de tamanho. No computador (ponteiro fino) nada disso acontece: não há teclado na tela.
 */

const EDITABLE =
  'input:not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]):not([type="color"]), textarea, [contenteditable=""], [contenteditable="true"]'

/** Um campo que abre o teclado ao receber o foco. */
export function isEditable(element: Element | null): element is HTMLElement {
  return element instanceof HTMLElement && element.matches(EDITABLE) && !(element as HTMLInputElement).readOnly && !(element as HTMLInputElement).disabled
}

const touchFirst = () => typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches

let editing = false
const listeners = new Set<() => void>()

function update() {
  const next = touchFirst() && isEditable(document.activeElement)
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
  }
  listeners.add(listener)
  update()
  return () => {
    listeners.delete(listener)
    if (!listeners.size) {
      document.removeEventListener('focusin', settle)
      document.removeEventListener('focusout', settle)
    }
  }
}

/** Um campo de texto tem o foco num aparelho de toque (o teclado virtual está, ou vai estar, aberto). */
export function useEditing(): boolean {
  return useSyncExternalStore(subscribe, () => editing, () => false)
}

/**
 * Quando a área visível muda com um campo focado (o teclado abriu ou fechou), traz de volta à vista o bloco do campo:
 * o `[data-keep-visible]` ou o formulário em volta (o campo e o botão "Conferir", por exemplo), ou só o campo se o bloco
 * não couber. Só a rolagem mínima (`nearest`), sem animação.
 */
export function useKeepFocusedVisible() {
  useEffect(() => {
    const viewport = window.visualViewport
    let timer = 0
    const reveal = () => {
      const field = document.activeElement
      if (!touchFirst() || !isEditable(field)) return
      const block = field.closest<HTMLElement>('[data-keep-visible], form') ?? field
      const available = viewport?.height ?? window.innerHeight
      const target = block.getBoundingClientRect().height <= available * 0.8 ? block : field
      target.scrollIntoView({ block: 'nearest', inline: 'nearest' })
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
