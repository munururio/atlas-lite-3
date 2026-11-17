import { getBankSnapshot, loadBank } from '../state/bank'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ExamView } from '../data/exams'
import { buildCatalog } from '../state/catalog'
import { SKILLS } from '../curriculum/skills'
import { buildSkillsView } from '../state/skills'
import { initialState, reducer, type Action, type AtlasState } from '../state/store'
import { buildPlans } from './plans'

beforeAll(() => loadBank())

const catalog = buildCatalog(initialState)
const WED = '2026-10-21'
const modA = (catalog.itemsByModule.get('mod-1') ?? []).map((i) => i.id)
const run = (state: AtlasState, ...actions: Action[]) => actions.reduce(reducer, state)
const plans = (state: AtlasState, exams: ExamView[] = []) => buildPlans({ today: WED, catalog, state, exams })
const pendingIds = (state: AtlasState) => plans(state).todaySession!.tasks.filter((t) => !t.done).map((t) => t.itemId)
const tasksOf = (state: AtlasState) => { const p = plans(state); return [...p.current.sessions, ...p.next.sessions].flatMap((s) => s.tasks) }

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
  it('quarta sem progresso: a sessão de hoje começa pela etapa atual do caminho, não pelo curso', () => {
    const p = plans(initialState)
    expect(p.todaySession?.kind).toBe('required')
    expect(p.todaySession?.tasks[0]).toMatchObject({ skillId: 'cnt.pfc', moduleCode: 'MOD-4' })
    expect(p.todaySession!.tasks.map((t) => t.itemId)).not.toContain(modA[0])
    expect(p.upcoming?.date).toBe('2026-10-22')
  })

  it('concluir a aula não tira a Fixação do mesmo trecho da sessão de hoje', () => {
    const before = plans(initialState).todaySession!.tasks
    const lesson = before.find((t) => t.step === 'aprender' && t.kind === 'aula')!
    const follow = before.filter((t) => t.skillId === lesson.skillId && t.kind === 'fixacao').map((t) => t.itemId)
    expect(follow.length).toBeGreaterThan(0)
    // a aula do trecho (e o que mais for teoria dele) concluída agora de manhã
    const theory = before.filter((t) => t.skillId === lesson.skillId && t.kind !== 'fixacao').map((t) => t.itemId)
    const at = `${WED}T09:00:00`
    const state = { ...initialState, records: Object.fromEntries(theory.map((id) => [id, { itemId: id, status: 'done' as const, completedAt: at, updatedAt: at }])) }
    const after = plans(state).todaySession!.tasks
    expect(after.filter((t) => theory.includes(t.itemId)).every((t) => t.done)).toBe(true)
    expect(after.filter((t) => !t.done).map((t) => t.itemId)).toEqual(expect.arrayContaining(follow))
  })

  it('concluir uma tarefa: ela fica feita na sessão de hoje e nenhuma nova entra', () => {
    const before = pendingIds(initialState)
    const moduleId = catalog.itemById.get(before[0])!.moduleId
    const after = run(initialState, { type: 'setStatus', itemId: before[0], moduleId, status: 'done' })
    expect(pendingIds(after)).toEqual(before.slice(1))
    expect(plans(after).todaySession!.tasks.find((t) => t.itemId === before[0])?.done).toBe(true)
  })

  it('concluir a sessão inteira: nada novo hoje, a próxima continua amanhã', () => {
    let state = initialState
    for (const id of pendingIds(initialState)) state = run(state, { type: 'setStatus', itemId: id, moduleId: catalog.itemById.get(id)!.moduleId, status: 'done' })
    expect(pendingIds(state)).toEqual([])
    expect(plans(state).upcoming?.date).toBe('2026-10-22')
  })

  it('adiar tira a atividade de hoje e a coloca numa sessão seguinte', () => {
    const [, second] = pendingIds(initialState)
    const state = run(initialState, { type: 'postpone', itemId: second, until: '2026-10-22' })
    const p = plans(state)
    expect(p.todaySession!.tasks.map((t) => t.itemId)).not.toContain(second)
    expect(p.upcoming!.tasks.map((t) => t.itemId)).toContain(second)
  })

  it('dia indisponível refaz o plano', () => {
    const [first] = pendingIds(initialState)
    const state = run(initialState, { type: 'setUnavailable', date: WED, unavailable: true })
    const p = plans(state)
    expect(p.todaySession).toBeUndefined()
    expect(p.upcoming?.tasks[0].itemId).toBe(first)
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

describe('o plano segue o que você sabe (cenários)', () => {
  const declare = (level: 'nao-estudei' | 'teoria' | 'uso' | 'domino', ...skillIds: string[]): Action => ({ type: 'declareSkills', skillIds, level })
  // concluído antes de hoje (o que você termina hoje não muda a forma da sessão de hoje)
  const doneBefore = (state: AtlasState, ids: string[], result?: 'bem'): AtlasState => {
    const at = '2026-10-20T18:00:00'
    const records = Object.fromEntries(ids.map((id) => [id, { itemId: id, status: 'done' as const, completedAt: at, updatedAt: at, ...(result && { result, resultAt: at }) }]))
    return { ...state, records: { ...state.records, ...records } }
  }
  const all = (area: string) => SKILLS.filter((s) => s.area === area).map((s) => s.id)

  it('Cenário B: conheço frações, nunca fiz o módulo → nenhuma aula de frações; o que depende delas vem antes', () => {
    const state = run(
      initialState,
      declare('domino', ...all('contagem'), ...all('numeros'), ...all('logica'), ...all('geometria')),
      declare('nao-estudei', ...all('fundamentos'), ...all('algebra')),
      declare('uso', 'fun.fracoes'),
    )
    const tasks = tasksOf(state)
    expect(tasks.filter((t) => t.moduleId === 'mod-1' && t.kind === 'aula')).toEqual([])
    expect(tasks.some((t) => t.skillId === 'fun.algebra-basica')).toBe(true)
  })

  it('Cenário C: teoria de combinatória e dificuldade → exercícios primeiro, sem aula, pelo motivo certo', () => {
    const state = run(initialState, declare('teoria', ...all('contagem')), {
      type: 'setSkillFlag',
      skillIds: all('contagem'),
      flag: 'difficulty',
      value: true,
    })
    const today = plans(state).todaySession!.tasks.filter((t) => t.skillId?.startsWith('cnt.'))
    // do curso, só a Fixação sugerida (Aquecimento ainda não conquistado nem declarado), nunca aula
    const un = today.filter((t) => t.kind !== 'desafio')
    expect(un.length).toBeGreaterThan(0)
    expect(un.every((t) => t.kind === 'fixacao' && t.step === 'fixar' && t.unReason === 'fixacao')).toBe(true)
    expect(un[0].reason).toMatch(/dificuldade/)
    // e, com a teoria conhecida, os problemas já entram, na faixa de trabalho (Aquecimento)
    expect(today.filter((t) => t.kind === 'desafio').every((t) => t.problem?.band === 'aquecimento')).toBe(true)
  })

  it('Cenário C (depois): "sei usar" → o plano recomenda problemas da faixa de trabalho; o problema pessoal, sem faixa, fica no Banco', () => {
    const problem = { id: 'ob-teste', source: { competition: 'Teste', year: 2020, number: '1' }, url: 'https://example.org/p.pdf', skills: ['cnt.pfc'], requires: [], difficulty: 1 as const, origin: 'pessoal' as const }
    vi.setSystemTime(new Date('2026-10-20T08:00:00'))
    const state = run(initialState, declare('uso', 'cnt.pfc'), { type: 'addProblem', problem })
    vi.setSystemTime(new Date(`${WED}T10:00:00`))
    const challenge = tasksOf(state).find((t) => t.kind === 'desafio')
    // sem Embasamento antes: o problema é do banco classificado, em Sólido
    expect(challenge).toMatchObject({ skillId: 'cnt.pfc', practiceLevel: 3, problem: { band: 'solido', role: 'frente' } })
    // problema sem classificação não tem faixa: o seletor não o escolhe (continua no Banco, para tentar quando quiser)
    expect(tasksOf(state).some((t) => t.itemId === 'ob:ob-teste')).toBe(false)
  })

  it('a prévia da semana seguinte parte do que esta deixa feito: a habilidade avança de passo (Fixação → Embasamento)', () => {
    vi.setSystemTime(new Date('2026-10-20T08:00:00'))
    const state = run(initialState, declare('teoria', ...all('contagem')), { type: 'setSkillFlag', skillIds: all('contagem'), flag: 'difficulty', value: true })
    vi.setSystemTime(new Date(`${WED}T10:00:00`))
    const p = plans(state)
    const thisWeek = new Set(p.current.sessions.flatMap((s) => s.tasks.map((t) => t.itemId)))
    const fixacao = buildSkillsView(state, catalog).materials.get('cnt.pfc')!.fixacao.map((i) => i.id)
    expect(fixacao.every((id) => thisWeek.has(id))).toBe(true)
    // sem refazer o caminho, a semana seguinte ficaria com um bloco de Fixação já toda planejada
    const next = p.next.sessions.flatMap((s) => s.tasks).filter((t) => t.skillId === 'cnt.pfc')
    expect(next.length).toBeGreaterThan(0)
    expect(next.every((t) => t.step === 'consolidar' && t.kind === 'embasamento')).toBe(true)
    expect(next.some((t) => thisWeek.has(t.itemId))).toBe(false)
  })

  it('Cenário D: domino → nada do curso daquela habilidade (a prática fica opcional, na habilidade); os problemas dela são de Forte', () => {
    const state = run(initialState, declare('domino', 'cnt.pfc'))
    const pfc = tasksOf(state).filter((t) => t.skillId === 'cnt.pfc')
    expect(pfc.every((t) => t.kind === 'desafio' && t.problem?.band === 'forte')).toBe(true)
    // hoje os Fortes de PFC do banco pedem a teoria de outras habilidades: o plano diz, e não põe outra coisa no lugar
    if (!pfc.length) expect(plans(state).current.notes.find((n) => n.code === 'olympic-gap')?.message).toMatch(/^Princípio fundamental da contagem em Forte: /)
  })

  it('Cenário F: pronta para desafios e nenhum cadastrado → limitação; sem aulas no lugar', () => {
    // Frações e operações: nenhum problema do banco treina essa habilidade (nem como auxiliar).
    // Até o lote B4a era Ângulos e paralelas, que agora tem problemas no banco.
    vi.setSystemTime(new Date('2026-10-20T08:00:00'))
    const ready = run(initialState, declare('uso', 'fun.fracoes'))
    vi.setSystemTime(new Date(`${WED}T10:00:00`))
    const lists = buildSkillsView(ready, catalog).materials.get('fun.fracoes')!.embasamento.map((i) => i.id)
    expect(lists.length).toBeGreaterThan(0)
    const state = doneBefore(ready, lists, 'bem')
    const p = plans(state)
    expect(p.current.limitations.find((l) => l.code === 'no-challenges')?.message).toBe(
      'Sem problema no banco para Frações e operações em Sólido. O Atlas não inventa problemas nem põe outra coisa no lugar.',
    )
    // nada entra no lugar do problema que falta (D8): nem aula, nem prática do curso, com ou sem "continuar com o curso"
    expect(tasksOf(state).some((t) => t.skillId === 'fun.fracoes')).toBe(false)
    const off = run(state, { type: 'setKeepUnPractice', value: false })
    expect(tasksOf(off).some((t) => t.skillId === 'fun.fracoes')).toBe(false)
  })

  it('com o banco do Atlas: PFC "sei usar" recebe problemas de Sólido com PFC como principal, com link oficial', () => {
    vi.setSystemTime(new Date('2026-10-20T08:00:00'))
    const state = run(initialState, declare('uso', 'cnt.pfc'))
    vi.setSystemTime(new Date(`${WED}T10:00:00`))
    const challenges = tasksOf(state).filter((t) => t.kind === 'desafio' && t.skillId === 'cnt.pfc')
    expect(challenges.length).toBeGreaterThan(0)
    const byId = new Map(getBankSnapshot().classifications.map((c) => [c.id, c]))
    for (const task of challenges) {
      const problem = byId.get(task.problem!.problemId)!
      expect(problem).toMatchObject({ mainSkill: 'cnt.pfc', band: 'solido', links: { solutionKind: 'oficial' } })
      expect(task.minutes).toBe(problem.minutes)
      expect(task.url).toBe(problem.links.statement)
    }
    // o primeiro é o da parte baixa da faixa
    expect(challenges[0]).toMatchObject({ itemId: 'ob:p-3', practiceLevel: 3 })
    expect(plans(state).current.limitations.map((l) => l.code)).not.toContain('no-challenges')
  })

  it('habilidade sem material do curso no caminho: aviso de que o treino depende do banco olímpico', () => {
    const state = run(initialState, declare('teoria', 'cnt.casa-pombos'))
    expect(plans(state).current.notes.find((n) => n.code === 'no-material')?.message).toMatch(/Princípio da casa dos pombos: sem material/)
    expect(tasksOf(state).some((t) => t.skillId === 'cnt.casa-pombos')).toBe(false)
  })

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

describe('tempo olímpico na sessão, a partir do estado do app (PR-P4)', () => {
  const declare = (level: 'nao-estudei' | 'teoria' | 'uso' | 'domino', ...skillIds: string[]): Action => ({ type: 'declareSkills', skillIds, level })
  const PFC = 'cnt.pfc'
  const FIRST_PFC = 'p-3'
  const NEXT_PFC = 'p-1'
  const EXTRA_PFC = 'p-8'
  const LAST_PFC_ONLY_PROBLEMS = 'p-2'
  const declaredYesterday = (...actions: Action[]) => {
    vi.setSystemTime(new Date('2026-10-20T08:00:00'))
    const state = run(initialState, ...actions)
    vi.setSystemTime(new Date(`${WED}T10:00:00`))
    return state
  }
  const pathSkills = SKILLS.filter((s) => s.weight >= 2).map((s) => s.id)
  const attempt = (id: string, problemId: string, at: string, result: 'sozinho' | 'caminho' | 'nao-comecei', extra: object = {}): Action => ({
    type: 'recordAttempt',
    attempt: { id, problemId, at, result, ...extra },
  })

  it('D12, exemplo 1: "Sei usar" vai direto aos problemas de Sólido; o resto depende de haver motivo para o curso', () => {
    const state = declaredYesterday(declare('uso', PFC))
    const today = plans(state).todaySession!
    const byId = new Map(getBankSnapshot().classifications.map((c) => [c.id, c]))
    const problems = today.tasks.filter((t) => t.kind === 'desafio')
    // nada de Embasamento obrigatório nem desafios bloqueados: problemas de PFC em Sólido, incluindo o extra que cabe no fim
    expect(problems.map((t) => t.itemId)).toEqual([`ob:${FIRST_PFC}`, `ob:${NEXT_PFC}`, `ob:${EXTRA_PFC}`])
    for (const t of problems) {
      expect(byId.get(t.problem!.problemId)).toMatchObject({ mainSkill: PFC, band: 'solido' })
      expect(t.problem).toMatchObject({ band: 'solido', mode: 'trabalho' })
      expect(['frente', 'extra']).toContain(t.problem?.role)
    }
    expect(today.tasks.slice(0, 2).map((t) => t.kind)).toEqual(['desafio', 'desafio'])
    expect(today.tasks.some((t) => t.skillId === PFC && t.kind !== 'desafio')).toBe(false)
    // o resto: uma habilidade do caminho ainda não teve a teoria estudada, então entra a aula dela
    const un = today.tasks.filter((t) => t.kind !== 'desafio')
    expect(un.length).toBeGreaterThan(0)
    expect(un[0]).toMatchObject({ kind: 'aula', step: 'aprender', unReason: 'teoria' })
    expect(un.every((t) => t.unReason === 'teoria' || t.unReason === 'fixacao')).toBe(true)
    expect(un.some((t) => t.kind === 'embasamento')).toBe(false)
  })

  it('"só problemas hoje": o curso sai da sessão de hoje, por escolha sua, e volta na seguinte', () => {
    const state = declaredYesterday(declare('uso', PFC))
    const p = buildPlans({ today: WED, catalog, state, exams: [], choices: { onlyProblems: true } })
    expect(p.todaySession!.tasks.map((t) => t.itemId)).toEqual([
      `ob:${FIRST_PFC}`, `ob:${NEXT_PFC}`, `ob:${EXTRA_PFC}`, `ob:${LAST_PFC_ONLY_PROBLEMS}`,
    ])
    expect(p.current.notes.map((n) => n.code)).toContain('only-problems')
    expect(p.upcoming!.tasks.some((t) => t.unReason === 'teoria')).toBe(true)
    // a escolha é de hoje: a prévia da semana seguinte não a leva
    expect(p.next.notes.map((n) => n.code)).not.toContain('only-problems')
  })

  it('sem motivo para o curso, a sessão de 90 min sai só com problemas (H, marco 2, item 4)', () => {
    // todo o caminho com "Sei usar": teoria conhecida e Aquecimento declarado em tudo
    const state = declaredYesterday(declare('uso', ...pathSkills))
    const p = plans(state)
    for (const session of [...p.current.sessions, ...p.next.sessions]) expect(session.tasks.every((t) => t.kind === 'desafio' && !!t.problem)).toBe(true)
    const today = p.todaySession!
    expect(today.budgetMinutes).toBe(90)
    expect(today.plannedMinutes).toBeGreaterThanOrEqual(80)
    expect(today.plannedMinutes).toBeLessThanOrEqual(100)
    expect(today.tasks.every((t) => t.problem!.band === 'solido')).toBe(true)
    // nenhum problema repetido na semana, nem na seguinte
    const all = tasksOf(state).map((t) => t.itemId)
    expect(new Set(all).size).toBe(all.length)
  })

  it('com "faltou teoria", a aula e uma Fixação entram, antes do próximo problema da habilidade (H, marco 2, item 4; D9)', () => {
    const base = declaredYesterday(declare('uso', ...pathSkills))
    const state = run(base, attempt('t1', FIRST_PFC, '2026-10-20T15:00:00.000Z', 'nao-comecei', { missing: 'teoria' }))
    const tasks = plans(state).todaySession!.tasks
    const back = tasks.filter((t) => t.unReason === 'faltou-teoria')
    expect(back.map((t) => [t.skillId, t.kind])).toEqual([
      [PFC, 'aula'],
      [PFC, 'fixacao'],
    ])
    expect(back[0].reason).toBe('Você marcou "faltou teoria" em Olimpíada Exemplo 2005 · Nível 2 · 2ª fase · Questão 2')
    // é a única rota para a teoria: nada mais do curso entrou
    expect(tasks.filter((t) => t.kind !== 'desafio')).toEqual(back)
    // e o próximo problema de PFC vem depois da aula e da Fixação, na mesma faixa
    const kinds = tasks.map((t) => (t.skillId === PFC ? (t.kind === 'desafio' ? 'problema' : 'un') : 'outro'))
    expect(kinds.indexOf('problema')).toBeGreaterThan(kinds.lastIndexOf('un'))
    expect(tasks.find((t) => t.skillId === PFC && t.kind === 'desafio')?.problem).toMatchObject({ band: 'solido' })
    // sem a marca (faltou a ideia), nenhum curso entra
    const idea = run(base, attempt('t1', FIRST_PFC, '2026-10-20T15:00:00.000Z', 'nao-comecei', { missing: 'ideia' }))
    expect(plans(idea).todaySession!.tasks.every((t) => t.kind === 'desafio')).toBe(true)
    // estudada a aula e feita a Fixação depois da tentativa, o problema volta à frente
    const at = '2026-10-20T18:00:00.000Z'
    const studied: AtlasState = { ...state, records: Object.fromEntries(back.map((t) => [t.itemId, { itemId: t.itemId, status: 'done' as const, completedAt: at, updatedAt: at }])) }
    const after = plans(studied).todaySession!.tasks
    expect(after.every((t) => t.kind === 'desafio')).toBe(true)
    expect(after[0]).toMatchObject({ skillId: PFC, kind: 'desafio' })
  })

  it('"faltou teoria" agenda a revisita mesmo quando todo o material foi concluído antes da tentativa', () => {
    const base = declaredYesterday(declare('uso', ...pathSkills))
    const materials = buildSkillsView(base, catalog).materials.get(PFC)!
    const completedAt = '2026-10-19T15:00:00.000Z'
    const records = Object.fromEntries([...materials.theory, ...materials.fixacao].map((item) => [item.id, {
      itemId: item.id, status: 'done' as const, completedAt, updatedAt: completedAt,
    }]))
    const state = run({ ...base, records }, attempt('t1', FIRST_PFC, '2026-10-20T15:00:00.000Z', 'nao-comecei', { missing: 'teoria' }))
    const back = plans(state).todaySession!.tasks.filter((t) => t.unReason === 'faltou-teoria')
    expect(back.map((t) => [t.skillId, t.kind, t.done])).toEqual([[PFC, 'aula', false], [PFC, 'fixacao', false]])
    for (const t of back) expect(state.records[t.itemId].status).toBe('done')

    const studiedAt = '2026-10-20T18:00:00.000Z'
    const reread: AtlasState = { ...state, records: { ...records, [back[0].itemId]: {
      ...records[back[0].itemId], completedAt: studiedAt, updatedAt: studiedAt,
    } } }
    const remaining = plans(reread).todaySession!.tasks.filter((t) => t.unReason === 'faltou-teoria')
    expect(remaining.map((t) => t.itemId)).toEqual([back[1].itemId])
    const finished: AtlasState = { ...reread, records: { ...reread.records, [back[1].itemId]: {
      ...records[back[1].itemId], completedAt: studiedAt, updatedAt: studiedAt,
    } } }
    expect(plans(finished).todaySession!.tasks.some((t) => t.unReason === 'faltou-teoria')).toBe(false)
  })

  it('registrar ou pausar hoje não muda a forma da sessão de hoje: o problema fica nela, como feito', () => {
    const state = declaredYesterday(declare('uso', PFC))
    const before = plans(state).todaySession!.tasks
    const solved = run(state, attempt('t1', FIRST_PFC, `${WED}T10:30:00`, 'sozinho'))
    const after = plans(solved).todaySession!.tasks
    expect(after.map((t) => t.itemId)).toEqual(before.map((t) => t.itemId))
    expect(after.map((t) => t.done)).toEqual(before.map((t) => t.itemId === `ob:${FIRST_PFC}`))
    // pausado hoje: bater o tempo não é falha; conta como feito hoje e continua na próxima sessão
    vi.setSystemTime(new Date(`${WED}T10:40:00`))
    const paused = run(state, { type: 'pauseProblem', problemId: NEXT_PFC })
    const p = plans(paused)
    expect(p.todaySession!.tasks.map((t) => [t.itemId, t.done]).slice(0, 2)).toEqual([
      [`ob:${FIRST_PFC}`, false],
      [`ob:${NEXT_PFC}`, true],
    ])
    // na sessão seguinte, ele vem primeiro, em andamento
    const tomorrow = buildPlans({ today: '2026-10-22', catalog, state: paused, exams: [] })
    expect(tomorrow.todaySession!.tasks[0]).toMatchObject({ itemId: `ob:${NEXT_PFC}`, done: false, problem: { role: 'andamento' } })
  })

  it('botões: valem só para a sessão de hoje, e a escolha continua a mesma depois de registrar', () => {
    const state = declaredYesterday(declare('uso', ...pathSkills))
    const normal = plans(state).todaySession!.tasks.filter((t) => t.skillId === PFC).map((t) => t.problem!.problemId)
    const nudge = { skillId: PFC, kind: 'outro' as const, problemId: normal[0], at: `${WED}T10:05:00` }
    const swapped = buildPlans({ today: WED, catalog, state, exams: [], choices: { nudge } })
    const now = swapped.todaySession!.tasks.filter((t) => t.skillId === PFC).map((t) => t.problem!.problemId)
    expect(now).not.toContain(normal[0])
    expect(now.length).toBeGreaterThan(0)
    // tentar o problema trocado não desfaz a troca na sessão de hoje
    const tried = run(state, attempt('t1', now[0], `${WED}T10:30:00`, 'caminho'))
    const kept = buildPlans({ today: WED, catalog, state: tried, exams: [], choices: { nudge } })
    expect(kept.todaySession!.tasks.filter((t) => t.skillId === PFC).map((t) => t.problem!.problemId)).toEqual(now)
    // a prévia da semana seguinte não leva o pedido
    expect(swapped.next.notes.map((n) => n.code)).not.toContain('nudge-unmet')
  })

  it('véspera e dia de prova continuam bloqueando o treino olímpico (H, marco 2, item 9)', () => {
    const state = declaredYesterday(declare('uso', ...pathSkills))
    const exam: ExamView = { id: 'local-p4', subject: 'Português', date: '2026-10-22', type: 'trimestral', difficulty: 'normal', done: false, source: 'created', orphan: false }
    const p = plans(state, [exam])
    expect(p.todaySession).toBeUndefined()
    expect(p.current.blockedDays.map((d) => [d.date, d.kind])).toEqual([
      [WED, 'eve'],
      ['2026-10-22', 'exam'],
    ])
    expect(p.current.sessions.filter((s) => s.kind === 'required').map((s) => s.date)).toEqual(['2026-10-23', '2026-10-24'])
    expect(p.current.sessions.some((s) => s.date === WED || s.date === '2026-10-22')).toBe(false)
    expect(p.current.sessions[0].tasks.every((t) => t.kind === 'desafio')).toBe(true)
  })
})
