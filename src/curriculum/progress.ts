import { addDaysToKey, daysBetween, toDateKey, weekStartOf } from '../lib/dateKey'
import type { Band, SkillEvidence } from './evidence'
import { attemptMeaning, OLYMPIC_BANDS, type Attempt, type AttemptMeaning, type OlympicProblem, type OlympicProblemV2 } from './olympic'

/*
 * Progresso do treino olímpico — funções puras sobre o que o app já guarda.
 *
 * Nada aqui é fonte de dados nova: as contas saem das tentativas registradas (PR-P1),
 * da classificação do banco (faixa, habilidade principal e tempo estimado) e da
 * evidência por faixa (PR-P2). É só leitura: nenhuma regra de treino mora aqui.
 *
 * Convenções, iguais às da evidência:
 *   • o dia é o de calendário, no fuso local; a semana vai de segunda a domingo;
 *   • "resolvido sozinho" é a 1ª tentativa de um problema (inédito), sem ajuda;
 *   • por habilidade, a tentativa conta para a habilidade principal do problema. O
 *     problema sem classificação (pessoal, "a reclassificar") conta para as habilidades
 *     cadastradas nele e não tem faixa.
 *
 * Tempo: o app ainda não cronometra. Vale o tempo registrado na tentativa quando
 * existe; senão, o tempo estimado na classificação do problema. Por isso a tela diz
 * "estimado".
 */

/** Do melhor para o pior: é a ordem das colunas empilhadas, de baixo para cima. */
export const MEANING_ORDER = ['independente', 'estrategia', 'apoio', 'sem-evidencia'] as const satisfies readonly AttemptMeaning[]

export const MEANING_LABEL: Record<AttemptMeaning, string> = {
  independente: 'Resolvi sozinho',
  estrategia: 'Achei o caminho',
  apoio: 'Com apoio',
  'sem-evidencia': 'Não soube começar',
}

/** Semanas que os gráficos mostram, contando a atual. */
export const PROGRESS_WEEKS = 12

/** O que o progresso precisa da classificação v2 de um problema. */
export type ProgressClassification = Pick<OlympicProblemV2, 'id' | 'mainSkill' | 'band' | 'minutes'>

export type MeaningCounts = Record<AttemptMeaning, number>

/** Uma tentativa, já situada no calendário e na classificação. */
export interface ProgressEntry {
  attempt: Attempt
  /** dia de calendário (AAAA-MM-DD), no fuso local */
  day: string
  meaning: AttemptMeaning
  /** primeira tentativa registrada deste problema */
  first: boolean
  /** inédito resolvido sozinho, sem ajuda */
  solo: boolean
  band?: Band
  /** habilidades em que a tentativa conta: a principal, ou as cadastradas se não há classificação */
  skills: string[]
  /** minutos da tentativa (registrados ou estimados); 0 quando não há como saber */
  minutes: number
  /** os minutos vieram do registro da tentativa, não da estimativa */
  measured: boolean
}

/** Contas de um período (um dia ou uma semana). */
export interface PeriodCount {
  /** o dia, ou a segunda-feira da semana */
  start: string
  attempts: number
  byMeaning: MeaningCounts
  /** inéditos resolvidos sozinho */
  solo: number
  minutes: number
}

export interface WeekSummary {
  attempts: number
  solo: number
  /** dias com pelo menos uma tentativa */
  days: number
  minutes: number
}

export interface ProgressTotals {
  attempts: number
  /** problemas diferentes tentados */
  problems: number
  /** inéditos resolvidos sozinho */
  solo: number
  /** dias com pelo menos uma tentativa */
  activeDays: number
  minutes: number
  /** tentativas com minutos registrados (as outras usam a estimativa) */
  measuredAttempts: number
  /** dia da primeira e da última tentativa */
  first?: string
  last?: string
  week: WeekSummary
  previousWeek: WeekSummary
}

export interface BandTotals {
  band: Band
  attempts: number
  problems: number
  solo: number
  minutes: number
}

export interface Conquest {
  skillId: string
  band: Band
  /** quando os critérios da faixa foram cumpridos (ISO) */
  at: string
  day: string
  /** a faixa está "a revalidar" hoje (a conquista continua valendo) */
  revalidate: boolean
}

export interface SkillProgress {
  skillId: string
  attempts: number
  problems: number
  solo: number
  minutes: number
  /** dia da última tentativa */
  last: string
  /** as mesmas semanas dos gráficos, só com as tentativas desta habilidade */
  weeks: Array<{ start: string; attempts: number; solo: number }>
  conquests: Conquest[]
  evidence: SkillEvidence
}

