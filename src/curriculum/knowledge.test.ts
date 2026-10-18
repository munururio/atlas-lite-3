import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { StudyRecord } from '../data/types'
import { buildCatalog } from '../state/catalog'
import { buildSkillsView } from '../state/skills'
import { initialState, reducer, type Action, type AtlasState } from '../state/store'
import { isAvailable, knowledgeFrom, missingPrerequisites } from './knowledge'
import { unansweredGroups } from './onboarding'
import { SKILLS, skillById } from './skills'

const catalog = buildCatalog(initialState)
const run = (state: AtlasState, ...actions: Action[]) => actions.reduce(reducer, state)
const view = (state: AtlasState) => buildSkillsView(state, catalog)
const statusOf = (state: AtlasState, id: string) => view(state).status.get(id)!
const materials = (id: string) => view(initialState).materials.get(id)!
const doneAt = (at: string, ...ids: string[]): Record<string, StudyRecord> =>
  Object.fromEntries(ids.map((id) => [id, { itemId: id, status: 'done' as const, completedAt: at, updatedAt: at }]))

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-10-21T10:00:00Z'))
})
afterEach(() => vi.useRealTimers())

describe('estágio de cada habilidade', () => {
  it('sem declaração nem evidência: "não avaliada", o Atlas não supõe', () => {
    const s = statusOf(initialState, 'fun.fracoes')
    expect(s).toMatchObject({ stage: 'aprender', assessed: false })
    expect(s.reasons.join(' ')).toMatch(/não supõe/)
  })

  it('a autoavaliação define o ponto de partida', () => {
    const levels = { 'nao-estudei': 'aprender', teoria: 'fixar', uso: 'consolidar', domino: 'dominada' } as const
    for (const [level, stage] of Object.entries(levels)) {
      const state = run(initialState, { type: 'declareSkills', skillIds: ['cnt.pfc'], level: level as keyof typeof levels })
      expect(statusOf(state, 'cnt.pfc')).toMatchObject({ stage, assessed: true })
    }
  })

  it('Cenário B: sei frações, nunca fiz o módulo → disponível, sem começar pela primeira aula', () => {
    const state = run(initialState, { type: 'declareSkills', skillIds: ['fun.fracoes'], level: 'uso' })
    const s = statusOf(state, 'fun.fracoes')
    expect(s.stage).toBe('consolidar')
    expect(s.watched.done).toBe(0)
    expect(isAvailable(s.stage)).toBe(true)
    // e libera o que depende de frações
    const algebra = skillById.get('fun.algebra-basica')!
    expect(missingPrerequisites(algebra, (id) => statusOf(state, id))).toEqual([])
    expect(missingPrerequisites(algebra, (id) => statusOf(initialState, id))).toEqual(['fun.fracoes'])
  })

  it('aula assistida, conhecimento declarado e prática ficam separados', () => {
    const lessons = materials('cnt.pfc').theory.filter((i) => i.type === 'lesson').map((i) => i.id)
    const state = { ...run(initialState, { type: 'declareSkills', skillIds: ['cnt.pfc'], level: 'teoria' }), records: doneAt('2026-10-22T10:00:00.000Z', ...lessons) }
    const s = statusOf(state, 'cnt.pfc')
    expect(s.declared?.level).toBe('teoria')
    expect(s.watched).toEqual({ done: lessons.length, total: lessons.length })
    expect(s.fixacao.done).toBe(0)
  })

  it('evidência posterior à declaração faz avançar, com o motivo', () => {
    let state = run(initialState, { type: 'declareSkills', skillIds: ['cnt.pfc'], level: 'teoria' })
    const fix = materials('cnt.pfc').fixacao.map((i) => i.id)
    state = { ...state, records: doneAt('2026-10-25T10:00:00.000Z', ...fix) }
    const s = statusOf(state, 'cnt.pfc')
    expect(s.stage).toBe('consolidar')
    expect(s.reasons.at(-1)).toMatch(/Fixação concluídos/)
    const lists = materials('cnt.pfc').embasamento.map((i) => i.id)
    state = { ...state, records: { ...state.records, ...doneAt('2026-10-26T10:00:00.000Z', ...lists) } }
    expect(statusOf(state, 'cnt.pfc').stage).toBe('desafiar')
  })

  it('evidência anterior à declaração não passa por cima dela (declarar de novo é recomeçar)', () => {
    const lessons = materials('cnt.pfc').theory.filter((i) => i.type === 'lesson').map((i) => i.id)
    const state = run(
      { ...initialState, records: doneAt('2026-10-01T10:00:00.000Z', ...lessons) },
      { type: 'declareSkills', skillIds: ['cnt.pfc'], level: 'nao-estudei' },
    )
    expect(statusOf(state, 'cnt.pfc').stage).toBe('aprender')
    // sem declaração, as aulas assistidas valem
    expect(statusOf({ ...initialState, records: doneAt('2026-10-01T10:00:00.000Z', ...lessons) }, 'cnt.pfc').stage).toBe('fixar')
  })

  it('módulo marcado como já feito no curso conta como aulas assistidas, sem marcar aula por aula', () => {
    const state = run(initialState, { type: 'setModuleWatched', moduleId: 'mod-4', watched: true })
    const s = statusOf(state, 'cnt.pfc')
    expect(s.stage).toBe('fixar')
    expect(s.watched.done).toBe(s.watched.total)
    expect(state.records).toEqual({})
  })

  it('domino não é rebaixado por concluir listas (só subir com conclusão)', () => {
    let state = run(initialState, { type: 'declareSkills', skillIds: ['cnt.pfc'], level: 'domino' })
    state = { ...state, records: doneAt('2026-10-25T10:00:00.000Z', ...materials('cnt.pfc').fixacao.map((i) => i.id)) }
    expect(statusOf(state, 'cnt.pfc').stage).toBe('dominada')
  })
})

