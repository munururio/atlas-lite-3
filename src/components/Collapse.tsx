import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { EASE_OUT_SOFT, reducedMotion } from '../lib/motion'

/** O accordion: abrir leva 260 ms na curva de saída suave; recolher, 200 ms acelerando para fora. */
export const COLLAPSE_OPEN = { duration: 260, easing: EASE_OUT_SOFT }
export const COLLAPSE_CLOSE = { duration: 200, easing: 'ease-in' }

/**
 * Um conteúdo que abre e recolhe como accordion (o roteiro de Hoje): a altura vai de zero à do conteúdo (e volta),
 * esmaecendo junto, e o que vem abaixo desce e sobe acompanhando, sem pulo. É a única animação de altura do app, de
 * propósito: num bloco só, numa tela curta, e só quando aberto ou recolhido por um toque (`animate`); voltando a uma
 * tela com ele aberto, já está lá. Recolhendo, o conteúdo sai da árvore de acessibilidade e dos toques na hora e só
 * deixa a tela no fim. Com menos movimento, abre e fecha no lugar.
 *
 * `rest`: a altura que o bloco ocupa fechado (px; um respiro vazio no lugar do conteúdo). Abrindo, a altura parte dela;
 * recolhendo, volta a ela — o que vem abaixo nunca pula, nem no primeiro quadro.
 */
export function Collapse({ open, animate, rest = 0, children }: { open: boolean; animate: boolean; rest?: number; children: ReactNode }) {
  const [shown, setShown] = useState(open)
  const el = useRef<HTMLDivElement>(null)
  const running = useRef<Animation | null>(null)
  // aberto agora: entra na tela já neste render (o efeito abaixo anima a partir da altura zero)
  if (open && !shown) setShown(true)

  useLayoutEffect(() => {
    const node = el.current
    if (!node) return
    const interrupted = running.current
    if (!animate || reducedMotion() || typeof node.animate !== 'function') {
      interrupted?.cancel()
      running.current = null
      if (!open) setShown(false)
      return
    }
    // do ponto em que está (um toque no meio de outro abrir/recolher) ou do começo
    const from = interrupted ? node.getBoundingClientRect().height : open ? rest : node.offsetHeight
    interrupted?.cancel()
    const to = open ? node.scrollHeight : rest
    node.style.overflow = 'clip'
    const animation = node.animate(
      [
        { height: `${from}px`, opacity: open ? 0 : 1 },
        { height: `${to}px`, opacity: open ? 1 : 0 },
      ],
      { ...(open ? COLLAPSE_OPEN : COLLAPSE_CLOSE), id: 'collapse' },
    )
    running.current = animation
    animation.finished.then(
      () => {
        if (running.current !== animation) return
        running.current = null
        node.style.overflow = ''
        if (!open) setShown(false)
      },
      () => undefined,
    )
    // só a troca de `open` anima (`animate` diz se a troca veio de um toque)
  }, [open])

  if (!shown) return rest ? <div aria-hidden style={{ height: rest }} /> : null
  return (
    <div ref={el} data-collapse={open ? 'open' : 'closing'} inert={!open} aria-hidden={open ? undefined : true}>
      {children}
    </div>
  )
}
