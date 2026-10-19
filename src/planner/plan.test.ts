import { describe, expect, it } from 'vitest'
import { generateWeeklyPlan } from './plan'
import type { PlannerExam, PlannerInput, PlannerModule, PlannerProgress, WeeklyPlan } from './types'

// CATÁLOGO DE TESTE — fictício, com tempos redondos para as contas ficarem legíveis.
const lesson = (id: string, estimatedMinutes: number) => ({ id, title: id, type: 'lesson' as const, estimatedMinutes })
const practice = (id: string, estimatedMinutes: number) => ({ id, title: id, type: 'exercise' as const, estimatedMinutes })

const MODULES: PlannerModule[] = [
  { id: 'b1', code: 'B1', family: 'MB', prerequisites: [], items: [lesson('b1.l1', 20), lesson('b1.l2', 20), practice('b1.x1', 10), practice('b1.lista', 40)] },
  { id: 'b2', code: 'B2', family: 'MB', prerequisites: [], items: [lesson('b2.l1', 30), lesson('b2.l2', 30)] },
  { id: 'fx', code: 'FX', family: 'FX', prerequisites: ['b1', 'b2'], items: [lesson('fx.l1', 45), lesson('fx.l2', 45), lesson('fx.l3', 45)] },
  { id: 'cb', code: 'CB', family: 'CB', prerequisites: ['b1'], items: [lesson('cb.l1', 15), lesson('cb.l2', 15), lesson('cb.l3', 15)] },
]

// semana de segunda 19/10 a domingo 25/10/2026; quarta 21 a sábado 24 são os dias preferidos
const MON = '2026-10-19'
const TUE = '2026-10-20'
const WED = '2026-10-21'
const THU = '2026-10-22'
const FRI = '2026-10-23'
const SAT = '2026-10-24'
const SUN = '2026-10-25'

function plan(patch: Partial<PlannerInput> = {}): WeeklyPlan {
  return generateWeeklyPlan({
    today: MON,
    modules: MODULES,
    progress: {},
    reviews: [],
    exams: [],
    unavailable: [],
    postponed: {},
    ...patch,
  })
}

const done = (...ids: string[]): Record<string, PlannerProgress> =>
  Object.fromEntries(ids.map((id) => [id, { status: 'done' as const, completedOn: '2026-10-01' }]))
const doneOn = (date: string, ...ids: string[]): Record<string, PlannerProgress> =>
  Object.fromEntries(ids.map((id) => [id, { status: 'done' as const, completedOn: date }]))
const exam = (subject: string, date: string, difficulty: PlannerExam['difficulty'], extra: Partial<PlannerExam> = {}): PlannerExam => ({
  id: `prova-${subject}-${date}`,
  subject,
  date,
  difficulty,
  done: false,
  ...extra,
})
const dates = (p: WeeklyPlan) => p.sessions.map((s) => `${s.date}:${s.kind}`)
const ids = (p: WeeklyPlan, i = 0) => p.sessions[i]?.tasks.map((t) => t.itemId) ?? []
const codes = (p: WeeklyPlan) => [...p.limitations, ...p.notes].map((n) => n.code)

describe('sessões da semana', () => {
  it('2 obrigatórias + 1 opcional nos dias preferidos (quarta a sábado)', () => {
    expect(dates(plan())).toEqual([`${WED}:required`, `${THU}:required`, `${FRI}:optional`])
  })

  it('cada sessão cabe em ~90 min nominais, com atividades inteiras e na ordem da trilha', () => {
    const p = plan()
    for (const session of p.sessions) {
      expect(session.plannedMinutes).toBeLessThanOrEqual(95)
      expect(session.budgetMinutes).toBe(90)
    }
    expect(ids(p, 0)).toEqual(['b1.l1', 'b1.l2', 'b1.x1', 'b1.lista'])
    expect(ids(p, 1).slice(0, 2)).toEqual(['b2.l1', 'b2.l2'])
  })

  it('uma atividade maior que a sessão entra sozinha, sem ser cortada', () => {
    const big: PlannerModule = { id: 'g', code: 'G', prerequisites: [], items: [lesson('g.l1', 120), lesson('g.l2', 10)] }
    const p = plan({ modules: [big] })
    expect(p.sessions[0].tasks.map((t) => [t.itemId, t.minutes])).toEqual([['g.l1', 120]])
    expect(ids(p, 1)).toEqual(['g.l2'])
  })

  it('preferência não é obrigação: sem quarta a sábado, usa outros dias livres (inclusive para a opcional)', () => {
    const p = plan({ unavailable: [WED, THU, FRI, SAT] })
    expect(dates(p)).toEqual([`${MON}:required`, `${TUE}:required`, `${SUN}:optional`])
  })

  it('determinístico: mesmo input, mesmo plano', () => {
    const input: Partial<PlannerInput> = { progress: done('b1.l1'), exams: [exam('Biologia', SAT, 'normal')] }
    expect(plan(input)).toEqual(plan(input))
  })
})