describe('ponto de partida no estado', () => {
  it('declarar por área, refinar uma habilidade e apagar a resposta', () => {
    let state = run(initialState, { type: 'declareSkills', skillIds: ['cnt.pfc', 'cnt.permutacoes'], level: 'teoria' })
    state = run(state, { type: 'declareSkills', skillIds: ['cnt.pfc'], level: 'domino' })
    expect(state.knowledge?.declared['cnt.pfc'].level).toBe('domino')
    expect(state.knowledge?.declared['cnt.permutacoes'].level).toBe('teoria')
    state = run(state, { type: 'declareSkills', skillIds: ['cnt.pfc'], level: null })
    expect(state.knowledge?.declared['cnt.pfc']).toBeUndefined()
  })

  it('repetir a mesma resposta mantém a data original', () => {
    const first = run(initialState, { type: 'declareSkills', skillIds: ['cnt.pfc'], level: 'teoria' })
    vi.setSystemTime(new Date('2026-10-30T10:00:00Z'))
    const again = run(first, { type: 'declareSkills', skillIds: ['cnt.pfc'], level: 'teoria' })
    expect(again.knowledge?.declared['cnt.pfc'].at).toBe(first.knowledge?.declared['cnt.pfc'].at)
  })

  it('dificuldade e aprofundamento por habilidade; preferência de continuar com o curso', () => {
    let state = run(initialState, { type: 'setSkillFlag', skillIds: ['cnt.pfc', 'cnt.combinacoes'], flag: 'difficulty', value: true })
    expect(statusOf(state, 'cnt.combinacoes').difficulty).toBe(true)
    state = run(state, { type: 'setSkillFlag', skillIds: ['cnt.pfc'], flag: 'difficulty', value: false })
    expect(state.knowledge?.flags['cnt.pfc']).toBeUndefined()
    expect(knowledgeFrom(state.knowledge).keepUnPractice).toBe(true)
    state = run(state, { type: 'setKeepUnPractice', value: false })
    expect(state.knowledge?.keepUnPractice).toBe(false)
  })

  it('concluir o ponto de partida exige resposta em todas as áreas; registra a data; apagar o progresso apaga junto', () => {
    // sem resposta, não conclui: "Não avaliada" não pode sumir do aviso
    const partial = run(initialState, { type: 'declareSkills', skillIds: ['cnt.pfc'], level: 'teoria' }, { type: 'completeOnboarding' })
    expect(partial.knowledge?.onboardedAt).toBeUndefined()
    expect(unansweredGroups(knowledgeFrom(partial.knowledge)).map((g) => g.id)).toContain('contagem')
    const answered = run(partial, { type: 'declareSkills', skillIds: SKILLS.map((s) => s.id), level: 'nao-estudei' })
    expect(unansweredGroups(knowledgeFrom(answered.knowledge))).toEqual([])
    const state = run(answered, { type: 'completeOnboarding' })
    expect(state.knowledge?.onboardedAt).toBe('2026-10-21T10:00:00.000Z')
    expect(run(state, { type: 'reset' }).knowledge).toBeUndefined()
  })

  it('dados salvos quebrados: aproveita só o que é válido', () => {
    expect(
      knowledgeFrom({
        declared: { a: { level: 'teoria', at: '2026-10-01T10:00:00.000Z' }, b: { level: 'talvez', at: '2026-10-01' }, c: null, d: { level: 'uso', at: 'ontem' } },
        flags: { a: { difficulty: true, deepen: 'sim' }, b: 3 },
        watchedModules: { 'mod-4': '2026-10-01', 'mod-5': 5, 'mod-6': 'x' },
        keepUnPractice: 'não',
        onboardedAt: 'quando?',
      }),
    ).toEqual({
      declared: { a: { level: 'teoria', at: '2026-10-01T10:00:00.000Z' } },
      flags: { a: { difficulty: true } },
      watchedModules: { 'mod-4': '2026-10-01' },
      keepUnPractice: true,
    })
    expect(knowledgeFrom('lixo').declared).toEqual({})
  })
})

