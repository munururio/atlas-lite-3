import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ExamView } from '../data/exams'
import { buildCatalog } from '../state/catalog'
import { initialState } from '../state/store'
import { ALL_GREETING_LINES, greetingFor, situationFrom, type GreetingSituation } from './greeting'
import { buildPlans, type Plans } from './plans'

const catalog = buildCatalog(initialState)
const SEEDS = Array.from({ length: 24 }, (_, i) => i)
const all = (situation: GreetingSituation) => new Set(SEEDS.map((seed) => greetingFor(situation, seed)))
// provas FICTÍCIAS de teste
const exam = (subject: string, date: string, difficulty: ExamView['difficulty'] = 'normal'): ExamView => ({
  id: `local-${subject}`,
  subject,
  date,
  type: 'trimestral',
  difficulty,
  done: false,
  source: 'created',
  orphan: false,
})
const plansOn = (today: string, exams: ExamView[] = [], extra: Partial<Parameters<typeof buildPlans>[0]> = {}) =>
  buildPlans({ today, catalog, state: initialState, exams, ...extra })

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-10-21T10:00:00'))
})
afterEach(() => vi.useRealTimers())

describe('a frase do topo segue a situação do dia', () => {
  it('véspera de Português reclama de Português (qualquer jeito de escrever a matéria)', () => {
    for (const subject of ['Português', 'português', 'Língua Portuguesa', 'Gramática']) {
      for (const line of all({ kind: 'eve', subjects: [subject], prepDone: false })) expect(line, subject).toMatch(/Português/)
    }
  })

  it('cada matéria tem a sua; Educação Física não vira Física; matéria desconhecida usa o nome dela', () => {
    expect([...all({ kind: 'eve', subjects: ['Química'], prepDone: false })].every((l) => /Química/.test(l))).toBe(true)
    expect([...all({ kind: 'eve', subjects: ['Educação Física'], prepDone: false })]).toEqual(['Prova de Educação Física? Alonga e confia.'])
    expect([...all({ kind: 'eve', subjects: ['Robótica'], prepDone: false })].every((l) => l.includes('Robótica'))).toBe(true)
  })

  it('várias provas amanhã: conta ou lista todas; preparação feita: manda descansar', () => {
    const subjects = ['Biologia', 'História', 'Física']
    for (const line of all({ kind: 'eve', subjects, prepDone: false })) expect(line).toMatch(/Três provas|Biologia, História e Física/)
    for (const line of all({ kind: 'eve', subjects, prepDone: true })) expect(line).toContain('Biologia, História e Física')
    for (const line of all({ kind: 'exam-day', subjects: ['Química'] })) expect(line).toContain('Química')
  })

  it('dia livre, sessão, sessão feita e só escola têm frases próprias, e variam', () => {
    expect([...all({ kind: 'free' })].some((l) => /livre|folga|Descansar/.test(l))).toBe(true)
    expect(all({ kind: 'study' }).size).toBeGreaterThan(2)
    expect([...all({ kind: 'session-done' })].every((l) => !/\?$/.test(l))).toBe(true)
    for (const line of all({ kind: 'school-only', subject: 'Geografia' })) expect(line).toContain('Geografia')
  })

  it('mesma semente, mesma frase (não pisca); nenhuma frase fica com marcador ou longa demais', () => {
    expect(greetingFor({ kind: 'study' }, 7)).toBe(greetingFor({ kind: 'study' }, 7))
    expect(greetingFor({ kind: 'study' }, -3)).toBeTruthy()
    for (const line of ALL_GREETING_LINES) {
      expect(line.length, line).toBeLessThanOrEqual(64)
      expect(/[{}]/.test(line.replace(/\{(materia|lista|n)\}/g, '')), line).toBe(false)
    }
  })
})

describe('a situação sai do plano', () => {
  it('Cenário A: três provas amanhã → véspera com as três matérias', () => {
    const p = plansOn('2026-10-21', [exam('Biologia', '2026-10-22'), exam('História', '2026-10-22'), exam('Física', '2026-10-22')])
    expect(situationFrom(p)).toEqual({ kind: 'eve', subjects: ['Biologia', 'Física', 'História'], prepDone: false })
  })

  it('véspera: "preparação feita" só quando todas as provas de amanhã tiveram a sua', () => {
    const exams = [exam('Biologia', '2026-10-22', 'dificil'), exam('História', '2026-10-22'), exam('Física', '2026-10-22'), exam('Arte', '2026-10-22')]
    const done = (ids: string[]) => ids.map((id) => ({ date: '2026-10-21', examId: id }))
    // 40 min no dia: só cabem duas preparações; as outras duas ficam sem tempo
    const tight = { preferences: { dailyMinutes: 40 } }
    const blocks = plansOn('2026-10-21', exams, tight).current.schoolBlocks.filter((b) => b.date === '2026-10-21')
    expect(blocks).toHaveLength(2)
    const someDone = plansOn('2026-10-21', exams, { ...tight, schoolDone: done(blocks.map((b) => b.examId)) })
    expect(situationFrom(someDone)).toMatchObject({ kind: 'eve', prepDone: false })
    // com tempo para todas e todas feitas: aí sim
    const allDone = plansOn('2026-10-21', exams, { schoolDone: done(exams.map((e) => e.id)) })
    expect(situationFrom(allDone)).toMatchObject({ kind: 'eve', prepDone: true })
  })

  it('véspera com duas provas da mesma matéria: uma preparação feita não cobre as duas', () => {
    const exams = [exam('Matemática', '2026-10-22'), { ...exam('Matemática', '2026-10-22'), id: 'local-Matemática-simulado', type: 'simulado' as const }]
    const blocks = plansOn('2026-10-21', exams).current.schoolBlocks.filter((b) => b.date === '2026-10-21')
    expect(blocks).toHaveLength(2)
    const one = plansOn('2026-10-21', exams, { schoolDone: [{ date: '2026-10-21', examId: blocks[0].examId }] })
    expect(situationFrom(one)).toMatchObject({ kind: 'eve', subjects: ['Matemática', 'Matemática'], prepDone: false })
    const both = plansOn('2026-10-21', exams, { schoolDone: blocks.map((b) => ({ date: '2026-10-21', examId: b.examId })) })
    expect(situationFrom(both)).toMatchObject({ kind: 'eve', prepDone: true })
  })

  it('dia de prova, dia de sessão, só escola e dia livre', () => {
    expect(situationFrom(plansOn('2026-10-21', [exam('Português', '2026-10-21')]))).toEqual({ kind: 'exam-day', subjects: ['Português'] })
    expect(situationFrom(plansOn('2026-10-21'))).toEqual({ kind: 'study' })
    // segunda, semana com prova difícil (sem sessão opcional): só a preparação escolar
    vi.setSystemTime(new Date('2026-10-19T10:00:00'))
    const hard = plansOn('2026-10-19', [exam('Geografia', '2026-10-24', 'dificil')])
    expect(hard.todaySession).toBeUndefined()
    expect(situationFrom(hard)).toEqual({ kind: 'school-only', subject: 'Geografia' })
    expect(situationFrom(plansOn('2026-10-19'))).toEqual({ kind: 'free' })
  })

  it('sessão de hoje toda feita → sessão feita', () => {
    const p = plansOn('2026-10-21')
    const done: Plans = { ...p, todaySession: { ...p.todaySession!, tasks: p.todaySession!.tasks.map((t) => ({ ...t, done: true })) } }
    expect(situationFrom(done)).toEqual({ kind: 'session-done' })
  })
})
