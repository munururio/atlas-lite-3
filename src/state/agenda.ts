import {
  EXAM_DIFFICULTIES,
  EXAM_TYPES,
  type CreatedExam,
  type ExamDifficulty,
  type ExamFields,
  type ExamType,
  type ExamView,
  type ImportedChange,
  type SchoolExam,
} from '../data/exams'
import { isDateKey } from '../lib/dateKey'
import { normalize, uid } from '../lib/text'

/*
 * Como a agenda combina o JSON com o que é seu:
 *
 *  • O JSON nunca é copiado para o armazenamento local. A cada abertura ele é lido
 *    de novo, então atualizá-lo não duplica nada.
 *  • Localmente ficam só (1) as provas criadas no app e (2) as suas alterações
 *    sobre provas do JSON, pelo id: campos editados, "realizada" e "excluída".
 *  • Campo que você não editou segue o JSON; campo editado mantém o seu valor.
 *  • Prova que você excluiu não volta. Prova que sai do JSON some, a não ser que
 *    você a tenha alterado ou marcado: aí ela continua visível.
 */

/** Preparação escolar concluída: o dia e a prova para a qual você estudou. */
export interface PrepRecord {
  date: string
  examId: string
}

export interface ExamState {
  version: 1
  created: CreatedExam[]
  imported: Record<string, ImportedChange>
  /** preparações concluídas; ficam com a agenda, não com o progresso de matemática */
  prep?: PrepRecord[]
}

export const initialExamState: ExamState = { version: 1, created: [], imported: {} }

/** Prefixo dos ids criados no app; o JSON não pode usá-lo. */
export const LOCAL_ID_PREFIX = 'local-'
export const newExamId = () => uid('local')

export type ExamAction =
  | { type: 'create'; exam: CreatedExam }
  | { type: 'update'; id: string; fields: ExamFields }
  | { type: 'setDone'; id: string; done: boolean }
  | { type: 'remove'; id: string }
  /** desfaz `remove` de uma prova criada no app */
  | { type: 'restoreCreated'; exam: CreatedExam; index: number }
  /** desfaz `remove` de uma prova do JSON */
  | { type: 'undelete'; id: string }
  /** marca ou desmarca a preparação de um dia para uma prova */
  | { type: 'setPrepDone'; date: string; examId: string; done: boolean }

const FIELD_KEYS = ['subject', 'date', 'type', 'difficulty', 'notes'] as const

function pick(exam: ExamFields): ExamFields {
  const { subject, date, type, difficulty, notes } = exam
  return notes ? { subject, date, type, difficulty, notes } : { subject, date, type, difficulty }
}

function clean(fields: ExamFields): ExamFields {
  return pick({ ...fields, subject: fields.subject.trim(), notes: fields.notes?.trim() || undefined })
}

/** Campos de `fields` diferentes da base. Observação apagada vira '' para não voltar a seguir o JSON. */
function diff(base: ExamFields, fields: ExamFields): Partial<ExamFields> | undefined {
  const edits: Partial<ExamFields> = {}
  for (const key of FIELD_KEYS) {
    const before = base[key] ?? ''
    const after = fields[key] ?? ''
    if (before !== after) Object.assign(edits, { [key]: after })
  }
  return Object.keys(edits).length ? edits : undefined
}

function sameFields(a: ExamFields | undefined, b: ExamFields): boolean {
  return !!a && FIELD_KEYS.every((key) => (a[key] ?? '') === (b[key] ?? ''))
}

function hasPersonalData(change: ImportedChange): boolean {
  return change.done === true || !!change.edits
}

function byDateThenSubject(a: ExamView, b: ExamView): number {
  return a.date.localeCompare(b.date) || a.subject.localeCompare(b.subject, 'pt-BR') || a.id.localeCompare(b.id)
}

