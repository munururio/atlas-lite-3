import { DECLARED_LEVELS, isTimestamp, knowledgeFrom, type DeclaredLevel } from '../curriculum/knowledge'
import { validateAttempt, validateInProgress, validateProblem } from '../curriculum/olympic'
import type { SchoolExam } from '../data/exams'
import { catalogItems } from '../data/courseCatalog'
import type { ModuleOrigin, StudyItemType, StudyStatus } from '../data/types'
import { isDateKey, toDateKey } from '../lib/dateKey'
import { initialExamState, reconcile, sanitizeExamState, type ExamState } from './agenda'
import { EXAMS_STORAGE_KEY, type KeyValueStorage } from './examStore'
import { CATALOG_VERSION, migrateCatalogIds } from './migrations'
import { initialSettings, sanitizeSettings, SETTINGS_STORAGE_KEY, type SettingsState } from './settingsStore'
import { fromSaved, initialState, STATE_STORAGE_KEY, type AtlasState } from './store'
import { deviceClock } from './sync/device'
import { publishedEdits } from './sync/history'
import { AREA_ITEMS, readVersions, stampVersions, withoutVersions, withVersions, SYNC_FIELD, type Clock, type SyncItem } from './sync/items'

/*
 * Backup externo: um arquivo JSON com as três chaves do aparelho.
 *
 *  • Exportar grava o estado que o app está usando (já lido e migrado).
 *  • Ler um backup é estrito: o arquivo inteiro passa pelos carregadores e migrações
 *    de cada área, e qualquer coisa que eles descartariam recusa o arquivo, com o motivo.
 *    Versão mais nova que a deste app também é recusada; nunca "consertada" no chute.
 *  • Restaurar guarda antes, numa chave própria, o texto exato de cada chave, para
 *    desfazer. Essa cópia fica no navegador: não protege contra limpar os dados dele.
 *  • O arquivo não leva as versões dos itens (sync/items.ts): elas são de cada aparelho.
 *    Restaurar, e desfazer, é uma mudança como outra qualquer: os itens que mudaram
 *    ganham uma versão nova deste aparelho, e os outros mantêm a que tinham.
 */

/** Formato do arquivo. Ao mudar, converta aqui os backups no formato anterior antes de ler. */
export const BACKUP_SCHEMA_VERSION = 1

/** Cópia do aparelho antes da última restauração (só para desfazer). */
export const UNDO_STORAGE_KEY = 'atlas.backup.undo.v1'

/** Maior arquivo aceito: o navegador não guarda muito mais do que isso. */
export const MAX_BACKUP_BYTES = 5 * 1024 * 1024

export const BACKUP_KEYS = [STATE_STORAGE_KEY, EXAMS_STORAGE_KEY, SETTINGS_STORAGE_KEY] as const
export type BackupKey = (typeof BACKUP_KEYS)[number]

/** As três áreas, como o app as usa. */
export interface BackupData {
  /** progresso de matemática */
  state: AtlasState
  /** agenda escolar */
  exams: ExamState
  /** preferências do planejamento */
  settings: SettingsState
}

export type BackupArea = keyof BackupData

export const BACKUP_AREAS: BackupArea[] = ['state', 'exams', 'settings']

const KEY_OF = { state: STATE_STORAGE_KEY, exams: EXAMS_STORAGE_KEY, settings: SETTINGS_STORAGE_KEY } as const

const AREA_NAME: Record<BackupArea, string> = { state: 'o progresso', exams: 'a agenda', settings: 'as preferências' }

export interface BackupFile {
  app: 'atlas'
  schemaVersion: number
  /** quando o arquivo foi gerado */
  exportedAt: string
  data: { [STATE_STORAGE_KEY]: AtlasState; [EXAMS_STORAGE_KEY]: ExamState; [SETTINGS_STORAGE_KEY]: SettingsState }
}

/** Motivo para mostrar na tela. */
export class BackupError extends Error {}

