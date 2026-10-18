import { useMemo, useSyncExternalStore } from 'react'
import calendarFile from '../data/schoolCalendar2026.json'
import type { ExamView, SchoolExam } from '../data/exams'
import { examReducer, initialExamState, mergeExams, parseSchoolCalendar, reconcile, type ExamAction, type ExamState } from './agenda'

/**
 * Chave própria da agenda. O progresso de matemática (`atlas.state.v1`) fica
 * intocado, e "Recomeçar demonstração" não apaga provas reais.
 */
export const EXAMS_STORAGE_KEY = 'atlas.exams.v1'

export type KeyValueStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

/** Calendário escolar lido de src/data/schoolCalendar2026.json. */
export const schoolCalendar = parseSchoolCalendar(calendarFile)

function load(storage: KeyValueStorage | undefined): ExamState {
  try {
    const raw = storage?.getItem(EXAMS_STORAGE_KEY)
    if (!raw) return initialExamState
    const parsed = JSON.parse(raw) as Partial<ExamState>
    if (parsed?.version !== 1 || !Array.isArray(parsed.created) || typeof parsed.imported !== 'object' || !parsed.imported) {
      return initialExamState
    }
    return { version: 1, created: parsed.created, imported: parsed.imported }
  } catch {
    return initialExamState
  }
}

function persist(storage: KeyValueStorage | undefined, state: ExamState) {
  try {
    if (state === initialExamState) storage?.removeItem(EXAMS_STORAGE_KEY)
    else storage?.setItem(EXAMS_STORAGE_KEY, JSON.stringify(state))
  } catch {
    // modo privado ou cota cheia: segue em memória
  }
}

export interface ExamStore {
  getState(): ExamState
  dispatch(action: ExamAction): void
  subscribe(listener: () => void): () => void
  /** relê o armazenamento (outra aba mudou) */
  reload(): void
}

export function createExamStore(storage: KeyValueStorage | undefined, imported: SchoolExam[]): ExamStore {
  const listeners = new Set<() => void>()
  const read = () => {
    const loaded = load(storage)
    const reconciled = reconcile(loaded, imported)
    if (reconciled !== loaded) persist(storage, reconciled)
    return reconciled
  }
  let state = read()
  const emit = () => listeners.forEach((listener) => listener())

  return {
    getState: () => state,
    dispatch(action) {
      const next = examReducer(state, action, imported)
      if (next === state) return
      state = next
      persist(storage, state)
      emit()
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    reload() {
      state = read()
      emit()
    },
  }
}

function browserStorage(): KeyValueStorage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage
  } catch {
    return undefined
  }
}

export const examStore = createExamStore(browserStorage(), schoolCalendar.exams)
export const dispatchExam = examStore.dispatch

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === EXAMS_STORAGE_KEY) examStore.reload()
  })
  if (schoolCalendar.issues.length) console.warn('[atlas] schoolCalendar2026.json:', schoolCalendar.issues)
}

/** Todas as provas, em ordem cronológica. */
export function useExams(): ExamView[] {
  const state = useSyncExternalStore(examStore.subscribe, examStore.getState)
  return useMemo(() => mergeExams(state, schoolCalendar.exams), [state])
}
