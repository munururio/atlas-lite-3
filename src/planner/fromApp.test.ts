import { loadBank } from '../state/bank'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ExamView } from '../data/exams'
import { buildCatalog } from '../state/catalog'
import { initialState, type AtlasState } from '../state/store'
import { challengeActivityId } from './compose'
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
  it('sem progresso: 2 sessões + opcional, pela etapa atual do caminho (combinatória primeiro), só com atividades que existem', () => {
    const plan = planFor(initialState)
    expect(plan.sessions.map((s) => s.kind)).toEqual(['required', 'required', 'optional'])
    expect(plan.sessions[0].tasks[0]).toMatchObject({ skillId: 'cnt.pfc', step: 'aprender', kind: 'aula', moduleCode: 'MOD-4' })
    for (const session of plan.sessions) {
      expect(session.plannedMinutes).toBeLessThanOrEqual(session.budgetMinutes + 5)
      for (const task of session.tasks) expect(catalog.itemById.has(task.itemId), task.itemId).toBe(true)
    }
    const all = plan.sessions.flatMap((s) => s.tasks.map((t) => t.itemId))
    expect(new Set(all).size).toBe(all.length)
  })

  it('não segue a ordem do curso: nada de "Aula C" no começo', () => {
    const first = planFor(initialState).sessions[0].tasks.map((t) => t.itemId)
    expect(first).not.toContain('mod-1.aula-3')
  })

  it('o progresso salvo entra pelo dia local de conclusão', () => {
    const id = catalog.itemsByModule.get('mod-4')![0].id
    const state: AtlasState = {
      ...initialState,
      records: { [id]: { itemId: id, status: 'done', completedAt: '2026-10-19T15:00:00', updatedAt: '2026-10-19T15:00:00' } },
    }
    const plan = planFor(state)
    expect(plan.sessions[0]).toMatchObject({ date: MON })
    expect(plan.sessions[0].tasks[0]).toMatchObject({ itemId: id, done: true })
  })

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

  it('revisões salvas entram pela data de vencimento', () => {
    const state: AtlasState = {
      ...initialState,
      records: { 'mod-1.resumo': { itemId: 'mod-1.resumo', status: 'done', completedAt: '2026-10-10T12:00:00', updatedAt: '2026-10-10T12:00:00' } },
      reviews: [{ id: 'r', itemId: 'mod-1.resumo', dueAt: '2026-10-19T12:00:00' }],
    }
    expect(planFor(state).sessions[0].tasks[0]).toMatchObject({ itemId: 'mod-1.resumo', source: 'review' })
  })

  it('revisão respondida hoje fica na sessão de hoje como feita, pelo dia local da resposta', () => {
    const state: AtlasState = {
      ...initialState,
      records: { 'mod-1.resumo': { itemId: 'mod-1.resumo', status: 'done', completedAt: '2026-10-10T12:00:00', updatedAt: '2026-10-10T12:00:00' } },
      reviews: [{ id: 'r', itemId: 'mod-1.resumo', dueAt: '2026-10-28T00:00:00', result: 'solo', reviewedAt: '2026-10-21T15:00:00' }],
    }
    // quarta (dia de sessão), antes e depois de responder
    const before = planFor({ ...state, reviews: [{ id: 'r', itemId: 'mod-1.resumo', dueAt: '2026-10-21T12:00:00' }] }, [], '2026-10-21')
    const after = planFor(state, [], '2026-10-21')
    expect(after.sessions[0].tasks[0]).toMatchObject({ itemId: 'mod-1.resumo', source: 'review', done: true })
    expect(after.sessions[0].plannedMinutes).toBe(before.sessions[0].plannedMinutes)
  })

  it('desafio pausado hoje conta como feito na sessão de hoje; pausado ontem conta no dia de ontem, não hoje', () => {
    const problemId = 'p-1'
    const input = (pauses: string[]) =>
      plannerInputFrom({ today: MON, catalog, exams: [], state: { ...initialState, olympic: { problems: [], attempts: [], inProgress: { [problemId]: { pauses } } } } })
    expect(input(['2026-10-19T09:00:00']).progress[challengeActivityId(problemId)]).toEqual({ status: 'done', completedOn: MON })
    expect(input(['2026-10-18T09:00:00']).progress[challengeActivityId(problemId)]).toEqual({ status: 'done', completedOn: '2026-10-18' })
    expect(input(['2026-10-18T09:00:00', '2026-10-19T09:00:00']).progress[challengeActivityId(problemId)]).toEqual({ status: 'done', completedOn: MON })
  })

  it('uma sessão só de problemas conta como sessão feita na semana, e o problema pausado nela continua no plano (PR-P4)', () => {
    const declared = Object.fromEntries(['cnt.pfc'].map((id) => [id, { level: 'uso' as const, at: '2026-10-18T08:00:00.000Z' }]))
    const knowledge = { declared, flags: {}, watchedModules: {}, keepUnPractice: true }
    const base: AtlasState = { ...initialState, knowledge }
    // segunda: um problema resolvido e outro pausado, nada do curso
    const state: AtlasState = {
      ...base,
      olympic: {
        problems: [],
        attempts: [{ id: 't1', problemId: 'p-1', at: '2026-10-19T15:00:00', result: 'sozinho' }],
        inProgress: { 'p-2': { pauses: ['2026-10-19T16:00:00'] } },
      },
    }
    const wednesday = planFor(state, [], '2026-10-21')
    expect(wednesday.doneDays).toEqual([{ date: MON, items: 2, minutes: 28 }])
    // falta 1 das 2 sessões da semana, não 2
    expect(wednesday.sessions.filter((s) => s.kind === 'required')).toHaveLength(1)
    expect(planFor(base, [], '2026-10-21').sessions.filter((s) => s.kind === 'required')).toHaveLength(2)
    // e o problema pausado na segunda vem primeiro, em andamento
    expect(wednesday.sessions[0].tasks[0]).toMatchObject({ itemId: challengeActivityId('p-2'), done: false, problem: { role: 'andamento' } })
  })
})
