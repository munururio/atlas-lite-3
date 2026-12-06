import { loadBank } from '../state/bank'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ExamView } from '../data/exams'
import { buildCatalog } from '../state/catalog'
import { initialState, type AtlasState } from '../state/store'
import { plannerInputFrom } from './fromApp'
import { generateWeeklyPlan } from './plan'

beforeAll(() => loadBank())

const catalog = buildCatalog(initialState)
const MON = '2026-10-19'

// prova FICTÍCIA, só para o teste
const exam: ExamView = { id: 'local-teste', subject: 'Biologia', date: '2026-10-24', type: 'trimestral', difficulty: 'normal', done: false, source: 'created', orphan: false }

const planFor = (state: AtlasState, exams: ExamView[] = [], today = MON) =>
  generateWeeklyPlan(plannerInputFrom({ today, catalog, state, exams }))

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-10-19T10:00:00'))
})
afterEach(() => vi.useRealTimers())

describe('motor com o caminho do Atlas e o material real do curso', () => {

  it('provas da agenda viram preparação diária e véspera, com o nome da matéria', () => {
    const plan = planFor(initialState, [exam])
    expect(plan.schoolBlocks.map((b) => [b.date, b.kind, b.label])).toEqual([
      ['2026-10-19', 'daily', 'Estudar Biologia'],
      ['2026-10-20', 'daily', 'Estudar Biologia'],
      ['2026-10-21', 'daily', 'Estudar Biologia'],
      ['2026-10-22', 'daily', 'Estudar Biologia'],
      ['2026-10-23', 'eve', 'Estudar Biologia'],
    ])
    // sem matemática na véspera nem no dia da prova
    expect(plan.sessions.map((s) => s.date)).not.toContain('2026-10-23')
    expect(plan.sessions.map((s) => s.date)).not.toContain('2026-10-24')
  })

  it('preparação concluída vem da agenda e aparece feita', () => {
    const plan = generateWeeklyPlan(
      plannerInputFrom({ today: MON, catalog, state: initialState, exams: [exam], schoolDone: [{ date: MON, examId: exam.id }] }),
    )
    expect(plan.schoolBlocks[0]).toMatchObject({ date: MON, examId: exam.id, done: true })
  })

})
