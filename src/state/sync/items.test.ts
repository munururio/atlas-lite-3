import { afterEach, describe, expect, it, vi } from 'vitest'
import { ONBOARDING_GROUPS } from '../../curriculum/onboarding'
import type { SchoolExam } from '../../data/exams'
import { examReducer, type ExamAction, type ExamState } from '../agenda'
import { BACKUP_KEYS, createBackup, readBackup, restoreBackup, undoRestore, type BackupData } from '../backup'
import { createExamStore, EXAMS_STORAGE_KEY, type KeyValueStorage } from '../examStore'
import { createSettingsStore, settingsReducer, SETTINGS_STORAGE_KEY, type SettingsAction, type SettingsState } from '../settingsStore'
import { initialState, reducer, STATE_STORAGE_KEY, type Action, type AtlasState } from '../store'
import { deviceClock, DEVICE_STORAGE_KEY, isDeviceId } from './device'
import {
  atlasStateToItems,
  editId,
  examStateToItems,
  hashData,
  initialVersions,
  itemsToAtlasState,
  itemsToExamState,
  itemsToSettings,
  ITEM_KINDS,
  ITEM_SCHEMA,
  readVersions,
  settingsToItems,
  stampVersions,
  versionsOnLoad,
  withoutVersions,
  withVersions,
  type Clock,
  type ItemVersions,
  type SyncItem,
} from './items'

class MemoryStorage implements KeyValueStorage {
  data = new Map<string, string>()
  writes: string[] = []
  getItem(key: string) {
    return this.data.get(key) ?? null
  }
  setItem(key: string, value: string) {
    this.writes.push(key)
    this.data.set(key, value)
  }
  removeItem(key: string) {
    this.data.delete(key)
  }
}

/** Relógio de teste, sem armazenamento. */
function testClock(device = 'dteste0001', start = 0): Clock {
  let seen = start
  return { device, seen: () => seen, observe: (rev) => void (seen = Math.max(seen, rev)) }
}

/** JSON como fica gravado: é o que o app relê. */
const asSaved = <T>(value: T): T => JSON.parse(JSON.stringify(value))

const saved = (storage: KeyValueStorage, key: string) => JSON.parse(storage.getItem(key) ?? 'null')

// DADOS DE TESTE — fictícios, só para os testes. Não são provas reais.
const fisica: SchoolExam = { id: 't3-fisica', subject: 'Física', date: '2026-11-10', type: 'trimestral', difficulty: 'normal' }
const quimica: SchoolExam = { id: 't3-quimica', subject: 'Química', date: '2026-11-12', type: 'trimestral', difficulty: 'normal' }
const calendar = [fisica, quimica]

const at = '2026-10-21T13:00:00.000Z'
const L = 'mod-1.aula-3'
const X = 'mod-2.exemplo-02'

const problem = {
  id: 'ob-1',
  source: { competition: 'Olimpíada Exemplo', year: 2007, level: 'N1', phase: '1ª fase', number: 23 },
  url: 'https://example.org/prova',
  skills: ['cnt.pfc'],
  requires: [],
  difficulty: 2,
  origin: 'pessoal',
}

/** Um progresso com um pouco de tudo, como o app grava depois de algumas semanas. */
const used: AtlasState = {
  version: 1,
  catalogVersion: 2,
  records: {
    [L]: { itemId: L, status: 'done', completedAt: at, notes: 'revisar o 5º postulado', updatedAt: at },
    [X]: { itemId: X, status: 'in_progress', updatedAt: at },
    'i-1': { itemId: 'i-1', status: 'done', completedAt: at, updatedAt: at },
  },
  reviews: [
    { id: 'rv-L', itemId: L, dueAt: '2026-10-24T03:00:00.000Z' },
    { id: 'rv-i1', itemId: 'i-1', dueAt: '2026-10-25T03:00:00.000Z', result: 'helped', reviewedAt: at },
  ],
  focusModuleId: 'mod-1',
  moduleOrigins: { 'mod-8': 'complement' },
  customModules: [{ id: 'm-1', code: 'EXT', title: 'Extra', areaId: 'cp', origin: 'complement', prerequisites: [], custom: true }],
  customItems: [{ id: 'i-1', moduleId: 'm-1', title: 'Lista extra', type: 'exercise', custom: true }],
  settings: {},
  planner: { unavailable: ['2026-10-24', '2026-10-31'], postponed: { [X]: '2026-10-25' } },
  knowledge: {
    declared: { 'cnt.pfc': { level: 'teoria', at } },
    flags: { 'cnt.pfc': { difficulty: true } },
    watchedModules: { 'mod-1': at },
    keepUnPractice: true,
  },
  olympic: {
    problems: [problem as never],
    attempts: [
      { id: 'a-1', problemId: 'ob-1', at, result: 'com-dica', minutes: 25 },
      { id: 'a-2', problemId: 'p-1', at: '2026-10-22T13:00:00.000Z', result: 'sozinho' },
      { id: 'a-4', problemId: 'p-1', at: '2026-10-23T13:00:00.000Z', result: 'com-dica', help: 'dica-2', missing: 'ideia' },
    ],
    inProgress: { 'p-2': { pauses: [at], help: 'dica-1' } },
  },
}

const usedExams: ExamState = {
  version: 1,
  created: [{ id: 'local-1', subject: 'História', date: '2026-11-03', type: 'formativa', difficulty: 'leve', done: false }],
  imported: { 't3-fisica': { done: true, snapshot: { subject: 'Física', date: '2026-11-10', type: 'trimestral', difficulty: 'normal' } } },
  prep: [{ date: '2026-11-01', examId: 'local-1' }],
}

const usedSettings: SettingsState = { version: 1, planner: { dailyMinutes: 120, schoolDailyMinutes: 45 } }

/** Chaves `tipo:id` cuja versão mudou de um estado para o outro. */
function changedKeys<S>(toItems: (s: S) => SyncItem[], before: S, after: S): string[] {
  const clock = testClock()
  const v0 = initialVersions(toItems(before), clock)
  const v1 = stampVersions(v0, toItems(after), clock)
  return Object.keys(v1).filter((key) => v1[key] !== v0[key]).sort()
}