const fail = (reason: string): never => {
  throw new BackupError(reason)
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isText = (value: unknown): value is string => typeof value === 'string'
const isOptionalText = (value: unknown) => value === undefined || isText(value)
const isOptionalNumber = (value: unknown) => value === undefined || (typeof value === 'number' && Number.isFinite(value))
const isOptionalBoolean = (value: unknown) => value === undefined || typeof value === 'boolean'
const isMinutes = (value: unknown) => value === undefined || (typeof value === 'number' && Number.isFinite(value) && value >= 0)
/** Link que vira `href` na tela: só http(s). */
const isWebLink = (value: unknown) => {
  if (value === undefined) return true
  if (!isText(value)) return false
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol)
  } catch {
    return false
  }
}

const PREREQUISITE_SOURCES = ['course', 'inferred']

/**
 * Campos opcionais de um módulo criado por você. O formulário grava só os obrigatórios
 * (desde a v0.1), mas a página do módulo lê estes sem conferir quando existem.
 */
const MODULE_OPTIONAL: Record<string, (value: unknown) => boolean> = {
  originalCourseOrder: isOptionalNumber,
  coursePage: isOptionalNumber,
  family: isOptionalText,
  url: isWebLink,
  custom: isOptionalBoolean,
  prerequisiteInfo: (value) =>
    value === undefined ||
    (Array.isArray(value) &&
      value.every((p: unknown) => isRecord(p) && isText(p.moduleId) && PREREQUISITE_SOURCES.includes(p.source as string) && isText(p.reason))),
}

/**
 * Campos opcionais de uma atividade criada por você. O app grava só os obrigatórios
 * (desde a v0.1), mas as telas leem estes sem conferir quando existem.
 */
const ITEM_OPTIONAL: Record<string, (value: unknown) => boolean> = {
  originalCourseOrder: isOptionalNumber,
  reference: isOptionalText,
  url: isWebLink,
  courseDate: (value) => value === undefined || isDateKey(value),
  coursePage: isOptionalNumber,
  questions: (value) => value === undefined || (Array.isArray(value) && value.every(isText)),
  estimatedMinutes: isMinutes,
  durationMinutes: isMinutes,
  custom: isOptionalBoolean,
}

/** Campo ausente (backup de versão antiga) vale o padrão; `null` ou outro tipo é arquivo estragado. */
const orDefault = (value: unknown, fallback: unknown) => (value === undefined ? fallback : value)

// ── Exportar ─────────────────────────────────────────────────────────────

export function createBackup(current: BackupData, exportedAt = new Date().toISOString()): BackupFile {
  return {
    app: 'atlas',
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt,
    data: { [STATE_STORAGE_KEY]: current.state, [EXAMS_STORAGE_KEY]: current.exams, [SETTINGS_STORAGE_KEY]: current.settings },
  }
}

/** Legível de propósito: dá para abrir o arquivo e conferir. */
export const backupText = (file: BackupFile) => `${JSON.stringify(file, null, 2)}\n`

export function backupFileName(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `atlas-backup-${toDateKey(date)}-${pad(date.getHours())}${pad(date.getMinutes())}.json`
}

// ── Ler ──────────────────────────────────────────────────────────────────

export type BackupRead = { ok: true; exportedAt: string; data: BackupData } | { ok: false; reason: string }

const newer = (what: string) =>
  `Este backup foi feito por uma versão mais nova do Atlas, e este app não sabe ler ${what}. Atualize o app (recarregue a página) e tente de novo.`

function checkVersion(version: unknown, area: BackupArea, bad: (detail: string) => never) {
  if (version === 1) return
  if (typeof version === 'number' && Number.isInteger(version) && version > 1) fail(newer(AREA_NAME[area]))
  bad('versão desconhecida')
}

const STATUSES: StudyStatus[] = ['pending', 'in_progress', 'done']
const ORIGINS: ModuleOrigin[] = ['course', 'complement', 'catalog']
const ITEM_TYPES: StudyItemType[] = ['lesson', 'example', 'exercise', 'list', 'review']
const KNOWLEDGE_KEYS = ['declared', 'flags', 'watchedModules', 'keepUnPractice', 'onboardedAt']
const SKILL_FLAGS = ['difficulty', 'deepen']

