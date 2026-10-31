import { useMemo, useSyncExternalStore } from 'react'
import calendarFile from '../data/schoolCalendar2026.json'
import type { ExamView, SchoolExam } from '../data/exams'
import {
  examReducer,
  initialExamState,
  mergeExams,
  parseSchoolCalendar,
  reconcile,
  sanitizeExamState,
  type ExamAction,
  type ExamState,
  type PrepRecord,
} from './agenda'
import { deviceClock } from './sync/device'
import { publishedEdits } from './sync/history'
import { examStateToItems, observeVersions, readVersions, stampVersions, versionsOnLoad, withVersions, SYNC_FIELD, type ItemVersions } from './sync/items'

/**
 * Chave própria da agenda. O progresso de matemática (`atlas.state.v1`) fica
 * intocado, e "Recomeçar demonstração" não apaga provas reais.
 */
export const EXAMS_STORAGE_KEY = 'atlas.exams.v1'

export type KeyValueStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

/** Calendário escolar lido de src/data/schoolCalendar2026.json. */
export const schoolCalendar = parseSchoolCalendar(calendarFile)

interface Saved {
  state: ExamState
  /** `undefined`: salvo antes do PR-S1, sem versões */
  versions: ItemVersions | undefined
}

function load(storage: KeyValueStorage | undefined): Saved {
  try {
    const raw = storage?.getItem(EXAMS_STORAGE_KEY)
    if (!raw) return { state: initialExamState, versions: {} }
    const parsed: unknown = JSON.parse(raw)
    const state = sanitizeExamState(parsed)
    // versão desconhecida: o carregador ignora o conteúdo, e as versões vão junto
    const versions = state === initialExamState ? {} : readVersions((parsed as Record<string, unknown>)[SYNC_FIELD])
    return { state, versions }
  } catch {
    return { state: initialExamState, versions: {} }
  }
}

/** Estado e versões numa gravação só. */
function persist(storage: KeyValueStorage | undefined, state: ExamState, versions: ItemVersions) {
  try {
    // sem nenhum item nem lápide, não há o que guardar
    if (state === initialExamState && !Object.keys(versions).length) storage?.removeItem(EXAMS_STORAGE_KEY)
    else storage?.setItem(EXAMS_STORAGE_KEY, JSON.stringify(withVersions(state, versions)))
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
  const clock = deviceClock(storage)
  const published = publishedEdits(storage)
  // Ao abrir, confere as versões e migra. Ao reler, só em memória: o ajuste do `reconcile`
  // ganha versão na próxima gravação desta aba.
  const read = (current?: ItemVersions) => {
    const { state: loaded, versions: saved } = load(storage)
    const reconciled = reconcile(loaded, imported)
    if (current) {
      const versions = saved ?? current
      observeVersions(versions, clock)
      return { state: reconciled, versions }
    }
    const versions = versionsOnLoad('exams', saved, examStateToItems(reconciled), clock, published)
    if (reconciled !== loaded || versions !== saved) persist(storage, reconciled, versions)
    return { state: reconciled, versions }
  }
  let { state, versions } = read()
  const emit = () => listeners.forEach((listener) => listener())

  return {
    getState: () => state,
    dispatch(action) {
      const next = examReducer(state, action, imported)
      if (next === state) return
      versions = stampVersions(versions, examStateToItems(next), clock, published)
      state = next
      persist(storage, state, versions)
      emit()
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    // Outra aba gravou: ajusta só em memória. Regravar aqui faria abas com versões
    // diferentes do JSON reescreverem o snapshot uma da outra sem parar.
    reload() {
      ;({ state, versions } = read(versions))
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

/** Versão atual de uma prova, lida direto do armazenamento em memória. */
export function currentExam(id: string): ExamView | undefined {
  return mergeExams(examStore.getState(), schoolCalendar.exams).find((exam) => exam.id === id)
}

const NO_PREP: PrepRecord[] = []

/** Preparações escolares concluídas. */
export function usePrep(): PrepRecord[] {
  const state = useSyncExternalStore(examStore.subscribe, examStore.getState)
  return state.prep ?? NO_PREP
}

/** Todas as provas, em ordem cronológica. */
export function useExams(): ExamView[] {
  const state = useSyncExternalStore(examStore.subscribe, examStore.getState)
  return useMemo(() => mergeExams(state, schoolCalendar.exams), [state])
}