describe('estado → itens → estado', () => {
  it('o progresso volta igual', () => {
    expect(itemsToAtlasState(atlasStateToItems(used))).toEqual(asSaved(used))
  })

  it('a agenda e as preferências voltam iguais', () => {
    expect(itemsToExamState(examStateToItems(usedExams))).toEqual(asSaved(usedExams))
    expect(itemsToSettings(settingsToItems(usedSettings))).toEqual(asSaved(usedSettings))
  })

  it('os estados iniciais voltam iguais e não têm itens', () => {
    expect(atlasStateToItems(initialState)).toEqual([])
    expect(itemsToAtlasState([])).toEqual(initialState)
    expect(itemsToExamState(examStateToItems({ version: 1, created: [], imported: {} }))).toEqual({ version: 1, created: [], imported: {} })
    expect(itemsToSettings([])).toEqual({ version: 1, planner: {} })
  })

  it('o estado que o app monta com as ações também volta igual', () => {
    const actions: Action[] = [
      { type: 'setStatus', itemId: L, moduleId: 'mod-1', status: 'done' },
      { type: 'scheduleReview', itemId: L, inDays: 3 },
      { type: 'loadDemoReviews', itemIds: [L, X] },
      { type: 'declareSkills', skillIds: ['cnt.pfc'], level: 'uso' },
      { type: 'setKeepUnPractice', value: false },
      { type: 'setUnavailable', date: '2026-10-24', unavailable: true },
      { type: 'recordAttempt', attempt: { id: 'a-9', problemId: 'p-1', at, result: 'nao-resolvi' } },
      { type: 'useHelp', problemId: 'p-1', help: 'dica-1' },
      { type: 'pauseProblem', problemId: 'p-1' },
      { type: 'pauseProblem', problemId: 'p-2' },
      { type: 'recordAttempt', attempt: { id: 'a-10', problemId: 'p-1', at, result: 'ideia' } },
      { type: 'amendAttempt', attemptId: 'a-10', missing: 'tempo' },
    ]
    const state = actions.reduce(reducer, initialState)
    expect(itemsToAtlasState(atlasStateToItems(state))).toEqual(asSaved(state))
  })

  it('contêiner opcional vazio não é item: volta ausente, e o app o lê igual', () => {
    const empty: AtlasState = { ...initialState, planner: { unavailable: [], postponed: {} }, olympic: { problems: [], attempts: [] } }
    expect(atlasStateToItems(empty)).toEqual([])
    expect(itemsToAtlasState(atlasStateToItems(empty))).toEqual(initialState)
  })

  it('itens → estado → itens devolve os mesmos itens, na mesma ordem', () => {
    const items = atlasStateToItems(used)
    expect(atlasStateToItems(itemsToAtlasState(items))).toEqual(items)
    const exams = examStateToItems(usedExams)
    expect(examStateToItems(itemsToExamState(exams))).toEqual(exams)
  })

  it('cada pedaço do estado é um item do tipo do plano (E3)', () => {
    const kinds = (items: SyncItem[]) => [...new Set(items.map((i) => `${i.kind}`))].sort()
    expect(kinds(atlasStateToItems(used))).toEqual(
      ['attempt', 'customItem', 'customModule', 'declared', 'flag', 'inProgress', 'moduleOrigin', 'postponed', 'prefs', 'problem', 'record', 'review', 'unavailable', 'watched'].sort(),
    )
    expect(kinds(examStateToItems(usedExams))).toEqual(['exam', 'examChange', 'prep'])
    for (const item of [...atlasStateToItems(used), ...examStateToItems(usedExams), ...settingsToItems(usedSettings)]) {
      expect(ITEM_KINDS).toContain(item.kind)
      expect(item.id).not.toBe('')
    }
    // o módulo em foco muda a todo momento: fica separado das opções
    expect(atlasStateToItems(used).filter((i) => i.kind === 'prefs').map((i) => i.id)).toEqual(['focus'])
  })

  it('o item é uma cópia: mexer nele não muda o estado', () => {
    const items = atlasStateToItems(used)
    ;(items.find((i) => i.kind === 'record')!.data as { notes: string }).notes = 'outra'
    expect(used.records[L].notes).toBe('revisar o 5º postulado')
  })

  it('ids repetidos nunca colidem com um id que já existe na lista', () => {
    const reviews = [{ id: 'r', itemId: L, dueAt: at }, { id: 'r#2', itemId: X, dueAt: at }, { id: 'r', itemId: 'i-1', dueAt: at }, { id: 'r#3', itemId: 'mod-8', dueAt: at }]
    const state = asSaved({ ...initialState, reviews }) as AtlasState
    const items = atlasStateToItems(state)
    expect(items.map((i) => i.id)).toEqual(['r', 'r#2', 'r#4', 'r#3'])
    expect(itemsToAtlasState(items)).toEqual(state)
    // uma versão para cada revisão: nenhuma sobrescreve outra
    const clock = testClock()
    expect(Object.keys(initialVersions(items, clock))).toHaveLength(4)
    expect(Object.keys(stampVersions({}, items, clock))).toHaveLength(4)
  })

  it('dado estragado não some na ida e volta', () => {
    const broken = asSaved({
      ...initialState,
      reviews: [{ id: 'r', itemId: L, dueAt: at }, { id: 'r', itemId: X, dueAt: at }, { itemId: 'sem-id', dueAt: at }, 7],
      planner: { unavailable: ['2026-10-24', '2026-10-24', 3], postponed: {} },
    }) as unknown as AtlasState
    const items = atlasStateToItems(broken)
    expect(new Set(items.map((i) => `${i.kind}:${i.id}`)).size).toBe(items.length)
    expect(itemsToAtlasState(items)).toEqual(broken)
  })
})

