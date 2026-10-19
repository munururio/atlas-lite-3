import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ExamView } from '../data/exams'
import { buildCatalog } from '../state/catalog'
import { initialState, reducer, type Action, type AtlasState } from '../state/store'
import { buildPlans } from './plans'

const catalog = buildCatalog(initialState)
const WED = '2026-10-21'
const modA = (catalog.itemsByModule.get('mod-1') ?? []).map((i) => i.id)
const run = (state: AtlasState, ...actions: Action[]) => actions.reduce(reducer, state)
const plans = (state: AtlasState, exams: ExamView[] = []) => buildPlans({ today: WED, catalog, state, exams })
const pendingIds = (state: AtlasState) => plans(state).todaySession!.tasks.filter((t) => !t.done).map((t) => t.itemId)

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(`${WED}T10:00:00`))
})
afterEach(() => vi.useRealTimers())

describe('ajustes do plano no estado', () => {
  it('marcar e desmarcar dia indisponível, sem duplicar', () => {
    let state = run(initialState, { type: 'setUnavailable', date: '2026-10-23', unavailable: true })
    state = run(state, { type: 'setUnavailable', date: '2026-10-22', unavailable: true }, { type: 'setUnavailable', date: '2026-10-23', unavailable: true })
    expect(state.planner?.unavailable).toEqual(['2026-10-22', '2026-10-23'])
    expect(run(state, { type: 'setUnavailable', date: '2026-10-22', unavailable: false }).planner?.unavailable).toEqual(['2026-10-23'])
  })

  it('adiar, desfazer e concluir limpam o adiamento', () => {
    const postponed = run(initialState, { type: 'postpone', itemId: modA[0], until: '2026-10-22' })
    expect(postponed.planner?.postponed).toEqual({ [modA[0]]: '2026-10-22' })
    expect(run(postponed, { type: 'cancelPostpone', itemId: modA[0] }).planner?.postponed).toEqual({})
    expect(run(postponed, { type: 'setStatus', itemId: modA[0], moduleId: 'mod-1', status: 'done' }).planner?.postponed).toEqual({})
  })

  it('"Apagar progresso de matemática" também limpa os ajustes do plano', () => {
    const state = run(initialState, { type: 'setUnavailable', date: WED, unavailable: true })
    expect(run(state, { type: 'reset' }).planner).toBeUndefined()
  })
})

