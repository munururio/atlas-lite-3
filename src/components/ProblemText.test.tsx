import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ProblemText } from './ProblemText'

/** O texto que a pessoa vê: sem tags e sem a anotação MathML escondida, que guarda o LaTeX de propósito. */
export const visibleText = (html: string) =>
  html.replace(/<span class="katex-mathml">.*?<\/span>(?=<span class="katex-html")/gs, '').replace(/<[^>]+>/g, ' ').replaceAll('&amp;', '&').replaceAll('&quot;', '"').replaceAll('&#x27;', "'")

/** LaTeX cru: comando com barra, quebra de linha de matriz, ou cifrão de fórmula que ninguém renderizou. */
export const RAW_LATEX = /\\(?:displaystyle|begin|end|hline|dfrac|frac|textbf|text|mathrm|small|footnotesize|scriptsize|operatorname|times|cdot|pi|cos|log|circ|left|right|sqrt|sum)\b|\\\\|(?<!R)\$/

describe('o enunciado sai renderizado já no HTML, sem estado intermediário com LaTeX cru', () => {
  it('o detector de LaTeX cru pega o fallback antigo e deixa passar o texto renderizado', () => {
    // o fallback de antes: o conteúdo da fórmula, sem cifrões, como texto
    expect(RAW_LATEX.test(visibleText('<p>no quadro.\\displaystyle \\small \\begin{array}{|c|c|} \\hline \\textbf{Fruta} \\end{array}</p>'))).toBe(true)
    expect(RAW_LATEX.test(visibleText('<p>O preço é $\\frac{1}{2}$ do total</p>'))).toBe(true)
    expect(RAW_LATEX.test(visibleText('<p>Custa R$ 10,00 e rende 12%</p>'))).toBe(false)
    const html = renderToStaticMarkup(<ProblemText text={'Tabela:\n\n$\\displaystyle \\small \\begin{array}{|c|c|} \\hline \\textbf{Fruta} & \\textbf{kg} \\\\ \\hline Maçã & 12 \\\\ \\hline \\end{array}$'} />)
    expect(html).toContain('class="katex"')
    expect(html).toContain('<span class="mord textbf">')
    expect(RAW_LATEX.test(visibleText(html))).toBe(false)
  })
})
