import { useSyncExternalStore } from 'react'
import type {
  Module,
  ModuleOrigin,
  Review,
  ReviewResult,
  Settings,
  StudyItem,
  StudyRecord,
  StudyStatus,
} from '../data/types'
import { catalogItems } from '../data/courseCatalog'
import { addDays, startOfDay } from '../lib/date'
import { uid } from '../lib/text'
import { CATALOG_VERSION, migrateCatalogIds } from './migrations'

export interface AtlasState {
  version: 1
  /** versão dos ids do catálogo (ver migrations.ts) */
  catalogVersion?: number
  records: Record<string, StudyRecord>
  reviews: Review[]
  focusModuleId?: string
  moduleOrigins: Record<string, ModuleOrigin>
  customModules: Module[]
  customItems: StudyItem[]
  settings: Settings
}

export type Action =
  | { type: 'setStatus'; itemId: string; moduleId: string; status: StudyStatus }
  | { type: 'setNotes'; itemId: string; notes: string }
  | { type: 'setCompared'; itemId: string; value: boolean }
  | { type: 'focusModule'; moduleId: string }
  | { type: 'scheduleReview'; itemId: string; inDays: number }
  | { type: 'cancelReview'; itemId: string }
  | { type: 'answerReview'; reviewId: string; result: ReviewResult }
  | { type: 'revealSolution'; reviewId: string }
  | { type: 'loadDemoReviews'; itemIds: string[] }
  | { type: 'setModuleOrigin'; moduleId: string; origin: ModuleOrigin }
  | { type: 'addModule'; module: Module }
  | { type: 'removeModule'; moduleId: string }
  | { type: 'addItem'; item: StudyItem }
  | { type: 'removeItem'; itemId: string }
  | { type: 'revertStatus'; itemId: string; previous?: StudyRecord }
  | { type: 'revertReview'; previous: Review }
  | { type: 'reset' }

/** Intervalos de demonstração; o produto real terá agendamento adaptável. */
export const REVIEW_INTERVAL_DAYS: Record<ReviewResult, number> = { solo: 7, helped: 2 }

const STORAGE_KEY = 'atlas.state.v1'

export const initialState: AtlasState = {
  version: 1,
  catalogVersion: CATALOG_VERSION,
  records: {},
  reviews: [],
  moduleOrigins: {},
  customModules: [],
  customItems: [],
  settings: {},
}

const now = () => new Date().toISOString()

function patchRecord(state: AtlasState, itemId: string, patch: Partial<StudyRecord>): AtlasState {
  const previous: StudyRecord = state.records[itemId] ?? { itemId, status: 'pending', updatedAt: now() }
  return {
    ...state,
    records: { ...state.records, [itemId]: { ...previous, ...patch, updatedAt: now() } },
  }
}

function withoutItems(state: AtlasState, itemIds: Set<string>): AtlasState {
  const records = Object.fromEntries(Object.entries(state.records).filter(([id]) => !itemIds.has(id)))
  return { ...state, records, reviews: state.reviews.filter((r) => !itemIds.has(r.itemId)) }
}

