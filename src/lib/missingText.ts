import type { AttemptResult } from '../curriculum/olympic'

/**
 * O que muda com "O que faltou? → Teoria" (decisão D11, opção a): só o texto, dito com as condições reais do
 * seletor e do plano (`curriculum/select.ts`, sinal "faltou-teoria"; `planner/compose.ts`, aula antes do problema).
 * A regra não muda aqui; `missingText.test.ts` confere o texto contra ela.
 */
export function theoryConsequence({ result, firstTry }: { result: AttemptResult; firstTry: boolean }): string {
  // "achei o caminho" conta como estratégia: não é uma tentativa sem sucesso, e o sinal não nasce
  if (result === 'caminho') return 'Com "Achei o caminho", a aula não entra: o caminho já conta como estratégia.'
  // só problema inédito dá sinal
  if (!firstTry) return 'Você já tinha tentado este problema: esta marcação não põe a aula na sessão.'
  return (
    'Se o problema era da sua faixa de trabalho, a aula do curso e uma Fixação entram antes do próximo problema desta ' +
    'habilidade, na primeira sessão com tempo para elas e sem "Só problemas hoje". Não entram se você tentar outro ' +
    'problema dela antes, se a habilidade não estiver na frente do seu caminho ou se faltar material.'
  )
}