describe('versões', () => {
  it('migração: tudo ganha rev 1, deste aparelho, com base vazia e o formato do tipo', () => {
    const items = atlasStateToItems(used)
    const versions = initialVersions(items, testClock('dpc000001'))
    expect(Object.keys(versions)).toHaveLength(items.length)
    for (const item of items) {
      expect(versions[`${item.kind}:${item.id}`]).toEqual({ rev: 1, device: 'dpc000001', base: null, schema: ITEM_SCHEMA[item.kind], hash: hashData(item.data) })
    }
  })

  it('sem mudança, devolve as mesmas versões (e o relógio não anda)', () => {
    const clock = testClock()
    const v0 = initialVersions(atlasStateToItems(used), clock)
    expect(stampVersions(v0, atlasStateToItems(asSaved(used)), clock)).toBe(v0)
    expect(clock.seen()).toBe(1)
  })

  it('a ordem das chaves não conta como mudança', () => {
    const record = used.records[L]
    const reordered = { ...used, records: { ...used.records, [L]: { updatedAt: record.updatedAt, notes: record.notes, completedAt: record.completedAt, status: record.status, itemId: L } } }
    expect(changedKeys(atlasStateToItems, used, reordered as AtlasState)).toEqual([])
  })

  it('Lamport: versão nova é maior que tudo o que o aparelho viu, e uma gravação usa um rev só', () => {
    const clock = testClock('dpc000001', 7)
    const v0: ItemVersions = { 'record:a': { rev: 9, device: 'doutro0001', base: null, schema: 1, hash: 'x' } }
    const v1 = stampVersions(v0, [
      { kind: 'record', id: 'a', data: { status: 'done' } },
      { kind: 'record', id: 'b', data: { status: 'done' } },
    ], clock)
    expect(v1['record:a'].rev).toBe(10)
    expect(v1['record:b'].rev).toBe(10)
    expect(clock.seen()).toBe(10)
    // o relógio do aparelho também conta
    const v2 = stampVersions(v1, [], testClock('dpc000001', 20))
    expect(v2['record:a']).toMatchObject({ rev: 21, deleted: true })
  })

  it('item apagado vira lápide; recriado, ganha versão nova', () => {
    const clock = testClock()
    const v0 = initialVersions([{ kind: 'attempt', id: 'a-1', data: { result: 'sozinho' } }], clock)
    const v1 = stampVersions(v0, [], clock)
    expect(v1['attempt:a-1']).toEqual({ rev: 2, device: 'dteste0001', base: null, deleted: true, schema: ITEM_SCHEMA.attempt })
    expect(stampVersions(v1, [], clock)).toBe(v1)
    const v2 = stampVersions(v1, [{ kind: 'attempt', id: 'a-1', data: { result: 'sozinho' } }], clock)
    expect(v2['attempt:a-1']).toMatchObject({ rev: 3 })
    expect(v2['attempt:a-1'].deleted).toBeUndefined()
  })

  it('edição de base: mudanças antes de sincronizar viram uma edição só; depois de publicada, a próxima parte dela', () => {
    const clock = testClock('dpc000001')
    const item = (status: string): SyncItem[] => [{ kind: 'record', id: L, data: { status } }]
    const v1 = initialVersions(item('pending'), clock)
    const v2 = stampVersions(v1, item('in_progress'), clock)
    const v3 = stampVersions(v2, item('done'), clock)
    expect(v3[`record:${L}`]).toMatchObject({ rev: 3, base: null })
    // com a rev 3 já no histórico compartilhado (PR-S2), a seguinte tem base nela
    const published = editId(`record:${L}`, v3[`record:${L}`])
    expect(published).toBe(`record:${L}:3:dpc000001`)
    const v4 = stampVersions(v3, item('pending'), clock, (id) => id === published)
    expect(v4[`record:${L}`]).toMatchObject({ rev: 4, base: published })
    const v5 = stampVersions(v4, item('done'), clock, (id) => id === published)
    expect(v5[`record:${L}`]).toMatchObject({ rev: 5, base: published })
  })

  it('formato novo de um tipo conta como mudança', () => {
    const clock = testClock()
    const v0 = initialVersions([{ kind: 'attempt', id: 'a-1', data: {} }], clock)
    const old = { ...v0, 'attempt:a-1': { ...v0['attempt:a-1'], schema: 1 } }
    expect(stampVersions(old, [{ kind: 'attempt', id: 'a-1', data: {} }], clock)['attempt:a-1']).toMatchObject({ rev: 2, schema: 2 })
  })

  it('tentativa: o novo registro (PR-P1) é o formato 2; os outros tipos seguem no 1', () => {
    expect(ITEM_SCHEMA.attempt).toBe(2)
    expect(ITEM_KINDS.filter((kind) => kind !== 'attempt').every((kind) => ITEM_SCHEMA[kind] === 1)).toBe(true)
  })

  it('versões estragadas no armazenamento são descartadas uma a uma', () => {
    const good = { rev: 2, device: 'dpc000001', base: null, schema: 1, hash: 'abc' }
    expect(readVersions(undefined)).toBeUndefined()
    expect(readVersions({ version: 2, items: {} })).toBeUndefined()
    expect(
      readVersions({
        version: 1,
        items: {
          'record:a': good,
          'record:b': { ...good, rev: 0 },
          'record:c': { ...good, base: 3 },
          'nada:d': good,
          'record:e': { ...good, deleted: true },
          'record:f': { rev: 3, device: 'dpc000001', base: 'record:f:2:dpc000001', deleted: true, schema: 1 },
        },
      }),
    ).toEqual({ 'record:a': good, 'record:f': { rev: 3, device: 'dpc000001', base: 'record:f:2:dpc000001', deleted: true, schema: 1 } })
  })

  it('versões perdidas depois da migração (aba antiga do app) ganham rev novo, nunca 1 de novo', () => {
    const storage = new MemoryStorage()
    const clock = deviceClock(storage)
    const items = atlasStateToItems(used)
    const first = versionsOnLoad('state', undefined, items, clock)
    expect(Object.values(first).every((v) => v.rev === 1)).toBe(true)
    const again = versionsOnLoad('state', undefined, items, clock)
    expect(Object.values(again).every((v) => v.rev === 2)).toBe(true)
  })
})

