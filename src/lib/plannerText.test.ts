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

  it('o aviso de curso que não coube diz de que sessão fala: hoje, ou a próxima com o dia por extenso', () => {
    const message = 'Sessão de 21/10: 3 atividades do curso não couberam depois do tempo olímpico. O curso não toma o tempo dos problemas.'
    const note = { code: 'un-left-out' as const, message }
    // terça, dia livre: a sessão citada é a de quarta
    expect(presentPlannerMessage(note, { today: '2026-10-20', sessionDates: ['2026-10-21', '2026-10-23'] })).toBe(
      'Próxima sessão, quarta-feira (21/10): 3 atividades do curso não couberam depois do tempo olímpico. O curso não toma o tempo dos problemas.',
    )
    // quarta, dia da sessão
    expect(presentPlannerMessage(note, { today: '2026-10-21', sessionDates: ['2026-10-21'] })).toBe(
      'Sessão de hoje: 3 atividades do curso não couberam depois do tempo olímpico. O curso não toma o tempo dos problemas.',
    )
    // sem contexto (Semana) ou sem a data entre as sessões: o texto do motor, igual
    expect(presentPlannerMessage(note)).toBe(message)
    expect(presentPlannerMessage(note, { today: '2026-10-20', sessionDates: [] })).toBe(message)
  })

  it('o formato que a apresentação lê ("Sessão de DD/MM: ") é o que o motor gera hoje', () => {
    const engine = readFileSync(new URL('../planner/plan.ts', import.meta.url), 'utf8')
    expect(engine).toContain('`Sessão de ${fmtDay(date)}: ${what} não')
    expect(engine).toMatch(/const fmtDay = \(key: string\) => \{\s*const \[, m, d\] = key\.split\('-'\)\s*return `\$\{d\}\/\$\{m\}`/)
  })
})
