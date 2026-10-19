import { afterEach, describe, expect, it, vi } from 'vitest'
import { catalogItems } from '../data/courseCatalog'
import type { StudyRecord } from '../data/types'
import { LEGACY_ITEM_COUNT, legacyItemMap } from './legacyIds'
import { CATALOG_VERSION, migrateCatalogIds } from './migrations'
import { initialState, type AtlasState } from './store'

const map = legacyItemMap(catalogItems)
const byId = new Map(catalogItems.map((item) => [item.id, item]))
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

describe('mapa de ids antigos → catálogo do curso', () => {
  it('todos os 76 ids do catálogo de demonstração têm destino no catálogo novo', () => {
    expect(LEGACY_ITEM_COUNT).toBe(76)
    expect(map.size).toBe(76)
    for (const target of map.values()) expect(byId.has(target), target).toBe(true)
  })

  it('cada id antigo vai para a mesma atividade (título e ocorrência)', () => {
    expect(map.get('mod-1-01')).toBe('mod-1.aula-3')
    expect(map.get('mod-2-06')).toBe('mod-2.exemplo-02')
    expect(map.get('mod-3-02')).toBe('mod-3.exemplo-01')
    expect(map.get('mod-3-06')).toBe('mod-3.exemplo-01.2')
    expect(map.get('mod-9-02')).toBe('mod-9.exemplos')
    expect(map.get('mod-9-05')).toBe('mod-9.exemplos.2')
  })

  it('questões de Embasamento vão para a lista que as contém', () => {
    for (const id of ['mod-1-14', 'mod-1-15', 'mod-1-16']) expect(map.get(id)).toBe('mod-1.lista-1')
  })
})

describe('migração do progresso salvo', () => {
  it('leva registros, notas e revisões para os ids novos', () => {
    const migrated = migrateCatalogIds(
      legacy({
        records: { 'mod-1-01': record('mod-1-01', 'done', { notes: 'ok', comparedWithTeacher: true }), 'mod-2-06': record('mod-2-06', 'in_progress') },
        reviews: [{ id: 'r1', itemId: 'mod-2-06', dueAt: at }],
        focusModuleId: 'mod-2',
      }),
      catalogItems,
    )
    expect(migrated.catalogVersion).toBe(CATALOG_VERSION)
    expect(migrated.records['mod-1.aula-3']).toMatchObject({ status: 'done', notes: 'ok', comparedWithTeacher: true, completedAt: at })
    expect(migrated.records['mod-2.exemplo-02']).toMatchObject({ itemId: 'mod-2.exemplo-02', status: 'in_progress' })
    expect(migrated.records['mod-1-01']).toBeUndefined()
    expect(migrated.reviews).toEqual([{ id: 'r1', itemId: 'mod-2.exemplo-02', dueAt: at }])
    expect(migrated.focusModuleId).toBe('mod-2')
  })

  it('lista só fica concluída se todas as questões antigas estavam concluídas', () => {
    const all = migrateCatalogIds(
      legacy({ records: Object.fromEntries(['mod-1-14', 'mod-1-15', 'mod-1-16'].map((id) => [id, record(id, 'done', { notes: `n${id}` })])) }),
      catalogItems,
    )
    expect(all.records['mod-1.lista-1']).toMatchObject({ status: 'done', notes: 'nmod-1-14\nnmod-1-15\nnmod-1-16' })

    const some = migrateCatalogIds(legacy({ records: { 'mod-1-14': record('mod-1-14', 'done'), 'mod-1-15': record('mod-1-15', 'done') } }), catalogItems)
    expect(some.records['mod-1.lista-1']).toMatchObject({ status: 'in_progress', completedAt: undefined })
  })

  it('duas revisões que viram a mesma atividade ficam uma só (a que vence antes)', () => {
    const migrated = migrateCatalogIds(
      legacy({
        reviews: [
          { id: 'b', itemId: 'mod-1-15', dueAt: '2026-10-09T00:00:00.000Z' },
          { id: 'a', itemId: 'mod-1-14', dueAt: '2026-10-05T00:00:00.000Z' },
        ],
      }),
      catalogItems,
    )
    expect(migrated.reviews).toEqual([{ id: 'a', itemId: 'mod-1.lista-1', dueAt: '2026-10-05T00:00:00.000Z' }])
  })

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

describe('aba antiga (v0.2) aberta durante a atualização', () => {
  it('registro novo gravado pela aba antiga com id antigo também é migrado', () => {
    const migrated = migrateCatalogIds(legacy({ records: { 'mod-1-01': record('mod-1-01', 'done') } }), catalogItems)
    // a aba antiga relê o estado migrado (com catalogVersion 2) e grava um id antigo
    const mixed: AtlasState = { ...migrated, records: { ...migrated.records, 'mod-1-02': record('mod-1-02', 'done', { notes: 'da aba antiga' }) } }
    const again = migrateCatalogIds(mixed, catalogItems)
    expect(again.records['mod-1.aula-4']).toMatchObject({ status: 'done', notes: 'da aba antiga' })
    expect(again.records['mod-1-02']).toBeUndefined()
    expect(again.records['mod-1.aula-3']?.status).toBe('done')
  })

  it('quando os dois existem, vale o registro mais recente', () => {
    const newer = { ...record('mod-1.aula-3', 'in_progress'), updatedAt: '2026-10-05T10:00:00.000Z' }
    const stale = { ...record('mod-1-01', 'done'), updatedAt: '2026-10-01T10:00:00.000Z' }
    const fresh = { ...record('mod-1-01', 'pending', { notes: 'nova nota' }), updatedAt: '2026-10-09T10:00:00.000Z' }
    const base = { ...initialState, records: { 'mod-1.aula-3': newer } }
    expect(migrateCatalogIds({ ...base, records: { ...base.records, 'mod-1-01': stale } }, catalogItems).records['mod-1.aula-3']).toEqual(newer)
    expect(migrateCatalogIds({ ...base, records: { ...base.records, 'mod-1-01': fresh } }, catalogItems).records['mod-1.aula-3']).toMatchObject({
      itemId: 'mod-1.aula-3',
      status: 'pending',
      notes: 'nova nota',
    })
  })

  it('revisão gravada com id antigo depois da migração também vai para o id novo', () => {
    const state: AtlasState = { ...initialState, reviews: [{ id: 'r', itemId: 'mod-2-06', dueAt: at }] }
    expect(migrateCatalogIds(state, catalogItems).reviews).toEqual([{ id: 'r', itemId: 'mod-2.exemplo-02', dueAt: at }])
  })
})

describe('abrir o app com progresso da v0.2', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  it('carrega já nos ids novos e grava a versão migrada (mantendo version: 1)', async () => {
    const data = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
    })
    data.set('atlas.state.v1', JSON.stringify(legacy({ records: { 'mod-1-01': record('mod-1-01', 'done') } })))
    vi.resetModules()
    const { getState } = await import('./store')
    expect(getState().records['mod-1.aula-3']?.status).toBe('done')
    const saved = JSON.parse(data.get('atlas.state.v1')!)
    expect(saved).toMatchObject({ version: 1, catalogVersion: CATALOG_VERSION })
    expect(saved.records['mod-1-01']).toBeUndefined()
  })
})
