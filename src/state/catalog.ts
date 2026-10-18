import { useMemo } from 'react'
import { areas, catalogItems, catalogModules } from '../data/courseCatalog'
import type { Area, Module, Review, StudyItem, StudyStatus } from '../data/types'
import { endOfDay } from '../lib/date'
import { useAtlasState, type AtlasState } from './store'

export interface Catalog {
  areas: Area[]
  /** ordem de estudo: ordem original do curso, depois os módulos criados */
  modules: Module[]
  moduleById: Map<string, Module>
  itemsByModule: Map<string, StudyItem[]>
  itemById: Map<string, StudyItem>
}

export function buildCatalog(state: Pick<AtlasState, 'customModules' | 'customItems' | 'moduleOrigins'>): Catalog {
  const modules = [...catalogModules, ...state.customModules].map((m) => {
    const origin = state.moduleOrigins[m.id]
    return origin ? { ...m, origin } : m
  })
  const moduleById = new Map(modules.map((m) => [m.id, m]))
  const itemsByModule = new Map<string, StudyItem[]>()
  const itemById = new Map<string, StudyItem>()
  for (const item of [...catalogItems, ...state.customItems]) {
    if (!moduleById.has(item.moduleId)) continue
    const list = itemsByModule.get(item.moduleId) ?? []
    list.push(item)
    itemsByModule.set(item.moduleId, list)
    itemById.set(item.id, item)
  }
  return { areas, modules, moduleById, itemsByModule, itemById }
}

export function useCatalog(): Catalog {
  const { customModules, customItems, moduleOrigins } = useAtlasState()
  return useMemo(
    () => buildCatalog({ customModules, customItems, moduleOrigins }),
    [customModules, customItems, moduleOrigins],
  )
}

export function statusOf(state: AtlasState, itemId: string): StudyStatus {
  return state.records[itemId]?.status ?? 'pending'
}

export interface Progress {
  total: number
  done: number
  inProgress: number
  /** só existe progresso para mostrar quando houve interação real */
  hasData: boolean
}

export function progressOf(state: AtlasState, items: StudyItem[]): Progress {
  let done = 0
  let inProgress = 0
  for (const item of items) {
    const status = statusOf(state, item.id)
    if (status === 'done') done++
    else if (status === 'in_progress') inProgress++
  }
  return { total: items.length, done, inProgress, hasData: done + inProgress > 0 }
}

/** Primeira atividade não concluída após `afterIndex`, voltando ao início se preciso. */
export function nextPendingIn(state: AtlasState, items: StudyItem[], afterIndex = -1): StudyItem | undefined {
  const ordered = [...items.slice(afterIndex + 1), ...items.slice(0, afterIndex + 1)]
  return ordered.find((item) => statusOf(state, item.id) !== 'done')
}

export interface NextUp {
  module: Module
  item: StudyItem
}

/**
 * Próximas atividades não concluídas, na ordem da trilha: o módulo em foco
 * primeiro (a partir da primeira pendente), depois os módulos seguintes na
 * ordem do curso. Não é um plano do dia — é só a sequência da trilha.
 */
export function upcomingItems(state: AtlasState, catalog: Catalog, limit: number): NextUp[] {
  const start = Math.max(0, catalog.modules.findIndex((m) => m.id === state.focusModuleId))
  const order = [...catalog.modules.slice(start), ...catalog.modules.slice(0, start)]
  const result: NextUp[] = []
  for (const module of order) {
    const items = catalog.itemsByModule.get(module.id) ?? []
    const first = nextPendingIn(state, items)
    if (!first) continue
    // no módulo, segue a ordem a partir da primeira pendente, sem voltar ao início
    for (const item of items.slice(items.indexOf(first))) {
      if (statusOf(state, item.id) === 'done') continue
      result.push({ module, item })
      if (result.length >= limit) return result
    }
  }
  return result
}

/** Próxima atividade: módulo em foco primeiro, depois os seguintes na ordem do curso. */
export function findNextUp(state: AtlasState, catalog: Catalog): NextUp | null {
  return upcomingItems(state, catalog, 1)[0] ?? null
}

export function splitReviews(state: AtlasState, catalog: Catalog): { due: Review[]; upcoming: Review[] } {
  const limit = endOfDay().getTime()
  const valid = state.reviews
    .filter((r) => catalog.itemById.has(r.itemId))
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt))
  return {
    due: valid.filter((r) => new Date(r.dueAt).getTime() <= limit),
    upcoming: valid.filter((r) => new Date(r.dueAt).getTime() > limit),
  }
}
