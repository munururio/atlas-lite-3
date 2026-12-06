import '../test/vocabulary'
import { describe, expect, it } from 'vitest'
import { buildEvidence, type Band } from '../curriculum/evidence'
import type { DeclaredLevel } from '../curriculum/knowledge'
import type { Attempt, InProgress, OlympicProblemV2 } from '../curriculum/olympic'
import type { Nudge, SelectorState } from '../curriculum/select'
import { SKILLS } from '../curriculum/skills'
import { generateWeeklyPlan } from './plan'
import type { OlympicPlanInput, PlannedTask, PlannerActivity, PlannerExam, PlannerInput, PlannerProgress, SkillBlock, WeeklyPlan } from './types'

// FILA DE TESTE — fictícia, com tempos redondos para as contas ficarem legíveis.
const act = (id: string, kind: PlannerActivity['kind'], estimatedMinutes: number | undefined, extra: Partial<PlannerActivity> = {}): PlannerActivity => ({
  id,
  title: id,
  kind,
  ...(estimatedMinutes !== undefined && { estimatedMinutes }),
  ...extra,
})
const block = (skillId: string, step: SkillBlock['step'], activities: PlannerActivity[], extra: Partial<SkillBlock> = {}): SkillBlock => ({
  skillId,
  skillName: skillId.toUpperCase(),
  step,
  activities,
  reason: `motivo ${skillId}`,
  olympic: `olímpico ${skillId}`,
  unlocks: [],
  requires: [],
  ...extra,
})

// A: aprender, dois trechos de 30 min de teoria, com a Fixação de cada um
const A = block('a', 'aprender', [
  act('a.l1', 'aula', 20, { unit: 1 }),
  act('a.e1', 'exemplo', 10, { unit: 1 }),
  act('a.l2', 'aula', 20, { unit: 2 }),
  act('a.e2', 'exemplo', 10, { unit: 2 }),
  act('a.x1', 'fixacao', 10, { unit: 1, practiceLevel: 1 }),
  act('a.x2', 'fixacao', 10, { unit: 2, practiceLevel: 1 }),
])
// B: fixar, seis exercícios de 10 min
const B = block('b', 'fixar', [1, 2, 3, 4, 5, 6].map((n) => act(`b.x${n}`, 'fixacao', 10, { practiceLevel: 1 })))
// C: consolidar, duas listas de Embasamento
const C = block('c', 'consolidar', [act('c.lista1', 'embasamento', 40, { practiceLevel: 2 }), act('c.lista2', 'embasamento', 60, { practiceLevel: 2 })])
// D: desafiar, três problemas olímpicos (tempo nominal padrão)
const D = block('d', 'desafiar', ['ob:d1', 'ob:d2', 'ob:d3'].map((id) => act(id, 'desafio', undefined, { practiceLevel: 3, url: 'https://example.org' })))
const QUEUE = [A, B, C, D]
const ACTIVITIES = QUEUE.flatMap((b) => b.activities)

// semana de segunda 19/10 a domingo 25/10/2026; quarta 21 a sábado 24 são os dias preferidos
const MON = '2026-10-19'
const TUE = '2026-10-20'
const WED = '2026-10-21'
const THU = '2026-10-22'
const FRI = '2026-10-23'
const SAT = '2026-10-24'
const SUN = '2026-10-25'