/** O ponto de partida é lido por `knowledgeFrom`, que esconde em silêncio o que não entende. */
function checkKnowledge(raw: unknown, bad: (detail: string) => never) {
  if (!isRecord(raw)) bad('o ponto de partida está inválido')
  const knowledge = raw as Record<string, unknown>
  const extra = Object.keys(knowledge).filter((key) => !KNOWLEDGE_KEYS.includes(key))
  if (extra.length) bad(`o ponto de partida tem campo desconhecido: ${extra.join(', ')}`)

  // ausentes (ponto de partida de uma versão antiga) valem o padrão
  const declared = orDefault(knowledge.declared, {})
  if (!isRecord(declared)) bad('a autoavaliação não é um objeto')
  for (const [id, entry] of Object.entries(declared as Record<string, unknown>)) {
    const valid =
      isRecord(entry) &&
      DECLARED_LEVELS.includes(entry.level as DeclaredLevel) &&
      isTimestamp(entry.at) &&
      Object.keys(entry).every((key) => key === 'level' || key === 'at')
    if (!valid) bad(`a autoavaliação de "${id}" está inválida`)
  }
  const flags = orDefault(knowledge.flags, {})
  if (!isRecord(flags)) bad('as marcas das habilidades não são um objeto')
  for (const [id, entry] of Object.entries(flags as Record<string, unknown>)) {
    // o app só grava marcas ligadas; marca vazia ou desligada é apagada
    const valid = isRecord(entry) && Object.keys(entry).length > 0 && Object.entries(entry).every(([key, value]) => SKILL_FLAGS.includes(key) && value === true)
    if (!valid) bad(`as marcas da habilidade "${id}" estão inválidas`)
  }
  const watched = orDefault(knowledge.watchedModules, {})
  if (!isRecord(watched)) bad('os módulos marcados como vistos não são um objeto')
  for (const [id, at] of Object.entries(watched as Record<string, unknown>)) {
    if (!isTimestamp(at)) bad(`o módulo "${id}" marcado como visto tem data inválida`)
  }
  if (!isOptionalBoolean(knowledge.keepUnPractice)) bad('o ponto de partida está inválido (keepUnPractice)')
  if (knowledge.onboardedAt !== undefined && !isTimestamp(knowledge.onboardedAt)) bad('o ponto de partida está inválido (onboardedAt)')
}

/**
 * O banco olímpico do aparelho esconde (sem apagar) o que não entende. Num backup,
 * problema ou tentativa malformados recusam o arquivo. Referências que só este app não
 * conhece (habilidade ou problema que saiu do banco) passam: ficam gravadas como estão,
 * igual no aparelho de origem, e recusá-las impediria restaurar um backup legítimo.
 */
function checkOlympic(problems: unknown[], attempts: unknown[], inProgress: unknown, bad: (detail: string) => never) {
  problems.forEach((entry, i) => {
    const own = isRecord(entry) ? [entry.skills, entry.requires].flatMap((v) => (Array.isArray(v) ? v.filter(isText) : [])) : []
    const problem = validateProblem(entry, 'pessoal', new Set(own))
    if (typeof problem === 'string') bad(`o problema ${i + 1} dos desafios está inválido (${problem})`)
  })
  attempts.forEach((a, i) => {
    const attempt = validateAttempt(a)
    if (typeof attempt === 'string') bad(`a tentativa ${i + 1} dos desafios está inválida (${attempt})`)
  })
  if (inProgress === undefined) return
  if (!isRecord(inProgress)) bad('os problemas em andamento estão inválidos')
  for (const [problemId, entry] of Object.entries(inProgress as Record<string, unknown>)) {
    const open = validateInProgress(entry)
    if (typeof open === 'string') bad(`o andamento do problema "${problemId}" está inválido (${open})`)
  }
}

/**
 * O carregador do progresso confia no que ele mesmo gravou; um arquivo pode vir de
 * qualquer lugar. Aqui se confere o formato do que as telas leem sem conferir.
 */