describe('"como foi" ajusta o estágio (evidência depois da declaração)', () => {
  const at = (day: number) => `2026-10-${String(day).padStart(2, '0')}T10:00:00.000Z`
  const withResult = (state: AtlasState, itemId: string, result: 'bem' | 'parcial' | 'dificil', day: number): AtlasState => ({
    ...state,
    records: { ...state.records, [itemId]: { itemId, status: 'done', completedAt: at(day), updatedAt: at(day), result, resultAt: at(day) } },
  })
  const fix = () => materials('cnt.pfc').fixacao.map((i) => i.id)
  const list = () => materials('cnt.pfc').embasamento.map((i) => i.id)
  const theory = () => run(initialState, { type: 'declareSkills', skillIds: ['cnt.pfc'], level: 'teoria' })

  it('Fixação indo bem em duas atividades → Embasamento', () => {
    let state = withResult(theory(), fix()[0], 'bem', 22)
    expect(statusOf(state, 'cnt.pfc').stage).toBe('fixar')
    state = withResult(state, fix()[1], 'bem', 23)
    const s = statusOf(state, 'cnt.pfc')
    expect(s.stage).toBe('consolidar')
    expect(s.fixacao).toMatchObject({ bem: 2, dificil: 0 })
    expect(s.reasons.at(-1)).toMatch(/Fixação indo bem/)
  })

  it('Fixação difícil → volta à teoria; depois, indo bem, avança de novo', () => {
    let state = withResult(theory(), fix()[0], 'dificil', 22)
    expect(statusOf(state, 'cnt.pfc').stage).toBe('aprender')
    expect(statusOf(state, 'cnt.pfc').reasons.at(-1)).toMatch(/difícil: rever a teoria/)
    state = withResult(withResult(state, fix()[1], 'bem', 24), fix()[2], 'bem', 25)
    expect(statusOf(state, 'cnt.pfc').stage).toBe('consolidar')
  })

  it('"em parte" não muda o estágio; terminar tudo com algo difícil não conta como avanço', () => {
    expect(statusOf(withResult(theory(), fix()[0], 'parcial', 22), 'cnt.pfc').stage).toBe('fixar')
    let state = theory()
    fix().forEach((id, i) => (state = withResult(state, id, i === 0 ? 'dificil' : 'parcial', 22 + i)))
    expect(statusOf(state, 'cnt.pfc').stage).toBe('aprender')
  })

  it('Embasamento bem → desafios; difícil → volta à Fixação', () => {
    const uso = run(initialState, { type: 'declareSkills', skillIds: ['cnt.pfc'], level: 'uso' })
    expect(statusOf(withResult(uso, list()[0], 'bem', 22), 'cnt.pfc').stage).toBe('desafiar')
    expect(statusOf(withResult(uso, list()[0], 'dificil', 22), 'cnt.pfc').stage).toBe('fixar')
  })

  it('Cenário D: domino, mas faço o Embasamento do curso — prática sem rever a teoria; difícil ajusta um passo', () => {
    const domino = run(initialState, { type: 'declareSkills', skillIds: ['cnt.pfc'], level: 'domino' })
    expect(statusOf(withResult(domino, list()[0], 'bem', 22), 'cnt.pfc').stage).toBe('dominada')
    // a autoavaliação é provisória: um Embasamento difícil ajusta para os desafios, não para a aula
    const hardList = statusOf(withResult(domino, list()[0], 'dificil', 22), 'cnt.pfc')
    expect(hardList.stage).toBe('desafiar')
    expect(hardList.reasons.at(-1)).toMatch(/difícil: seguir nos desafios, sem considerar dominada/)
  })

  it('Fixação difícil volta à teoria de qualquer estágio, e o motivo diz isso', () => {
    for (const level of ['uso', 'domino'] as const) {
      const declared = run(initialState, { type: 'declareSkills', skillIds: ['cnt.pfc'], level })
      const s = statusOf(withResult(declared, fix()[0], 'dificil', 22), 'cnt.pfc')
      expect(s.stage, level).toBe('aprender')
      expect(s.reasons.at(-1)).toMatch(/difícil: rever a teoria/)
    }
  })

  it('resultado anterior à declaração não conta', () => {
    const state = run(withResult(initialState, fix()[0], 'dificil', 10), { type: 'declareSkills', skillIds: ['cnt.pfc'], level: 'uso' })
    expect(statusOf(state, 'cnt.pfc').stage).toBe('consolidar')
    expect(statusOf(state, 'cnt.pfc').fixacao.dificil).toBe(0)
  })
})