describe('pré-requisitos', () => {
  it('módulo só entra quando as aulas dos pré-requisitos estão concluídas ou planejadas antes', () => {
    const p = plan({ progress: done('b1.l1', 'b1.l2', 'b2.l1') })
    // FX espera B2.l2: não entra na sessão em que B2.l2 é planejada, só na seguinte
    const sessionOf = (id: string) => p.sessions.findIndex((s) => s.tasks.some((t) => t.itemId === id))
    expect(sessionOf('fx.l1')).toBeGreaterThan(sessionOf('b2.l2'))
  })

  it('simula a semana: o que foi planejado antes libera o módulo seguinte nas próximas sessões', () => {
    const p = plan()
    expect(ids(p, 0)).toEqual(['b1.l1', 'b1.l2', 'b1.x1', 'b1.lista'])
    expect(ids(p, 1)).toEqual(['b2.l1', 'b2.l2', 'cb.l1', 'cb.l2'])
    // 15 (CB, prioridade) + 45 (FX.l1) = 60; FX.l2 (+45) passaria dos 90
    expect(ids(p, 2)).toEqual(['fx.l1', 'cb.l3'])
  })

  it('exercícios e listas pendentes não bloqueiam (domínio não é barreira)', () => {
    const p = plan({ progress: done('b1.l1', 'b1.l2', 'b2.l1', 'b2.l2') })
    const all = p.sessions.flatMap((s) => s.tasks.map((t) => t.itemId))
    expect(all).toContain('fx.l1')
    expect(all.indexOf('b1.x1')).toBeLessThan(all.indexOf('fx.l1'))
  })

  it('tudo bloqueado por pré-requisitos: limitação explícita, sem agenda falsa', () => {
    const a: PlannerModule = { id: 'a', code: 'A', prerequisites: ['z'], items: [lesson('a.l1', 20)] }
    const z: PlannerModule = { id: 'z', code: 'Z', prerequisites: ['a'], items: [lesson('z.l1', 20)] }
    const p = plan({ modules: [a, z] })
    expect(p.sessions).toEqual([])
    expect(p.limitations.map((l) => l.code)).toEqual(['blocked-by-prerequisites'])
  })
})

describe('combinatória como prioridade', () => {
  it('quando elegível, ocupa até 30 min por sessão sem tirar a sequência da trilha', () => {
    const p = plan({ progress: done('b1.l1', 'b1.l2') })
    const first = p.sessions[0].tasks
    expect(first.filter((t) => t.source === 'priority').map((t) => t.itemId)).toEqual(['cb.l1', 'cb.l2'])
    expect(first.filter((t) => t.source === 'sequence').map((t) => t.itemId)).toEqual(['b1.x1', 'b1.lista'])
    expect(p.sessions[0].plannedMinutes).toBeLessThanOrEqual(95)
  })

  it('não entra antes de os pré-requisitos estarem feitos ou planejados numa sessão anterior', () => {
    const p = plan()
    expect(p.sessions[0].tasks.some((t) => t.moduleId === 'cb')).toBe(false)
    expect(p.sessions[1].tasks.filter((t) => t.source === 'priority').map((t) => t.itemId)).toEqual(['cb.l1', 'cb.l2'])
  })
})