function readState(raw: Record<string, unknown>): AtlasState {
  const bad = (detail: string): never => fail(`No progresso: ${detail}.`)
  checkVersion(raw.version, 'state', bad)
  const { catalogVersion } = raw
  if (catalogVersion !== undefined) {
    if (typeof catalogVersion !== 'number' || !Number.isInteger(catalogVersion) || catalogVersion < 1) bad('versão do catálogo desconhecida')
    if ((catalogVersion as number) > CATALOG_VERSION) fail(newer(AREA_NAME.state))
  }

  const records = orDefault(raw.records, {})
  if (!isRecord(records)) bad('os registros das atividades estão inválidos')
  for (const [id, record] of Object.entries(records as Record<string, unknown>)) {
    if (!isRecord(record) || !isText(record.itemId) || !STATUSES.includes(record.status as StudyStatus) || !isText(record.updatedAt)) {
      bad(`o registro da atividade "${id}" está inválido`)
    }
    const r = record as Record<string, unknown>
    if (!isOptionalText(r.completedAt) || !isOptionalText(r.resultAt)) bad(`o registro da atividade "${id}" está inválido`)
    if (!isOptionalText(r.notes)) bad(`a anotação da atividade "${id}" não é texto`)
  }

  const reviews = orDefault(raw.reviews, [])
  if (!Array.isArray(reviews)) bad('as revisões não são uma lista')
  ;(reviews as unknown[]).forEach((review, i) => {
    if (!isRecord(review) || !isText(review.id) || !isText(review.itemId) || !isTimestamp(review.dueAt) || !isOptionalText(review.reviewedAt)) {
      bad(`a revisão ${i + 1} está inválida`)
    }
  })

  const origins = orDefault(raw.moduleOrigins, {})
  if (!isRecord(origins)) bad('as origens dos módulos estão inválidas')
  for (const [id, origin] of Object.entries(origins as Record<string, unknown>)) {
    if (!ORIGINS.includes(origin as ModuleOrigin)) bad(`a origem do módulo "${id}" é desconhecida`)
  }

  const modules = orDefault(raw.customModules, [])
  if (!Array.isArray(modules)) bad('os módulos criados por você não são uma lista')
  ;(modules as unknown[]).forEach((m, i) => {
    const valid =
      isRecord(m) &&
      [m.id, m.code, m.title, m.areaId].every(isText) &&
      ORIGINS.includes(m.origin as ModuleOrigin) &&
      Array.isArray(m.prerequisites) &&
      m.prerequisites.every(isText)
    if (!valid) bad(`o módulo ${i + 1} criado por você está inválido`)
    const wrong = Object.keys(MODULE_OPTIONAL).filter((field) => !MODULE_OPTIONAL[field]((m as Record<string, unknown>)[field]))
    if (wrong.length) bad(`o módulo ${i + 1} criado por você está inválido (${wrong.join(', ')})`)
  })

  const items = orDefault(raw.customItems, [])
  if (!Array.isArray(items)) bad('as atividades criadas por você não são uma lista')
  ;(items as unknown[]).forEach((item, i) => {
    const valid = isRecord(item) && [item.id, item.moduleId, item.title].every(isText) && ITEM_TYPES.includes(item.type as StudyItemType)
    if (!valid) bad(`a atividade ${i + 1} criada por você está inválida`)
    const wrong = Object.keys(ITEM_OPTIONAL).filter((field) => !ITEM_OPTIONAL[field]((item as Record<string, unknown>)[field]))
    if (wrong.length) bad(`a atividade ${i + 1} criada por você está inválida (${wrong.join(', ')})`)
  })

  if (raw.settings !== undefined && !isRecord(raw.settings)) bad('as configurações estão inválidas')
  if (!isOptionalText(raw.focusModuleId)) bad('o módulo em foco está inválido')

  const { planner } = raw
  if (planner !== undefined) {
    if (!isRecord(planner)) bad('o plano da semana está inválido')
    const { unavailable, postponed } = planner as Record<string, unknown>
    if (!Array.isArray(unavailable) || !unavailable.every(isText)) bad('os dias indisponíveis estão inválidos')
    if (!isRecord(postponed) || !Object.values(postponed).every(isText)) bad('as atividades adiadas estão inválidas')
  }

  if (raw.knowledge !== undefined) checkKnowledge(raw.knowledge, bad)
  const { olympic } = raw
  if (olympic !== undefined) {
    if (!(isRecord(olympic) && Array.isArray(olympic.problems) && Array.isArray(olympic.attempts))) {
      bad('os problemas e as tentativas de desafios estão inválidos')
    }
    const extra = Object.keys(olympic as Record<string, unknown>).filter((key) => !['problems', 'attempts', 'inProgress'].includes(key))
    if (extra.length) bad(`os desafios têm campo desconhecido: ${extra.join(', ')}`)
    const { problems, attempts, inProgress } = olympic as { problems: unknown[]; attempts: unknown[]; inProgress?: unknown }
    checkOlympic(problems, attempts, inProgress, bad)
  }

  return migrateCatalogIds(fromSaved(raw as Partial<AtlasState>), catalogItems)
}