function plan(patch: Partial<PlannerInput> = {}): WeeklyPlan {
  const queue = patch.queue ?? QUEUE
  return generateWeeklyPlan({
    today: MON,
    queue,
    activities: patch.activities ?? queue.flatMap((b) => b.activities),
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

  it('preferência não é obrigação: sem quarta a sábado, usa outros dias livres (inclusive para a opcional)', () => {
    const p = plan({ unavailable: [WED, THU, FRI, SAT] })
    expect(dates(p)).toEqual([`${MON}:required`, `${TUE}:required`, `${SUN}:optional`])
  })

  it('determinístico: mesmo input, mesmo plano', () => {
    const input: Partial<PlannerInput> = { progress: done('a.l1'), exams: [exam('Biologia', SAT, 'normal')] }
    expect(plan(input)).toEqual(plan(input))
  })
})

describe('composição pedagógica da sessão', () => {
  it('teoria por trecho (até ~45 min) seguida da Fixação do mesmo trecho; a segunda habilidade é prática', () => {
    const p = plan()
    expect(ids(p, 0)).toEqual(['a.l1', 'a.e1', 'a.x1', 'b.x1', 'b.x2', 'b.x3', 'b.x4'])
    expect(p.sessions[0].plannedMinutes).toBeLessThanOrEqual(95)
    // a sessão seguinte continua de onde parou, no mesmo formato
    expect(ids(p, 1)).toEqual(['a.l2', 'a.e2', 'a.x2', 'b.x5', 'b.x6'])
    // depois: uma lista de Embasamento e desafios olímpicos (até 2)
    expect(ids(p, 2)).toEqual(['c.lista1', 'ob:d1', 'ob:d2'])
  })

  it('cada tarefa diz a habilidade, o passo, o porquê e o rumo olímpico', () => {
    const [first] = plan().sessions[0].tasks
    expect(first).toMatchObject({ skillId: 'a', skillName: 'A', step: 'aprender', reason: 'motivo a', olympic: 'olímpico a', source: 'skill' })
  })

  it('no máximo um bloco de teoria nova por sessão, e no máximo duas habilidades', () => {
    const E = block('e', 'aprender', [act('e.l1', 'aula', 20, { unit: 9 })])
    const p = plan({ queue: [A, E, B, C] })
    const skills = (i: number) => [...new Set(p.sessions[i].tasks.map((t) => t.skillId))]
    expect(skills(0)).toEqual(['a', 'b'])
    for (const session of p.sessions) {
      expect(new Set(session.tasks.map((t) => t.skillId)).size).toBeLessThanOrEqual(2)
      expect(new Set(session.tasks.filter((t) => t.step === 'aprender').map((t) => t.skillId)).size).toBeLessThanOrEqual(1)
    }
  })

  it('não completa os 90 min com aulas: sem prática adequada, a sessão fica menor e o plano diz', () => {
    const p = plan({ queue: [A] })
    expect(ids(p, 0)).toEqual(['a.l1', 'a.e1', 'a.x1'])
    expect(p.sessions[0].plannedMinutes).toBe(40)
    expect(codes(p)).toContain('session-short')
  })

  it('trecho maior que a sessão entra sozinho, sem ser cortado', () => {
    const big = block('g', 'aprender', [act('g.l1', 'aula', 120, { unit: 1 }), act('g.l2', 'aula', 10, { unit: 2 })])
    const p = plan({ queue: [big] })
    expect(p.sessions[0].tasks.map((t) => [t.itemId, t.minutes])).toEqual([['g.l1', 120]])
    expect(ids(p, 1)).toEqual(['g.l2'])
  })

  it('trecho maior que a sessão não passa da disponibilidade do dia depois da escola: vai para outro dia', () => {
    const big = block('g', 'aprender', [act('g.l1', 'aula', 75, { unit: 1 }), act('g.l2', 'aula', 10, { unit: 2 })])
    // 90 min por dia; os dias de matemática têm 30 min de preparação para Química (sábado) → 60 min livres
    const p = plan({ queue: [big, B], exams: [exam('Química', SAT, 'normal')], preferences: { dailyMinutes: 90, minSessionMinutes: 30 } })
    for (const s of p.sessions) {
      const school = p.schoolBlocks.filter((b) => b.date === s.date).reduce((sum, b) => sum + b.minutes, 0)
      expect(s.plannedMinutes + school, s.date).toBeLessThanOrEqual(90 + 5)
    }
    // a teoria grande não entra cortada nem fora de ordem; a outra habilidade segue
    const all = p.sessions.flatMap((s) => s.tasks.map((t) => t.itemId))
    expect(all).not.toContain('g.l1')
    expect(all).not.toContain('g.l2')
    expect(all).toContain('b.x1')
    expect(p.limitations.find((l) => l.code === 'too-long')?.message).toMatch(/^g\.l1 \(75 min\) não cabe/)
    // num dia sem escola, o mesmo trecho entra sozinho
    const free = plan({ queue: [big], preferences: { dailyMinutes: 90 } })
    expect(ids(free, 0)).toEqual(['g.l1'])
    expect(codes(free)).not.toContain('too-long')
  })

  it('uma lista de Embasamento por vez; desafio usa o tempo nominal padrão, marcado como estimativa', () => {
    const p = plan({ queue: [C, D] })
    expect(ids(p, 0)).toEqual(['c.lista1', 'ob:d1', 'ob:d2'])
    expect(p.sessions[0].tasks.find((t) => t.itemId === 'ob:d1')).toMatchObject({ minutes: 25, estimated: true, kind: 'desafio', practiceLevel: 3 })
  })

  it('pré-requisito: a habilidade que depende de outra só entra depois de o bloco dela ser planejado', () => {
    const E = block('e', 'fixar', [act('e.x1', 'fixacao', 10)], { requires: ['a'] })
    const p = plan({ queue: [A, E] })
    const sessionOf = (id: string) => p.sessions.findIndex((s) => s.tasks.some((t) => t.itemId === id))
    // A termina de ser planejada na 2ª sessão; E só na 3ª
    expect(sessionOf('a.x2')).toBe(1)
    expect(sessionOf('e.x1')).toBe(2)
    // bloqueada para sempre (pré-requisito fora da fila): não entra
    expect(ids(plan({ queue: [block('z', 'fixar', [act('z.x', 'fixacao', 10)], { requires: ['fora'] })] }))).toEqual([])
  })
})

describe('o que falta, dito como é (Cenário F)', () => {
  it('sem desafio cadastrado: limitação explícita, sem inventar e sem encher de aulas', () => {
    const p = plan({ queue: [B], gaps: [{ skillId: 'd', skillName: 'Contagem', kind: 'no-challenges' }] })
    expect(p.limitations.find((l) => l.code === 'no-challenges')?.message).toMatch(/Sem desafio olímpico cadastrado para Contagem\. O Atlas não inventa problemas/)
    expect(p.sessions.flatMap((s) => s.tasks).every((t) => t.kind !== 'aula')).toBe(true)
  })

  it('prática do curso no lugar de desafios só quando pedida, e marcada', () => {
    const sub = block('d', 'desafiar', [act('d.lista', 'embasamento', 40, { practiceLevel: 2 })], { substitute: true, reason: 'Sem desafio cadastrado: prática do curso no lugar' })
    const p = plan({ queue: [sub], gaps: [{ skillId: 'd', skillName: 'D', kind: 'no-challenges' }] })
    expect(p.sessions[0].tasks[0]).toMatchObject({ itemId: 'd.lista', substitute: true, kind: 'embasamento' })
    expect(p.limitations.find((l) => l.code === 'no-challenges')?.message).toMatch(/prática do curso, como você pediu/)
  })

  it('habilidade sem nada pendente no material vira aviso', () => {
    const p = plan({ gaps: [{ skillId: 'x', skillName: 'Frações', kind: 'nothing-pending' }] })
    expect(p.notes.find((n) => n.code === 'nothing-pending')?.message).toMatch(/^Frações: nada pendente/)
  })

  it('habilidade sem material do curso: diz que o treino depende do banco olímpico', () => {
    const p = plan({ gaps: [{ skillId: 'p', skillName: 'Casa dos pombos', kind: 'no-material' }] })
    expect(p.notes.find((n) => n.code === 'no-material')?.message).toMatch(/^Casa dos pombos: sem material no curso/)
  })

  it('caminho sem atividade: limitação, nada inventado', () => {
    const p = plan({ queue: [], activities: ACTIVITIES })
    expect(p.sessions).toEqual([])
    expect(p.limitations.map((l) => l.code)).toEqual(['nothing-eligible'])
  })
})

describe('revisões', () => {
  it('revisões vencidas vêm primeiro, até 30 min por sessão; o resto vai para a próxima', () => {
    const items = ['a.l1', 'a.e1', 'a.x1', 'b.x1', 'b.x2']
    const p = plan({ progress: done(...items), reviews: items.map((itemId) => ({ itemId, dueOn: MON })) })
    expect(p.sessions[0].tasks.filter((t) => t.source === 'review')).toHaveLength(3)
    expect(p.sessions[1].tasks.filter((t) => t.source === 'review')).toHaveLength(2)
  })

  it('revisão de atividade ainda pendente não duplica: a atividade entra uma vez, pelo caminho', () => {
    const p = plan({ reviews: [{ itemId: 'a.l1', dueOn: MON }] })
    const all = p.sessions.flatMap((s) => s.tasks)
    expect(all.filter((t) => t.itemId === 'a.l1').map((t) => t.source)).toEqual(['skill'])
    const list = all.map((t) => t.itemId)
    expect(new Set(list).size).toBe(list.length)
  })

  it('revisão respondida hoje consome a sessão de hoje: responder não traz tarefa nova', () => {
    const reviews = ['a.l1', 'a.e1', 'a.x1'].map((itemId) => ({ itemId, dueOn: MON }))
    const before = plan({ today: WED, progress: done('a.l1', 'a.e1', 'a.x1'), reviews })
    const today = before.sessions[0]
    expect(today.date).toBe(WED)
    // respondidas hoje: a próxima revisão vai para daqui a alguns dias
    const answered = reviews.map((r, i) => (i < 2 ? { ...r, dueOn: SAT, reviewedOn: WED } : r))
    const after = plan({ today: WED, progress: done('a.l1', 'a.e1', 'a.x1'), reviews: answered })
    const now = after.sessions[0]
    expect(now.date).toBe(WED)
    expect(now.tasks.filter((t) => t.source === 'review').map((t) => [t.itemId, t.done])).toEqual([
      ['a.l1', true],
      ['a.e1', true],
      ['a.x1', false],
    ])
    expect(now.plannedMinutes).toBe(today.plannedMinutes)
    const pending = (s: typeof now) => s.tasks.filter((t) => !t.done && t.source !== 'review').map((t) => t.itemId)
    expect(pending(now)).toEqual(pending(today))
  })

  it('revisão marcada para depois não entra antes da data', () => {
    const p = plan({ progress: done('a.l1'), reviews: [{ itemId: 'a.l1', dueOn: THU }] })
    expect(p.sessions[0].tasks.some((t) => t.source === 'review')).toBe(false)
    expect(p.sessions[1].tasks[0]).toMatchObject({ itemId: 'a.l1', source: 'review' })
  })
})

describe('tempo real × carga nominal', () => {
  it('terminar rápido não traz tarefa nova: o que foi feito hoje consome a sessão de hoje', () => {
    const before = plan({ today: WED })
    const today = ids(before, 0)
    const after = plan({ today: WED, progress: doneOn(WED, ...today) })
    expect(after.sessions[0].date).toBe(WED)
    expect(after.sessions[0].tasks.map((t) => [t.itemId, t.done])).toEqual(today.map((id) => [id, true]))
  })

  it('depois de estudar um trecho hoje, vem a Fixação dele (não a de outro trecho) e os limites contam o que foi feito', () => {
    const p = plan({ today: WED, progress: doneOn(WED, 'a.l1', 'a.e1') })
    const pending = p.sessions[0].tasks.filter((t) => !t.done).map((t) => t.itemId)
    expect(pending).toEqual(['a.x1', 'b.x1', 'b.x2', 'b.x3', 'b.x4'])
  })

  it('a sessão começada hoje conta, mesmo fora dos dias preferidos', () => {
    const p = plan({ today: MON, progress: doneOn(MON, 'a.l1') })
    expect(dates(p)[0]).toBe(`${MON}:required`)
    expect(p.sessions[0].tasks[0]).toMatchObject({ itemId: 'a.l1', done: true })
  })

  it('duração conferida vale mais que a estimativa e não é marcada como estimativa', () => {
    const confirmed = block('c2', 'fixar', [act('c2.x', 'fixacao', 30, { confirmedMinutes: 25 })])
    expect(plan({ queue: [confirmed] }).sessions[0].tasks[0]).toMatchObject({ minutes: 25, estimated: false })
  })

  it('atividade sem tempo conhecido usa a estimativa padrão, marcada como estimativa', () => {
    const unknown = block('u', 'fixar', [act('u.x', 'fixacao', undefined)])
    expect(plan({ queue: [unknown] }).sessions[0].tasks[0]).toMatchObject({ minutes: 15, estimated: true })
    expect(codes(plan({ queue: [unknown] }))).toContain('estimates')
  })
})

describe('interrupções e disponibilidade', () => {
  it('sessão perdida não vira dívida: o plano recomeça da fila, sem duplicar', () => {
    const p = plan({ today: THU })
    expect(dates(p)).toEqual([`${THU}:required`, `${FRI}:required`, `${SAT}:optional`])
    const all = p.sessions.flatMap((s) => s.tasks.map((t) => t.itemId))
    expect(new Set(all).size).toBe(all.length)
    expect(ids(p, 0)[0]).toBe('a.l1')
  })

  it('semana já cumprida: só a opcional', () => {
    const p = plan({ today: WED, progress: { ...doneOn(MON, 'a.l1'), ...doneOn(TUE, 'a.e1') } })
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
    const p = plan({ postponed: { 'b.x1': THU } })
    expect(ids(p, 0)).not.toContain('b.x1')
    expect(ids(p, 1)).toContain('b.x1')
  })

  it('tudo adiado para depois da semana: diz isso em vez de um plano vazio silencioso', () => {
    const only = block('o', 'fixar', [act('o.x', 'fixacao', 20)])
    const p = plan({ queue: [only], postponed: { 'o.x': '2026-11-02' } })
    expect(p.sessions).toEqual([])
    expect(p.limitations.map((l) => l.code)).toEqual(['nothing-eligible'])
  })

  it('caminho todo concluído: limitação, nada inventado', () => {
    const p = plan({ progress: done(...ACTIVITIES.map((a) => a.id)) })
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
    const p = plan({ today: WED, exams: [exam('Química', THU, 'normal')], progress: doneOn(WED, 'a.l1') })
    const today = p.sessions.find((s) => s.date === WED)!
    expect(today.tasks.map((t) => [t.itemId, t.done])).toEqual([['a.l1', true]])
    expect(today.kind).toBe('optional')
  })

  it('matemática feita num dia bloqueado conta na meta: a semana não pede as duas sessões de novo', () => {
    const exams = [exam('Química', TUE, 'normal')]
    const p = plan({ exams, progress: doneOn(MON, 'a.l1') })
    expect(dates(p)).toEqual([`${MON}:optional`, `${WED}:required`, `${THU}:optional`])
    expect(codes(p)).not.toContain('not-enough-days')
    // amanhã, a sessão de segunda vira dia feito: a meta continua a mesma
    const tomorrow = plan({ today: TUE, exams, progress: doneOn(MON, 'a.l1') })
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

// ── Com o seletor (PR-P4): o tempo olímpico na sessão ─────────────────────

describe('com o seletor: tempo olímpico, curso só com motivo e a escola mandando (plano D7 a D10)', () => {
  /*
   * PROBLEMAS DE TESTE — fictícios, como os de select.test.ts: só exercitam as regras.
   * Aqui o que se confere é a integração: dias, tetos de minutos, ordem da sessão, o que
   * foi feito hoje e o que não se repete entre as sessões.
   */
  const PFC = 'cnt.pfc'
  const COMB = 'cnt.combinacoes'
  const problem = (id: string, mainSkill: string, band: Band, minutes = 20, patch: Partial<OlympicProblemV2> = {}): OlympicProblemV2 => ({
    id,
    source: { contest: 'Teste', kind: 'olimpiada', year: 2020, number: id },
    links: { statement: 'https://example.org/prova.pdf', solution: 'https://example.org/solucao.pdf', solutionKind: 'oficial' },
    format: 'resposta',
    type: 'contagem-com-restricao',
    mainSkill,
    alsoSkills: [],
    requires: [],
    solutionTechniques: ['casos'],
    band,
    withinBand: 'media',
    comparedTo: ['ancora'],
    confidence: 'media',
    minutes,
    review: { status: 'ia-dupla', from: 'solucao-oficial', at: '2026-10-01' },
    sameAs: [],
    verifiedAt: '2026-10-01',
    origin: 'atlas',
    ...patch,
  })
  const BANK = [
    problem('p1', PFC, 'solido', 25, { withinBand: 'baixa' }),
    problem('p2', PFC, 'solido', 20),
    problem('p3', PFC, 'solido', 20, { withinBand: 'alta' }),
    problem('p4', PFC, 'solido', 20, { withinBand: 'alta' }),
    problem('c1', COMB, 'forte', 45),
    problem('c2', COMB, 'forte', 45, { withinBand: 'alta' }),
  ]
  interface Scenario {
    problems?: OlympicProblemV2[]
    declared?: Record<string, DeclaredLevel>
    attempts?: Attempt[]
    inProgress?: Record<string, InProgress>
    focus?: string[]
    onlyProblemsToday?: boolean
    nudge?: Nudge
  }
  const olympicOf = (s: Scenario = {}): OlympicPlanInput => {
    const problems = s.problems ?? BANK
    const declared = s.declared ?? { [PFC]: 'uso', [COMB]: 'domino' }
    const selector: SelectorState = {
      problems,
      attempts: s.attempts ?? [],
      inProgress: s.inProgress ?? {},
      evidence: buildEvidence({
        skillIds: SKILLS.map((x) => x.id),
        problems: problems.map((p) => ({ id: p.id, skills: [p.mainSkill, ...p.alsoSkills] })),
        classifications: problems,
        attempts: s.attempts ?? [],
        declared: Object.fromEntries(Object.entries(declared).map(([id, level]) => [id, { level, at: '2026-09-01T12:00:00.000Z' }])),
        now: new Date('2026-10-21T12:00:00.000Z'),
      }),
      theoryKnown: new Set(SKILLS.map((x) => x.id)),
    }
    return {
      selector,
      focus: s.focus ?? [PFC, COMB],
      ...(s.onlyProblemsToday && { onlyProblemsToday: true }),
      ...(s.nudge && { nudge: s.nudge }),
    }
  }
  const problemActs = (problems = BANK) => problems.map((p) => act(`ob:${p.id}`, 'desafio', p.minutes, { practiceLevel: 3, url: p.links.statement, skillId: p.mainSkill }))
  // Curso com motivo: a teoria que falta de outra habilidade, e a Fixação sugerida
  const LESSON = block('x', 'aprender', [act('x.aula', 'aula', 20, { unit: 1 }), act('x.ex', 'exemplo', 10, { unit: 1 }), act('x.fix', 'fixacao', 10, { unit: 1, practiceLevel: 1 })], { unReason: 'teoria' })
  const olympicPlan = (s: Scenario = {}, patch: Partial<PlannerInput> = {}): WeeklyPlan => {
    const queue = patch.queue ?? []
    return plan({ today: WED, queue, activities: [...queue.flatMap((b) => b.activities), ...problemActs(s.problems)], olympic: olympicOf(s), ...patch })
  }
  const ids = (tasks: PlannedTask[]) => tasks.map((t) => t.itemId)
  const first = (p: WeeklyPlan) => p.sessions[0]

  it('sem motivo para o curso, a sessão de 90 min sai só com problemas, na ordem de D7 (H, marco 2, item 4)', () => {
    const session = first(olympicPlan())
    expect(session).toMatchObject({ date: WED, kind: 'required', budgetMinutes: 90, plannedMinutes: 90 })
    expect(session.tasks.map((t) => [t.itemId, t.kind, t.minutes, t.problem?.role, t.problem?.band])).toEqual([
      ['ob:p1', 'desafio', 25, 'frente', 'solido'],
      ['ob:p2', 'desafio', 20, 'frente', 'solido'],
      ['ob:c1', 'desafio', 45, 'extra', 'forte'],
    ])
    expect(session.tasks.every((t) => t.estimated && t.source === 'skill' && !t.done && !!t.url && !!t.problem?.why)).toBe(true)
  })

  it('o curso só entra com motivo, depois do tempo olímpico e no que resta', () => {
    const p = olympicPlan({}, { queue: [LESSON] })
    expect(first(p).tasks.map((t) => [t.itemId, t.unReason])).toEqual([
      ['ob:p1', undefined],
      ['ob:p2', undefined],
      ['x.aula', 'teoria'],
      ['x.ex', 'teoria'],
      // a Fixação do trecho é a Fixação sugerida
      ['x.fix', 'fixacao'],
    ])
    expect(first(p).plannedMinutes).toBe(85)
    expect(first(p).tasks[2]).toMatchObject({ skillId: 'x', step: 'aprender', reason: 'motivo x' })
    // bloco sem motivo não entra: o curso nunca completa carga horária
    const idle = block('y', 'consolidar', [act('y.lista', 'embasamento', 30, { practiceLevel: 2 })])
    expect(ids(first(olympicPlan({}, { queue: [idle] })).tasks)).toEqual(['ob:p1', 'ob:p2', 'ob:c1'])
  })

  it('o tempo olímpico é um mínimo ajustável, e o curso não toma o tempo dos problemas', () => {
    const p = olympicPlan({}, { queue: [LESSON], preferences: { olympicMinutes: 80 } })
    // 25 + 20 + 45 de problemas: sobra menos que o trecho de teoria, e a Fixação não entra sem ele
    expect(ids(first(p).tasks)).toEqual(['ob:p1', 'ob:p2', 'ob:c1'])
    expect(p.notes.find((n) => n.code === 'un-left-out')?.message).toBe('Sessão de 21/10: 2 atividades do curso não couberam depois do tempo olímpico. O curso não toma o tempo dos problemas.')
    // com o mínimo padrão (50 min), o mesmo trecho entra: é o teste anterior
    expect(ids(first(olympicPlan({}, { queue: [LESSON] })).tasks)).toContain('x.aula')
  })

  it('"só problemas hoje": o curso fica de fora só da sessão de hoje, e o plano diz', () => {
    const p = olympicPlan({ onlyProblemsToday: true }, { queue: [LESSON] })
    expect(first(p).tasks.every((t) => t.kind === 'desafio')).toBe(true)
    expect(ids(first(p).tasks)).toEqual(['ob:p1', 'ob:p2', 'ob:c1'])
    expect(p.notes.find((n) => n.code === 'only-problems')?.message).toBe('Só problemas hoje: 3 atividades do curso ficam para a próxima sessão.')
    expect(ids(p.sessions[1].tasks)).toEqual(expect.arrayContaining(['x.aula', 'x.ex', 'x.fix']))
    // a escolha é de hoje: amanhã ela não vale mais
    expect(ids(first(olympicPlan({ onlyProblemsToday: true }, { queue: [LESSON], today: TUE })).tasks)).toContain('x.aula')
  })

  it('nenhum problema se repete entre as sessões da semana', () => {
    const p = olympicPlan()
    const all = p.sessions.flatMap((x) => ids(x.tasks))
    expect(new Set(all).size).toBe(all.length)
    expect(p.sessions.map((x) => ids(x.tasks))).toEqual([['ob:p1', 'ob:p2', 'ob:c1'], ['ob:p3', 'ob:p4', 'ob:c2'], []].filter((x) => x.length))
  })

  it('problema em andamento vem primeiro e só numa sessão: pausar e continuar', () => {
    const p = olympicPlan({ inProgress: { c1: { pauses: ['2026-10-20T15:00:00.000Z'] } } })
    expect(first(p).tasks[0]).toMatchObject({ itemId: 'ob:c1', problem: { role: 'andamento', mode: 'andamento', band: 'forte' } })
    expect(ids(first(p).tasks)).toEqual(['ob:c1', 'ob:p1', 'ob:p2'])
    expect(p.sessions.slice(1).flatMap((x) => ids(x.tasks))).not.toContain('ob:c1')
    // depois de 3 sessões em andamento, o plano leva a oferta da próxima ajuda (aqui, direto a solução)
    const long = olympicPlan({ inProgress: { c1: { pauses: ['2026-10-14T15:00:00.000Z', '2026-10-17T15:00:00.000Z', '2026-10-20T15:00:00.000Z'] } } })
    expect(first(long).tasks[0].problem).toMatchObject({ role: 'andamento', offerHelp: 'solucao' })
  })

  it('tentado ou pausado hoje: a sessão de hoje não muda de forma, e o problema entra como feito', () => {
    const before = first(olympicPlan())
    const after = first(olympicPlan({}, { progress: doneOn(WED, 'ob:p1') }))
    expect(ids(after.tasks)).toEqual(ids(before.tasks))
    expect(after.tasks.map((t) => t.done)).toEqual([true, false, false])
    expect(after.plannedMinutes).toBe(before.plannedMinutes)
    // e não volta nas sessões seguintes
    expect(olympicPlan({}, { progress: doneOn(WED, 'ob:p1') }).sessions.slice(1).flatMap((x) => ids(x.tasks))).not.toContain('ob:p1')
  })

  it('o que você fez hoje por conta própria consome a sessão: terminar rápido não traz tarefa nova', () => {
    const own = act('z.lista', 'embasamento', 40, { practiceLevel: 2, skillId: 'z' })
    const p = olympicPlan({}, { activities: [own, ...problemActs()], progress: doneOn(WED, 'z.lista') })
    expect(first(p).tasks.map((t) => [t.itemId, t.done])).toEqual([
      ['z.lista', true],
      ['ob:p1', false],
      ['ob:p2', false],
    ])
    expect(first(p).plannedMinutes).toBe(85)
    // um problema feito hoje fora do plano (pelo Banco) também conta no tempo olímpico
    const other = olympicPlan({}, { progress: doneOn(WED, 'ob:p4') })
    expect(first(other).tasks.map((t) => [t.itemId, t.done])).toEqual([
      ['ob:p4', true],
      ['ob:p1', false],
      ['ob:c1', false],
    ])
  })

  it('botões "mais fácil", "mais difícil" e "outro": valem só para a sessão de hoje, e o problema trocado sai dela', () => {
    const nudge = (kind: Nudge['kind'], problemId: string): Nudge => ({ skillId: PFC, kind, problemId, at: '2026-10-21T13:00:00.000Z' })
    expect(ids(first(olympicPlan({ nudge: nudge('outro', 'p1') })).tasks)).toEqual(['ob:p2', 'ob:p3', 'ob:c1'])
    const harder = first(olympicPlan({ nudge: nudge('mais-dificil', 'p1') }))
    expect(harder.tasks[0]).toMatchObject({ itemId: 'ob:p2', problem: { mode: 'mais-dificil' } })
    expect(ids(harder.tasks)).not.toContain('ob:p1')
    const easier = first(olympicPlan({ nudge: nudge('mais-facil', 'p2') }))
    expect(easier.tasks[0]).toMatchObject({ itemId: 'ob:p1', problem: { mode: 'mais-facil' } })
    // o pedido não vale para a prévia: numa sessão que não é a de hoje, a escolha é a normal
    expect(ids(first(olympicPlan({ nudge: nudge('outro', 'p1') }, { today: TUE })).tasks)).toEqual(['ob:p1', 'ob:p2', 'ob:c1'])
    // sem alternativa: o problema fica, e o plano diz
    const only = olympicPlan({ problems: [BANK[0]], focus: [PFC], nudge: nudge('outro', 'p1') })
    expect(ids(first(only).tasks)).toEqual(['ob:p1'])
    expect(only.notes.find((n) => n.code === 'nudge-unmet')?.message).toBe('Princípio fundamental da contagem: não há outro problema disponível agora.')
  })

  it('sem candidato, o plano diz o motivo e não põe outra coisa no lugar', () => {
    const p = olympicPlan({ problems: BANK.filter((x) => x.mainSkill === PFC), declared: { [PFC]: 'uso', [COMB]: 'domino' } }, { queue: [block('y', 'consolidar', [act('y.lista', 'embasamento', 30, { practiceLevel: 2 })])] })
    // Combinações não tem problema: a vaga dela não vira curso nem outra faixa; o tempo segue com o que há na frente
    expect(ids(first(p).tasks)).toEqual(['ob:p1', 'ob:p2', 'ob:p3', 'ob:p4'])
    expect(first(p).tasks.every((t) => t.problem?.band === 'solido')).toBe(true)
    expect(p.limitations.find((l) => l.code === 'no-challenges')?.message).toBe('Sem problema no banco para Combinações em Forte. O Atlas não inventa problemas nem põe outra coisa no lugar.')
    // os outros motivos vêm com as palavras do seletor
    const solved = olympicPlan({ problems: [BANK[0]], focus: [PFC], attempts: [{ id: 't1', problemId: 'p1', at: '2026-10-10T12:00:00.000Z', result: 'ideia' }] })
    expect(solved.sessions).toEqual([])
    expect(solved.notes.find((n) => n.code === 'olympic-gap')?.message).toMatch(/Princípio fundamental da contagem em Sólido: você já passou pelo único problema/)
  })

  it('véspera e dia de prova continuam bloqueando, e a escola vem antes (H, marco 2, item 9)', () => {
    const p = olympicPlan({}, { exams: [exam('Português', THU, 'normal')] })
    expect(p.blockedDays).toEqual([
      { date: WED, kind: 'eve', subjects: ['Português'] },
      { date: THU, kind: 'exam', subjects: ['Português'] },
    ])
    expect(p.sessions.map((x) => x.date)).toEqual([FRI, SAT])
    expect(p.notes.find((n) => n.code === 'blocked-today')?.message).toBe('Véspera de prova (Português): hoje não entra matemática obrigatória.')
    // um problema tentado na véspera fica registrado, mas nada novo entra nesse dia
    const frozen = olympicPlan({}, { exams: [exam('Português', THU, 'normal')], progress: doneOn(WED, 'ob:p1') })
    expect(frozen.sessions[0]).toMatchObject({ date: WED, kind: 'optional' })
    expect(frozen.sessions[0].tasks.map((t) => [t.itemId, t.done])).toEqual([['ob:p1', true]])
  })

  it('tetos de minutos: a sessão cabe no que sobra do dia depois da escola, e as revisões contam', () => {
    // prova no sábado: 30 min de preparação por dia; com 100 min de disponibilidade, sobram 70 para a matemática
    const p = olympicPlan({}, { queue: [LESSON], exams: [exam('Química', SUN, 'normal')], preferences: { dailyMinutes: 100 } })
    for (const session of p.sessions) {
      expect(session.budgetMinutes).toBe(70)
      expect(session.plannedMinutes).toBeLessThanOrEqual(session.budgetMinutes)
    }
    // O trecho de teoria não cabe inteiro: ele espera, e um problema usa o restante.
    expect(ids(first(p).tasks)).toEqual(['ob:p1', 'ob:p2', 'ob:p3'])
    // revisões vencidas vêm antes e consomem a sessão
    const reviewed = olympicPlan({}, { activities: [act('r1', 'resumo', 10), ...problemActs()], progress: done('r1'), reviews: [{ itemId: 'r1', dueOn: WED }] })
    expect(first(reviewed).tasks.map((t) => [t.itemId, t.source])).toEqual([
      ['r1', 'review'],
      ['ob:p1', 'skill'],
      ['ob:p2', 'skill'],
      ['ob:c1', 'skill'],
    ])
    expect(first(reviewed).plannedMinutes).toBeLessThanOrEqual(100)
  })

  it.each([0, 30])('limita o problema retomável ao orçamento diário restante após %i min de revisão', (reviewMinutes) => {
    const problems = [problem('longo', PFC, 'solido', 83 - reviewMinutes)]
    const p = olympicPlan({ problems, inProgress: { longo: { pauses: ['2026-10-20T12:00:00.000Z'] } } }, {
      activities: [act('r1', 'resumo', 10), ...problemActs(problems)],
      progress: done('r1'),
      reviews: reviewMinutes ? [{ itemId: 'r1', dueOn: WED }] : [],
      preferences: { dailyMinutes: 60, reviewMinutes: 30, maxReviewMinutes: 30, sessionsPerWeek: 1, optionalSessions: 0 },
    })
    const session = first(p)
    expect(session.budgetMinutes).toBe(60)
    expect(session.plannedMinutes).toBe(60)
    expect(session.tasks.find((t) => t.itemId === 'ob:longo')).toMatchObject({ minutes: 60 - reviewMinutes, problem: { role: 'andamento' } })
    expect(session.tasks.reduce((sum, t) => sum + t.minutes, 0)).toBe(60)
    expect(problems[0].minutes).toBe(83 - reviewMinutes)
  })

  it('"faltou teoria": a aula e a Fixação entram, e o problema da habilidade vem depois delas (H, marco 2, item 4)', () => {
    const attempts: Attempt[] = [{ id: 't1', problemId: 'p1', at: '2026-10-20T12:00:00.000Z', result: 'nao-comecei', missing: 'teoria' }]
    const back = block(PFC, 'aprender', [act('pfc.aula', 'aula', 15, { unit: 1 }), act('pfc.fix', 'fixacao', 10, { unit: 1, practiceLevel: 1 })], { unReason: 'faltou-teoria', reason: 'Você marcou "faltou teoria"' })
    const p = olympicPlan({ attempts }, { queue: [back] })
    expect(first(p).tasks.map((t) => [t.itemId, t.skillId, t.unReason ?? t.problem?.role])).toEqual([
      ['ob:c1', COMB, 'frente'],
      ['pfc.aula', PFC, 'faltou-teoria'],
      ['pfc.fix', PFC, 'faltou-teoria'],
      ['ob:p2', PFC, 'extra'],
    ])
    // sem a marca, nada do curso entra: é a única rota para a teoria
    expect(first(olympicPlan({ attempts: [{ ...attempts[0], missing: 'ideia' }] })).tasks.every((t) => t.kind === 'desafio')).toBe(true)
  })

  it('determinístico, e sem o seletor o motor compõe como antes', () => {
    expect(olympicPlan({}, { queue: [LESSON] })).toEqual(olympicPlan({}, { queue: [LESSON] }))
    const legacy = plan({ today: WED })
    expect(legacy.sessions[0].tasks.every((t) => !t.problem && !t.unReason)).toBe(true)
  })
})
