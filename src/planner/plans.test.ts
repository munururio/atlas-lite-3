import { loadBank } from '../state/bank'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ExamView } from '../data/exams'
import { buildCatalog } from '../state/catalog'
import { initialState, reducer, type Action, type AtlasState } from '../state/store'
import { buildPlans } from './plans'

beforeAll(() => loadBank())

const catalog = buildCatalog(initialState)
const WED = '2026-10-21'
const modA = (catalog.itemsByModule.get('mod-1') ?? []).map((i) => i.id)
const run = (state: AtlasState, ...actions: Action[]) => actions.reduce(reducer, state)
const plans = (state: AtlasState, exams: ExamView[] = []) => buildPlans({ today: WED, catalog, state, exams })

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

describe('o plano segue o que você sabe (cenários)', () => {
  it('módulo que você criou, sem habilidade ligada: fora do plano, mas dito (não some em silêncio)', () => {
    // módulo e atividades FICTÍCIOS de teste
    const state = run(
      initialState,
      { type: 'addModule', module: { id: 'meu-1', code: 'MEU', title: 'Meu material', areaId: 'matematica', origin: 'complement', prerequisites: [], custom: true } },
      { type: 'addItem', item: { id: 'meu-1.a', moduleId: 'meu-1', title: 'Atividade minha', type: 'lesson', custom: true } },
      { type: 'addItem', item: { id: 'meu-1.b', moduleId: 'meu-1', title: 'Outra atividade', type: 'exercise', custom: true } },
    )
    // o catálogo inclui os seus módulos
    const withMine = (s: AtlasState) => buildPlans({ today: WED, catalog: buildCatalog(s), state: s, exams: [] })
    const p = withMine(state)
    expect(p.current.notes.find((n) => n.code === 'custom-unplanned')?.message).toBe(
      'Seu módulo MEU não está ligado a uma habilidade do Atlas: o plano não o agenda. Estude pela Trilha, em Materiais do curso.',
    )
    expect([...p.current.sessions, ...p.next.sessions].flatMap((x) => x.tasks).some((t) => t.itemId.startsWith('meu-1.'))).toBe(false)
    // tudo feito: o aviso some
    const done = run(state, ...['meu-1.a', 'meu-1.b'].map((itemId): Action => ({ type: 'setStatus', itemId, moduleId: 'meu-1', status: 'done' })))
    expect(withMine(done).current.notes.map((n) => n.code)).not.toContain('custom-unplanned')
  })
})

// ── PR-P4: o plano usa o seletor (plano D7, D9, D10 e D12) ────────────────