const EXAM_KEYS = ['version', 'created', 'imported', 'prep']

/** O carregador da agenda descarta o que não entende; num backup, isso é arquivo estragado. */
function readExams(raw: Record<string, unknown>, calendar: SchoolExam[]): ExamState {
  const bad = (detail: string): never => fail(`Na agenda: ${detail}.`)
  checkVersion(raw.version, 'exams', bad)
  if (raw.created !== undefined && !Array.isArray(raw.created)) bad('as provas criadas no app não são uma lista')
  if (raw.imported !== undefined && !isRecord(raw.imported)) bad('as alterações em provas do calendário estão inválidas')
  if (raw.prep !== undefined && !Array.isArray(raw.prep)) bad('as preparações não são uma lista')

  const exams = sanitizeExamState(raw)
  const lost = (list: unknown, kept: number) => (Array.isArray(list) ? list.length : 0) - kept
  const created = lost(raw.created, exams.created.length)
  if (created === 1) bad('1 prova criada no app está incompleta ou inválida')
  if (created > 1) bad(`${created} provas criadas no app estão incompletas ou inválidas`)
  if (Object.keys(raw.imported ?? {}).length > Object.keys(exams.imported).length) bad('as alterações em provas do calendário estão inválidas')
  const prep = lost(raw.prep, exams.prep?.length ?? 0)
  if (prep === 1) bad('1 preparação está inválida ou repetida')
  if (prep > 1) bad(`${prep} preparações estão inválidas ou repetidas`)

  // Mesmas quantidades não bastam: um campo inválido some de dentro de um item que fica.
  // Com as contagens iguais, cada item lido tem de ser igual ao do arquivo.
  const extra = Object.keys(raw).filter((key) => !EXAM_KEYS.includes(key))
  if (extra.length) bad(`campo desconhecido: ${extra.join(', ')}`)
  const same = (a: unknown, b: unknown) => canonical(a) === canonical(b)
  ;(Array.isArray(raw.created) ? raw.created : []).forEach((entry, i) => {
    if (!same(entry, exams.created[i])) bad(`a prova ${i + 1} criada no app tem campos inválidos`)
  })
  for (const [id, change] of Object.entries(isRecord(raw.imported) ? raw.imported : {})) {
    if (!same(change, exams.imported[id])) bad(`a alteração na prova "${id}" do calendário tem campos inválidos`)
  }
  ;(Array.isArray(raw.prep) ? raw.prep : []).forEach((entry, i) => {
    if (!same(entry, exams.prep?.[i])) bad(`a preparação ${i + 1} tem campos inválidos`)
  })
  // o mesmo ajuste que a agenda faz ao abrir, com o calendário atual
  return reconcile(exams, calendar)
}

