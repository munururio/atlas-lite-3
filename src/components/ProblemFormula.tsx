import katex from 'katex'
import 'katex/dist/katex.min.css'
import { useLayoutEffect, useRef, useState } from 'react'

/**
 * Uma fórmula em linha. Quando é mais larga que o espaço (quadros com muitas colunas num celular de 390 px), ela
 * rola para os lados em vez de transbordar a página: nada é cortado, a região recebe foco pelo teclado e uma
 * borda esmaecida à direita avisa que há mais conteúdo, até a rolagem chegar ao fim.
 */
// Subscritos e expoentes sobram 1 ou 2 px da caixa: isso não é fórmula larga e não pode esmaecer nada.
const WIDE_MARGIN = 6

export default function ProblemFormula({ latex }: { latex: string }) {
  const html = katex.renderToString(latex, { throwOnError: false, trust: false })
  const box = useRef<HTMLSpanElement>(null)
  const [more, setMore] = useState<'none' | 'right' | 'end'>('none')
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const measure = () => {
      const wide = el.scrollWidth > el.clientWidth + WIDE_MARGIN
      setMore(!wide ? 'none' : el.scrollLeft + el.clientWidth >= el.scrollWidth - 1 ? 'end' : 'right')
    }
    measure()
    el.addEventListener('scroll', measure, { passive: true })
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure)
    observer?.observe(el)
    return () => { el.removeEventListener('scroll', measure); observer?.disconnect() }
  }, [html])
  const scrolls = more !== 'none'
  return (
    <span
      ref={box}
      {...(scrolls && { role: 'region', tabIndex: 0, 'aria-label': 'Fórmula larga: role para os lados para ver o resto' })}
      data-wide={scrolls || undefined}
      className="inline-block max-w-full overflow-x-auto align-middle"
      style={more === 'right' ? { maskImage: 'linear-gradient(to right, var(--color-mask-opaque) calc(100% - 28px), transparent)', WebkitMaskImage: 'linear-gradient(to right, var(--color-mask-opaque) calc(100% - 28px), transparent)' } : undefined}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}
