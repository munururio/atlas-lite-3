import { describe, expect, it } from 'vitest'
import { choicesFor, parseTodayChoices } from './today'

// Escolhas da sessão de hoje ("só problemas hoje" e os botões): valem só no dia em que foram feitas.
describe('escolhas de hoje', () => {
  const nudge = { skillId: 'cnt.pfc', kind: 'outro', problemId: 'p1', at: '2026-10-21T13:00:00.000Z' } as const

  it('lê o que é válido e ignora o resto', () => {
    expect(parseTodayChoices({ date: '2026-10-21', onlyProblems: true, nudge })).toEqual({ date: '2026-10-21', onlyProblems: true, nudge })
    expect(parseTodayChoices({ date: '2026-10-21', onlyProblems: 'sim', nudge: { ...nudge, kind: 'qualquer' } })).toEqual({ date: '2026-10-21' })
    expect(parseTodayChoices({ date: '2026-10-21', nudge: { ...nudge, at: 'ontem' } })).toEqual({ date: '2026-10-21' })
    for (const broken of [null, 'x', [], { onlyProblems: true }, { date: '2026-02-30', onlyProblems: true }]) expect(parseTodayChoices(broken)).toBeUndefined()
  })

  it('valem só no dia em que foram feitas', () => {
    const saved = parseTodayChoices({ date: '2026-10-21', onlyProblems: true, nudge })
    expect(choicesFor(saved, '2026-10-21')).toEqual({ onlyProblems: true, nudge })
    expect(choicesFor(saved, '2026-10-22')).toEqual({})
    expect(choicesFor(undefined, '2026-10-21')).toEqual({})
  })
})