function readSettings(raw: Record<string, unknown>): SettingsState {
  const bad = (detail: string): never => fail(`Nas preferências: ${detail}.`)
  checkVersion(raw.version, 'settings', bad)
  if (!isRecord(raw.planner)) bad('os ajustes do plano estão inválidos')
  const settings = sanitizeSettings(raw)
  const rejected = Object.keys(raw.planner as Record<string, unknown>).filter((key) => !(key in settings.planner))
  if (rejected.length) bad(`valor inválido em ${rejected.join(', ')}`)
  return settings
}

/**
 * Lê e valida um backup com os carregadores e migrações de cada área.
 * `calendar`: provas do calendário escolar atual (a agenda se ajusta a ele).
 */
export function readBackup(text: string, calendar: SchoolExam[]): BackupRead {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { ok: false, reason: 'Este arquivo não é um backup do Atlas: o conteúdo não é JSON válido (pode estar incompleto).' }
  }
  try {
    if (!isRecord(raw) || raw.app !== 'atlas') fail('Este arquivo não é um backup do Atlas.')
    const file = raw as Record<string, unknown>
    const version = file.schemaVersion
    if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) fail('O backup não diz em que formato foi gravado.')
    if ((version as number) > BACKUP_SCHEMA_VERSION) fail(newer(`o formato do arquivo (versão ${version})`))
    if (!isTimestamp(file.exportedAt)) fail('O backup não diz quando foi feito.')
    if (!isRecord(file.data)) fail('O backup não tem os dados.')
    const data = file.data as Record<string, unknown>
    const area = (name: BackupArea) => {
      const value = data[KEY_OF[name]]
      return isRecord(value) ? value : fail(`O backup não tem ${AREA_NAME[name]} (${KEY_OF[name]}).`)
    }
    return {
      ok: true,
      exportedAt: file.exportedAt as string,
      data: { state: readState(area('state')), exams: readExams(area('exams'), calendar), settings: readSettings(area('settings')) },
    }
  } catch (error) {
    if (error instanceof BackupError) return { ok: false, reason: error.message }
    // uma falha não prevista na leitura não pode derrubar a tela nem chegar ao aparelho
    return { ok: false, reason: `O arquivo não pôde ser lido como backup do Atlas (${error instanceof Error ? error.message : String(error)}).` }
  }
}

/** Lê o arquivo escolhido pela pessoa. */
export async function readBackupFile(file: Blob, calendar: SchoolExam[]): Promise<BackupRead> {
  if (file.size > MAX_BACKUP_BYTES) return { ok: false, reason: 'O arquivo é grande demais para ser um backup do Atlas.' }
  try {
    return readBackup(await file.text(), calendar)
  } catch {
    return { ok: false, reason: 'Não deu para abrir o arquivo.' }
  }
}

// ── Resumo e comparação ──────────────────────────────────────────────────

export interface BackupSummary {
  state: { done: number; inProgress: number; reviews: number; created: number; declared: number; attempts: number }
  exams: { created: number; changed: number; prep: number }
  settings: { adjusted: number }
}

export function summarize({ state, exams, settings }: BackupData): BackupSummary {
  const records = Object.values(state.records)
  return {
    state: {
      done: records.filter((r) => r.status === 'done').length,
      inProgress: records.filter((r) => r.status === 'in_progress').length,
      reviews: state.reviews.length,
      created: state.customModules.length + state.customItems.length,
      declared: Object.keys(knowledgeFrom(state.knowledge).declared).length,
      attempts: Array.isArray(state.olympic?.attempts) ? state.olympic.attempts.length : 0,
    },
    exams: { created: exams.created.length, changed: Object.keys(exams.imported).length, prep: exams.prep?.length ?? 0 },
    settings: { adjusted: Object.keys(settings.planner).length },
  }
}

/** JSON com as chaves em ordem: a ordem e os campos sem valor não contam como diferença. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) => (isRecord(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v))
}

/** Área por área: o backup é igual ao que está no aparelho? */
export function compareBackup(file: BackupData, current: BackupData): Record<BackupArea, boolean> {
  return {
    state: canonical(file.state) === canonical(current.state),
    exams: canonical(file.exams) === canonical(current.exams),
    settings: canonical(file.settings) === canonical(current.settings),
  }
}