describe('cada ação muda exatamente os itens esperados', () => {
  const done: Record<string, boolean> = {}
  const cases: Array<[string, Action, string[] | ((after: AtlasState) => string[])]> = [
    ['concluir uma atividade adiada de outro módulo', { type: 'setStatus', itemId: X, moduleId: 'mod-2', status: 'done' }, [`postponed:${X}`, 'prefs:focus', `record:${X}`]],
    ['mudar o estado de uma atividade do módulo em foco', { type: 'setStatus', itemId: L, moduleId: 'mod-1', status: 'in_progress' }, [`record:${L}`]],
    ['anotar', { type: 'setNotes', itemId: L, notes: 'nova' }, [`record:${L}`]],
    ['dizer como foi', { type: 'setResult', itemId: L, result: 'bem' }, [`record:${L}`]],
    ['comparar com o professor', { type: 'setCompared', itemId: L, value: true }, [`record:${L}`]],
    ['mudar o módulo em foco', { type: 'focusModule', moduleId: 'mod-2' }, ['prefs:focus']],
    ['focar o módulo que já está em foco', { type: 'focusModule', moduleId: 'mod-1' }, []],
    ['agendar revisão nova', { type: 'scheduleReview', itemId: X, inDays: 2 }, (s) => [`review:${s.reviews.at(-1)!.id}`]],
    ['reagendar revisão', { type: 'scheduleReview', itemId: L, inDays: 2 }, ['review:rv-L']],
    ['cancelar revisão', { type: 'cancelReview', itemId: L }, ['review:rv-L']],
    ['responder revisão', { type: 'answerReview', reviewId: 'rv-L', result: 'solo' }, ['review:rv-L']],
    ['ver a solução', { type: 'revealSolution', reviewId: 'rv-L' }, ['review:rv-L']],
    ['carregar exemplos de revisão', { type: 'loadDemoReviews', itemIds: [L, X, 'mod-1.resumo'] }, (s) => s.reviews.slice(2).map((r) => `review:${r.id}`).sort()],
    ['mudar a origem de um módulo', { type: 'setModuleOrigin', moduleId: 'mod-1', origin: 'complement' }, ['moduleOrigin:mod-1']],
    ['criar módulo', { type: 'addModule', module: { id: 'm-2', code: 'X', title: 'Outro', areaId: 'cp', origin: 'complement', prerequisites: [], custom: true } }, ['customModule:m-2']],
    ['apagar módulo criado (com as atividades, registros e revisões dele)', { type: 'removeModule', moduleId: 'm-1' }, ['customItem:i-1', 'customModule:m-1', 'record:i-1', 'review:rv-i1']],
    ['criar atividade', { type: 'addItem', item: { id: 'i-2', moduleId: 'm-1', title: 'Mais', type: 'exercise', custom: true } }, ['customItem:i-2']],
    ['apagar atividade criada', { type: 'removeItem', itemId: 'i-1' }, ['customItem:i-1', 'record:i-1', 'review:rv-i1']],
    ['desfazer o estado de uma atividade', { type: 'revertStatus', itemId: L }, [`record:${L}`]],
    ['desfazer a resposta de uma revisão', { type: 'revertReview', previous: { id: 'rv-i1', itemId: 'i-1', dueAt: at } }, ['review:rv-i1']],
    ['marcar dia indisponível', { type: 'setUnavailable', date: '2026-10-30', unavailable: true }, ['unavailable:2026-10-30']],
    ['desmarcar dia indisponível', { type: 'setUnavailable', date: '2026-10-24', unavailable: false }, ['unavailable:2026-10-24']],
    ['adiar atividade', { type: 'postpone', itemId: L, until: '2026-10-28' }, [`postponed:${L}`]],
    ['cancelar adiamento', { type: 'cancelPostpone', itemId: X }, [`postponed:${X}`]],
    ['autoavaliar habilidades', { type: 'declareSkills', skillIds: ['cnt.pfc', 'cnt.combinacoes'], level: 'uso' }, ['declared:cnt.combinacoes', 'declared:cnt.pfc']],
    ['repetir a mesma autoavaliação', { type: 'declareSkills', skillIds: ['cnt.pfc'], level: 'teoria' }, []],
    ['tirar a autoavaliação', { type: 'declareSkills', skillIds: ['cnt.pfc'], level: null }, ['declared:cnt.pfc']],
    ['marcar habilidade', { type: 'setSkillFlag', skillIds: ['cnt.pfc'], flag: 'deepen', value: true }, ['flag:cnt.pfc']],
    ['marcar módulo como visto', { type: 'setModuleWatched', moduleId: 'mod-8', watched: true }, ['watched:mod-8']],
    ['desmarcar módulo visto', { type: 'setModuleWatched', moduleId: 'mod-1', watched: false }, ['watched:mod-1']],
    ['mudar a opção de exercícios do curso', { type: 'setKeepUnPractice', value: false }, ['prefs:knowledge']],
    ['cadastrar problema', { type: 'addProblem', problem: { ...problem, id: 'ob-2' } as never }, ['problem:ob-2']],
    ['apagar problema (com as tentativas dele)', { type: 'removeProblem', problemId: 'ob-1' }, ['attempt:a-1', 'problem:ob-1']],
    ['registrar tentativa', { type: 'recordAttempt', attempt: { id: 'a-3', problemId: 'ob-1', at, result: 'sozinho' } }, ['attempt:a-3']],
    ['apagar tentativa', { type: 'removeAttempt', attemptId: 'a-2' }, ['attempt:a-2']],
    ['registrar tentativa de um problema em andamento (encerra o andamento)', { type: 'recordAttempt', attempt: { id: 'a-5', problemId: 'p-2', at, result: 'sozinho' } }, ['attempt:a-5', 'inProgress:p-2']],
    ['desfazer o registro devolve o andamento', { type: 'removeAttempt', attemptId: 'a-2', inProgress: { pauses: [at] } }, ['attempt:a-2', 'inProgress:p-1']],
    ['dizer o que faltou', { type: 'amendAttempt', attemptId: 'a-1', missing: 'teoria' }, ['attempt:a-1']],
    ['repetir o que faltou', { type: 'amendAttempt', attemptId: 'a-4', missing: 'ideia' }, []],
    ['anotar as técnicas de um resolvido sozinho', { type: 'amendAttempt', attemptId: 'a-2', techniques: ['casos'] }, ['attempt:a-2']],
    ['pausar', { type: 'pauseProblem', problemId: 'ob-1' }, ['inProgress:ob-1']],
    ['pausar de novo um problema em andamento', { type: 'pauseProblem', problemId: 'p-2' }, ['inProgress:p-2']],
    ['pedir a próxima dica', { type: 'useHelp', problemId: 'p-2', help: 'dica-2' }, ['inProgress:p-2']],
    ['pedir uma dica já vista', { type: 'useHelp', problemId: 'p-2', help: 'dica-1' }, []],
    ['pedir dica sem pausar', { type: 'useHelp', problemId: 'ob-1', help: 'solucao' }, ['inProgress:ob-1']],
    ['desfazer a pausa (a ajuda vista fica)', { type: 'undoPause', problemId: 'p-2', pausedAt: at }, ['inProgress:p-2']],
    ['desfazer uma pausa que não existe mais', { type: 'undoPause', problemId: 'p-2', pausedAt: '2026-10-01T00:00:00.000Z' }, []],
  ]

  it.each(cases)('%s', (_name, action, expected) => {
    const after = reducer(used, action)
    expect(changedKeys(atlasStateToItems, used, after)).toEqual(typeof expected === 'function' ? expected(after) : [...expected].sort())
    done[action.type] = true
  })

  it('desfazer a remoção de um problema devolve o problema e as tentativas', () => {
    const removed = reducer(used, { type: 'removeProblem', problemId: 'ob-1' })
    const back = reducer(removed, { type: 'addProblem', problem: problem as never, attempts: used.olympic!.attempts })
    expect(changedKeys(atlasStateToItems, removed, back)).toEqual(['attempt:a-1', 'problem:ob-1'])
    expect(changedKeys(atlasStateToItems, used, back)).toEqual([])
    done.addProblem = true
  })

  it('concluir o ponto de partida', () => {
    const skills = ONBOARDING_GROUPS.flatMap((g) => g.skills.map((s) => s.id))
    const before = reducer(used, { type: 'declareSkills', skillIds: skills, level: 'teoria' })
    const after = reducer(before, { type: 'completeOnboarding' })
    expect(changedKeys(atlasStateToItems, before, after)).toEqual(['prefs:knowledge'])
    done.completeOnboarding = true
  })

  it('apagar o progresso transforma cada item em lápide', () => {
    const clock = testClock()
    const v0 = initialVersions(atlasStateToItems(used), clock)
    const v1 = stampVersions(v0, atlasStateToItems(reducer(used, { type: 'reset' })), clock)
    expect(Object.values(v1).every((v) => v.deleted)).toBe(true)
    expect(Object.keys(v1)).toEqual(Object.keys(v0))
    done.reset = true
  })

  it('todas as ações do progresso foram conferidas', () => {
    const all: Action['type'][] = [
      'setStatus', 'setNotes', 'setResult', 'setCompared', 'focusModule', 'scheduleReview', 'cancelReview', 'answerReview', 'revealSolution',
      'loadDemoReviews', 'setModuleOrigin', 'addModule', 'removeModule', 'addItem', 'removeItem', 'revertStatus', 'revertReview',
      'setUnavailable', 'postpone', 'cancelPostpone', 'declareSkills', 'setSkillFlag', 'setModuleWatched', 'setKeepUnPractice',
      'completeOnboarding', 'addProblem', 'removeProblem', 'recordAttempt', 'removeAttempt', 'amendAttempt', 'pauseProblem', 'useHelp',
      'undoPause', 'reset',
    ]
    expect(all.filter((type) => !done[type])).toEqual([])
  })

  const examCases: Array<[string, ExamAction, string[]]> = [
    ['criar prova', { type: 'create', exam: { id: 'local-2', subject: 'Arte', date: '2026-11-20', type: 'formativa', difficulty: 'leve', done: false } }, ['exam:local-2']],
    ['editar prova criada', { type: 'update', id: 'local-1', fields: { subject: 'História', date: '2026-11-04', type: 'formativa', difficulty: 'leve' } }, ['exam:local-1']],
    ['editar prova do calendário', { type: 'update', id: 't3-quimica', fields: { ...quimica, notes: 'cap. 3' } }, ['examChange:t3-quimica']],
    ['marcar prova criada', { type: 'setDone', id: 'local-1', done: true }, ['exam:local-1']],
    ['desmarcar prova do calendário', { type: 'setDone', id: 't3-fisica', done: false }, ['examChange:t3-fisica']],
    ['excluir prova criada', { type: 'remove', id: 'local-1' }, ['exam:local-1']],
    ['excluir prova do calendário', { type: 'remove', id: 't3-quimica' }, ['examChange:t3-quimica']],
    ['marcar preparação', { type: 'setPrepDone', date: '2026-11-02', examId: 't3-fisica', done: true }, ['prep:2026-11-02|t3-fisica']],
    ['desmarcar preparação', { type: 'setPrepDone', date: '2026-11-01', examId: 'local-1', done: false }, ['prep:2026-11-01|local-1']],
  ]

  it.each(examCases)('agenda: %s', (_name, action, expected) => {
    expect(changedKeys(examStateToItems, usedExams, examReducer(usedExams, action, calendar))).toEqual(expected)
  })

  it('agenda: desfazer exclusões', () => {
    const removed = examReducer(usedExams, { type: 'remove', id: 'local-1' }, calendar)
    const restored = examReducer(removed, { type: 'restoreCreated', exam: usedExams.created[0], index: 0 }, calendar)
    expect(changedKeys(examStateToItems, removed, restored)).toEqual(['exam:local-1'])
    const deleted = examReducer(usedExams, { type: 'remove', id: 't3-fisica' }, calendar)
    expect(changedKeys(examStateToItems, deleted, examReducer(deleted, { type: 'undelete', id: 't3-fisica' }, calendar))).toEqual(['examChange:t3-fisica'])
  })

  const settingsCases: Array<[string, SettingsAction, string[]]> = [
    ['ajustar preferência', { type: 'setPreference', key: 'dailyMinutes', value: 90 }, ['prefs:planner']],
    ['voltar preferência ao padrão', { type: 'resetPreference', key: 'dailyMinutes' }, ['prefs:planner']],
    ['repetir o mesmo valor', { type: 'setPreference', key: 'dailyMinutes', value: 120 }, []],
  ]

  it.each(settingsCases)('preferências: %s', (_name, action, expected) => {
    expect(changedKeys(settingsToItems, usedSettings, settingsReducer(usedSettings, action))).toEqual(expected)
  })
})