describe('plano a partir do estado do app', () => {
  it('quarta sem progresso: sessão de hoje começa pelo início do curso', () => {
    const p = plans(initialState)
    expect(p.todaySession?.kind).toBe('required')
    expect(p.todaySession?.tasks[0].itemId).toBe(modA[0])
    expect(p.upcoming?.date).toBe('2026-10-22')
  })

  it('concluir uma tarefa: ela fica feita na sessão de hoje e nenhuma nova entra', () => {
    const before = pendingIds(initialState)
    const after = run(initialState, { type: 'setStatus', itemId: before[0], moduleId: 'mod-1', status: 'done' })
    expect(pendingIds(after)).toEqual(before.slice(1))
    expect(plans(after).todaySession!.tasks.find((t) => t.itemId === before[0])?.done).toBe(true)
  })

  it('concluir a sessão inteira: nada novo hoje, a próxima continua amanhã', () => {
    let state = initialState
    for (const id of pendingIds(initialState)) state = run(state, { type: 'setStatus', itemId: id, moduleId: 'mod-1', status: 'done' })
    expect(pendingIds(state)).toEqual([])
    expect(plans(state).upcoming?.date).toBe('2026-10-22')
  })

  it('adiar tira a atividade de hoje e a coloca numa sessão seguinte', () => {
    const state = run(initialState, { type: 'postpone', itemId: modA[1], until: '2026-10-22' })
    const p = plans(state)
    expect(p.todaySession!.tasks.map((t) => t.itemId)).not.toContain(modA[1])
    expect(p.upcoming!.tasks.map((t) => t.itemId)).toContain(modA[1])
  })

  it('dia indisponível refaz o plano', () => {
    const state = run(initialState, { type: 'setUnavailable', date: WED, unavailable: true })
    const p = plans(state)
    expect(p.todaySession).toBeUndefined()
    expect(p.upcoming?.tasks[0].itemId).toBe(modA[0])
  })

  it('a semana seguinte não repete o que já está planejado nesta', () => {
    const p = plans(initialState)
    const thisWeek = new Set(p.current.sessions.flatMap((s) => s.tasks.map((t) => t.itemId)))
    const nextWeek = p.next.sessions.flatMap((s) => s.tasks.map((t) => t.itemId))
    expect(nextWeek.length).toBeGreaterThan(0)
    expect(nextWeek.filter((id) => thisWeek.has(id))).toEqual([])
    expect(p.next.weekStart).toBe('2026-10-26')
  })

  it('a prévia da semana seguinte conta as preparações planejadas nesta (sem falsa falta)', () => {
    // prova FICTÍCIA difícil na terça da semana seguinte: quarta a domingo nesta semana, véspera na outra
    const exam: ExamView = { id: 'local-y', subject: 'Física', date: '2026-10-27', type: 'trimestral', difficulty: 'dificil', done: false, source: 'created', orphan: false }
    const p = plans(initialState, [exam])
    expect(p.current.schoolBlocks.map((b) => `${b.date} ${b.kind}`)).toEqual([
      '2026-10-21 daily',
      '2026-10-22 daily',
      '2026-10-23 daily',
      '2026-10-24 daily',
      '2026-10-25 daily',
    ])
    expect(p.next.schoolBlocks.map((b) => `${b.date} ${b.kind}`)).toEqual(['2026-10-26 eve'])
    expect(p.next.notes.map((n) => n.code)).not.toContain('prep-short')
  })

  it('provas da agenda entram como preparação escolar separada da matemática', () => {
    // prova FICTÍCIA, só para o teste
    const exam: ExamView = { id: 'local-x', subject: 'Química', date: '2026-10-23', type: 'simulado', difficulty: 'leve', done: false, source: 'created', orphan: false }
    const p = plans(initialState, [exam])
    expect(p.current.schoolBlocks.map((b) => [b.date, b.label])).toEqual([
      ['2026-10-21', 'Estudar Química'],
      ['2026-10-22', 'Estudar Química'],
    ])
    expect(p.current.sessions.flatMap((s) => s.tasks).every((t) => t.moduleCode !== 'Química')).toBe(true)
  })

  it('Cenário A no app: três provas amanhã → hoje sem matemática, escola em primeiro lugar', () => {
    // provas FICTÍCIAS, só para o teste
    const exams: ExamView[] = ['Biologia', 'História', 'Física'].map((subject) => ({
      id: `local-${subject}`, subject, date: '2026-10-22', type: 'trimestral', difficulty: 'normal', done: false, source: 'created', orphan: false,
    }))
    const p = plans(initialState, exams)
    expect(p.todaySession).toBeUndefined()
    expect(p.current.schoolBlocks.filter((b) => b.date === WED).map((b) => b.subject)).toEqual(['Biologia', 'Física', 'História'])
    expect(p.current.blockedDays.find((d) => d.date === WED)).toMatchObject({ kind: 'eve' })
    // a próxima sessão de matemática não cai na véspera nem no dia das provas
    expect(p.upcoming?.date).toBe('2026-10-23')
  })

  it('preparação concluída (agenda) aparece feita e não é substituída', () => {
    const exam: ExamView = { id: 'local-z', subject: 'Química', date: '2026-10-25', type: 'simulado', difficulty: 'normal', done: false, source: 'created', orphan: false }
    const p = buildPlans({ today: WED, catalog, state: initialState, exams: [exam], schoolDone: [{ date: WED, examId: exam.id }] })
    expect(p.current.schoolBlocks.filter((b) => b.date === WED)).toEqual([expect.objectContaining({ examId: exam.id, done: true })])
  })

  it('preferências ajustadas mudam o plano (janela de preparação)', () => {
    const exam: ExamView = { id: 'local-w', subject: 'Química', date: '2026-10-25', type: 'simulado', difficulty: 'normal', done: false, source: 'created', orphan: false }
    const p = buildPlans({ today: WED, catalog, state: initialState, exams: [exam], preferences: { schoolWindowDays: 2 } })
    expect(p.current.schoolBlocks.map((b) => `${b.date} ${b.kind}`)).toEqual(['2026-10-23 daily', '2026-10-24 eve'])
  })
})
