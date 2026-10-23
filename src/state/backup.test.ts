import { describe, expect, it } from 'vitest'
import type { SchoolExam } from '../data/exams'
import { catalogItems } from '../data/courseCatalog'
import { examReducer, initialExamState, type ExamState } from './agenda'
import {
  BACKUP_KEYS,
  BACKUP_SCHEMA_VERSION,
  BackupError,
  backupFileName,
  backupText,
  compareBackup,
  createBackup,
  MAX_BACKUP_BYTES,
  readBackup,
  readBackupFile,
  readUndo,
  restoreBackup,
  summarize,
  undoRestore,
  UNDO_STORAGE_KEY,
  type BackupData,
} from './backup'
import { createExamStore, EXAMS_STORAGE_KEY, type KeyValueStorage } from './examStore'
import { CATALOG_VERSION, migrateCatalogIds } from './migrations'
import { createSettingsStore, initialSettings, settingsReducer, SETTINGS_STORAGE_KEY } from './settingsStore'
import { fromSaved, initialState, reducer, STATE_STORAGE_KEY, type Action, type AtlasState } from './store'

class MemoryStorage implements KeyValueStorage {
  data = new Map<string, string>()
  /** chaves cuja gravação falha (cota cheia, modo privado) */
  failOn = new Set<string>()
  getItem(key: string) {
    return this.data.get(key) ?? null
  }
  setItem(key: string, value: string) {
    if (this.failOn.has(key)) throw new Error('QuotaExceededError')
    this.data.set(key, value)
  }
  removeItem(key: string) {
    this.data.delete(key)
  }
}

// DADOS DE TESTE — fictícios, só para os testes. Não são provas reais.
const fisica: SchoolExam = { id: 't3-fisica', subject: 'Física', date: '2026-11-10', type: 'trimestral', difficulty: 'normal' }
const quimica: SchoolExam = { id: 't3-quimica', subject: 'Química', date: '2026-11-12', type: 'trimestral', difficulty: 'normal' }
const calendar = [fisica, quimica]

const at = '2026-10-21T13:00:00.000Z'
const lesson = 'mod-1.aula-3'

/** Progresso, agenda e preferências como o app os deixa depois de algumas semanas de uso. */
function usedData(): BackupData {
  const actions: Action[] = [
    { type: 'setStatus', itemId: lesson, moduleId: 'mod-1', status: 'done' },
    { type: 'setNotes', itemId: lesson, notes: 'revisar o 5º postulado' },
    { type: 'setStatus', itemId: 'mod-2.exemplo-02', moduleId: 'mod-2', status: 'in_progress' },
    { type: 'scheduleReview', itemId: lesson, inDays: 3 },
    { type: 'addModule', module: { id: 'm-1', code: 'EXT', title: 'Extra', areaId: 'cp', origin: 'complement', prerequisites: [], custom: true } },
    { type: 'addItem', item: { id: 'i-1', moduleId: 'm-1', title: 'Lista extra', type: 'exercise', custom: true } },
    { type: 'declareSkills', skillIds: ['cnt.pfc'], level: 'teoria' },
    { type: 'setSkillFlag', skillIds: ['cnt.pfc'], flag: 'difficulty', value: true },
    { type: 'setUnavailable', date: '2026-10-24', unavailable: true },
    { type: 'postpone', itemId: 'mod-2.exemplo-02', until: '2026-10-25' },
    { type: 'recordAttempt', attempt: { id: 'a-1', problemId: 'p-1', at, result: 'com-dica', minutes: 25 } },
  ]
  const state = actions.reduce<AtlasState>(reducer, initialState)

  let exams: ExamState = initialExamState
  exams = examReducer(exams, { type: 'create', exam: { id: 'local-1', subject: 'História', date: '2026-11-03', type: 'formativa', difficulty: 'leve', done: false } }, calendar)
  exams = examReducer(exams, { type: 'setDone', id: fisica.id, done: true }, calendar)
  exams = examReducer(exams, { type: 'update', id: quimica.id, fields: { ...quimica, difficulty: 'dificil', notes: 'cap. 3' } }, calendar)
  exams = examReducer(exams, { type: 'setPrepDone', date: '2026-11-01', examId: 'local-1', done: true }, calendar)

  const settings = settingsReducer(initialSettings, { type: 'setPreference', key: 'schoolDailyMinutes', value: 45 })
  return { state, exams, settings }
}

