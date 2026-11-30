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
 * O teclado é uma máquina de três estados, decidida pela área visível e pelo foco:
 * - `closed`: fechado. A área visível é a altura cheia da orientação: se ela encolhe longe de um gesto de teclado, foi a
 *   janela (tela dividida, outro modo de janela), e a altura cheia acompanha. Perto de um gesto de teclado (o foco
 *   entrando num campo, um toque no campo já focado, o teclado acabando de fechar com o foco), uma queda de mais de
 *   `KEYBOARD_MIN` é o teclado abrindo: `open`. Uma queda menor, aí, é o teclado ainda subindo: a altura cheia não muda;
 * - `open`: aberto. A área visível volta perto da altura cheia: `closed`. O campo perde o foco: `closing`;
 * - `closing`: o campo perdeu o foco com o teclado aberto, e ele anima ao fechar. Só a área visível de volta perto da
 *   altura cheia o dá por fechado (sem relógio): até lá, nada é medido como altura cheia, e o foco voltando a um campo
 *   com a área ainda reduzida é o teclado aberto.
 * Girar a tela não abre teclado: com ele fechado, uma queda na rotação é a janela.
 *
 * A altura cheia de cada orientação: medida nela com o teclado fechado (sobe na hora, quando a área visível passa dela;
 * desce com o teclado fechado e longe de um gesto de teclado). Girar troca largura por altura: a largura de uma
 * orientação, que o teclado não muda, mudando enquanto se está nela (a janela mudou, inclusive com o teclado aberto),
 * muda a altura cheia da outra na mesma medida. Só a mudança vista dentro da orientação conta: a diferença de largura
 * entre uma visita e outra já está na altura medida na outra orientação, e contá-la de novo seria aplicar duas vezes a
 * mesma mudança de tamanho.
 */
type Keyboard = 'closed' | 'open' | 'closing'
let keyboard: Keyboard = 'closed'
/** depois de um gesto de teclado, quanto tempo uma queda da área visível ainda conta como o teclado abrindo */
const KEYBOARD_GESTURE_MS = 2000
let gestureAt = -Infinity
// a altura cheia e a largura atual de cada orientação já vista
const full = new Map<string, number>()
const widths = new Map<string, number>()
// a orientação da última largura registrada e a da última decisão (para reconhecer uma rotação)
let widthKey: string | undefined
let lastKey: string | undefined
// a menor altura vista numa orientação ainda sem altura cheia, com o teclado aberto (ou fechando) nela
let floor: { key: string; height: number } | null = null

const otherOf = (key: string) => (key === 'portrait' ? 'landscape' : 'portrait')
const viewportSize = () => ({
  height: window.visualViewport?.height ?? window.innerHeight,
  width: window.visualViewport?.width ?? window.innerWidth,
})
const focusedField = () => touchFirst() && isEditable(document.activeElement)
const gesture = () => {
  gestureAt = performance.now()
}

/**
 * A folga para as barras do navegador e do sistema na primeira visita a uma orientação, quando a altura cheia é estimada
 * pela largura da outra (as barras ainda não medidas). No lado curto (a altura em paisagem), as barras pesam bem mais:
 * até um terço dele. Um teclado em paisagem cobre bem mais que isso.
 */
const allowance = (key: string, estimate: number) => Math.max(KEYBOARD_MIN, estimate * (key === 'landscape' ? 1 / 3 : 0.15))

/** A largura de agora; se mudou dentro da mesma orientação, a altura cheia da outra muda na mesma medida. */
function trackWidth(key: string, width: number) {
  const before = widths.get(key)
  if (key === widthKey && before !== undefined && before !== width) {
    const other = full.get(otherOf(key))
    if (other !== undefined) full.set(otherOf(key), other + width - before)
  }
  widths.set(key, width)
  widthKey = key
}

/** O teclado fechou; com o campo ainda focado, ele pode reabrir logo (um gesto de teclado). */
function closed(focused: boolean): false {
  keyboard = 'closed'
  if (focused) gesture()
  return false
}