// ── Restaurar e desfazer ─────────────────────────────────────────────────

export interface UndoCopy {
  /** quando a cópia foi guardada, isto é, quando a restauração foi feita */
  savedAt: string
  /** o texto exato de cada chave antes da restauração (`null`: não havia nada) */
  saved: Record<BackupKey, string | null>
}

export function readUndo(storage: KeyValueStorage): UndoCopy | undefined {
  try {
    const raw: unknown = JSON.parse(storage.getItem(UNDO_STORAGE_KEY) ?? 'null')
    if (!isRecord(raw) || raw.version !== 1 || !isTimestamp(raw.savedAt) || !isRecord(raw.saved)) return undefined
    const saved = raw.saved
    if (!BACKUP_KEYS.every((key) => saved[key] === null || isText(saved[key]))) return undefined
    return { savedAt: raw.savedAt, saved: Object.fromEntries(BACKUP_KEYS.map((key) => [key, saved[key]])) as UndoCopy['saved'] }
  } catch {
    return undefined
  }
}

const put = (storage: KeyValueStorage, key: string, value: string | null) =>
  value === null ? storage.removeItem(key) : storage.setItem(key, value)

/**
 * Grava as três chaves de uma vez. Antes, guarda o que havia nelas para desfazer;
 * sem espaço para essa cópia, não grava nada. Se uma gravação falhar no meio,
 * tudo volta ao que estava: nenhuma área fica pela metade.
 *
 * Para voltar, primeiro apaga o que já foi gravado e só depois repõe o que havia.
 * Assim o espaço ocupado volta a ser o de logo depois da cópia, que já coube: só
 * a cota não impede a volta. Se ela falhar mesmo assim (outra aba gravando, erro
 * do navegador), a cópia para desfazer, que tem tudo o que havia, não é apagada.
 */
function replaceKeys(storage: KeyValueStorage, next: Record<BackupKey, string | null>, savedAt: string) {
  const previous = Object.fromEntries(BACKUP_KEYS.map((key) => [key, storage.getItem(key)])) as Record<BackupKey, string | null>
  const previousUndo = storage.getItem(UNDO_STORAGE_KEY)
  try {
    storage.setItem(UNDO_STORAGE_KEY, JSON.stringify({ version: 1, savedAt, saved: previous }))
  } catch {
    fail('Não deu para guardar neste aparelho a cópia para desfazer (armazenamento cheio ou bloqueado). Nada foi alterado.')
  }
  // só as chaves gravadas mudaram: a que falhou e as seguintes continuam como estavam
  const written: BackupKey[] = []
  try {
    for (const key of BACKUP_KEYS) {
      put(storage, key, next[key])
      written.push(key)
    }
  } catch {
    let restored = true
    for (const key of written) {
      try {
        storage.removeItem(key)
      } catch {
        // a reposição abaixo confere
      }
    }
    for (const key of written) {
      try {
        put(storage, key, previous[key])
        if (storage.getItem(key) !== previous[key]) restored = false
      } catch {
        restored = false
      }
    }
    if (!restored) {
      fail(
        'Não deu para gravar o backup neste aparelho (armazenamento cheio ou bloqueado), e parte dos dados de antes não voltou ao lugar. ' +
          'Eles estão guardados na cópia para desfazer, neste navegador: libere espaço e use "Voltar a esta cópia". Não apague os dados do navegador antes disso.',
      )
    }
    try {
      put(storage, UNDO_STORAGE_KEY, previousUndo)
    } catch {
      // fica a cópia desta tentativa, que é igual ao que voltou para o aparelho
    }
    fail('Não deu para gravar o backup neste aparelho (armazenamento cheio ou bloqueado). Os dados de antes foram mantidos.')
  }
}

const AREA_OF: Record<BackupKey, BackupArea> = { [STATE_STORAGE_KEY]: 'state', [EXAMS_STORAGE_KEY]: 'exams', [SETTINGS_STORAGE_KEY]: 'settings' }

/** Estado vazio de cada área: o que o app lê quando a chave não existe. */
const EMPTY_OF: Record<BackupArea, object> = { state: initialState, exams: initialExamState, settings: initialSettings }

