import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/*
 * PR4a: nenhuma gravação nova escondida no espaço de resolução. As telas e componentes do fluxo de resolver um problema
 * só podem chamar `dispatch` com as ações que já existiam (lista fechada do plano, 03-plano-de-prs.md, PR4a), e as telas
 * novas não chamam `dispatch` nenhum: tudo passa pelos componentes de sempre.
 */
const ALLOWED = ['recordAttempt', 'removeAttempt', 'amendAttempt', 'pauseProblem', 'useHelp', 'undoPause', 'addProblem', 'removeProblem']
const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const actionsIn = (source: string) => [...source.matchAll(/dispatch\(\s*\{\s*type:\s*'(\w+)'/g)].map((m) => m[1])

describe('espaço de resolução: lista fechada de dispatch', () => {
  it('as telas e componentes do fluxo só usam ações que já existiam', () => {
    for (const file of ['./OlympicItems.tsx', './SessionProblem.tsx', './ProblemWorkspace.tsx', './AnswerCheck.tsx', '../pages/BankPage.tsx', '../pages/ProblemPage.tsx', '../pages/TodayPage.tsx']) {
      const source = read(file)
      for (const action of actionsIn(source)) expect(ALLOWED, `${file}: ${action}`).toContain(action)
      // nenhuma outra forma de chamar dispatch (por variável, por exemplo)
      expect((source.match(/\bdispatch\(/g) ?? []).length, file).toBe(actionsIn(source).length)
    }
  })

  it('as telas novas do PR4a não despacham nada, e a conferência continua sem dispatch', () => {
    for (const file of ['./ProblemWorkspace.tsx', '../pages/ProblemPage.tsx', './AnswerCheck.tsx', './SessionProblem.tsx']) {
      expect(read(file), file).not.toMatch(/\bdispatch\b/)
    }
  })

  it('na Habilidade, o desafio não registra mais nada por conta própria: só as ações da autoavaliação, que já existiam', () => {
    expect([...new Set(actionsIn(read('../pages/SkillPage.tsx')))].sort()).toEqual(['declareSkills', 'setSkillFlag'])
  })
})