/** Se o teclado está aberto (ou fechando), atualizando o estado e a altura cheia. */
function keyboardOpen(focused: boolean): boolean {
  const { height, width } = viewportSize()
  const key = orientation()
  trackWidth(key, width)
  const rotated = lastKey !== undefined && key !== lastKey
  lastKey = key
  const known = full.get(key)

  if (known === undefined) {
    floor = floor?.key === key ? floor : null
    if (keyboard === 'closed') {
      full.set(key, height)
      return false
    }
    // a primeira visita a esta orientação com o teclado aberto (ou fechando): a altura cheia esperada é a largura da
    // outra orientação, com a folga para as barras. Chegando a ela, ou crescendo bastante desde a menor altura vista
    // aqui, o teclado fechou e esta altura é a cheia; senão, o teclado continua aberto
    const estimate = widths.get(otherOf(key))
    const low = Math.min(floor?.height ?? height, height)
    if ((estimate !== undefined && height >= estimate - allowance(key, estimate)) || height - low > KEYBOARD_MIN) {
      full.set(key, height)
      floor = null
      return closed(focused)
    }
    floor = { key, height: low }
    keyboard = focused ? 'open' : 'closing'
    return true
  }

  floor = null
  // uma área visível maior que a altura cheia: a altura cheia estava baixa (o teclado nunca aumenta a área)
  const reference = Math.max(known, height)
  if (height > known) full.set(key, height)
  const drop = reference - height

  if (keyboard === 'open' && !focused) keyboard = 'closing'
  if (keyboard === 'closing') {
    if (drop <= KEYBOARD_MIN) return closed(focused)
    if (focused) keyboard = 'open'
    return true
  }
  if (keyboard === 'open') return drop <= KEYBOARD_MIN ? closed(focused) : true

  // fechado: uma queda grande perto de um gesto de teclado (e não numa rotação) é o teclado abrindo
  const nearGesture = focused && performance.now() - gestureAt < KEYBOARD_GESTURE_MS
  if (drop > KEYBOARD_MIN && nearGesture && !rotated) {
    keyboard = 'open'
    return true
  }
  // senão a área visível é a altura cheia: a janela encolheu (perto de um gesto, uma queda pequena é o teclado subindo)
  if (drop > 0 && (!nearGesture || rotated)) full.set(key, height)
  return false
}

function update() {
  const focused = focusedField()
  const next = keyboardOpen(focused) && focused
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

/** O foco entrando num campo é um gesto de teclado (o teclado abre logo em seguida). */
const onFocusIn = (event: FocusEvent) => {
  if (touchFirst() && event.target instanceof Element && isEditable(event.target)) gesture()
  settle()
}
/** Um toque no campo já focado também (reabre o teclado que a pessoa fechou sem tirar o foco). */
const onPointerDown = (event: PointerEvent) => {
  if (touchFirst() && event.target === document.activeElement && isEditable(document.activeElement)) gesture()
}

/**
 * Cada mudança de tamanho, na hora em que chega (a decisão espera um instante, e dois tamanhos seguidos virariam um só):
 * a largura de agora fica registrada (e, mudando dentro da orientação, muda a altura cheia da outra), e uma área visível
 * acima da altura cheia já vira a altura cheia.
 */
const onResize = () => {
  const key = orientation()
  const { height, width } = viewportSize()
  trackWidth(key, width)
  const known = full.get(key)
  if (known !== undefined && height > known) full.set(key, height)
  settle()
}

function subscribe(listener: () => void) {
  if (!listeners.size) {
    document.addEventListener('focusin', onFocusIn)
    document.addEventListener('focusout', settle)
    document.addEventListener('pointerdown', onPointerDown, true)
    // o teclado abre e fecha mudando a área visível, com ou sem troca de foco
    window.visualViewport?.addEventListener('resize', onResize)
    window.addEventListener('resize', onResize)
  }
  listeners.add(listener)
  update()
  return () => {
    listeners.delete(listener)
    if (!listeners.size) {
      document.removeEventListener('focusin', onFocusIn)
      document.removeEventListener('focusout', settle)
      document.removeEventListener('pointerdown', onPointerDown, true)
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
