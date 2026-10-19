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

  it('atividade maior que a sessão não passa da disponibilidade do dia depois da escola: vai para outro dia', () => {
    const big: PlannerModule = { id: 'g', code: 'G', prerequisites: [], items: [lesson('g.l1', 75), lesson('g.l2', 10)] }
    // 90 min por dia; quarta e quinta têm 30 min de preparação para Química (sábado) → 60 min livres
    const p = plan({ modules: [big], exams: [exam('Química', SAT, 'normal')], preferences: { dailyMinutes: 90, minSessionMinutes: 30 } })
    for (const s of p.sessions) {
      const school = p.schoolBlocks.filter((b) => b.date === s.date).reduce((sum, b) => sum + b.minutes, 0)
      expect(s.plannedMinutes + school).toBeLessThanOrEqual(90 + 5)
    }
    expect(p.sessions.flatMap((s) => s.tasks.map((t) => t.itemId))).not.toContain('g.l1')
    expect(p.limitations.find((l) => l.code === 'too-long')?.message).toMatch(/^g\.l1 \(75 min\) não cabe/)
    // num dia sem escola, a mesma atividade entra sozinha
    const free = plan({ modules: [big], preferences: { dailyMinutes: 90 } })
    expect(ids(free, 0)[0]).toBe('g.l1')
    expect(codes(free)).not.toContain('too-long')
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

const school = (p: WeeklyPlan) => p.schoolBlocks.map((b) => `${b.date} ${b.kind} ${b.subject} ${b.minutes}${b.done ? ' feito' : ''}`)
const prep = (date: string, examId: string) => ({ date, examId })

describe('escola em primeiro lugar: bloqueio, não preferência', () => {
  it('Cenário A: três provas amanhã → zero matemática hoje e uma preparação para cada prova', () => {
    const exams = [exam('Biologia', THU, 'normal'), exam('História', THU, 'leve'), exam('Física', THU, 'dificil')]
    const p = plan({ today: WED, exams })
    expect(p.sessions.some((s) => s.date === WED)).toBe(false)
    expect(school(p).filter((b) => b.startsWith(WED))).toEqual([
      `${WED} eve Física 60`,
      `${WED} eve Biologia 45`,
      `${WED} eve História 30`,
    ])
    expect(p.blockedDays.map((d) => `${d.date} ${d.kind}`)).toEqual([`${WED} eve`, `${THU} exam`])
    expect(codes(p)).toContain('blocked-today')
    // o dia da prova também fica sem matemática nova
    expect(p.sessions.some((s) => s.date === THU)).toBe(false)
  })

  it('qualquer prova bloqueia a véspera, até a leve; o dia da prova também', () => {
    const p = plan({ exams: [exam('Arte', FRI, 'leve')] })
    expect(p.sessions.map((s) => s.date)).not.toContain(THU)
    expect(p.sessions.map((s) => s.date)).not.toContain(FRI)
    expect(dates(p)).toEqual([`${MON}:optional`, `${WED}:required`, `${SAT}:required`])
  })

  it('semana cheia de provas: meta reduzida, sem dívida e sem limitação falsa', () => {
    const p = plan({ exams: [exam('A', TUE, 'leve'), exam('B', THU, 'leve'), exam('C', SAT, 'leve')] })
    expect(dates(p)).toEqual([`${SUN}:required`])
    expect(codes(p)).toContain('goal-reduced')
    expect(p.limitations.map((l) => l.code)).not.toContain('not-enough-days')
  })

  it('véspera marcada como indisponível: limitação explícita, nada inventado', () => {
    const p = plan({ unavailable: [MON], exams: [exam('Química', TUE, 'normal')] })
    expect(p.schoolBlocks.filter((b) => b.date === MON)).toEqual([])
    expect(p.limitations.map((l) => l.code)).toContain('eve-unavailable')
  })

  it('véspera com mais preparação do que tempo: reduz cada bloco e avisa', () => {
    const p = plan({ exams: [exam('A', TUE, 'dificil'), exam('B', TUE, 'dificil'), exam('C', TUE, 'dificil')] })
    expect(school(p).filter((b) => b.startsWith(MON))).toEqual([`${MON} eve A 50`, `${MON} eve B 50`, `${MON} eve C 50`])
    expect(p.limitations.map((l) => l.code)).toContain('school-tight')
  })

  it('matemática já feita na véspera fica registrada, mas nada novo entra', () => {
    const p = plan({ today: WED, exams: [exam('Química', THU, 'normal')], progress: doneOn(WED, 'b1.l1') })
    const today = p.sessions.find((s) => s.date === WED)!
    expect(today.tasks.map((t) => [t.itemId, t.done])).toEqual([['b1.l1', true]])
    expect(today.kind).toBe('optional')
  })

  it('matemática feita num dia bloqueado conta na meta: a semana não pede as duas sessões de novo', () => {
    const exams = [exam('Química', TUE, 'normal')]
    const p = plan({ exams, progress: doneOn(MON, 'b1.l1') })
    expect(dates(p)).toEqual([`${MON}:optional`, `${WED}:required`, `${THU}:optional`])
    expect(codes(p)).not.toContain('not-enough-days')
    // amanhã, a sessão de segunda vira dia feito: a meta continua a mesma
    const tomorrow = plan({ today: TUE, exams, progress: doneOn(MON, 'b1.l1') })
    expect(dates(tomorrow).filter((d) => d.endsWith('required'))).toEqual([`${WED}:required`])
  })

  it('prova realizada hoje: o dia continua sendo de prova, sem matemática nova; só a preparação some', () => {
    const p = plan({ today: WED, exams: [exam('Química', WED, 'normal', { done: true })] })
    expect(p.blockedDays.map((d) => `${d.date} ${d.kind}`)).toEqual([`${WED} exam`])
    expect(p.sessions.map((s) => s.date)).not.toContain(WED)
    expect(p.schoolBlocks).toEqual([])
    // véspera de prova já realizada (antecipada) não bloqueia
    const early = plan({ today: WED, exams: [exam('Química', THU, 'normal', { done: true })] })
    expect(early.blockedDays.map((d) => d.date)).toEqual([THU])
  })

  it('véspera: preparação de outra matéria já feita hoje conta no tempo do dia', () => {
    const c = exam('C', SAT, 'normal')
    // hoje você estudou C (30 min); as preparações da véspera dividem o que sobra dos 90 min
    const p = plan({ exams: [exam('A', TUE, 'dificil'), exam('B', TUE, 'normal'), c], schoolDone: [prep(MON, c.id)], preferences: { dailyMinutes: 90 } })
    const mon = p.schoolBlocks.filter((b) => b.date === MON)
    expect(mon.find((b) => b.subject === 'C')).toMatchObject({ kind: 'daily', done: true, minutes: 30 })
    expect(mon.reduce((sum, b) => sum + b.minutes, 0)).toBeLessThanOrEqual(90)
    expect(p.limitations.find((l) => l.code === 'school-tight')?.message).toMatch(/60 min disponíveis/)
  })

  it('véspera com muitas provas e pouco tempo: a soma nunca passa do dia; o que não cabe é dito', () => {
    const exams = [exam('A', TUE, 'dificil'), exam('B', TUE, 'leve'), exam('C', TUE, 'leve'), exam('D', TUE, 'leve')]
    const p = plan({ exams, preferences: { dailyMinutes: 60 } })
    const mon = p.schoolBlocks.filter((b) => b.date === MON)
    expect(mon.reduce((sum, b) => sum + b.minutes, 0)).toBeLessThanOrEqual(60)
    expect(mon.map((b) => `${b.subject} ${b.minutes}`)).toEqual(['A 15', 'B 15', 'C 15', 'D 15'])
    const tiny = plan({ exams, preferences: { dailyMinutes: 40 } })
    expect(school(tiny).filter((b) => b.startsWith(MON))).toEqual([`${MON} eve A 25`, `${MON} eve B 15`])
    expect(tiny.limitations.find((l) => l.code === 'school-tight')?.message).toMatch(/Sem tempo para C e D nesse dia/)
  })

  it('escola e matemática respeitam a disponibilidade geral do dia', () => {
    const exams = [exam('Química', SAT, 'normal')]
    const tight = plan({ exams, preferences: { dailyMinutes: 100 } })
    const wed = tight.sessions.find((s) => s.date === WED)!
    expect(wed.budgetMinutes).toBe(70)
    expect(wed.plannedMinutes).toBeLessThanOrEqual(75)
    expect(codes(tight)).toContain('session-reduced')
    // com só 60 min por dia, dia com preparação não comporta uma sessão de verdade
    const tiny = plan({ exams, preferences: { dailyMinutes: 60 } })
    expect(dates(tiny)).toEqual([`${SUN}:required`])
    expect(tiny.limitations.map((l) => l.code)).toContain('not-enough-days')
  })
})

describe('preparação escolar diária', () => {
  it('prova na janela: 30 min por dia até a véspera; a véspera tem o tempo da dificuldade', () => {
    const p = plan({ exams: [exam('Geografia', SUN, 'normal')] })
    expect(school(p)).toEqual([
      `${MON} daily Geografia 30`,
      `${TUE} daily Geografia 30`,
      `${WED} daily Geografia 30`,
      `${THU} daily Geografia 30`,
      `${FRI} daily Geografia 30`,
      `${SAT} eve Geografia 45`,
    ])
    expect(p.schoolBlocks.every((b) => b.label === 'Estudar Geografia')).toBe(true)
    expect(codes(p)).not.toContain('prep-short')
  })

  it('a preparação é separada da matemática: os dois cabem no mesmo dia', () => {
    const p = plan({ exams: [exam('Geografia', SUN, 'normal')] })
    expect(dates(p)).toEqual([`${WED}:required`, `${THU}:required`, `${FRI}:optional`])
    expect(p.sessions.every((s) => s.budgetMinutes === 90)).toBe(true)
  })

  it('prova além da janela ainda não gera preparação; a janela é configurável', () => {
    expect(plan({ exams: [exam('Geografia', '2026-11-10', 'normal')] }).schoolBlocks).toEqual([])
    const p = plan({ exams: [exam('Geografia', SUN, 'normal')], preferences: { schoolWindowDays: 3 } })
    expect(school(p)).toEqual([`${THU} daily Geografia 30`, `${FRI} daily Geografia 30`, `${SAT} eve Geografia 45`])
  })

  it('várias provas: urgência, dificuldade e o que falta decidem; véspera de cada uma garantida', () => {
    const p = plan({ exams: [exam('Química', SAT, 'dificil'), exam('Geografia', FRI, 'leve')] })
    expect(school(p)).toEqual([
      `${MON} daily Química 30`,
      `${TUE} daily Química 30`,
      `${WED} daily Geografia 30`,
      `${THU} eve Geografia 30`,
      `${FRI} eve Química 60`,
    ])
    // pouco tempo para tudo: o plano diz quanto coube
    expect(p.notes.filter((n) => n.code === 'prep-short').map((n) => n.message)).toEqual([
      'Geografia (23/10): 1 de 2 preparações diárias cabem antes da véspera.',
      'Química (24/10): 2 de 5 preparações diárias cabem antes da véspera.',
    ])
  })

  it('preparação concluída não se repete: o dia fica com ela e o que foi feito conta', () => {
    const geo = exam('Geografia', SUN, 'normal')
    const qui = exam('Química', SAT, 'normal')
    // hoje você estudou Geografia, mesmo que o plano fosse sugerir Química
    const p = plan({ exams: [geo, qui], schoolDone: [prep(MON, geo.id)] })
    expect(school(p).filter((b) => b.startsWith(MON))).toEqual([`${MON} daily Geografia 30 feito`])
    expect(p.schoolBlocks.filter((b) => b.date === MON)).toHaveLength(1)
    // preparações anteriores contam na distribuição
    const before = plan({ today: WED, exams: [geo, qui] })
    const after = plan({ today: WED, exams: [geo, qui], schoolDone: [prep(MON, qui.id), prep(TUE, qui.id)] })
    expect(before.schoolBlocks[0].subject).toBe('Química')
    expect(after.schoolBlocks[0].subject).toBe('Geografia')
  })

  it('na véspera, cada prova de amanhã tem a sua; a feita aparece como feita', () => {
    const a = exam('Biologia', TUE, 'normal')
    const b = exam('História', TUE, 'leve')
    const p = plan({ exams: [a, b], schoolDone: [prep(MON, b.id)] })
    expect(school(p).filter((x) => x.startsWith(MON))).toEqual([`${MON} eve Biologia 45`, `${MON} eve História 30 feito`])
  })

  it('prova já realizada não gera preparação; preparação diária zerada mantém a véspera', () => {
    expect(plan({ exams: [exam('A', THU, 'normal', { done: true })] }).schoolBlocks).toEqual([])
    const p = plan({ exams: [exam('A', THU, 'normal')], preferences: { schoolDailyMinutes: 0 } })
    expect(school(p)).toEqual([`${WED} eve A 45`])
  })

  it('preparações planejadas antes do plano (semana anterior) contam na distribuição', () => {
    const hard = exam('Física', SUN, 'dificil')
    const p = plan({ exams: [hard, exam('Arte', SUN, 'leve')], scheduledBlocks: { [hard.id]: 5 } })
    expect(p.schoolBlocks[0].subject).toBe('Arte')
  })
})