/** O que o app lê de um JSON salvo, para saber quais itens ele tem. */
const ITEMS_OF_SAVED: Record<BackupArea, (saved: Record<string, unknown>) => SyncItem[]> = {
  state: (saved) => AREA_ITEMS.state(migrateCatalogIds(fromSaved(saved as Partial<AtlasState>), catalogItems)),
  exams: (saved) => AREA_ITEMS.exams(sanitizeExamState(saved)),
  settings: (saved) => AREA_ITEMS.settings(sanitizeSettings(saved)),
}

/**
 * O texto a gravar numa chave: o conteúdo de `next` com as versões de agora atualizadas.
 * Item que mudou em relação ao que o aparelho tem ganha versão nova; os outros ficam
 * como estavam; o que sumiu vira lápide (inclusive quando a chave não existia antes, ao
 * desfazer). Sem item nenhum dos dois lados, o texto vai exatamente como está; texto
 * ilegível (cópia para desfazer estragada) também.
 */
function withCurrentVersions(storage: KeyValueStorage, key: BackupKey, next: string | null, clock: Clock): string | null {
  const published = publishedEdits(storage)
  let current: unknown
  try {
    current = JSON.parse(storage.getItem(key) ?? 'null')
  } catch {
    current = null
  }
  const previous = (isRecord(current) && readVersions(current[SYNC_FIELD])) || {}
  // Chave que não existia: volta ao estado vazio da área. Se o aparelho tem itens nela,
  // eles viram lápides, gravadas com o estado vazio; sem nenhum, a chave é apagada.
  if (next === null) {
    const versions = stampVersions(previous, [], clock, published)
    return Object.keys(versions).length ? JSON.stringify(withVersions(EMPTY_OF[AREA_OF[key]], versions)) : null
  }
  let saved: unknown
  try {
    saved = JSON.parse(next)
  } catch {
    return next
  }
  if (!isRecord(saved)) return next
  const content = withoutVersions(saved)
  let items: SyncItem[]
  try {
    items = ITEMS_OF_SAVED[AREA_OF[key]](content)
  } catch {
    return next
  }
  const versions = stampVersions(previous, items, clock, published)
  if (!Object.keys(versions).length && !(SYNC_FIELD in saved)) return next
  return JSON.stringify(withVersions(content, versions))
}

/**
 * Grava as três chaves com as versões atualizadas. O relógio do aparelho só avança
 * se a gravação der certo: falhando, nada muda.
 */
function replaceVersioned(storage: KeyValueStorage, texts: Record<BackupKey, string | null>, savedAt: string) {
  const device = deviceClock(storage)
  let seen = device.seen()
  const clock: Clock = { device: device.device, seen: () => seen, observe: (rev) => void (seen = Math.max(seen, rev)) }
  const next = Object.fromEntries(BACKUP_KEYS.map((key) => [key, withCurrentVersions(storage, key, texts[key], clock)])) as Record<BackupKey, string | null>
  replaceKeys(storage, next, savedAt)
  device.observe(seen)
}

/** Substitui as três áreas do aparelho pelas do backup. Lança `BackupError`. */
export function restoreBackup(storage: KeyValueStorage, data: BackupData, savedAt = new Date().toISOString()) {
  replaceVersioned(
    storage,
    {
      [STATE_STORAGE_KEY]: JSON.stringify(data.state),
      [EXAMS_STORAGE_KEY]: JSON.stringify(data.exams),
      [SETTINGS_STORAGE_KEY]: JSON.stringify(data.settings),
    },
    savedAt,
  )
}

/**
 * Volta o aparelho à cópia guardada. O que estava antes de desfazer vira a nova
 * cópia, então dá para refazer. `false` se não há cópia. Lança `BackupError`.
 */
export function undoRestore(storage: KeyValueStorage, savedAt = new Date().toISOString()): boolean {
  const copy = readUndo(storage)
  if (!copy) return false
  replaceVersioned(storage, copy.saved, savedAt)
  return true
}