// ── Validação ────────────────────────────────────────────────────────────

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Só os campos válidos de `value`; ausentes ou inválidos ficam de fora. */
function validFields(value: Record<string, unknown>): Partial<ExamFields> {
  const fields: Partial<ExamFields> = {}
  if (typeof value.subject === 'string' && value.subject.trim()) fields.subject = value.subject
  if (isDateKey(value.date)) fields.date = value.date
  if (EXAM_TYPES.includes(value.type as ExamType)) fields.type = value.type as ExamType
  if (EXAM_DIFFICULTIES.includes(value.difficulty as ExamDifficulty)) fields.difficulty = value.difficulty as ExamDifficulty
  if (typeof value.notes === 'string') fields.notes = value.notes
  return fields
}

const isComplete = (fields: Partial<ExamFields>): fields is ExamFields =>
  !!(fields.subject && fields.date && fields.type && fields.difficulty)

/**
 * Lê o que está salvo no navegador. Dados de outra versão ou corrompidos não
 * podem derrubar Hoje: aproveita cada registro válido e descarta só o resto.
 */
export function sanitizeExamState(raw: unknown): ExamState {
  if (!isRecord(raw) || raw.version !== 1) return initialExamState

  const created: CreatedExam[] = []
  for (const entry of Array.isArray(raw.created) ? raw.created : []) {
    if (!isRecord(entry) || typeof entry.id !== 'string') continue
    const fields = validFields(entry)
    if (isComplete(fields)) created.push({ id: entry.id, ...fields, done: entry.done === true })
  }

  const imported: Record<string, ImportedChange> = {}
  for (const [id, entry] of Object.entries(isRecord(raw.imported) ? raw.imported : {})) {
    if (!isRecord(entry)) continue
    const change: ImportedChange = {}
    const edits = isRecord(entry.edits) ? validFields(entry.edits) : {}
    if (Object.keys(edits).length) change.edits = edits
    if (typeof entry.done === 'boolean') change.done = entry.done
    if (entry.deleted === true) change.deleted = true
    const snapshot = isRecord(entry.snapshot) ? validFields(entry.snapshot) : {}
    if (isComplete(snapshot)) change.snapshot = snapshot
    imported[id] = change
  }

  const prep: PrepRecord[] = []
  for (const entry of Array.isArray(raw.prep) ? raw.prep : []) {
    if (!isRecord(entry) || !isDateKey(entry.date) || typeof entry.examId !== 'string' || !entry.examId) continue
    if (!prep.some((p) => p.date === entry.date && p.examId === entry.examId)) prep.push({ date: entry.date, examId: entry.examId })
  }

  return prep.length ? { version: 1, created, imported, prep } : { version: 1, created, imported }
}

// ── Leitura do JSON ──────────────────────────────────────────────────────

export interface ParsedCalendar {
  exams: SchoolExam[]
  /** itens ignorados e o motivo, para corrigir o arquivo */
  issues: string[]
}

/** Valida o arquivo de calendário. Itens inválidos são ignorados, nunca "consertados" no chute. */
export function parseSchoolCalendar(raw: unknown): ParsedCalendar {
  const issues: string[] = []
  const list = (raw as { exams?: unknown } | null)?.exams
  if (!Array.isArray(list)) return { exams: [], issues: ['O arquivo precisa ter uma lista "exams".'] }

  const exams: SchoolExam[] = []
  const ids = new Set<string>()
  list.forEach((entry, index) => {
    const at = `Item ${index + 1}`
    const item = (entry ?? {}) as Record<string, unknown>
    const { id, subject, date, type, difficulty, notes } = item
    if (typeof id !== 'string' || !id.trim()) return void issues.push(`${at}: falta o "id".`)
    if (id.startsWith(LOCAL_ID_PREFIX)) return void issues.push(`${at} (${id}): ids "${LOCAL_ID_PREFIX}…" são reservados.`)
    if (ids.has(id)) return void issues.push(`${at} (${id}): id repetido.`)
    if (typeof subject !== 'string' || !subject.trim()) return void issues.push(`${at} (${id}): falta a matéria.`)
    if (!isDateKey(date)) return void issues.push(`${at} (${id}): data inválida, use AAAA-MM-DD.`)
    if (!EXAM_TYPES.includes(type as ExamType)) return void issues.push(`${at} (${id}): tipo desconhecido.`)
    if (difficulty !== undefined && !EXAM_DIFFICULTIES.includes(difficulty as ExamDifficulty)) {
      return void issues.push(`${at} (${id}): dificuldade desconhecida.`)
    }
    if (notes !== undefined && typeof notes !== 'string') return void issues.push(`${at} (${id}): observação inválida.`)
    ids.add(id)
    exams.push({
      id,
      ...clean({
        subject,
        date,
        type: type as ExamType,
        difficulty: (difficulty as ExamDifficulty | undefined) ?? 'normal',
        notes,
      }),
    })
  })
  return { exams, issues }
}

