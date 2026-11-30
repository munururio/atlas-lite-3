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

/*
 * A altura cheia (sem teclado) de cada orientação. Girar a tela troca largura por altura: a altura cheia de uma orientação
 * acompanha a largura da outra, que o teclado não muda. Então cada orientação guarda uma âncora, a altura cheia medida
 * nela e a largura que a outra orientação tinha naquele momento. A referência de agora é essa altura mais quanto a largura
 * da outra mudou desde então, para mais ou para menos: a janela cresceu ou encolheu (tela dividida, dobrável, modo de
 * janela), inclusive com o teclado aberto. A diferença das barras do navegador e do sistema fica na âncora, medida.
 */
interface Anchor {
  height: number
  /** a largura da outra orientação quando a altura foi medida (indefinida enquanto a outra não foi vista) */
  otherWidth?: number
}
// a largura atual de cada orientação já vista (o teclado não a muda) e a âncora da altura cheia de cada uma
const widths = new Map<string, number>()
const anchors = new Map<string, Anchor>()
// o último estado do teclado, e a menor altura vista numa orientação ainda sem âncora, enquanto o teclado segue aberto
// (ou fechando) nela: a primeira visita a ela, com o teclado aberto
let lastOpen = false
let unanchored: { key: string; floor: number } | null = null

const otherOf = (key: string) => (key === 'portrait' ? 'landscape' : 'portrait')

/** A altura cheia de agora numa orientação com âncora (ver acima). */
function reference(key: string, anchor: Anchor): number {
  const otherWidth = widths.get(otherOf(key))
  return anchor.otherWidth === undefined || otherWidth === undefined ? anchor.height : anchor.height + otherWidth - anchor.otherWidth
}

const anchorAt = (key: string, height: number) => anchors.set(key, { height, otherWidth: widths.get(otherOf(key)) })

/** Registra a largura de agora; na primeira vez nesta orientação, ela completa a âncora da outra, se faltava. */
function noteWidth(key: string, width: number) {
  if (!widths.has(key)) {
    const other = anchors.get(otherOf(key))
    if (other && other.otherWidth === undefined) other.otherWidth = width
  }
  widths.set(key, width)
}

function keyboardOpen(): boolean {
  const height = window.visualViewport?.height ?? window.innerHeight
  const key = orientation()
  noteWidth(key, window.visualViewport?.width ?? window.innerWidth)
  const anchor = anchors.get(key)
  if (!anchor && lastOpen) {
    // girou a tela com o teclado aberto (ou fechando), para uma orientação ainda sem âncora. Se a altura de agora já é a
    // cheia esperada (a largura da outra orientação, com a folga para as barras), ela vira a âncora: o teclado fechou no
    // mesmo passo da rotação. Senão, ela pode estar reduzida e não vira âncora: o teclado conta como aberto até a área
    // visível crescer o bastante (aí ela vira a âncora) ou ficar estável sem campo focado (ver `settledUnfocused`)
    const full = widths.get(otherOf(key))
    const floor = unanchored?.key === key ? Math.min(unanchored.floor, height) : height
    if ((full !== undefined && height >= full - KEYBOARD_MIN) || height - floor > KEYBOARD_MIN) {
      anchorAt(key, height)
      unanchored = null
      return (lastOpen = false)
    }
    unanchored = { key, floor }
    return (lastOpen = true)
  }
  unanchored = null
  // uma área visível maior que a referência: a referência estava baixa, e a altura de agora é a cheia
  if (!anchor || height > reference(key, anchor)) {
    anchorAt(key, height)
    return (lastOpen = false)
  }
  return (lastOpen = reference(key, anchor) - height > KEYBOARD_MIN)
}

const focusedField = () => touchFirst() && isEditable(document.activeElement)

function update() {
  const focused = focusedField()
  const open = keyboardOpen()
  const next = focused && open
  window.clearTimeout(settling)
  if (!focused) settling = window.setTimeout(settledUnfocused, SETTLED_MS)
  if (next === editing) return
  editing = next
  listeners.forEach((listener) => listener())
}

/** quanto a área visível fica sem mudar, sem campo focado, para valer como a altura cheia (o teclado já fechou) */
const SETTLED_MS = 1000
let settling = 0
/**
 * Sem campo focado, o teclado fecha. Mas ele anima ao fechar: a área visível logo depois de o campo perder o foco ainda
 * é a reduzida, e não pode virar a altura cheia. Passado um instante sem mudança de tamanho e ainda sem campo focado, a
 * área visível é a cheia: vira a âncora desta orientação, para mais ou para menos (a janela pode ter encolhido desde a
 * última medida, e uma altura que a janela não tem mais não pode esconder a barra com o teclado fechado).
 */
function settledUnfocused() {
  if (focusedField()) return
  const key = orientation()
  noteWidth(key, window.visualViewport?.width ?? window.innerWidth)
  anchorAt(key, window.visualViewport?.height ?? window.innerHeight)
  if (unanchored?.key === key) unanchored = null
  lastOpen = false
}

// a saída do foco chega antes da entrada no próximo campo: espera um instante para não piscar entre dois campos
let pending = 0
const settle = () => {
  window.clearTimeout(pending)
  pending = window.setTimeout(update, 0)
}

/**
 * Cada mudança de tamanho, na hora em que chega (o cálculo de "editando" espera um instante, e dois tamanhos seguidos
 * virariam um só): numa orientação já vista, a largura atual fica registrada, para uma rotação logo em seguida usar a
 * largura certa; e uma área visível acima da referência já vira a âncora.
 */
const onResize = () => {
  const key = orientation()
  if (widths.has(key)) {
    noteWidth(key, window.visualViewport?.width ?? window.innerWidth)
    const anchor = anchors.get(key)
    const height = window.visualViewport?.height ?? window.innerHeight
    if (anchor && height > reference(key, anchor)) anchorAt(key, height)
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
      window.clearTimeout(settling)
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