describe('gravação: versões junto com o estado, numa gravação só', () => {
  it('agenda: a migração dá rev 1 a tudo e preserva o conteúdo; cada ação grava estado e versão juntos', () => {
    const storage = new MemoryStorage()
    // como a agenda ficava gravada antes desta versão do app
    storage.data.set(EXAMS_STORAGE_KEY, JSON.stringify(usedExams))
    const store = createExamStore(storage, calendar)

    const migrated = saved(storage, EXAMS_STORAGE_KEY)
    expect(withoutVersions(migrated)).toEqual(usedExams)
    expect(store.getState()).toEqual(usedExams)
    const device = saved(storage, DEVICE_STORAGE_KEY).id
    expect(Object.keys(migrated.sync.items).sort()).toEqual(['exam:local-1', 'examChange:t3-fisica', 'prep:2026-11-01|local-1'])
    for (const v of Object.values(migrated.sync.items)) expect(v).toMatchObject({ rev: 1, device, base: null, schema: 1 })

    storage.writes = []
    store.dispatch({ type: 'setDone', id: 'local-1', done: true })
    expect(storage.writes.filter((k) => k === EXAMS_STORAGE_KEY)).toHaveLength(1)
    const after = saved(storage, EXAMS_STORAGE_KEY)
    expect(after.created[0].done).toBe(true)
    expect(after.sync.items['exam:local-1']).toMatchObject({ rev: 2, device })
    expect(after.sync.items['examChange:t3-fisica']).toEqual(migrated.sync.items['examChange:t3-fisica'])

    // reabrir não muda nada
    storage.writes = []
    expect(createExamStore(storage, calendar).getState()).toEqual(store.getState())
    expect(storage.writes).toEqual([])
  })

  it('preferências: a migração dá rev 1 e preserva o valor', () => {
    const storage = new MemoryStorage()
    storage.data.set(SETTINGS_STORAGE_KEY, JSON.stringify(usedSettings))
    const store = createSettingsStore(storage)
    expect(store.getState()).toEqual(usedSettings)
    const stored = saved(storage, SETTINGS_STORAGE_KEY)
    expect(withoutVersions(stored)).toEqual(usedSettings)
    expect(stored.sync.items['prefs:planner']).toMatchObject({ rev: 1, base: null })
    store.dispatch({ type: 'setPreference', key: 'dailyMinutes', value: 90 })
    expect(saved(storage, SETTINGS_STORAGE_KEY).sync.items['prefs:planner']).toMatchObject({ rev: 2 })
  })

  it('aba de versão antiga grava sem versões: a outra aba mantém as que tinha e dá versão nova ao que mudou', () => {
    const storage = new MemoryStorage()
    storage.data.set(EXAMS_STORAGE_KEY, JSON.stringify(usedExams))
    const store = createExamStore(storage, calendar)
    const before = saved(storage, EXAMS_STORAGE_KEY).sync.items

    // a aba antiga marca a prova criada e grava só o estado
    storage.data.set(EXAMS_STORAGE_KEY, JSON.stringify({ ...usedExams, created: [{ ...usedExams.created[0], done: true }] }))
    store.reload()
    store.dispatch({ type: 'setPrepDone', date: '2026-11-02', examId: 'local-1', done: true })
    const after = saved(storage, EXAMS_STORAGE_KEY).sync.items
    expect(after['examChange:t3-fisica']).toEqual(before['examChange:t3-fisica'])
    expect(after['exam:local-1'].rev).toBeGreaterThan(1)
    expect(after['prep:2026-11-02|local-1'].rev).toBeGreaterThan(1)
  })

  describe('progresso (atlas.state.v1)', () => {
    afterEach(() => {
      vi.unstubAllGlobals()
      vi.resetModules()
    })

    async function openApp(storage: MemoryStorage) {
      vi.resetModules()
      vi.stubGlobal('localStorage', storage)
      vi.stubGlobal('window', { localStorage: storage, addEventListener: () => {} })
      return import('../store')
    }

    it('a migração preserva tudo, dá rev 1 a cada item e grava junto', async () => {
      const storage = new MemoryStorage()
      storage.data.set(STATE_STORAGE_KEY, JSON.stringify(used))
      const app = await openApp(storage)

      expect(app.getState()).toEqual(asSaved(used))
      const stored = saved(storage, STATE_STORAGE_KEY)
      expect(withoutVersions(stored)).toEqual(asSaved(used))
      const device = saved(storage, DEVICE_STORAGE_KEY).id
      expect(isDeviceId(device)).toBe(true)
      expect(Object.keys(stored.sync.items)).toEqual(atlasStateToItems(used).map((i) => `${i.kind}:${i.id}`))
      for (const [key, v] of Object.entries(stored.sync.items)) expect(v).toMatchObject({ rev: 1, device, base: null, schema: ITEM_SCHEMA[key.split(':')[0] as keyof typeof ITEM_SCHEMA] })
    })

    it('cada ação grava o estado e a versão dos itens que mexeu, numa gravação só', async () => {
      const storage = new MemoryStorage()
      storage.data.set(STATE_STORAGE_KEY, JSON.stringify(used))
      const app = await openApp(storage)
      const before = saved(storage, STATE_STORAGE_KEY).sync.items

      storage.writes = []
      app.dispatch({ type: 'setNotes', itemId: L, notes: 'nova' })
      expect(storage.writes.filter((k) => k === STATE_STORAGE_KEY)).toHaveLength(1)
      const after = saved(storage, STATE_STORAGE_KEY)
      expect(after.records[L].notes).toBe('nova')
      const changed = Object.keys(after.sync.items).filter((k) => JSON.stringify(after.sync.items[k]) !== JSON.stringify(before[k]))
      expect(changed).toEqual([`record:${L}`])
      expect(after.sync.items[`record:${L}`]).toMatchObject({ rev: 2, base: null })
    })

    it('reabrir não muda versão nenhuma; um progresso de antes da migração do catálogo também é preservado', async () => {
      const storage = new MemoryStorage()
      // ids antigos (v0.2): a migração do catálogo e a das versões rodam juntas
      storage.data.set(STATE_STORAGE_KEY, JSON.stringify({ version: 1, records: { 'mod-1-01': { itemId: 'mod-1-01', status: 'done', updatedAt: at, notes: 'nota antiga' } }, reviews: [], moduleOrigins: {}, customModules: [], customItems: [], settings: {} }))
      const first = await openApp(storage)
      const state = first.getState()
      expect(Object.values(state.records).map((r) => r.notes)).toEqual(['nota antiga'])
      const stored = storage.getItem(STATE_STORAGE_KEY)
      expect(Object.values(saved(storage, STATE_STORAGE_KEY).sync.items).every((v) => (v as { rev: number }).rev === 1)).toBe(true)

      storage.writes = []
      const second = await openApp(storage)
      expect(second.getState()).toEqual(state)
      expect(storage.writes).toEqual([])
      expect(storage.getItem(STATE_STORAGE_KEY)).toBe(stored)
    })

    it('apagar o progresso grava o estado vazio com uma lápide para cada item, e elas continuam ao reabrir', async () => {
      const storage = new MemoryStorage()
      storage.data.set(STATE_STORAGE_KEY, JSON.stringify(used))
      const app = await openApp(storage)
      const before = saved(storage, STATE_STORAGE_KEY).sync.items as ItemVersions
      app.dispatch({ type: 'reset' })

      const stored = saved(storage, STATE_STORAGE_KEY)
      expect(withoutVersions(stored)).toEqual(asSaved(initialState))
      expect(Object.keys(stored.sync.items)).toEqual(Object.keys(before))
      for (const [key, v] of Object.entries(stored.sync.items as ItemVersions)) {
        expect(v, key).toMatchObject({ deleted: true, rev: 2, base: null })
        expect(v.hash).toBeUndefined()
      }

      // reabrir: o progresso continua vazio e as lápides continuam lá, sem nova gravação
      storage.writes = []
      const reopened = await openApp(storage)
      expect(reopened.getState()).toEqual(asSaved(initialState))
      expect(storage.writes).toEqual([])
      expect(saved(storage, STATE_STORAGE_KEY).sync.items).toEqual(stored.sync.items)

      // recriar um item apagado: versão nova, maior que a lápide
      reopened.dispatch({ type: 'setNotes', itemId: L, notes: 'de novo' })
      const after = saved(storage, STATE_STORAGE_KEY).sync.items as ItemVersions
      expect(after[`record:${L}`]).toMatchObject({ rev: 3 })
      expect(after[`record:${L}`].deleted).toBeUndefined()
      expect(after[`review:rv-L`]).toEqual(stored.sync.items['review:rv-L'])
    })

    it('o relógio conhece as versões lidas ao abrir, mesmo sem mudança', async () => {
      const storage = new MemoryStorage()
      const clock = testClock()
      const versions = { ...initialVersions(atlasStateToItems(used), clock) }
      versions[`record:${L}`] = { ...versions[`record:${L}`], rev: 100 }
      versions['record:apagado'] = { rev: 150, device: 'doutro0001', base: null, deleted: true, schema: 1 }
      storage.data.set(STATE_STORAGE_KEY, JSON.stringify(withVersions(used, versions)))
      // sem a chave do aparelho (perdida ou nunca gravada)
      await openApp(storage)
      expect(storage.writes).not.toContain(STATE_STORAGE_KEY)
      const settings = createSettingsStore(storage)
      settings.dispatch({ type: 'setPreference', key: 'dailyMinutes', value: 90 })
      expect(saved(storage, SETTINGS_STORAGE_KEY).sync.items['prefs:planner'].rev).toBe(151)
    })
  })
})

