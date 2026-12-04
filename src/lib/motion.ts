/*
 * Movimento do app (PR5b): curto, discreto, só opacidade e transform, e nenhum para quem pediu menos
 * movimento. As animações em CSS já obedecem à regra global de `prefers-reduced-motion` (index.css); as que nascem em
 * JavaScript (Web Animations, rolagem suave) perguntam aqui.
 */

/** A pessoa pediu menos movimento ao sistema. */
export function reducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** Rolagem suave só para quem não pediu menos movimento. */
export function scrollBehavior(): ScrollBehavior {
  return reducedMotion() ? 'auto' : 'smooth'
}

/** A curva de saída suave do app (a mesma de `--ease-out-soft`). */
export const EASE_OUT_SOFT = 'cubic-bezier(0.2, 0.7, 0.2, 1)'

/**
 * Como a tela nova entra, conforme a navegação:
 * - `tab`: troca de aba pela barra (uma aba raiz): só um esmaecer curto, sem deslocamento;
 * - `enter`: abrir um detalhe (a questão, uma habilidade, um módulo): esmaecer, um pouco mais longo. Sem deslocamento:
 *   um toque que começa durante a entrada (o "Conferir", um link) termina no mesmo alvo, porque nada se move sob o dedo;
 * - `back`: voltar: só esmaecer, e mais curto, para a lista voltar no lugar em que estava (sem mover nada que a
 *   devolução da rolagem mede);
 * - `none`: sem transição (Hoje ⇄ Semana, que dividem o cabeçalho; a mesma tela).
 */
export type PageMotion = 'tab' | 'enter' | 'back' | 'none'

export const PAGE_MOTION: Record<Exclude<PageMotion, 'none'>, { keyframes: Keyframe[]; duration: number }> = {
  tab: { keyframes: [{ opacity: 0.35 }, { opacity: 1 }], duration: 160 },
  enter: { keyframes: [{ opacity: 0 }, { opacity: 1 }], duration: 220 },
  back: { keyframes: [{ opacity: 0.5 }, { opacity: 1 }], duration: 140 },
}

/** Hoje e Semana são a mesma tela para o movimento: dividem o cabeçalho, que não pisca na alternância. */
const samePage = (pathname: string) => {
  const path = pathname.toLowerCase().replace(/\/+$/, '') || '/'
  return path === '/semana' ? '/' : path
}

/** A transição de uma tela para outra (ver `PageMotion`). `from` nulo: a primeira tela do app. */
export function pageMotion(from: string | null, to: string, navigationType: string, tabRoots: readonly string[]): PageMotion {
  if (from === null) return 'back' // a primeira montagem: só um esmaecer curto
  if (samePage(from) === samePage(to)) return 'none'
  if (navigationType === 'POP') return 'back'
  return tabRoots.includes(samePage(to)) ? 'tab' : 'enter'
}

/**
 * A saída de Hoje para dentro da aula (o "Começar"): a tela segue o caminho da entrada escalonada (que sobe 8 px
 * esmaecendo) — sobe mais um pouco e esmaece, curta. A aula entra pelo palco, só esmaecendo (`enter`). Fica parada no fim
 * (`fill`) até a tela nova substituí-la, para não piscar de volta enquanto a aula chega.
 */
export const EXIT_MOTION = {
  keyframes: [
    { opacity: 1, transform: 'none' },
    { opacity: 0, transform: 'translateY(-6px)' },
  ] as Keyframe[],
  duration: 140,
}

/** Quanto a saída espera a tela nova antes de desistir e devolver a tela como estava (a navegação não aconteceu). */
const EXIT_GIVE_UP = 1500

/**
 * Toca a saída em `element` e, terminada, chama `go` (a navegação). Sem elemento, sem Web Animations ou com menos
 * movimento, navega na hora. Devolve um cancelamento, para a tela que sai limpar o que deixou agendado.
 */
export function exitThen(element: HTMLElement | null, go: () => void): () => void {
  if (!element || typeof element.animate !== 'function' || reducedMotion()) {
    go()
    return () => {}
  }
  const animation = element.animate(EXIT_MOTION.keyframes, { duration: EXIT_MOTION.duration, easing: 'ease-in', fill: 'forwards' })
  let giveUp: ReturnType<typeof setTimeout> | undefined
  let cancelled = false
  animation.finished.then(
    () => {
      if (cancelled) return
      go()
      // a tela continua aqui (a navegação foi recusada ou não mudou de tela): volta ao normal em vez de ficar invisível
      giveUp = setTimeout(() => animation.cancel(), EXIT_GIVE_UP)
    },
    () => undefined,
  )
  return () => {
    cancelled = true
    clearTimeout(giveUp)
  }
}
