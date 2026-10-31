import { useSyncExternalStore } from 'react'
import type { PlannerPreferences } from '../planner/types'
import type { KeyValueStorage } from './examStore'
import { deviceClock } from './sync/device'
import { publishedEdits } from './sync/history'
import { observeVersions, readVersions, settingsToItems, stampVersions, versionsOnLoad, withVersions, SYNC_FIELD, type ItemVersions } from './sync/items'

/**
 * Preferências que você ajusta no app. Chave própria: "Apagar progresso de
 * matemática" não mexe nelas, e a agenda também não.
 */
export const SETTINGS_STORAGE_KEY = 'atlas.settings.v1'

export type AdjustablePreference = 'dailyMinutes' | 'schoolDailyMinutes' | 'schoolWindowDays'

export interface SettingsState {
  version: 1
  planner: Partial<Pick<PlannerPreferences, AdjustablePreference>>
}

export const initialSettings: SettingsState = { version: 1, planner: {} }

/** Valores aceitos. Fora disso, o valor salvo é ignorado e vale o padrão. */
export const PREFERENCE_LIMITS: Record<AdjustablePreference, { min: number; max: number }> = {
  dailyMinutes: { min: 60, max: 300 },
  schoolDailyMinutes: { min: 0, max: 120 },
  schoolWindowDays: { min: 2, max: 21 },
}

const KEYS = Object.keys(PREFERENCE_LIMITS) as AdjustablePreference[]

const valid = (key: AdjustablePreference, value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= PREFERENCE_LIMITS[key].min && value <= PREFERENCE_LIMITS[key].max

export function sanitizeSettings(raw: unknown): SettingsState {
  const planner = (raw as { version?: unknown; planner?: unknown } | null)?.planner
  if ((raw as { version?: unknown } | null)?.version !== 1 || typeof planner !== 'object' || planner === null) return initialSettings
  const kept: SettingsState['planner'] = {}
  for (const key of KEYS) {
    const value = (planner as Record<string, unknown>)[key]
    if (valid(key, value)) kept[key] = value
  }
  return { version: 1, planner: kept }
}

export type SettingsAction =
  | { type: 'setPreference'; key: AdjustablePreference; value: number }
  | { type: 'resetPreference'; key: AdjustablePreference }

export function settingsReducer(state: SettingsState, action: SettingsAction): SettingsState {
  switch (action.type) {
    case 'setPreference':
      if (!valid(action.key, action.value) || state.planner[action.key] === action.value) return state
      return { ...state, planner: { ...state.planner, [action.key]: action.value } }
    case 'resetPreference': {
      if (!(action.key in state.planner)) return state
      const planner = { ...state.planner }
      delete planner[action.key]
      return { ...state, planner }
    }
  }
}

export interface SettingsStore {
  getState(): SettingsState
  dispatch(action: SettingsAction): void
  subscribe(listener: () => void): () => void
  reload(): void
}

export function createSettingsStore(storage: KeyValueStorage | undefined): SettingsStore {
  const listeners = new Set<() => void>()
  const clock = deviceClock(storage)
  const published = publishedEdits(storage)
  const load = (): { state: SettingsState; versions: ItemVersions | undefined } => {
    try {
      const raw = storage?.getItem(SETTINGS_STORAGE_KEY)
      if (!raw) return { state: initialSettings, versions: {} }
      const parsed: unknown = JSON.parse(raw)
      const state = sanitizeSettings(parsed)
      return { state, versions: state === initialSettings ? {} : readVersions((parsed as Record<string, unknown>)[SYNC_FIELD]) }
    } catch {
      return { state: initialSettings, versions: {} }
    }
  }
  const save = () => {
    try {
      storage?.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(withVersions(state, versions)))
    } catch {
      // modo privado ou cota cheia: segue em memória
    }
  }
  // Ao abrir, confere as versões e grava a migração. Ao reler (outra aba gravou), usa as
  // versões que vieram com o estado, ou as de memória se a outra aba gravou sem elas.
  const opened = load()
  let state = opened.state
  let versions = versionsOnLoad('settings', opened.versions, settingsToItems(state), clock, published)
  if (versions !== opened.versions) save()
  const emit = () => listeners.forEach((listener) => listener())
  return {
    getState: () => state,
    dispatch(action) {
      const next = settingsReducer(state, action)
      if (next === state) return
      versions = stampVersions(versions, settingsToItems(next), clock, published)
      state = next
      save()
      emit()
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    reload() {
      const loaded = load()
      state = loaded.state
      versions = loaded.versions ?? versions
      observeVersions(versions, clock)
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

export const settingsStore = createSettingsStore(browserStorage())
export const dispatchSettings = settingsStore.dispatch

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === SETTINGS_STORAGE_KEY) settingsStore.reload()
  })
}

/** Preferências do planejamento que você mudou (o resto segue o padrão do motor). */
export function usePlannerPreferences(): SettingsState['planner'] {
  return useSyncExternalStore(settingsStore.subscribe, settingsStore.getState).planner
}