export function reducer(state: AtlasState, action: Action): AtlasState {
  switch (action.type) {
    case 'setStatus': {
      const next = patchRecord(state, action.itemId, {
        status: action.status,
        completedAt: action.status === 'done' ? now() : undefined,
      })
      return { ...next, focusModuleId: action.moduleId }
    }
    case 'setNotes':
      return patchRecord(state, action.itemId, { notes: action.notes })
    case 'setCompared':
      return patchRecord(state, action.itemId, { comparedWithTeacher: action.value })
    case 'focusModule':
      return state.focusModuleId === action.moduleId ? state : { ...state, focusModuleId: action.moduleId }
    case 'scheduleReview': {
      const dueAt = addDays(startOfDay(), action.inDays).toISOString()
      const existing = state.reviews.find((r) => r.itemId === action.itemId)
      if (existing) {
        return {
          ...state,
          reviews: state.reviews.map((r) => (r === existing ? { ...r, dueAt, demo: false } : r)),
        }
      }
      return { ...state, reviews: [...state.reviews, { id: uid('rv'), itemId: action.itemId, dueAt }] }
    }
    case 'cancelReview':
      return { ...state, reviews: state.reviews.filter((r) => r.itemId !== action.itemId) }
    case 'answerReview':
      return {
        ...state,
        reviews: state.reviews.map((r) =>
          r.id === action.reviewId
            ? {
                ...r,
                result: action.result,
                reviewedAt: now(),
                solutionViewed: false,
                dueAt: addDays(startOfDay(), REVIEW_INTERVAL_DAYS[action.result]).toISOString(),
              }
            : r,
        ),
      }
    case 'revealSolution':
      return {
        ...state,
        reviews: state.reviews.map((r) => (r.id === action.reviewId ? { ...r, solutionViewed: true } : r)),
      }
    case 'loadDemoReviews': {
      const present = new Set(state.reviews.map((r) => r.itemId))
      const added: Review[] = action.itemIds
        .filter((id) => !present.has(id))
        .map((itemId) => ({ id: uid('rv'), itemId, dueAt: now(), demo: true }))
      return added.length ? { ...state, reviews: [...state.reviews, ...added] } : state
    }
    case 'setModuleOrigin':
      return { ...state, moduleOrigins: { ...state.moduleOrigins, [action.moduleId]: action.origin } }
    case 'addModule':
      return { ...state, customModules: [...state.customModules, action.module] }
    case 'removeModule': {
      const itemIds = new Set(state.customItems.filter((i) => i.moduleId === action.moduleId).map((i) => i.id))
      const next = withoutItems(state, itemIds)
      return {
        ...next,
        customModules: next.customModules.filter((m) => m.id !== action.moduleId),
        customItems: next.customItems.filter((i) => i.moduleId !== action.moduleId),
        focusModuleId: next.focusModuleId === action.moduleId ? undefined : next.focusModuleId,
      }
    }
    case 'addItem':
      return { ...state, customItems: [...state.customItems, action.item] }
    case 'removeItem': {
      const next = withoutItems(state, new Set([action.itemId]))
      return { ...next, customItems: next.customItems.filter((i) => i.id !== action.itemId) }
    }
    // Desfazer: inverte só o que a ação mudou, sem apagar o que outra aba gravou nesse meio-tempo
    case 'revertStatus':
      return patchRecord(state, action.itemId, {
        status: action.previous?.status ?? 'pending',
        completedAt: action.previous?.completedAt,
      })
    case 'revertReview': {
      const { id, dueAt, result, reviewedAt, solutionViewed } = action.previous
      return {
        ...state,
        reviews: state.reviews.map((r) => (r.id === id ? { ...r, dueAt, result, reviewedAt, solutionViewed } : r)),
      }
    }
    case 'reset':
      return initialState
  }
}

// ── Persistência local ────────────────────────────────────────────────────

function load(): AtlasState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return initialState
    const parsed = JSON.parse(raw) as Partial<AtlasState>
    if (parsed?.version !== 1) return initialState
    const loaded: AtlasState = { ...initialState, ...parsed, catalogVersion: parsed.catalogVersion }
    const migrated = migrateCatalogIds(loaded, catalogItems)
    // grava já migrado, para a migração não rodar de novo sobre dados mais novos
    if (migrated !== loaded) persist(migrated)
    return migrated
  } catch {
    return initialState
  }
}

function persist(state: AtlasState) {
  try {
    if (state === initialState) localStorage.removeItem(STORAGE_KEY)
    else localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
    // modo privado ou cota cheia: o app segue funcionando em memória
  }
}

let state: AtlasState = load()
const listeners = new Set<() => void>()

function emit() {
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function getState(): AtlasState {
  return state
}

export function dispatch(action: Action) {
  const next = reducer(state, action)
  if (next === state) return
  state = next
  persist(state)
  emit()
}

// mantém abas abertas em sincronia
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY) return
    state = load()
    emit()
  })
}

export function useAtlasState(): AtlasState {
  return useSyncExternalStore(subscribe, getState)
}
