import type { Attempt, AttemptResult, HelpLevel } from '../curriculum/olympic'

/**
 * O que muda com "O que faltou? → Teoria" (decisão D11, opção a): só o texto, dito com as condições reais do
 * seletor e do plano (`curriculum/select.ts`, sinal "faltou-teoria"; `planner/compose.ts`, aula antes do problema).
 * A regra não muda aqui; `missingText.test.ts` confere o texto contra ela.
 */
export function theoryConsequence({ result, help, firstTry }: { result: AttemptResult; help?: HelpLevel; firstTry: boolean }): string {
  // "achei o caminho" sem ajuda conta como estratégia (`attemptMeaning`): é sucesso, e o sinal não nasce. Com ajuda vista,
  // conta como apoio: é uma tentativa sem sucesso como as outras, e vale o texto de sempre
  if (result === 'caminho' && !help) return 'Com "Achei o caminho", a aula não entra: o caminho já conta como estratégia.'
  // só problema inédito dá sinal
  if (!firstTry) return 'Você já tinha tentado este problema: esta marcação não põe a aula na sessão.'
  return (
    'Se o problema era da sua faixa de trabalho, a aula do curso e uma Fixação entram antes do próximo problema desta ' +
    'habilidade, na primeira sessão com tempo para elas e sem "Só problemas hoje". Não entram se você tentar outro ' +
    'problema dela antes, se a habilidade não estiver na frente do seu caminho ou se faltar material.'
  )
}

/**
 * A tentativa é a primeira neste problema? A mesma leitura do seletor (`curriculum/select.ts`, `contextOf`): ordem pela
 * data e, no empate, pela posição na lista; o mesmo problema em outra fonte (`sameAs`, nos dois sentidos) também conta
 * como já tentado. Tentativas com data ilegível ficam de fora, como lá.
 */
export function isFirstTry(
  attempt: Pick<Attempt, 'id' | 'problemId' | 'at'>,
  attempts: ReadonlyArray<Pick<Attempt, 'id' | 'problemId' | 'at'>>,
  problems: ReadonlyArray<{ id: string; sameAs?: readonly string[] }> = [],
): boolean {
  const same = new Set<string>([attempt.problemId])
  for (const p of problems) {
    if (p.id === attempt.problemId) p.sameAs?.forEach((other) => same.add(other))
    else if (p.sameAs?.includes(attempt.problemId)) same.add(p.id)
  }
  const time = Date.parse(attempt.at)
  const index = attempts.findIndex((a) => a.id === attempt.id)
  return !attempts.some((a, i) => {
    if (a.id === attempt.id || !same.has(a.problemId)) return false
    const t = Date.parse(a.at)
    return Number.isFinite(t) && (t < time || (t === time && i < index))
  })
}
