import { describe, expect, it } from 'vitest'
import type { Plans } from '../planner/plans'
import type { MathSession, PlannedTask, WeeklyPlan } from '../planner/types'
import { readFileSync } from 'node:fs'
import { emptyStateAction, nextAction, POSTPONED } from './nextAction'

const week = (over: Partial<WeeklyPlan> = {}): WeeklyPlan =>
  ({ today: '2026-10-21', weekStart: '2026-10-19', weekEnd: '2026-10-25', sessions: [], schoolBlocks: [], blockedDays: [], doneDays: [], limitations: [], notes: [], ...over }) as WeeklyPlan
const task = (over: Partial<PlannedTask> = {}): PlannedTask =>
  ({ itemId: 'a', title: 'A', kind: 'teoria', minutes: 10, estimated: false, source: 'plan', ...over }) as PlannedTask
const session = (tasks: PlannedTask[], date = '2026-10-21'): MathSession => ({ date, kind: 'required', tasks, plannedMinutes: 30, budgetMinutes: 90 })
const plans = (over: Partial<Plans> = {}): Plans => ({ today: '2026-10-21', current: week(), next: week(), ...over })

describe('nextAction', () => {
  it('sessão de hoje sem nada feito: "Começar" na primeira pendente', () => {
    const a = nextAction(plans({ todaySession: session([task({ itemId: 'x' }), task({ itemId: 'y' })]) }))
    expect(a).toMatchObject({ kind: 'session', isToday: true, label: 'Começar', first: { itemId: 'x' } })
  })

  it('com algo feito, ou com um problema em andamento na frente: "Continuar"', () => {
    expect(nextAction(plans({ todaySession: session([task({ done: true }), task({ itemId: 'y' })]) }))).toMatchObject({ label: 'Continuar', first: { itemId: 'y' } })
    const ongoing = task({ itemId: 'p', kind: 'desafio', problem: { problemId: 'p', role: 'andamento', mode: 'andamento', why: 'w' } as unknown as PlannedTask['problem'] })
    expect(nextAction(plans({ todaySession: session([ongoing]) }))).toMatchObject({ label: 'Continuar' })
  })

  it('sem sessão hoje: "Adiantar" a próxima', () => {
    expect(nextAction(plans({ upcoming: session([task()], '2026-10-23') }))).toMatchObject({ kind: 'session', isToday: false, label: 'Adiantar' })
  })

  it('sessão de hoje toda feita: sem próxima tarefa', () => {
    expect(nextAction(plans({ todaySession: session([task({ done: true })]) }))).toMatchObject({ kind: 'session', first: undefined, pending: [] })
  })

  it('véspera ou dia de prova sem sessão hoje: a escola vem primeiro', () => {
    const blocked = { date: '2026-10-21', kind: 'eve' as const, subjects: ['Física'] }
    expect(nextAction(plans({ current: week({ blockedDays: [blocked] }), upcoming: session([task()], '2026-10-23') }))).toMatchObject({ kind: 'blocked', blocked })
  })

  it('sem sessão: os motivos das duas semanas, sem repetir texto', () => {
    const a = nextAction(plans({
      current: week({ limitations: [{ code: 'no-days', message: 'Nenhum dia.' }, { code: 'too-long', message: 'Longa.' }] }),
      next: week({ limitations: [{ code: 'no-days', message: 'Nenhum dia.' }] }),
    }))
    expect(a).toEqual({ kind: 'empty', reasons: [{ code: 'no-days', message: 'Nenhum dia.' }, { code: 'too-long', message: 'Longa.' }] })
  })
  it('sem sessão: o motivo que explica a falta de sessão vem primeiro, mesmo que o motor o tenha posto depois', () => {
    const a = nextAction(plans({
      current: week({ limitations: [{ code: 'school-tight', message: 'Escola apertada.' } as never, { code: 'no-days', message: 'Nenhum dia.' }] }),
    }))
    expect(a).toEqual({ kind: 'empty', reasons: [{ code: 'no-days', message: 'Nenhum dia.' }, { code: 'school-tight', message: 'Escola apertada.' }] })
  })
})

describe('emptyStateAction', () => {
  it('a ação segue o primeiro motivo', () => {
    expect(emptyStateAction([{ code: 'no-days', message: '' }], true)).toEqual({ to: '/semana', label: 'Ajustar a semana' })
    expect(emptyStateAction([{ code: 'nothing-eligible', message: '' }], false)).toEqual({ to: '/ponto-de-partida', label: 'Definir o ponto de partida' })
    expect(emptyStateAction([{ code: 'nothing-eligible', message: '' }], true)).toEqual({ to: '/treinar', label: 'Abrir Treinar' })
    expect(emptyStateAction([{ code: 'no-challenges', message: '' }], true)).toEqual({ to: '/treinar', label: 'Abrir Treinar' })
    // "nothing-eligible" por adiamento: a ação é a Semana, com ou sem ponto de partida
    const postponed = { code: 'nothing-eligible' as const, message: 'Nada a planejar nesta semana: o que falta está adiado para depois.' }
    expect(emptyStateAction([postponed], true)).toEqual({ to: '/semana', label: 'Ajustar a semana' })
    expect(emptyStateAction([postponed], false)).toEqual({ to: '/semana', label: 'Ajustar a semana' })
    expect(emptyStateAction([], true)).toEqual({ to: '/semana', label: 'Ajustar a semana' })
  })
})

describe('textos do motor lidos na apresentação', () => {
  it('o começo do motivo "adiado" é o que o motor gera hoje (se o motor mudar, este teste avisa)', () => {
    const engine = readFileSync(new URL('../planner/plan.ts', import.meta.url), 'utf8')
    expect(engine).toContain(POSTPONED)
  })
})
