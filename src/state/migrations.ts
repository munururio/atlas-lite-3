import type { Review, StudyItem, StudyRecord } from '../data/types'
import { legacyItemMap } from './legacyIds'
import type { AtlasState } from './store'

/**
 * Versão dos ids do catálogo no progresso salvo.
 *  ausente → ids posicionais do catálogo de demonstração (v0.1/v0.2)
 *  2       → ids estáveis do catálogo do curso (v0.3)
 * Fica separada de `version` para que uma aba antiga aberta durante a
 * atualização continue lendo (e não apagando) o progresso.
 */
export const CATALOG_VERSION = 2

/** Junta registros antigos que viraram um só item (ex.: questões → uma lista). */
function mergeRecords(itemId: string, records: StudyRecord[], expected: number): StudyRecord {
  const latest = (values: Array<string | undefined>) => values.filter(Boolean).sort().at(-1)
  const allDone = records.length === expected && records.every((r) => r.status === 'done')
  const anyProgress = records.some((r) => r.status !== 'pending')
  const notes = [...new Set(records.map((r) => r.notes?.trim()).filter(Boolean))].join('\n')
  return {
    itemId,
    status: allDone ? 'done' : anyProgress ? 'in_progress' : 'pending',
    completedAt: allDone ? latest(records.map((r) => r.completedAt)) : undefined,
    notes: notes || undefined,
    comparedWithTeacher: records.some((r) => r.comparedWithTeacher) || undefined,
    updatedAt: latest(records.map((r) => r.updatedAt)) ?? new Date().toISOString(),
  }
}

/**
 * Leva o progresso salvo com ids antigos para os ids do catálogo atual. Idempotente.
 * Roda sempre que sobrar algum id antigo — inclusive gravado por uma aba da v0.2
 * que continuou aberta depois da atualização.
 */
export function migrateCatalogIds(state: AtlasState, items: StudyItem[]): AtlasState {
  const map = legacyItemMap(items)
  const hasLegacy = Object.keys(state.records).some((id) => map.has(id)) || state.reviews.some((r) => map.has(r.itemId))
  if (state.catalogVersion === CATALOG_VERSION && !hasLegacy) return state
  const byId = new Map(items.map((item) => [item.id, item]))

  const records: Record<string, StudyRecord> = {}
  const grouped = new Map<string, StudyRecord[]>()
  for (const [id, record] of Object.entries(state.records)) {
    const target = map.get(id)
    if (target) grouped.set(target, [...(grouped.get(target) ?? []), record])
    else records[id] = record // atividades criadas por você e qualquer id desconhecido ficam como estão
  }
  for (const [target, list] of grouped) {
    const merged = mergeRecords(target, list, byId.get(target)?.questions?.length ?? 1)
    const existing = records[target]
    // os dois existem (aba antiga gravou depois da migração): vale o mais recente
    records[target] = existing && existing.updatedAt >= merged.updatedAt ? existing : merged
  }

  // uma revisão por atividade: se duas antigas viraram a mesma, fica a que vence antes
  const reviews: Review[] = []
  for (const review of [...state.reviews].sort((a, b) => a.dueAt.localeCompare(b.dueAt))) {
    const itemId = map.get(review.itemId) ?? review.itemId
    if (!reviews.some((r) => r.itemId === itemId)) reviews.push({ ...review, itemId })
  }

  return { ...state, records, reviews, catalogVersion: CATALOG_VERSION }
}