describe('relógio de Lamport entre áreas', () => {
  function examsWithRevs(revs: Record<string, number>) {
    const versions = { ...initialVersions(examStateToItems(usedExams), testClock()) }
    for (const [key, rev] of Object.entries(revs)) versions[key] = versions[key] ? { ...versions[key], rev } : { rev, device: 'doutro0001', base: null, deleted: true, schema: 1 }
    return JSON.stringify(withVersions(usedExams, versions))
  }

  it('abrir a agenda sem mudança nenhuma anota a maior versão, lápides incluídas', () => {
    const storage = new MemoryStorage()
    storage.data.set(EXAMS_STORAGE_KEY, examsWithRevs({ 'exam:local-1': 100, 'exam:local-velha': 120 }))
    createExamStore(storage, calendar)
    expect(storage.writes).not.toContain(EXAMS_STORAGE_KEY)
    const settings = createSettingsStore(storage)
    settings.dispatch({ type: 'setPreference', key: 'dailyMinutes', value: 90 })
    expect(saved(storage, SETTINGS_STORAGE_KEY).sync.items['prefs:planner'].rev).toBe(121)
  })

  it('reler a agenda que outra aba gravou também anota a maior versão', () => {
    const storage = new MemoryStorage()
    storage.data.set(EXAMS_STORAGE_KEY, examsWithRevs({}))
    const exams = createExamStore(storage, calendar)
    const settings = createSettingsStore(storage)
    // outra aba grava a agenda com versões altas, e a chave do aparelho fica para trás
    storage.data.set(EXAMS_STORAGE_KEY, examsWithRevs({ 'exam:local-1': 300 }))
    exams.reload()
    settings.dispatch({ type: 'setPreference', key: 'dailyMinutes', value: 90 })
    expect(saved(storage, SETTINGS_STORAGE_KEY).sync.items['prefs:planner'].rev).toBe(301)
  })

  it('reler as preferências também anota a maior versão', () => {
    const storage = new MemoryStorage()
    const settings = createSettingsStore(storage)
    const exams = createExamStore(storage, calendar)
    const planner = { 'prefs:planner': { rev: 500, device: 'doutro0001', base: null, schema: 1, hash: hashData(usedSettings.planner) } }
    storage.data.set(SETTINGS_STORAGE_KEY, JSON.stringify(withVersions(usedSettings, planner)))
    settings.reload()
    exams.dispatch({ type: 'setDone', id: 't3-fisica', done: true })
    expect(saved(storage, EXAMS_STORAGE_KEY).sync.items['examChange:t3-fisica'].rev).toBe(501)
  })
})

