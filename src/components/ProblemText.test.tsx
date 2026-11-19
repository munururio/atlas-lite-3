import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { validateProblemV2, type ProblemContent } from '../curriculum/olympic'
import { SKILLS } from '../curriculum/skills'
import { ProblemStatement, ProblemText } from './ProblemText'

// Mesma expressão do renderizador (ProblemText): é ela que decide o que vira fórmula.
const inlineMath = /(?<!\\)\$((?!\s)(?:\\.|[^$\\\n])+?)(?<!\s)\$/g
const known = new Set(SKILLS.map((s) => s.id))

/** O texto que a pessoa vê: sem tags e sem a anotação MathML escondida, que guarda o LaTeX de propósito. */
export const visibleText = (html: string) =>
  html.replace(/<span class="katex-mathml">.*?<\/span>(?=<span class="katex-html")/gs, '').replace(/<[^>]+>/g, ' ').replaceAll('&amp;', '&').replaceAll('&quot;', '"').replaceAll('&#x27;', "'")

/** LaTeX cru: comando com barra, quebra de linha de matriz, ou cifrão de fórmula que ninguém renderizou. */
export const RAW_LATEX = /\\(?:displaystyle|begin|end|hline|dfrac|frac|textbf|text|mathrm|small|footnotesize|scriptsize|operatorname|times|cdot|pi|cos|log|circ|left|right|sqrt|sum)\b|\\\\|(?<!R)\$/

const bankFiles = import.meta.glob<{ default: { problems: unknown[] } }>(['../data/bank/*.json', '!../data/bank/vocab.json'], { eager: true })
const withContent = Object.values(bankFiles).flatMap((file) => file.default.problems.map((raw) => validateProblemV2(raw, 'atlas', known))
  .filter((p): p is Exclude<typeof p, string> => typeof p !== 'string' && !!p.content))
/** Fórmulas que ProblemStatement renderiza: enunciado e alternativas (a solução em texto é aberta à parte). */
const formulasIn = (content: ProblemContent) => [content.statement, ...(content.choices ?? [])]
  .reduce((n, text) => n + [...text.matchAll(inlineMath)].length, 0)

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

  it('em toda questão do banco com enunciado: uma fórmula KaTeX por fórmula do texto, nenhum erro do KaTeX e nenhum LaTeX cru à vista', () => {
    expect(withContent.length).toBeGreaterThanOrEqual(250)
    expect(withContent.filter((p) => p.id.startsWith('p-32'))).toHaveLength(45)
    expect(withContent.filter((p) => p.id.startsWith('p-40'))).toHaveLength(45)
    let total = 0
    for (const p of withContent) {
      const html = renderToStaticMarkup(<ProblemStatement content={p.content} />)
      expect(html, p.id).not.toContain('katex-error')
      const rendered = (html.match(/<span class="katex">/g) ?? []).length
      expect(rendered, `${p.id}: fórmulas renderizadas`).toBe(formulasIn(p.content!))
      expect(visibleText(html), p.id).not.toMatch(RAW_LATEX)
      total += rendered
    }
    expect(total).toBeGreaterThan(300)
  })

  it('a solução em texto também sai renderizada (Olimpíada Exemplo, Vestibular Teste)', () => {
    const withSolution = withContent.filter((p) => p.content!.solution && /\$/.test(p.content!.solution))
    expect(withSolution.length).toBeGreaterThan(0)
    for (const p of withSolution) {
      const html = renderToStaticMarkup(<ProblemText text={p.content!.solution!} figures={p.content!.figures} />)
      expect(visibleText(html), p.id).not.toMatch(RAW_LATEX)
    }
  })
})
