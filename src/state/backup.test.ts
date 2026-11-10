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
import { withoutVersions } from './sync/items'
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
    // as versões dos itens são de cada aparelho; o conteúdo gravado é o mesmo
    for (const key of BACKUP_KEYS) expect(withoutVersions(JSON.parse(android.getItem(key)!)), key).toEqual(withoutVersions(JSON.parse(pc.getItem(key)!)))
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

  it('novo registro da tentativa (PR-P1): resultados, ajuda, o que faltou, técnicas e andamento vão e voltam', () => {
    const text = state((s) => {
      s.olympic.attempts.push(
        { id: 'a-2', problemId: 'p-1', at, result: 'caminho', missing: 'conta' },
        { id: 'a-3', problemId: 'p-1', at, result: 'com-dica', help: 'dica-2', missing: 'ideia' },
        { id: 'a-4', problemId: 'p-1', at, result: 'sozinho', techniques: ['casos', 'simetria'] },
        { id: 'a-5', problemId: 'p-1', at, result: 'nao-comecei', missing: 'teoria' },
        { id: 'a-6', problemId: 'p-1', at, result: 'nao-resolvi' },
      )
      s.olympic.inProgress = { 'p-2': { pauses: [at], help: 'dica-1' } }
    })
    const read = readBackup(text, calendar)
    if (!read.ok) throw new Error(read.reason)
    expect(read.data.state.olympic).toEqual(JSON.parse(text).data['atlas.state.v1'].olympic)
  })

  it('tentativa ou andamento fora do novo registro são recusados, com o motivo', () => {
    expect(reasonOf(state((s) => (s.olympic.attempts[0].help = 'dica-3')))).toMatch(/tentativa 1.*ajuda desconhecida/)
    expect(reasonOf(state((s) => Object.assign(s.olympic.attempts[0], { result: 'sozinho', help: 'dica-1' })))).toMatch(/tentativa 1.*sozinho/)
    expect(reasonOf(state((s) => (s.olympic.attempts[0].missing = 'sorte')))).toMatch(/tentativa 1.*faltou/)
    expect(reasonOf(state((s) => (s.olympic.attempts[0].techniques = ['casos'])))).toMatch(/tentativa 1.*técnicas/)
    expect(reasonOf(state((s) => (s.olympic.attempts[0].extra = 1)))).toMatch(/tentativa 1.*campo desconhecido/)
    expect(reasonOf(state((s) => (s.olympic.inProgress = [])))).toMatch(/andamento/)
    expect(reasonOf(state((s) => (s.olympic.inProgress = { x: { pauses: ['ontem'] } })))).toMatch(/andamento do problema "x".*pausas/)
    expect(reasonOf(state((s) => (s.olympic.inProgress = { x: { pauses: [] } })))).toMatch(/andamento do problema "x".*vazio/)
    expect(reasonOf(state((s) => (s.olympic.outro = {})))).toMatch(/desafios têm campo desconhecido: outro/)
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

  // As versões dos itens não voltam: desfazer é uma mudança, e os itens que ela mexe
  // ganham versão nova (sync/items.test.ts confere isso).
  const asJson = (value: unknown) => JSON.parse(JSON.stringify(value))
  it('desfazer volta cada chave ao conteúdo exato de antes, e guarda o backup para refazer', () => {
    const content = (text: string | null | undefined) => (text == null ? null : withoutVersions(JSON.parse(text)))
    const storage = device()
    const before = new Map(storage.data)
    const data = usedData()
    restoreBackup(storage, data, at)
    const restored = new Map(storage.data)

    expect(undoRestore(storage, '2026-10-21T14:00:00.000Z')).toBe(true)
    // a agenda não existia antes: volta vazia, com as provas restauradas como lápides
    const empty = { [STATE_STORAGE_KEY]: initialState, [EXAMS_STORAGE_KEY]: initialExamState, [SETTINGS_STORAGE_KEY]: initialSettings }
    for (const key of BACKUP_KEYS) expect(content(storage.getItem(key)), key).toEqual(content(before.get(key)) ?? asJson(empty[key]))
    expect(Object.values(JSON.parse(storage.getItem(EXAMS_STORAGE_KEY)!).sync.items).every((v) => (v as { deleted?: boolean }).deleted)).toBe(true)
    expect(readUndo(storage)?.savedAt).toBe('2026-10-21T14:00:00.000Z')

    // desfazer o desfazer: o backup volta
    undoRestore(storage, at)
    for (const key of BACKUP_KEYS) expect(content(storage.getItem(key)), key).toEqual(content(restored.get(key)))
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

/** localStorage com cota, em caracteres, como o do navegador (a troca de um valor conta só a diferença). */
class QuotaStorage extends MemoryStorage {
  quota = Infinity
  used() {
    return [...this.data].reduce((sum, [k, v]) => sum + k.length + v.length, 0)
  }
  setItem(key: string, value: string) {
    const current = this.data.get(key)
    const next = this.used() - (current === undefined ? 0 : key.length + current.length) + key.length + value.length
    if (next > this.quota) throw new Error('QuotaExceededError')
    super.setItem(key, value)
  }
}

describe('revisão do PR #19 (2ª rodada)', () => {
  const pad = (n: number) => 'x'.repeat(n)

  it('cota estourada no meio: libera as gravações parciais antes de repor, e o progresso antigo fica', () => {
    const storage = new QuotaStorage()
    const old = JSON.stringify({ ...initialState, anotacoes: pad(4000) })
    storage.setItem(STATE_STORAGE_KEY, old)
    // cabem o progresso antigo e a cópia dele, mais um pouco: o progresso e a agenda novos
    // entram, as preferências novas não; repor o progresso antigo antes de liberar a agenda nova não caberia
    storage.quota = 2 * storage.used() + 1000
    const data = { state: initialState, exams: { ...initialExamState, pad: pad(3000) }, settings: { ...initialSettings, pad: pad(3000) } } as unknown as BackupData

    expect(() => restoreBackup(storage, data, at)).toThrow(/Os dados de antes foram mantidos/)
    expect(storage.getItem(STATE_STORAGE_KEY)).toBe(old)
    expect(storage.getItem(EXAMS_STORAGE_KEY)).toBeNull()
    expect(storage.getItem(SETTINGS_STORAGE_KEY)).toBeNull()
    // tudo reposto: a cópia de desfazer volta a ser a de antes (aqui, nenhuma)
    expect(storage.getItem(UNDO_STORAGE_KEY)).toBeNull()
  })

  it('se nem a reposição der certo, a cópia de recuperação fica guardada e a mensagem não diz que deu', () => {
    const old = JSON.stringify({ ...initialState, anotacoes: 'progresso antigo' })
    const storage = new (class extends MemoryStorage {
      setItem(key: string, value: string) {
        // a agenda nova não cabe; e, depois disso, repor o progresso antigo também falha
        if (key === EXAMS_STORAGE_KEY || (key === STATE_STORAGE_KEY && value === old)) throw new Error('QuotaExceededError')
        super.setItem(key, value)
      }
    })()
    storage.data.set(STATE_STORAGE_KEY, old)

    let message = ''
    try {
      restoreBackup(storage, usedData(), at)
    } catch (error) {
      message = (error as Error).message
    }
    expect(message).toMatch(/Voltar a esta cópia/)
    expect(message).not.toMatch(/mantidos/)
    const copy = readUndo(storage)
    expect(copy?.saved[STATE_STORAGE_KEY]).toBe(old)

    // com espaço de novo, a cópia devolve o progresso antigo
    const later = new MemoryStorage()
    later.data = new Map(storage.data)
    expect(undoRestore(later, at)).toBe(true)
    expect(later.getItem(STATE_STORAGE_KEY)).toBe(old)
  })

  const state = (patch: (s: Record<string, any>) => void) => fileWith((f) => patch(f.data['atlas.state.v1']))
  const module = (patch: Record<string, unknown>) => state((s) => Object.assign(s.customModules[0], patch))

  it('campos opcionais de módulo criado por você são conferidos, elemento por elemento', () => {
    expect(reasonOf(module({ prerequisiteInfo: [null] }))).toMatch(/progresso.*módulo 1/)
    expect(reasonOf(module({ prerequisiteInfo: [{ moduleId: 'mod-1', source: 'outra', reason: '' }] }))).toMatch(/progresso.*módulo 1/)
    expect(reasonOf(module({ prerequisiteInfo: [{ moduleId: 'mod-1', source: 'course' }] }))).toMatch(/progresso.*módulo 1/)
    expect(reasonOf(module({ prerequisiteInfo: 'mod-1' }))).toMatch(/progresso.*módulo 1/)
    for (const patch of [{ url: 42 }, { coursePage: 'dez' }, { originalCourseOrder: '1' }, { family: 3 }, { custom: 'sim' }]) {
      expect(reasonOf(module(patch)), JSON.stringify(patch)).toMatch(/progresso.*módulo 1/)
    }
    const ok = readBackup(module({ prerequisiteInfo: [{ moduleId: 'mod-1', source: 'inferred', reason: 'base' }], coursePage: 3, family: 'EXT' }), calendar)
    expect(ok.ok).toBe(true)
  })

  it('link de módulo criado por você precisa ser http ou https (vira href na tela)', () => {
    for (const url of ['javascript:alert(1)', 'não é link', 'data:text/html,oi', 'ftp://example.org/m', '']) {
      expect(reasonOf(module({ url })), url).toMatch(/progresso.*módulo 1 criado.*url/)
    }
    expect(reasonOf(module({ url: 42 }))).toMatch(/progresso.*módulo 1 criado.*url/)
    // o módulo como o app grava desde a v0.1 (sem url) e com links válidos
    expect(readBackup(module({}), calendar).ok).toBe(true)
    for (const url of ['https://example.org/modulo', 'http://example.org/modulo']) {
      const read = readBackup(module({ url }), calendar)
      if (!read.ok) throw new Error(read.reason)
      expect(read.data.state.customModules[0].url).toBe(url)
    }
  })

  it('campos opcionais de atividade criada por você são conferidos, elemento por elemento', () => {
    const item = (patch: Record<string, unknown>) => state((s) => Object.assign(s.customItems[0], patch))
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ questions: 'Q1' }, 'questions'],
      [{ questions: ['Q1', null] }, 'questions'],
      [{ questions: [3] }, 'questions'],
      [{ url: 42 }, 'url'],
      [{ url: 'javascript:alert(1)' }, 'url'],
      [{ url: 'não é link' }, 'url'],
      [{ reference: ['Curso'] }, 'reference'],
      [{ courseDate: '17/07/2026' }, 'courseDate'],
      [{ coursePage: 'dez' }, 'coursePage'],
      [{ originalCourseOrder: '1' }, 'originalCourseOrder'],
      [{ estimatedMinutes: '20' }, 'estimatedMinutes'],
      [{ estimatedMinutes: -5 }, 'estimatedMinutes'],
      [{ durationMinutes: Number.NaN }, 'durationMinutes'],
      [{ custom: 'sim' }, 'custom'],
    ]
    for (const [patch, field] of cases) {
      expect(reasonOf(item(patch)), JSON.stringify(patch)).toMatch(new RegExp(`progresso.*atividade 1 criada.*${field}`))
    }
    // a atividade como o app grava desde a v0.1, e com todos os opcionais válidos
    expect(readBackup(item({}), calendar).ok).toBe(true)
    const full = item({
      questions: ['Q1', 'Q2'],
      url: 'https://example.org/aula',
      reference: 'Material · Item 3',
      courseDate: '2026-07-17',
      coursePage: 12,
      originalCourseOrder: 4,
      estimatedMinutes: 20,
      durationMinutes: 0,
      custom: true,
    })
    const read = readBackup(full, calendar)
    if (!read.ok) throw new Error(read.reason)
    expect(read.data.state.customItems[0]).toEqual(JSON.parse(full).data['atlas.state.v1'].customItems[0])
  })

  it('autoavaliação, marcas e datas do ponto de partida são conferidas', () => {
    const knowledge = (patch: (k: Record<string, any>) => void) => state((s) => patch(s.knowledge))
    expect(reasonOf(knowledge((k) => (k.declared['cnt.pfc'] = { level: 'domino', at: 'ontem' })))).toMatch(/progresso.*autoavaliação.*cnt\.pfc/)
    expect(reasonOf(knowledge((k) => (k.declared['cnt.pfc'].level = 'mestre')))).toMatch(/progresso.*autoavaliação.*cnt\.pfc/)
    expect(reasonOf(knowledge((k) => (k.declared = [])))).toMatch(/progresso.*autoavaliação/)
    expect(reasonOf(knowledge((k) => (k.flags['cnt.pfc'] = { difficulty: 'sim' })))).toMatch(/progresso.*marcas.*cnt\.pfc/)
    expect(reasonOf(knowledge((k) => (k.flags['cnt.pfc'] = { favorita: true })))).toMatch(/progresso.*marcas.*cnt\.pfc/)
    expect(reasonOf(knowledge((k) => (k.watchedModules = { 'mod-1': 'ontem' })))).toMatch(/progresso.*mod-1/)
    expect(reasonOf(knowledge((k) => (k.keepUnPractice = 'nao')))).toMatch(/progresso.*ponto de partida/)
    expect(reasonOf(knowledge((k) => (k.onboardedAt = 'ontem')))).toMatch(/progresso.*ponto de partida/)
    expect(reasonOf(knowledge((k) => (k.extra = 1)))).toMatch(/progresso.*ponto de partida.*extra/)
    // de antes de existirem as aulas vistas e a opção do curso: campos ausentes continuam valendo o padrão
    const old = readBackup(knowledge((k) => (delete k.watchedModules, delete k.keepUnPractice)), calendar)
    expect(old.ok).toBe(true)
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
