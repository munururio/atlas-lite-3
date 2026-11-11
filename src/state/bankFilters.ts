import type { OlympicProblem, OlympicProblemV2 } from '../curriculum/olympic'

export const sourceKey = (source: string) => source.trim().toLocaleLowerCase('pt-BR')
export interface BankFilters { source: string; band: string; technique: string; type: string }
export function matchesBankFilters(problem: OlympicProblem, classification: OlympicProblemV2 | undefined, filters: BankFilters) {
  return (!filters.source || sourceKey(problem.source.competition) === filters.source)
    // Pessoais não têm faixa/tipo v2: esses dois filtros só se aplicam à seleção Atlas.
    && (problem.origin === 'pessoal' || ((!filters.band || classification?.band === filters.band) && (!filters.type || classification?.type === filters.type)))
    && (!filters.technique || (classification?.solutionTechniques ?? problem.techniques ?? []).some(t => t === filters.technique))
}