export interface Progress {
  today: string
  totals: ProgressTotals
  /** um por dia, da segunda-feira da 1ª semana mostrada até hoje */
  days: PeriodCount[]
  /** um por semana, da mais antiga à atual */
  weeks: PeriodCount[]
  /** inéditos resolvidos sozinho, acumulado ao fim de cada semana (conta o que veio antes) */
  soloByWeek: Array<{ start: string; total: number }>
  /** as cinco faixas, da mais fácil à mais difícil */
  bands: BandTotals[]
  /** tentativas em problemas sem faixa (pessoais, a reclassificar) */
  unclassified: Omit<BandTotals, 'band'>
  /** faixas conquistadas, da mais antiga à mais recente */
  conquests: Conquest[]
  /** habilidades com tentativa, da trabalhada mais recentemente à mais antiga */
  skills: SkillProgress[]
}

export interface ProgressInput {
  attempts: Attempt[]
  /** todos os problemas (banco e pessoais): as habilidades de quem não tem classificação */
  problems: Array<Pick<OlympicProblem, 'id' | 'skills'>>
  classifications: ProgressClassification[]
  /** evidência por faixa de cada habilidade (`buildEvidence`) */
  evidence: Map<string, SkillEvidence>
  /** habilidades, na ordem do currículo (desempate da lista) */
  skillIds: string[]
  now: Date
  /** semanas mostradas, contando a atual */
  weeks?: number
}

const emptyMeanings = (): MeaningCounts => ({ independente: 0, estrategia: 0, apoio: 0, 'sem-evidencia': 0 })

const emptyPeriod = (start: string): PeriodCount => ({ start, attempts: 0, byMeaning: emptyMeanings(), solo: 0, minutes: 0 })

function addTo(period: PeriodCount, entry: ProgressEntry) {
  period.attempts += 1
  period.byMeaning[entry.meaning] += 1
  period.minutes += entry.minutes
  if (entry.solo) period.solo += 1
}

/**
 * As tentativas em ordem cronológica, cada uma com o dia, o sentido (D2), a faixa e o
 * tempo. Tentativa com data ilegível fica de fora, como na evidência.
 */
export function progressEntries(input: Pick<ProgressInput, 'attempts' | 'problems' | 'classifications'>): ProgressEntry[] {
  const classificationById = new Map(input.classifications.map((c) => [c.id, c]))
  const skillsById = new Map(input.problems.map((p) => [p.id, p.skills]))
  const seen = new Set<string>()
  return input.attempts
    .map((attempt, index) => ({ attempt, index, time: Date.parse(attempt.at) }))
    .filter((x) => Number.isFinite(x.time))
    .sort((a, b) => a.time - b.time || a.index - b.index)
    .map(({ attempt, time }) => {
      const classification = classificationById.get(attempt.problemId)
      const first = !seen.has(attempt.problemId)
      seen.add(attempt.problemId)
      const meaning = attemptMeaning(attempt)
      const measured = attempt.minutes !== undefined
      return {
        attempt,
        day: toDateKey(new Date(time)),
        meaning,
        first,
        solo: first && meaning === 'independente',
        ...(classification && { band: classification.band }),
        skills: classification ? [classification.mainSkill] : [...new Set(skillsById.get(attempt.problemId) ?? [])],
        minutes: attempt.minutes ?? classification?.minutes ?? 0,
        measured,
      }
    })
}

/** Um período por dia, de `from` até `to` (os dois incluídos), com zero onde não houve tentativa. */
export function countByDay(entries: ProgressEntry[], from: string, to: string): PeriodCount[] {
  const days: PeriodCount[] = []
  for (let key = from; key <= to; key = addDaysToKey(key, 1)) days.push(emptyPeriod(key))
  for (const entry of entries) {
    const index = daysBetween(from, entry.day)
    if (index >= 0 && index < days.length) addTo(days[index], entry)
  }
  return days
}

/** Segunda-feira da 1ª das `weeks` semanas que terminam na semana de `today`. */
export const firstWeekStart = (today: string, weeks: number) => addDaysToKey(weekStartOf(today), -7 * (weeks - 1))

/** Um período por semana (segunda a domingo): as últimas `weeks`, contando a de `today`. */
export function countByWeek(entries: ProgressEntry[], today: string, weeks: number): PeriodCount[] {
  const from = firstWeekStart(today, weeks)
  const list = Array.from({ length: weeks }, (_, i) => emptyPeriod(addDaysToKey(from, 7 * i)))
  for (const entry of entries) {
    const index = Math.floor(daysBetween(from, entry.day) / 7)
    // o que tem data depois de hoje (relógio de outro aparelho adiantado) fica fora das semanas
    if (index >= 0 && index < weeks && entry.day <= today) addTo(list[index], entry)
  }
  return list
}

function weekSummary(entries: ProgressEntry[], start: string, today: string): WeekSummary {
  const end = addDaysToKey(start, 6)
  const mine = entries.filter((e) => e.day >= start && e.day <= end && e.day <= today)
  return {
    attempts: mine.length,
    solo: mine.filter((e) => e.solo).length,
    days: new Set(mine.map((e) => e.day)).size,
    minutes: mine.reduce((n, e) => n + e.minutes, 0),
  }
}