describe('revisões', () => {
  it('revisões vencidas vêm primeiro, até 30 min por sessão; o resto vai para a próxima', () => {
    const reviews = ['b1.l1', 'b1.l2', 'b1.x1', 'b2.l1', 'b2.l2'].map((itemId) => ({ itemId, dueOn: MON }))
    const p = plan({ progress: done('b1.l1', 'b1.l2', 'b1.x1', 'b2.l1', 'b2.l2'), reviews })
    expect(p.sessions[0].tasks.filter((t) => t.source === 'review')).toHaveLength(3)
    expect(p.sessions[1].tasks.filter((t) => t.source === 'review')).toHaveLength(2)
  })

  it('revisão de atividade ainda pendente não duplica: a atividade entra uma vez, pela trilha', () => {
    const p = plan({ reviews: [{ itemId: 'b1.l1', dueOn: MON }] })
    const all = p.sessions.flatMap((s) => s.tasks)
    expect(all.filter((t) => t.itemId === 'b1.l1').map((t) => t.source)).toEqual(['sequence'])
    const ids = all.map((t) => t.itemId)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('revisão respondida hoje consome a sessão de hoje: responder não traz tarefa nova', () => {
    const reviews = ['b1.l1', 'b1.l2', 'b1.x1'].map((itemId) => ({ itemId, dueOn: MON }))
    const before = plan({ today: WED, progress: done('b1.l1', 'b1.l2', 'b1.x1'), reviews })
    const today = before.sessions[0]
    expect(today.date).toBe(WED)
    // respondidas hoje: a próxima revisão vai para daqui a alguns dias
    const answered = reviews.map((r, i) => (i < 2 ? { ...r, dueOn: SAT, reviewedOn: WED } : r))
    const after = plan({ today: WED, progress: done('b1.l1', 'b1.l2', 'b1.x1'), reviews: answered })
    const now = after.sessions[0]
    expect(now.date).toBe(WED)
    expect(now.tasks.filter((t) => t.source === 'review').map((t) => [t.itemId, t.done])).toEqual([
      ['b1.l1', true],
      ['b1.l2', true],
      ['b1.x1', false],
    ])
    expect(now.plannedMinutes).toBe(today.plannedMinutes)
    const pending = (s: typeof now) => s.tasks.filter((t) => !t.done && t.source !== 'review').map((t) => t.itemId)
    expect(pending(now)).toEqual(pending(today))
  })

  it('revisão marcada para depois não entra antes da data', () => {
    const p = plan({ progress: done('b1.l1'), reviews: [{ itemId: 'b1.l1', dueOn: THU }] })
    expect(p.sessions[0].tasks.some((t) => t.source === 'review')).toBe(false)
    expect(p.sessions[1].tasks[0]).toMatchObject({ itemId: 'b1.l1', source: 'review' })
  })
})

describe('tempo real × carga nominal', () => {
  it('terminar rápido não traz tarefa nova: o que foi feito hoje consome a sessão de hoje', () => {
    const before = plan({ today: WED })
    expect(ids(before, 0)).toEqual(['b1.l1', 'b1.l2', 'b1.x1', 'b1.lista'])
    const after = plan({ today: WED, progress: doneOn(WED, 'b1.l1', 'b1.l2', 'b1.x1', 'b1.lista') })
    expect(after.sessions[0].date).toBe(WED)
    expect(after.sessions[0].tasks.map((t) => [t.itemId, t.done])).toEqual([
      ['b1.l1', true],
      ['b1.l2', true],
      ['b1.x1', true],
      ['b1.lista', true],
    ])
  })

  it('a sessão começada hoje conta, mesmo fora dos dias preferidos', () => {
    const p = plan({ today: MON, progress: doneOn(MON, 'b1.l1') })
    expect(dates(p)[0]).toBe(`${MON}:required`)
    expect(p.sessions[0].tasks[0]).toMatchObject({ itemId: 'b1.l1', done: true })
  })

  it('duração conferida vale mais que a estimativa e não é marcada como estimativa', () => {
    const confirmed: PlannerModule = { id: 'c', code: 'C', prerequisites: [], items: [{ id: 'c.l1', title: 'c', type: 'lesson', estimatedMinutes: 30, confirmedMinutes: 25 }] }
    expect(plan({ modules: [confirmed] }).sessions[0].tasks[0]).toMatchObject({ minutes: 25, estimated: false })
  })

  it('atividade sem tempo conhecido usa a estimativa padrão, marcada como estimativa', () => {
    const unknown: PlannerModule = { id: 'u', code: 'U', prerequisites: [], items: [{ id: 'u.l1', title: 'u', type: 'lesson' }] }
    expect(plan({ modules: [unknown] }).sessions[0].tasks[0]).toMatchObject({ minutes: 15, estimated: true })
    expect(codes(plan({ modules: [unknown] }))).toContain('estimates')
  })
})

describe('interrupções e disponibilidade', () => {
  it('sessão perdida não vira dívida: o plano recomeça da fila, sem duplicar', () => {
    const p = plan({ today: THU })
    expect(dates(p)).toEqual([`${THU}:required`, `${FRI}:required`, `${SAT}:optional`])
    const all = p.sessions.flatMap((s) => s.tasks.map((t) => t.itemId))
    expect(new Set(all).size).toBe(all.length)
    expect(ids(p, 0)[0]).toBe('b1.l1')
  })

  it('semana já cumprida: só a opcional', () => {
    const p = plan({ today: WED, progress: { ...doneOn(MON, 'b1.l1'), ...doneOn(TUE, 'b1.l2') } })
    expect(dates(p)).toEqual([`${WED}:optional`])
    expect(p.doneDays.map((d) => d.date)).toEqual([MON, TUE])
    expect(codes(p)).toContain('goal-met')
  })

  it('semana sem nenhum dia livre: limitação, nenhuma sessão inventada', () => {
    const p = plan({ unavailable: [MON, TUE, WED, THU, FRI, SAT, SUN] })
    expect(p.sessions).toEqual([])
    expect(p.limitations.map((l) => l.code)).toEqual(['no-days'])
  })

  it('só um dia livre: 1 sessão e a limitação dita, sem compensar depois', () => {
    const p = plan({ today: SAT, unavailable: [SUN] })
    expect(dates(p)).toEqual([`${SAT}:required`])
    expect(p.limitations.map((l) => l.code)).toEqual(['not-enough-days'])
  })

  it('adiar: a atividade sai das sessões antes da data e volta depois', () => {
    const p = plan({ postponed: { 'b1.l1': THU } })
    expect(ids(p, 0)).not.toContain('b1.l1')
    expect(ids(p, 1)).toContain('b1.l1')
  })

  it('tudo adiado para depois da semana: diz isso em vez de um plano vazio silencioso', () => {
    const only: PlannerModule = { id: 'o', code: 'O', prerequisites: [], items: [lesson('o.l1', 20)] }
    const p = plan({ modules: [only], postponed: { 'o.l1': '2026-11-02' } })
    expect(p.sessions).toEqual([])
    expect(p.limitations.map((l) => l.code)).toEqual(['nothing-eligible'])
  })

  it('catálogo todo concluído: limitação, nada inventado', () => {
    const everything = MODULES.flatMap((m) => m.items.map((i) => i.id))
    const p = plan({ progress: done(...everything) })
    expect(p.sessions).toEqual([])
    expect(p.limitations.map((l) => l.code)).toEqual(['nothing-eligible'])
  })
})

describe('provas escolares', () => {
  it('blocos genéricos "Estudar <matéria>" nos dias anteriores, pela dificuldade', () => {
    const p = plan({ exams: [exam('Biologia', SAT, 'leve'), exam('História', SUN, 'normal')] })
    expect(p.schoolBlocks.map((b) => `${b.date} ${b.label}`)).toEqual([
      `${FRI} Estudar Biologia`,
      `${FRI} Estudar História`,
      `${SAT} Estudar História`,
    ])
    expect(p.schoolBlocks.every((b) => b.minutes === 45)).toBe(true)
  })

  it('prova difícil: 3 blocos; matemática evita o dia da prova e a véspera; opcional suspensa', () => {
    const p = plan({ exams: [exam('Física', FRI, 'dificil')] })
    expect(p.schoolBlocks.map((b) => b.date)).toEqual([TUE, WED, THU])
    expect(dates(p)).toEqual([`${WED}:required`, `${SAT}:required`])
    expect(codes(p)).toContain('optional-suspended')
  })

  it('evitar o dia da prova vale mais que a preferência de dia da semana', () => {
    const p = plan({ unavailable: [THU, FRI, SAT], exams: [exam('Química', WED, 'normal')] })
    expect(p.sessions.map((s) => s.date)).not.toContain(WED)
    expect(dates(p)).toEqual([`${MON}:required`, `${TUE}:required`, `${SUN}:optional`])
  })

  it('conflito: prova amanhã e hoje indisponível → limitação explícita', () => {
    const p = plan({ unavailable: [MON], exams: [exam('Química', TUE, 'normal')] })
    expect(p.schoolBlocks).toEqual([])
    expect(p.limitations.map((l) => l.code)).toContain('exam-no-day')
  })

  it('poucos dias antes da prova: coloca o que cabe e avisa', () => {
    const p = plan({ exams: [exam('Física', TUE, 'dificil')] })
    expect(p.schoolBlocks.map((b) => b.date)).toEqual([MON])
    expect(codes(p)).toContain('exam-partial')
  })

  it('blocos já marcados antes da semana contam: não pede de novo nem acusa falta', () => {
    const hard = exam('Física', TUE, 'dificil')
    const p = plan({ exams: [hard], scheduledBlocks: { [hard.id]: 2 } })
    expect(p.schoolBlocks.map((b) => b.date)).toEqual([MON])
    expect(codes(p)).not.toContain('exam-partial')
    expect(plan({ exams: [hard], scheduledBlocks: { [hard.id]: 3 } }).schoolBlocks).toEqual([])
  })

  it('no máximo 2 blocos escolares por dia', () => {
    const p = plan({ exams: [exam('A', WED, 'leve'), exam('B', WED, 'leve'), exam('C', WED, 'leve')] })
    expect(p.schoolBlocks.filter((b) => b.date === TUE)).toHaveLength(2)
    expect(p.schoolBlocks.filter((b) => b.date === MON)).toHaveLength(1)
  })

  it('prova realizada, de hoje ou distante não gera blocos', () => {
    const p = plan({
      exams: [exam('A', THU, 'normal', { done: true }), exam('B', MON, 'dificil'), exam('C', '2026-11-20', 'dificil')],
    })
    expect(p.schoolBlocks).toEqual([])
    expect(codes(p)).toContain('exam-today')
  })
})
