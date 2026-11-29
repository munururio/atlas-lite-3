import { useEffect, useSyncExternalStore } from 'react'

/*
 * Teclado virtual (PR5b). Num aparelho de toque, com um campo de texto focado e o teclado aberto (a área visível bem
 * menor que a maior já vista nesta largura), a barra de baixo e os rodapés fixos (resolução, aula) saem do caminho,
 * para não cobrirem o campo nem o botão de ação; o teclado fechado (a área visível de volta ao tamanho), eles voltam,
 * mesmo com o campo ainda focado. E o bloco do campo (o campo e o botão dele) volta à vista quando a área visível muda
 * de tamanho. No computador (ponteiro fino) nada disso acontece: não há teclado na tela.
 */

const EDITABLE =
  'input:not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]):not([type="color"]), textarea, [contenteditable=""], [contenteditable="true"]'

/** Um campo que abre o teclado ao receber o foco. */
export function isEditable(element: Element | null): element is HTMLElement {
  return element instanceof HTMLElement && element.matches(EDITABLE) && !(element as HTMLInputElement).readOnly && !(element as HTMLInputElement).disabled
}

const touchFirst = () => typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches

/** quanto a área visível precisa encolher para contar como teclado aberto (um teclado tem bem mais que isso) */
const KEYBOARD_MIN = 150

let editing = false
const listeners = new Set<() => void>()

// a maior altura visível já vista nesta largura: a referência de "teclado fechado" (girar a tela recomeça a conta)
let baseWidth = 0
let baseHeight = 0
function keyboardOpen(): boolean {
  const viewport = window.visualViewport
  const width = viewport?.width ?? window.innerWidth
  const height = viewport?.height ?? window.innerHeight
  if (Math.abs(width - baseWidth) > 1) {
    baseWidth = width
    baseHeight = height
  }
  baseHeight = Math.max(baseHeight, height)
  return baseHeight - height > KEYBOARD_MIN
}

function update() {
  const open = keyboardOpen()
  const next = touchFirst() && isEditable(document.activeElement) && open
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
    // o teclado abre e fecha mudando a área visível, com ou sem troca de foco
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