describe('aparelho', () => {
  it('id gerado uma vez, no formato do id da edição, e mantido entre aberturas', () => {
    const storage = new MemoryStorage()
    const clock = deviceClock(storage)
    const id = clock.device
    expect(isDeviceId(id)).toBe(true)
    expect(id).not.toContain(':')
    clock.observe(3)
    expect(deviceClock(storage).device).toBe(id)
    expect(deviceClock(storage).seen()).toBe(3)
    expect(deviceClock(new MemoryStorage()).device).not.toBe(id)
  })

  it('o relógio não volta', () => {
    const storage = new MemoryStorage()
    const clock = deviceClock(storage)
    clock.observe(5)
    clock.observe(2)
    expect(deviceClock(storage).seen()).toBe(5)
  })

  it('sem armazenamento, funciona em memória', () => {
    const clock = deviceClock(undefined)
    expect(isDeviceId(clock.device)).toBe(true)
    clock.observe(4)
    expect(clock.seen()).toBe(4)
  })
})

describe('backup e versões', () => {
  const data: BackupData = { state: used, exams: usedExams, settings: usedSettings }

  it('desfazer uma importação num aparelho vazio: as três chaves ficam vazias, com lápides para tudo o que veio', () => {
    const storage = new MemoryStorage()
    restoreBackup(storage, data, at)
    const restored = Object.fromEntries(BACKUP_KEYS.map((key) => [key, saved(storage, key).sync.items as ItemVersions]))
    expect(undoRestore(storage, at)).toBe(true)

    const empty = { [STATE_STORAGE_KEY]: initialState, [EXAMS_STORAGE_KEY]: { version: 1, created: [], imported: {} }, [SETTINGS_STORAGE_KEY]: { version: 1, planner: {} } }
    for (const key of BACKUP_KEYS) {
      const stored = saved(storage, key)
      expect(withoutVersions(stored), key).toEqual(asSaved(empty[key]))
      expect(Object.keys(stored.sync.items), key).toEqual(Object.keys(restored[key]))
      for (const [item, v] of Object.entries(stored.sync.items as ItemVersions)) {
        expect(v.deleted, item).toBe(true)
        expect(v.rev, item).toBeGreaterThan(restored[key][item].rev)
      }
    }
    // o app lê as três áreas vazias, e as lápides seguem gravadas depois da próxima ação
    const exams = createExamStore(storage, calendar)
    expect(exams.getState()).toEqual(empty[EXAMS_STORAGE_KEY])
    exams.dispatch({ type: 'setDone', id: 't3-fisica', done: true })
    expect(saved(storage, EXAMS_STORAGE_KEY).sync.items['exam:local-1'].deleted).toBe(true)
    expect(createSettingsStore(storage).getState()).toEqual(empty[SETTINGS_STORAGE_KEY])

    // refazer: os itens voltam, com versão nova
    undoRestore(storage, at)
    expect(withoutVersions(saved(storage, SETTINGS_STORAGE_KEY))).toEqual(usedSettings)
    expect(saved(storage, SETTINGS_STORAGE_KEY).sync.items['prefs:planner'].deleted).toBeUndefined()
  })

  it('o arquivo não leva versões nem o id do aparelho', () => {
    const storage = new MemoryStorage()
    restoreBackup(storage, data, at)
    const text = JSON.stringify(createBackup(data, at))
    expect(text).not.toContain('"sync"')
    expect(text).not.toContain(saved(storage, DEVICE_STORAGE_KEY).id)
    expect(BACKUP_KEYS).not.toContain(DEVICE_STORAGE_KEY)
  })

  it('restaurar dá versão nova só aos itens que mudaram; desfazer também é uma mudança', () => {
    const storage = new MemoryStorage()
    restoreBackup(storage, data, at)
    const first = saved(storage, STATE_STORAGE_KEY).sync.items

    const changed = { ...data, state: reducer(used, { type: 'setNotes', itemId: L, notes: 'outra' }) }
    const read = readBackup(JSON.stringify(createBackup(changed, at)), calendar)
    if (!read.ok) throw new Error(read.reason)
    restoreBackup(storage, read.data, at)
    const second = saved(storage, STATE_STORAGE_KEY).sync.items
    const diff = (a: ItemVersions, b: ItemVersions) => Object.keys(b).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]))
    expect(diff(first, second)).toEqual([`record:${L}`])
    expect(second[`record:${L}`].rev).toBeGreaterThan(first[`record:${L}`].rev)

    undoRestore(storage, at)
    const third = saved(storage, STATE_STORAGE_KEY)
    expect(third.records[L].notes).toBe('revisar o 5º postulado')
    expect(diff(second, third.sync.items)).toEqual([`record:${L}`])
    expect(third.sync.items[`record:${L}`].rev).toBeGreaterThan(second[`record:${L}`].rev)
    // as outras áreas não mudaram
    expect(saved(storage, EXAMS_STORAGE_KEY).sync.items).toEqual(readVersions(saved(storage, EXAMS_STORAGE_KEY).sync))
  })
})
