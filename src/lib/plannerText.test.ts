import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { presentPlannerMessage } from './plannerText'

describe('presentPlannerMessage', () => {
  it('troca o destino antigo do módulo sem habilidade pela Biblioteca, mantendo o resto da frase', () => {
    const message = 'Seus módulos UNX e UNY não estão ligados a uma habilidade do Atlas: o plano não os agenda. Estude pela Trilha, em Materiais do curso.'
    expect(presentPlannerMessage({ code: 'custom-unplanned', message })).toBe(
      'Seus módulos UNX e UNY não estão ligados a uma habilidade do Atlas: o plano não os agenda. Estude pela Biblioteca.',
    )
  })

  it('não mexe nos outros avisos', () => {
    const message = 'Princípio da casa dos pombos: sem material no curso. O treino depende de desafios no Banco olímpico.'
    expect(presentPlannerMessage({ code: 'no-material', message })).toBe(message)
  })

  it('a frase substituída é a que o motor gera hoje (se o motor mudar o texto, este teste avisa)', () => {
    const engine = readFileSync(new URL('../planner/plan.ts', import.meta.url), 'utf8')
    expect(engine).toContain('Estude pela Trilha, em Materiais do curso.')
  })
})