// ── Combinação ───────────────────────────────────────────────────────────

function toView(id: string, base: ExamFields, change: ImportedChange | undefined, orphan: boolean): ExamView {
  const fields = { ...base, ...change?.edits }
  return {
    id,
    ...pick({ ...fields, notes: fields.notes || undefined }),
    done: change?.done ?? false,
    source: 'imported',
    orphan,
  }
}

/** Lista única e cronológica: provas do JSON com suas alterações + provas criadas no app. */
export function mergeExams(state: ExamState, imported: SchoolExam[]): ExamView[] {
  const views: ExamView[] = []
  const present = new Set<string>()
  for (const exam of imported) {
    present.add(exam.id)
    const change = state.imported[exam.id]
    if (!change?.deleted) views.push(toView(exam.id, exam, change, false))
  }
  for (const [id, change] of Object.entries(state.imported)) {
    if (present.has(id) || change.deleted || !change.snapshot || !hasPersonalData(change)) continue
    views.push(toView(id, change.snapshot, change, true))
  }
  for (const exam of state.created) {
    views.push({ ...exam, notes: exam.notes || undefined, source: 'created', orphan: false })
  }
  return views.sort(byDateThenSubject)
}

/** Agrupa por data; várias provas no mesmo dia continuam separadas. */
export function groupByDate(exams: ExamView[]): Map<string, ExamView[]> {
  const groups = new Map<string, ExamView[]>()
  for (const exam of exams) groups.set(exam.date, [...(groups.get(exam.date) ?? []), exam])
  return groups
}

// ── Ajuste ao carregar ───────────────────────────────────────────────────

const matchKey = (exam: ExamFields) => `${exam.date}|${normalize(exam.subject)}|${exam.type}`

/**
 * Roda ao abrir o app, com o JSON atual. Devolve o mesmo objeto se nada mudou.
 *  1. Prova criada à mão que agora também está no JSON (mesma data, matéria e tipo)
 *     vira uma só: realizada, dificuldade e observação passam para a do JSON.
 *  2. Atualiza o snapshot das provas do JSON que você alterou.
 */
export function reconcile(state: ExamState, imported: SchoolExam[]): ExamState {
  let changed = false
  const changes = { ...state.imported }
  const byKey = new Map<string, SchoolExam>()
  for (const exam of imported) if (!byKey.has(matchKey(exam))) byKey.set(matchKey(exam), exam)

  const created: CreatedExam[] = []
  for (const exam of state.created) {
    const match = byKey.get(matchKey(exam))
    if (!match || changes[match.id]?.deleted) {
      created.push(exam)
      continue
    }
    byKey.delete(matchKey(exam))
    const previous = changes[match.id] ?? {}
    const carried: Partial<ExamFields> = {}
    if (exam.difficulty !== match.difficulty) carried.difficulty = exam.difficulty
    if (exam.notes && exam.notes !== match.notes) carried.notes = exam.notes
    const edits = { ...carried, ...previous.edits }
    changes[match.id] = {
      ...previous,
      edits: Object.keys(edits).length ? edits : undefined,
      done: previous.done ?? (exam.done || undefined),
    }
    changed = true
  }

  for (const exam of imported) {
    const change = changes[exam.id]
    if (!change || sameFields(change.snapshot, exam)) continue
    changes[exam.id] = { ...change, snapshot: pick(exam) }
    changed = true
  }

  return changed ? { ...state, created, imported: changes } : state
}

