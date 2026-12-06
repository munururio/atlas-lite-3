import { describe, expect, it } from 'vitest'
import { catalogItems } from '../data/courseCatalog'
import type { StudyRecord } from '../data/types'
import { migrateCatalogIds } from './migrations'
import { initialState, type AtlasState } from './store'

const at = '2026-10-01T10:00:00.000Z'
const record = (itemId: string, status: StudyRecord['status'], extra: Partial<StudyRecord> = {}): StudyRecord => ({
  itemId,
  status,
  updatedAt: at,
  completedAt: status === 'done' ? at : undefined,
  ...extra,
})
/** Progresso como a v0.1/v0.2 gravava: ids posicionais, sem catalogVersion. */
const legacy = (patch: Partial<AtlasState>): AtlasState => ({ ...initialState, catalogVersion: undefined, ...patch })

describe('migração do progresso salvo', () => {

  it('não mexe no que você criou nem roda duas vezes', () => {
    const custom = record('i-abc', 'done')
    const state = legacy({
      records: { 'i-abc': custom },
      customModules: [{ id: 'm-x', code: 'C01', title: 'Extra', areaId: 'cp', origin: 'complement', prerequisites: [], custom: true }],
      customItems: [{ id: 'i-abc', moduleId: 'm-x', title: 'Aula extra', type: 'lesson', custom: true }],
      moduleOrigins: { 'mod-2': 'catalog' },
    })
    const once = migrateCatalogIds(state, catalogItems)
    expect(once.records['i-abc']).toBe(custom)
    expect(once.customItems).toBe(state.customItems)
    expect(once.moduleOrigins).toEqual({ 'mod-2': 'catalog' })
    expect(migrateCatalogIds(once, catalogItems)).toBe(once)
    expect(migrateCatalogIds(initialState, catalogItems)).toBe(initialState)
  })
})