/** O arquivo como texto, com `patch` aplicado ao JSON. */
function fileWith(patch: (file: Record<string, any>) => void, data = usedData()): string {
  const file = JSON.parse(backupText(createBackup(data, at)))
  patch(file)
  return JSON.stringify(file)
}

const reasonOf = (text: string) => {
  const read = readBackup(text, calendar)
  expect(read.ok).toBe(false)
  return read.ok ? '' : read.reason
}

/** O que o app leria de cada chave ao abrir (os carregadores de cada área). */
function loadAll(storage: KeyValueStorage): BackupData {
  const raw = storage.getItem(STATE_STORAGE_KEY)
  return {
    state: raw ? migrateCatalogIds(fromSaved(JSON.parse(raw)), catalogItems) : initialState,
    exams: createExamStore(storage, calendar).getState(),
    settings: createSettingsStore(storage).getState(),
  }
}

describe('formato do arquivo', () => {
  it('as três chaves num JSON { app, schemaVersion, exportedAt, data }', () => {
    const data = usedData()
    const file = createBackup(data, at)
    expect(Object.keys(file)).toEqual(['app', 'schemaVersion', 'exportedAt', 'data'])
    expect(file).toMatchObject({ app: 'atlas', schemaVersion: BACKUP_SCHEMA_VERSION, exportedAt: at })
    expect(Object.keys(file.data)).toEqual(['atlas.state.v1', 'atlas.exams.v1', 'atlas.settings.v1'])
    expect(BACKUP_KEYS).toEqual([STATE_STORAGE_KEY, EXAMS_STORAGE_KEY, SETTINGS_STORAGE_KEY])
  })

  it('nome do arquivo com a data e a hora locais', () => {
    expect(backupFileName(new Date(2026, 9, 21, 9, 5))).toBe('atlas-backup-2026-10-21-0905.json')
  })
})

describe('exportar e importar', () => {
  it('devolve exatamente o mesmo estado nas três áreas', () => {
    const data = usedData()
    const read = readBackup(backupText(createBackup(data, at)), calendar)
    if (!read.ok) throw new Error(read.reason)
    expect(read.exportedAt).toBe(at)
    expect(read.data).toEqual(data)
    expect(compareBackup(read.data, data)).toEqual({ state: true, exams: true, settings: true })
  })

  it('do aparelho para o arquivo e do arquivo para outro aparelho: o app lê o mesmo estado', () => {
    const pc = new MemoryStorage()
    restoreBackup(pc, usedData(), at)
    const before = loadAll(pc)

    const read = readBackup(backupText(createBackup(before, at)), calendar)
    if (!read.ok) throw new Error(read.reason)
    const android = new MemoryStorage()
    restoreBackup(android, read.data, at)

    expect(loadAll(android)).toEqual(before)
    for (const key of BACKUP_KEYS) expect(JSON.parse(android.getItem(key)!), key).toEqual(JSON.parse(pc.getItem(key)!))
  })

  it('o estado inicial (nada marcado) também vai e volta', () => {
    const empty: BackupData = { state: initialState, exams: initialExamState, settings: initialSettings }
    const read = readBackup(backupText(createBackup(empty, at)), calendar)
    expect(read.ok && read.data).toEqual(empty)
  })
})

