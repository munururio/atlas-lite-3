import type { StudyItem } from '../data/types'

/**
 * Ids posicionais da v0.1/v0.2 para os ids estáveis do catálogo.
 * O Atlas Lite não traz catálogo de curso, então o mapa começa vazio.
 */
const LEGACY_TITLES: Record<string, string[]> = {}

const QUESTION = /^Questão (\d+)$/

/** id antigo → id novo. Questões de Embasamento vão para a lista que as contém. */
export function legacyItemMap(items: StudyItem[]): Map<string, string> {
  const map = new Map<string, string>()
  for (const [moduleId, titles] of Object.entries(LEGACY_TITLES)) {
    const moduleItems = items.filter((item) => item.moduleId === moduleId)
    titles.forEach((title, index) => {
      const legacyId = `${moduleId}-${String(index + 1).padStart(2, '0')}`
      const question = QUESTION.exec(title)
      const occurrence = titles.slice(0, index).filter((t) => t === title).length
      const target = question
        ? moduleItems.find((item) => item.questions?.includes(question[1]))
        : moduleItems.filter((item) => item.title === title)[occurrence]
      if (target) map.set(legacyId, target.id)
    })
  }
  return map
}

/** Quantos ids antigos existiam (para conferir que todos foram mapeados). */
export const LEGACY_ITEM_COUNT = Object.values(LEGACY_TITLES).reduce((total, titles) => total + titles.length, 0)