// ── Formulário ───────────────────────────────────────────────────────────

/**
 * O que salvar ao editar: o estado atual da prova mais só os campos que o
 * formulário mudou desde que foi aberto. Assim, salvar numa aba não desfaz o
 * que outra aba salvou nos campos que você não tocou.
 */
export function applyFormChanges(current: ExamFields, opened: ExamFields, form: ExamFields): ExamFields {
  const result: ExamFields = { ...current }
  for (const key of FIELD_KEYS) {
    if ((form[key] ?? '') !== (opened[key] ?? '')) Object.assign(result, { [key]: form[key] })
  }
  return result
}

// ── Ações ────────────────────────────────────────────────────────────────

function patchImported(state: ExamState, id: string, patch: Partial<ImportedChange>, base?: ExamFields): ExamState {
  const previous = state.imported[id] ?? {}
  const next: ImportedChange = { ...previous, ...patch }
  if (base) next.snapshot = pick(base)
  for (const key of Object.keys(next) as Array<keyof ImportedChange>) if (next[key] === undefined) delete next[key]
  return { ...state, imported: { ...state.imported, [id]: next } }
}

/**
 * `imported` é a lista atual do JSON: a edição de uma prova importada guarda só
 * o que difere dela.
 */
export function examReducer(state: ExamState, action: ExamAction, imported: SchoolExam[]): ExamState {
  if (action.type === 'setPrepDone') {
    const prep = state.prep ?? []
    const has = prep.some((p) => p.date === action.date && p.examId === action.examId)
    if (has === action.done) return state
    const next = action.done
      ? [...prep, { date: action.date, examId: action.examId }]
      : prep.filter((p) => !(p.date === action.date && p.examId === action.examId))
    return { ...state, prep: next }
  }
  const createdIndex = 'id' in action ? state.created.findIndex((e) => e.id === action.id) : -1
  const base = 'id' in action ? (imported.find((e) => e.id === action.id) ?? state.imported[action.id]?.snapshot) : undefined
  const isImported = 'id' in action && imported.some((e) => e.id === action.id)

  switch (action.type) {
    case 'create':
      return { ...state, created: [...state.created, { id: action.exam.id, done: action.exam.done, ...clean(action.exam) }] }

    case 'update': {
      const fields = clean(action.fields)
      if (createdIndex >= 0) {
        const created = [...state.created]
        created[createdIndex] = { id: action.id, done: created[createdIndex].done, ...fields }
        return { ...state, created }
      }
      if (!base) return state
      return patchImported(state, action.id, { edits: diff(base, fields) }, isImported ? base : undefined)
    }

    case 'setDone': {
      if (createdIndex >= 0) {
        const created = [...state.created]
        created[createdIndex] = { ...created[createdIndex], done: action.done }
        return { ...state, created }
      }
      if (!base) return state
      return patchImported(state, action.id, { done: action.done }, isImported ? base : undefined)
    }

    case 'remove':
      if (createdIndex >= 0) return { ...state, created: state.created.filter((e) => e.id !== action.id) }
      if (!base) return state
      return patchImported(state, action.id, { deleted: true }, isImported ? base : undefined)

    case 'restoreCreated': {
      if (state.created.some((e) => e.id === action.exam.id)) return state
      const created = [...state.created]
      created.splice(Math.min(action.index, created.length), 0, action.exam)
      return { ...state, created }
    }

    case 'undelete':
      return state.imported[action.id] ? patchImported(state, action.id, { deleted: undefined }) : state
  }
}