export function progressTotals(entries: ProgressEntry[], today: string): ProgressTotals {
  const thisWeek = weekStartOf(today)
  return {
    attempts: entries.length,
    problems: new Set(entries.map((e) => e.attempt.problemId)).size,
    solo: entries.filter((e) => e.solo).length,
    activeDays: new Set(entries.map((e) => e.day)).size,
    minutes: entries.reduce((n, e) => n + e.minutes, 0),
    measuredAttempts: entries.filter((e) => e.measured).length,
    ...(entries.length && { first: entries[0].day, last: entries.at(-1)!.day }),
    week: weekSummary(entries, thisWeek, today),
    previousWeek: weekSummary(entries, addDaysToKey(thisWeek, -7), today),
  }
}

const bandTotals = (entries: ProgressEntry[]): Omit<BandTotals, 'band'> => ({
  attempts: entries.length,
  problems: new Set(entries.map((e) => e.attempt.problemId)).size,
  solo: entries.filter((e) => e.solo).length,
  minutes: entries.reduce((n, e) => n + e.minutes, 0),
})

/** Tentativas, problemas e tempo em cada faixa; à parte, o que não tem faixa. */
export function countByBand(entries: ProgressEntry[]): { bands: BandTotals[]; unclassified: Omit<BandTotals, 'band'> } {
  return {
    bands: OLYMPIC_BANDS.map((band) => ({ band, ...bandTotals(entries.filter((e) => e.band === band)) })),
    unclassified: bandTotals(entries.filter((e) => !e.band)),
  }
}

/** As faixas conquistadas, em ordem de data. Vêm da evidência: nenhuma regra é refeita aqui. */
export function conquestsOf(evidence: Map<string, SkillEvidence>, skillIds: string[]): Conquest[] {
  const list: Conquest[] = []
  for (const skillId of skillIds) {
    for (const b of evidence.get(skillId)?.bands ?? []) {
      if (!b.conqueredAt) continue
      list.push({ skillId, band: b.band, at: b.conqueredAt, day: toDateKey(new Date(b.conqueredAt)), revalidate: !!b.revalidate })
    }
  }
  // sort é estável: no mesmo instante, vale a ordem do currículo e, dentro dela, a das faixas
  return list.sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
}

/** "45 min", "2 h", "2 h 15 min". */
export function durationLabel(minutes: number): string {
  const total = Math.max(0, Math.round(minutes))
  const hours = Math.floor(total / 60)
  const rest = total % 60
  if (!hours) return `${rest} min`
  return rest ? `${hours} h ${rest} min` : `${hours} h`
}

/** Para onde o espaço é curto: "45 min", "2h", "11h33". */
export function durationShort(minutes: number): string {
  const total = Math.max(0, Math.round(minutes))
  const hours = Math.floor(total / 60)
  const rest = total % 60
  if (!hours) return `${rest} min`
  return rest ? `${hours}h${String(rest).padStart(2, '0')}` : `${hours}h`
}

/** O progresso inteiro, derivado do histórico de tentativas e da evidência por faixa. */
export function buildProgress(input: ProgressInput): Progress {
  const weeks = input.weeks ?? PROGRESS_WEEKS
  const today = toDateKey(input.now)
  const entries = progressEntries(input)
  const from = firstWeekStart(today, weeks)
  const byWeek = countByWeek(entries, today, weeks)

  // acumulado: o que já estava resolvido antes da 1ª semana mostrada entra como base
  let total = entries.filter((e) => e.solo && e.day < from).length
  const soloByWeek = byWeek.map((week) => ({ start: week.start, total: (total += week.solo) }))

  const conquests = conquestsOf(input.evidence, input.skillIds)
  const order = new Map(input.skillIds.map((id, index) => [id, index]))
  const bySkill = new Map<string, ProgressEntry[]>()
  for (const entry of entries) {
    for (const skillId of entry.skills) {
      const list = bySkill.get(skillId)
      if (list) list.push(entry)
      else bySkill.set(skillId, [entry])
    }
  }
  const skills: SkillProgress[] = []
  for (const [skillId, mine] of bySkill) {
    const evidence = input.evidence.get(skillId)
    // habilidade que saiu do currículo: as tentativas seguem nos totais, sem linha própria
    if (!evidence) continue
    skills.push({
      skillId,
      ...bandTotals(mine),
      last: mine.at(-1)!.day,
      weeks: countByWeek(mine, today, weeks).map(({ start, attempts, solo }) => ({ start, attempts, solo })),
      conquests: conquests.filter((c) => c.skillId === skillId),
      evidence,
    })
  }
  skills.sort((a, b) => b.last.localeCompare(a.last) || b.attempts - a.attempts || order.get(a.skillId)! - order.get(b.skillId)!)

  return {
    today,
    totals: progressTotals(entries, today),
    days: countByDay(entries, from, today),
    weeks: byWeek,
    soloByWeek,
    ...countByBand(entries),
    conquests,
    skills,
  }
}