describe('arquivo inválido é recusado com o motivo', () => {
  it.each([
    ['não é JSON', 'isto não é json', /JSON/],
    ['JSON cortado no meio', backupText(createBackup(usedData(), at)).slice(0, 200), /JSON/],
    ['lista em vez de objeto', '[]', /não é um backup do Atlas/],
    ['de outro app', JSON.stringify({ app: 'outro', schemaVersion: 1, exportedAt: at, data: {} }), /não é um backup do Atlas/],
  ])('%s', (_, text, reason) => {
    expect(reasonOf(text)).toMatch(reason)
  })

  it('formato, data ou dados faltando', () => {
    expect(reasonOf(fileWith((f) => delete f.schemaVersion))).toMatch(/formato/)
    expect(reasonOf(fileWith((f) => (f.schemaVersion = '1')))).toMatch(/formato/)
    expect(reasonOf(fileWith((f) => (f.schemaVersion = 0)))).toMatch(/formato/)
    expect(reasonOf(fileWith((f) => (f.exportedAt = 'ontem')))).toMatch(/quando foi feito/)
    expect(reasonOf(fileWith((f) => delete f.data))).toMatch(/não tem os dados/)
  })

  it('cada área precisa estar no arquivo', () => {
    expect(reasonOf(fileWith((f) => delete f.data['atlas.state.v1']))).toMatch(/progresso.*atlas\.state\.v1/)
    expect(reasonOf(fileWith((f) => delete f.data['atlas.exams.v1']))).toMatch(/agenda.*atlas\.exams\.v1/)
    expect(reasonOf(fileWith((f) => (f.data['atlas.settings.v1'] = null)))).toMatch(/preferências.*atlas\.settings\.v1/)
  })

  it('progresso com registros estragados', () => {
    expect(reasonOf(fileWith((f) => (f.data['atlas.state.v1'].version = 'um')))).toMatch(/progresso.*versão/)
    expect(reasonOf(fileWith((f) => (f.data['atlas.state.v1'].records[lesson].status = 'feito')))).toMatch(new RegExp(`progresso.*${lesson}`))
    expect(reasonOf(fileWith((f) => (f.data['atlas.state.v1'].records[lesson].notes = 42)))).toMatch(/progresso.*anotação/)
    expect(reasonOf(fileWith((f) => (f.data['atlas.state.v1'].reviews = {})))).toMatch(/progresso.*revisões/)
    expect(reasonOf(fileWith((f) => (f.data['atlas.state.v1'].reviews[0].dueAt = 'amanhã')))).toMatch(/progresso.*revisão 1/)
    expect(reasonOf(fileWith((f) => (f.data['atlas.state.v1'].customModules[0].prerequisites = 'mod-1')))).toMatch(/progresso.*módulo 1/)
    expect(reasonOf(fileWith((f) => (f.data['atlas.state.v1'].customItems[0].type = 'aula')))).toMatch(/progresso.*atividade 1/)
    expect(reasonOf(fileWith((f) => (f.data['atlas.state.v1'].planner.unavailable = '2026-10-24')))).toMatch(/progresso.*indisponíveis/)
    expect(reasonOf(fileWith((f) => (f.data['atlas.state.v1'].olympic.attempts = null)))).toMatch(/progresso.*desafios/)
  })

  it('agenda com prova incompleta', () => {
    expect(reasonOf(fileWith((f) => delete f.data['atlas.exams.v1'].created[0].date))).toMatch(/agenda.*1 prova/)
    expect(reasonOf(fileWith((f) => (f.data['atlas.exams.v1'].imported = [])))).toMatch(/agenda/)
    expect(reasonOf(fileWith((f) => (f.data['atlas.exams.v1'].prep[0].date = '1/11')))).toMatch(/agenda.*preparação/)
  })

  it('arquivo grande demais nem é lido', async () => {
    const read = await readBackupFile(new Blob(['x'.repeat(MAX_BACKUP_BYTES + 1)]), calendar)
    expect(read.ok || read.reason).toMatch(/grande demais/)
    const ok = await readBackupFile(new Blob([backupText(createBackup(usedData(), at))]), calendar)
    expect(ok.ok).toBe(true)
  })

  it('preferência fora dos limites', () => {
    expect(reasonOf(fileWith((f) => (f.data['atlas.settings.v1'].planner.schoolDailyMinutes = 999)))).toMatch(/preferências.*schoolDailyMinutes/)
    expect(reasonOf(fileWith((f) => (f.data['atlas.settings.v1'].planner = 3)))).toMatch(/preferências/)
  })
})