describe('resultado no estado', () => {
  it('marcar, trocar e limpar o "como foi"; desmarcar a atividade limpa o resultado', () => {
    const id = materials('cnt.pfc').fixacao[0].id
    let state = run(initialState, { type: 'setStatus', itemId: id, moduleId: 'mod-4', status: 'done' }, { type: 'setResult', itemId: id, result: 'bem' })
    expect(state.records[id]).toMatchObject({ result: 'bem', resultAt: '2026-10-21T10:00:00.000Z' })
    state = run(state, { type: 'setResult', itemId: id, result: null })
    expect(state.records[id].result).toBeUndefined()
    state = run(state, { type: 'setResult', itemId: id, result: 'dificil' }, { type: 'setStatus', itemId: id, moduleId: 'mod-4', status: 'pending' })
    expect(state.records[id].result).toBeUndefined()
  })

  it('desfazer a conclusão devolve o resultado anterior', () => {
    const id = materials('cnt.pfc').fixacao[0].id
    const before = run(initialState, { type: 'setStatus', itemId: id, moduleId: 'mod-4', status: 'done' }, { type: 'setResult', itemId: id, result: 'parcial' })
    const previous = before.records[id]
    const after = run(before, { type: 'setStatus', itemId: id, moduleId: 'mod-4', status: 'pending' }, { type: 'revertStatus', itemId: id, previous })
    expect(after.records[id]).toMatchObject({ status: 'done', result: 'parcial' })
  })
})
