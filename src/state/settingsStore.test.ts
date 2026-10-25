import { describe, expect, it } from 'vitest'
import type { KeyValueStorage } from './examStore'
import { createSettingsStore, initialSettings, sanitizeSettings, SETTINGS_STORAGE_KEY, settingsReducer } from './settingsStore'
import { DEVICE_STORAGE_KEY } from './sync/device'

class MemoryStorage implements KeyValueStorage {
  data = new Map<string, string>()
  getItem(key: string) {
    return this.data.get(key) ?? null
  }
  setItem(key: string, value: string) {
    this.data.set(key, value)
  }
  removeItem(key: string) {
    this.data.delete(key)
  }
}

describe('preferências do planejamento', () => {
  it('ajustar e voltar ao padrão', () => {
    const set = settingsReducer(initialSettings, { type: 'setPreference', key: 'schoolWindowDays', value: 10 })
    expect(set.planner).toEqual({ schoolWindowDays: 10 })
    expect(settingsReducer(set, { type: 'resetPreference', key: 'schoolWindowDays' }).planner).toEqual({})
  })

  it('valor fora dos limites é recusado, não "consertado"', () => {
    expect(settingsReducer(initialSettings, { type: 'setPreference', key: 'dailyMinutes', value: 10 })).toBe(initialSettings)
    expect(settingsReducer(initialSettings, { type: 'setPreference', key: 'schoolWindowDays', value: 2.5 })).toBe(initialSettings)
  })

  it('dados salvos quebrados: fica só o que é válido', () => {
    expect(sanitizeSettings({ version: 1, planner: { dailyMinutes: 120, schoolDailyMinutes: -5, schoolWindowDays: '7', other: 3 } })).toEqual({
      version: 1,
      planner: { dailyMinutes: 120 },
    })
    expect(sanitizeSettings(null)).toEqual(initialSettings)
    expect(sanitizeSettings({ version: 2, planner: { dailyMinutes: 120 } })).toEqual(initialSettings)
  })

  it('sobrevive a reabrir o app, numa chave própria', () => {
    const storage = new MemoryStorage()
    createSettingsStore(storage).dispatch({ type: 'setPreference', key: 'schoolDailyMinutes', value: 45 })
    expect(createSettingsStore(storage).getState().planner).toEqual({ schoolDailyMinutes: 45 })
    // além da chave do aparelho (id e relógio das versões, ver sync/device.ts), só a das preferências
    expect([...storage.data.keys()].filter((key) => key !== DEVICE_STORAGE_KEY)).toEqual([SETTINGS_STORAGE_KEY])
  })
})