describe('revisão do PR #19: nada é aceito pela metade', () => {
  const state = (patch: (s: Record<string, any>) => void) => fileWith((f) => patch(f.data['atlas.state.v1']))
  const exams = (patch: (e: Record<string, any>) => void) => fileWith((f) => patch(f.data['atlas.exams.v1']))
  const personal = { id: 'meu-1', source: { competition: 'Olimpíada Modelo', year: 2004, number: '11' }, url: 'https://example.org/p', skills: ['cnt.pfc'], requires: [], difficulty: 3, origin: 'pessoal' }

  it('null nas coleções do progresso é recusado (só o campo ausente vale o padrão)', () => {
    expect(reasonOf(state((s) => (s.customModules = null)))).toMatch(/progresso.*módulos criados/)
    expect(reasonOf(state((s) => (s.customItems = null)))).toMatch(/progresso.*atividades criadas/)
    expect(reasonOf(state((s) => (s.records = null)))).toMatch(/progresso.*registros/)
    expect(reasonOf(state((s) => (s.reviews = null)))).toMatch(/progresso.*revisões/)
    expect(reasonOf(state((s) => (s.moduleOrigins = null)))).toMatch(/progresso.*origens/)
    // ausente (backup de uma versão antiga) continua valendo o padrão
    const read = readBackup(state((s) => delete s.customModules), calendar)
    expect(read.ok && read.data.state.customModules).toEqual([])
  })

  it('problema ou tentativa de desafio malformados são recusados', () => {
    expect(reasonOf(state((s) => (s.olympic.problems = [{}])))).toMatch(/progresso.*problema 1/)
    expect(reasonOf(state((s) => (s.olympic.problems = [{ ...personal, url: 'http://inseguro' }])))).toMatch(/progresso.*problema 1.*https/)
    expect(reasonOf(state((s) => (s.olympic.attempts[0].result = 'talvez')))).toMatch(/progresso.*tentativa 1/)
    expect(reasonOf(state((s) => (s.olympic.attempts[0].at = 'ontem')))).toMatch(/progresso.*tentativa 1/)
    expect(reasonOf(state((s) => (s.olympic.attempts[0].minutes = -5)))).toMatch(/progresso.*tentativa 1/)
    expect(reasonOf(state((s) => (s.olympic.attempts[0].notes = 7)))).toMatch(/progresso.*tentativa 1/)
  })

  it('desafios válidos passam inteiros, inclusive os que o catálogo atual não conhece mais', () => {
    const text = state((s) => {
      s.olympic.problems = [personal, { ...personal, id: 'meu-2', skills: ['habilidade.que.saiu'] }]
      s.olympic.attempts.push({ id: 'a-2', problemId: 'problema-que-saiu-do-banco', at, result: 'sozinho' })
    })
    const read = readBackup(text, calendar)
    if (!read.ok) throw new Error(read.reason)
    expect(read.data.state.olympic).toEqual(JSON.parse(text).data['atlas.state.v1'].olympic)
  })

  it('campo de prova que o carregador descartaria é recusado', () => {
    expect(reasonOf(exams((e) => (e.created[0].notes = 42)))).toMatch(/agenda.*prova 1 criada/)
    expect(reasonOf(exams((e) => (e.created[0].done = 'sim')))).toMatch(/agenda.*prova 1 criada/)
    expect(reasonOf(exams((e) => (e.created[0].sala = '12')))).toMatch(/agenda.*prova 1 criada/)
    expect(reasonOf(exams((e) => (e.imported[fisica.id].done = 'sim')))).toMatch(new RegExp(`agenda.*${fisica.id}`))
    expect(reasonOf(exams((e) => (e.imported[quimica.id].edits.type = 'oral')))).toMatch(new RegExp(`agenda.*${quimica.id}`))
    expect(reasonOf(exams((e) => (e.imported[fisica.id].snapshot = { subject: 'Física' })))).toMatch(new RegExp(`agenda.*${fisica.id}`))
    expect(reasonOf(exams((e) => (e.prep[0].hora = '10h')))).toMatch(/agenda.*preparação 1/)
    expect(reasonOf(exams((e) => (e.extra = true)))).toMatch(/agenda.*extra/)
  })

  it('agenda que o próprio app grava continua aceita (ex.: lista de preparações vazia)', () => {
    const read = readBackup(exams((e) => (e.prep = [])), calendar)
    expect(read.ok).toBe(true)
  })
})

