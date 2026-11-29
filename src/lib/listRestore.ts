/*
 * Devolução da rolagem de uma lista longa (o Treinar) quando você volta a ela (PR5a). A lista chega sob demanda e as
 * figuras das prévias carregam aos poucos, então o cartão que estava no alto volta ao mesmo lugar a cada quadro, até a
 * página parar de mudar de altura.
 *
 * Sem disputar a rolagem:
 * - com o roteador: o ScrollRestoration (no AppShell) devolve a rolagem salva no efeito dele, que roda depois dos efeitos
 *   da tela no mesmo commit. O primeiro passo da lista roda logo depois dele, no mesmo commit (`afterRouterScroll`);
 *   quando não há navegação no commit (o banco terminou de carregar), numa microtarefa, ainda antes de pintar;
 * - com o resto: entre o pedido e o primeiro passo, só o roteador pode rolar; depois, só a lista. Qualquer outra rolagem
 *   (o foco, um script, o navegador) e qualquer toque, roda ou tecla encerram a devolução, e a rolagem fica com eles. A
 *   ancoragem automática do navegador fica desligada só enquanto a lista devolve a rolagem (ela já mantém o cartão);
 * - com o StrictMode de desenvolvimento: cancelar (a limpeza do efeito) não conta como encerrar, então a montagem de
 *   novo recomeça a devolução do zero, com o primeiro passo.
 */

/** O que a devolução usa da página: a janela de verdade no app, uma de mentira nos testes. */
export interface RestoreEnv {
  scrollY(): number
  scrollTo(y: number): void
  scrollHeight(): number
  frame(callback: () => void): number
  cancelFrame(handle: number): void
  listen(type: string, callback: () => void): void
  unlisten(type: string, callback: () => void): void
  /** troca a ancoragem automática da rolagem e devolve o valor anterior */
  setAnchoring(value: string): string
}

const browser: RestoreEnv = {
  scrollY: () => window.scrollY,
  scrollTo: (y) => window.scrollTo(0, y),
  scrollHeight: () => document.documentElement.scrollHeight,
  frame: (callback) => requestAnimationFrame(callback),
  cancelFrame: (handle) => cancelAnimationFrame(handle),
  listen: (type, callback) => window.addEventListener(type, callback, { passive: true }),
  unlisten: (type, callback) => window.removeEventListener(type, callback),
  setAnchoring: (value) => {
    const style = document.documentElement.style
    const previous = style.overflowAnchor
    style.overflowAnchor = value
    return previous
  },
}

/** Agenda o primeiro passo: `afterRouter` diz se ele roda logo depois da rolagem do roteador. Devolve o cancelamento. */
export type Schedule = (step: (afterRouter: boolean) => void) => () => void

const pending = new Map<number, (afterRouter: boolean) => void>()
let ids = 0

/**
 * Roda `step` logo depois da rolagem do roteador, no mesmo commit (`flushAfterRouterScroll`, chamado pelo AppShell num
 * efeito que vem depois do ScrollRestoration); sem navegação no commit, numa microtarefa.
 */
export const afterRouterScroll: Schedule = (step) => {
  const id = ++ids
  pending.set(id, step)
  queueMicrotask(() => {
    if (pending.delete(id)) step(false)
  })
  return () => void pending.delete(id)
}

export function flushAfterRouterScroll() {
  for (const [id, step] of [...pending]) {
    pending.delete(id)
    step(true)
  }
}

const INPUT = ['pointerdown', 'wheel', 'touchstart', 'keydown']
/** quadros seguidos parados para dar a devolução por terminada, e o limite de quadros (~3 s) */
const SETTLED = 6
const MAX_FRAMES = 180

/**
 * Começa a devolução da rolagem até `target()` (calculado de novo a cada quadro). `onDone` avisa quando ela termina de
 * verdade (assentou, chegou ao limite, ou outra rolagem ou um toque tomou a frente), e não quando é só cancelada.
 * Devolve o cancelamento.
 */
export function restoreListScroll({ target, onDone, env = browser, schedule = afterRouterScroll }: {
  target: () => number
  onDone: () => void
  env?: RestoreEnv
  schedule?: Schedule
}): () => void {
  let stopped = false
  let started = false
  let anchoring = ''
  /** onde a página parou depois do último passo da lista (já limitada pela altura da página) */
  let landed: number | undefined
  let frame = 0
  let settled = 0
  let height = -1
  let handle = 0
  let unschedule = () => {}
  const before = env.scrollY()

  const cancel = () => {
    if (stopped) return
    stopped = true
    env.cancelFrame(handle)
    unschedule()
    if (started) env.setAnchoring(anchoring)
    for (const type of INPUT) env.unlisten(type, finish)
  }
  function finish() {
    if (stopped) return
    cancel()
    onDone()
  }

  const step = (first?: { afterRouter: boolean }) => {
    if (stopped) return
    if (first) {
      // antes do primeiro passo, só o roteador pode ter rolado a página
      if (!first.afterRouter && Math.abs(env.scrollY() - before) > 1) return finish()
      started = true
      anchoring = env.setAnchoring('none')
    } else if (landed !== undefined && Math.abs(env.scrollY() - landed) > 1) {
      // alguém rolou a página desde o último passo: a rolagem é dele, a lista para
      return finish()
    }
    const y = target()
    env.scrollTo(y)
    landed = env.scrollY()
    const grown = env.scrollHeight() !== height
    height = env.scrollHeight()
    settled = Math.abs(landed - y) <= 1 && !grown ? settled + 1 : 0
    if (settled >= SETTLED || ++frame > MAX_FRAMES) return finish()
    handle = env.frame(() => step())
  }

  for (const type of INPUT) env.listen(type, finish)
  unschedule = schedule((afterRouter) => step({ afterRouter }))
  return cancel
}
