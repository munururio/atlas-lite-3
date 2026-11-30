import { useEffect, useSyncExternalStore } from 'react'

/*
 * Teclado virtual (PR5b). Num aparelho de toque, com um campo de texto focado e o teclado aberto (a área visível bem
 * menor que a altura cheia desta orientação da tela), a barra de baixo e os rodapés fixos (resolução, aula) saem do caminho,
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

/**
 * A orientação da tela do aparelho, que o teclado não muda (ao contrário da área visível, que com o teclado aberto
 * pode ficar mais larga que alta). Sem a API de orientação, as medidas da tela, que o teclado também não muda.
 */
function orientation(): string {
  const type = window.screen?.orientation?.type
  if (type) return type.startsWith('portrait') ? 'portrait' : 'landscape'
  return (window.screen?.width ?? 0) <= (window.screen?.height ?? 0) ? 'portrait' : 'landscape'
}

// a maior altura visível já vista em cada orientação (a referência de "teclado fechado") e a largura atual dela. Mudar
// só a largura (com o teclado aberto, por exemplo) não reancora a referência na altura reduzida, mas atualiza a largura,
// que o teclado não muda e que estima a altura cheia da outra orientação
const base = new Map<string, { height: number; width: number }>()
// quanto a altura cheia de cada orientação fica abaixo da largura atual da outra (as barras do navegador e do sistema),
// medido sem campo focado, com o teclado certamente fechado. Sem medida ainda, zero (a folga de `KEYBOARD_MIN` cobre)
const bars = new Map<string, number>()
// o último estado do teclado, e a menor altura vista numa orientação ainda sem referência, enquanto o teclado segue
// aberto nela (a primeira visita a ela, com o teclado aberto)
let lastOpen = false
let unanchored: { key: string; floor: number } | null = null

const otherSide = (key: string) => {
  for (const [other, seen] of base) if (other !== key) return seen
  return undefined
}

/**
 * A altura cheia (sem teclado) esperada numa orientação com a configuração de agora: a largura atual da tela na outra
 * orientação, que o teclado não muda (girar troca largura por altura), menos as barras medidas nesta orientação. Serve
 * para a primeira visita a uma orientação e também para a volta a uma já vista, cuja altura registrada pode ter ficado
 * para trás (a janela mudou de tamanho desde então, com o teclado aberto, por exemplo).
 */
function expectedFull(key: string): number | undefined {
  const other = otherSide(key)
  return other && other.width - (bars.get(key) ?? 0)
}

function keyboardOpen(focused: boolean): boolean {
  const height = window.visualViewport?.height ?? window.innerHeight
  const width = window.visualViewport?.width ?? window.innerWidth
  const key = orientation()
  const known = base.get(key)
  if (known === undefined && focused && lastOpen) {
    // girou a tela com o teclado aberto, para uma orientação nunca vista. Se a altura de agora já é a cheia (o teclado
    // fechou no mesmo passo da rotação), ela vira a referência e o teclado está fechado. Senão, ela está reduzida e não
    // pode virar a referência: o teclado continua aberto até a área visível crescer o bastante (ele fechou: aí sim,
    // essa altura vira a referência) ou o campo perder o foco
    const full = expectedFull(key)
    const floor = unanchored?.key === key ? Math.min(unanchored.floor, height) : height
    if ((full !== undefined && height >= full - KEYBOARD_MIN) || height - floor > KEYBOARD_MIN) {
      base.set(key, { height, width })
      unanchored = null
      return (lastOpen = false)
    }
    unanchored = { key, floor }
    return (lastOpen = true)
  }
  unanchored = null
  // sem campo focado, o teclado está fechado: a altura de agora é a cheia, e mede as barras desta orientação
  const other = otherSide(key)
  if (!focused && other) bars.set(key, other.width - height)
  // a referência: a maior altura vista nesta orientação ou, se for maior, a altura cheia esperada com a largura atual
  // da outra (nunca abaixo da altura real sem teclado, mesmo que a registrada tenha ficado para trás)
  const reference = known ? Math.max(known.height, expectedFull(key) ?? 0) : height
  // a altura registrada só sobe (uma altura menor é o teclado); a largura acompanha sempre a atual, com ou sem teclado
  // aberto, para a estimativa de altura cheia numa rotação não usar uma largura que já mudou
  base.set(key, { height: Math.max(known?.height ?? 0, height), width })
  return (lastOpen = reference - height > KEYBOARD_MIN)
}

function update() {
  const focused = touchFirst() && isEditable(document.activeElement)
  const open = keyboardOpen(focused)
  const next = focused && open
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

/**
 * Cada mudança de tamanho, na hora em que chega (o cálculo de "editando" espera um instante, e dois tamanhos seguidos
 * virariam um só): a largura atual da orientação já conhecida fica registrada, para uma rotação logo em seguida estimar
 * a altura cheia pela largura certa. A altura de referência só sobe, como no cálculo.
 */
const onResize = () => {
  const known = base.get(orientation())
  if (known) {
    const height = window.visualViewport?.height ?? window.innerHeight
    const width = window.visualViewport?.width ?? window.innerWidth
    base.set(orientation(), { height: Math.max(known.height, height), width })
  }
  settle()
}

function subscribe(listener: () => void) {
  if (!listeners.size) {
    document.addEventListener('focusin', settle)
    document.addEventListener('focusout', settle)
    // o teclado abre e fecha mudando a área visível, com ou sem troca de foco
    window.visualViewport?.addEventListener('resize', onResize)
    window.addEventListener('resize', onResize)
  }
  listeners.add(listener)
  update()
  return () => {
    listeners.delete(listener)
    if (!listeners.size) {
      document.removeEventListener('focusin', settle)
      document.removeEventListener('focusout', settle)
      window.visualViewport?.removeEventListener('resize', onResize)
      window.removeEventListener('resize', onResize)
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