describe('versões', () => {
  it('versão antiga é migrada: progresso da v0.2, com ids posicionais', () => {
    const legacy = {
      version: 1,
      records: { 'mod-1-01': { itemId: 'mod-1-01', status: 'done', updatedAt: at, completedAt: at, notes: 'nota antiga' } },
      reviews: [{ id: 'r1', itemId: 'mod-2-06', dueAt: at }],
      moduleOrigins: {},
      customModules: [],
      customItems: [],
      settings: {},
    }
    const read = readBackup(fileWith((f) => (f.data['atlas.state.v1'] = legacy)), calendar)
    if (!read.ok) throw new Error(read.reason)
    expect(read.data.state.catalogVersion).toBe(CATALOG_VERSION)
    expect(read.data.state.records[lesson]).toMatchObject({ status: 'done', notes: 'nota antiga' })
    expect(read.data.state.records['mod-1-01']).toBeUndefined()
    expect(read.data.state.reviews).toEqual([{ id: 'r1', itemId: 'mod-2.exemplo-02', dueAt: at }])
    // o que a v0.2 não tinha continua sem valor, como o app lê hoje
    expect(read.data.state.planner).toBeUndefined()
    expect(read.data.state.knowledge).toBeUndefined()
    expect(read.data.state.olympic).toBeUndefined()
  })

  it('agenda sem preparações (antes da v0.5) é lida como está', () => {
    const read = readBackup(fileWith((f) => delete f.data['atlas.exams.v1'].prep), calendar)
    expect(read.ok && read.data.exams.prep).toBeUndefined()
  })

  it('versão futura é recusada, em qualquer nível', () => {
    expect(reasonOf(fileWith((f) => (f.schemaVersion = BACKUP_SCHEMA_VERSION + 1)))).toMatch(/versão mais nova do Atlas/)
    expect(reasonOf(fileWith((f) => (f.data['atlas.state.v1'].version = 2)))).toMatch(/versão mais nova do Atlas.*progresso/)
    expect(reasonOf(fileWith((f) => (f.data['atlas.state.v1'].catalogVersion = CATALOG_VERSION + 1)))).toMatch(/versão mais nova do Atlas.*progresso/)
    expect(reasonOf(fileWith((f) => (f.data['atlas.exams.v1'].version = 2)))).toMatch(/versão mais nova do Atlas.*agenda/)
    expect(reasonOf(fileWith((f) => (f.data['atlas.settings.v1'].version = 2)))).toMatch(/versão mais nova do Atlas.*preferências/)
  })
})

describe('restaurar guarda a versão atual para desfazer', () => {
  const device = () => {
    const storage = new MemoryStorage()
    // texto exatamente como estava gravado, inclusive o que o carregador ignoraria
    storage.setItem(STATE_STORAGE_KEY, JSON.stringify({ ...initialState, extra: 'campo desconhecido' }))
    storage.setItem(SETTINGS_STORAGE_KEY, '{"version":1,"planner":{"dailyMinutes":120}}')
    return storage
  }

  it('aplica o backup e guarda o conteúdo anterior de cada chave, sem mudar nada', () => {
    const storage = device()
    const before = new Map(storage.data)
    const data = usedData()
    restoreBackup(storage, data, at)

    expect(loadAll(storage)).toEqual(data)
    expect(readUndo(storage)).toEqual({
      savedAt: at,
      saved: {
        [STATE_STORAGE_KEY]: before.get(STATE_STORAGE_KEY),
        [EXAMS_STORAGE_KEY]: null,
        [SETTINGS_STORAGE_KEY]: before.get(SETTINGS_STORAGE_KEY),
      },
    })
  })

  it('desfazer volta cada chave ao texto exato de antes, e guarda o backup para refazer', () => {
    const storage = device()
    const before = new Map(storage.data)
    const data = usedData()
    restoreBackup(storage, data, at)
    const restored = new Map(storage.data)

    expect(undoRestore(storage, '2026-10-21T14:00:00.000Z')).toBe(true)
    for (const key of BACKUP_KEYS) expect(storage.getItem(key), key).toBe(before.get(key) ?? null)
    expect(readUndo(storage)?.savedAt).toBe('2026-10-21T14:00:00.000Z')

    // desfazer o desfazer: o backup volta
    undoRestore(storage, at)
    for (const key of BACKUP_KEYS) expect(storage.getItem(key), key).toBe(restored.get(key))
  })

  it('sem cópia guardada, desfazer não faz nada', () => {
    const storage = device()
    const before = new Map(storage.data)
    expect(readUndo(storage)).toBeUndefined()
    expect(undoRestore(storage, at)).toBe(false)
    expect(storage.data).toEqual(before)
  })

  it('cópia para desfazer estragada é ignorada', () => {
    const storage = device()
    storage.setItem(UNDO_STORAGE_KEY, '{"savedAt":"ontem"}')
    expect(readUndo(storage)).toBeUndefined()
  })

  it('sem espaço para a cópia de desfazer, nada é alterado', () => {
    const storage = device()
    const before = new Map(storage.data)
    storage.failOn.add(UNDO_STORAGE_KEY)
    expect(() => restoreBackup(storage, usedData(), at)).toThrow(BackupError)
    expect(storage.data).toEqual(before)
  })

  it('falha no meio da gravação: as três áreas voltam ao que estavam', () => {
    const storage = device()
    const before = new Map(storage.data)
    storage.failOn.add(SETTINGS_STORAGE_KEY)
    expect(() => restoreBackup(storage, usedData(), at)).toThrow(BackupError)
    for (const key of BACKUP_KEYS) expect(storage.getItem(key), key).toBe(before.get(key) ?? null)
    // a restauração não aconteceu: a cópia para desfazer de antes continua a mesma (aqui, nenhuma)
    expect(storage.getItem(UNDO_STORAGE_KEY)).toBeNull()
  })
})

describe('conferir backup', () => {
  it('compara cada área com o aparelho', () => {
    const data = usedData()
    const exams = examReducer(data.exams, { type: 'setDone', id: quimica.id, done: true }, calendar)
    expect(compareBackup(data, { ...data, exams })).toEqual({ state: true, exams: false, settings: true })
    expect(compareBackup(data, { ...data, settings: initialSettings })).toEqual({ state: true, exams: true, settings: false })
  })

  it('a ordem das chaves e campos sem valor não contam como diferença', () => {
    const data = usedData()
    const copy = JSON.parse(JSON.stringify(data))
    copy.state = Object.fromEntries(Object.entries(copy.state).reverse())
    copy.exams.created[0] = Object.fromEntries(Object.entries(copy.exams.created[0]).reverse())
    const withUndefined = { ...data, state: { ...data.state, knowledge: { ...data.state.knowledge!, onboardedAt: undefined } } }
    expect(compareBackup(withUndefined, copy)).toEqual({ state: true, exams: true, settings: true })
  })

  it('resumo: contagens de cada área', () => {
    expect(summarize(usedData())).toEqual({
      state: { done: 1, inProgress: 1, reviews: 1, created: 2, declared: 1, attempts: 1 },
      exams: { created: 1, changed: 2, prep: 1 },
      settings: { adjusted: 1 },
    })
    expect(summarize({ state: initialState, exams: initialExamState, settings: initialSettings })).toEqual({
      state: { done: 0, inProgress: 0, reviews: 0, created: 0, declared: 0, attempts: 0 },
      exams: { created: 0, changed: 0, prep: 0 },
      settings: { adjusted: 0 },
    })
  })
})
