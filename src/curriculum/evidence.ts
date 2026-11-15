import { daysBetween, toDateKey } from '../lib/dateKey'
import { DECLARED_SHORT, type DeclaredLevel } from './knowledge'
import { attemptMeaning, OLYMPIC_BANDS, type Attempt, type AttemptMeaning, type OlympicProblem, type OlympicProblemV2 } from './olympic'

/*
 * Evidência por faixa (plano D1, D3, D4 e D6) — funções puras sobre o histórico.
 *
 * Em vez de um número por habilidade, o Atlas guarda o que você demonstrou em cada
 * faixa e mostra três medidas separadas:
 *   • capacidade independente — a maior faixa conquistada resolvendo sozinho;
 *   • fronteira com apoio     — a maior faixa, acima dela, em que você resolve com dica
 *                               ou chega perto;
 *   • confiança               — quanta evidência existe, em palavras.
 *
 * Regras que valem em tudo aqui:
 *   • a faixa e a habilidade principal vêm da classificação do banco (schema v2), nunca
 *     da dificuldade antiga, da prova ou da ordem das habilidades. Problema sem
 *     classificação (os pessoais, "a reclassificar") não tem faixa: as tentativas dele
 *     ficam no histórico e são contadas à parte;
 *   • só a habilidade principal conquista. Para as auxiliares, a resolução é evidência
 *     de uso: mostra a ferramenta ativa e renova a manutenção, sem somar para os 3;
 *   • só a 1ª tentativa de um problema conta (problema inédito). Depois dela o problema
 *     já foi visto e a solução oficial fica à vista: uma revanche não é sucesso nem
 *     falha, em nenhuma conta;
 *   • com ajuda (dica 1, dica 2 ou solução) nada é resolução independente;
 *   • nada é rebaixado nem apagado: uma faixa conquistada, no máximo, fica "a revalidar";
 *   • a evidência usa o histórico inteiro. A declaração só marca faixas como
 *     "declaradas" (ponto de partida), e declarar de novo não apaga uma conquista.
 *
 * Os números abaixo são os do plano (decisão G23) e são provisórios: ajustáveis depois
 * do uso real.
 */

export type Band = (typeof OLYMPIC_BANDS)[number]

export const BAND_LABEL: Record<Band, string> = {
  aquecimento: 'Aquecimento',
  solido: 'Sólido',
  forte: 'Forte',
  profundo: 'Profundo',
  extremo: 'Extremo',
}

export type BandState = 'nao-iniciada' | 'em-treino' | 'conquistada' | 'a-revalidar' | 'declarada'

export const BAND_STATE_LABEL: Record<BandState, string> = {
  'nao-iniciada': 'não iniciada',
  'em-treino': 'em treino',
  conquistada: 'conquistada',
  'a-revalidar': 'a revalidar',
  declarada: 'declarada',
}

export type Confidence = 'pouca' | 'alguma' | 'solida'

export const CONFIDENCE_LABEL: Record<Confidence, string> = { pouca: 'pouca', alguma: 'alguma', solida: 'sólida' }

/** Conquista de uma faixa (D3). */
export const CONQUEST = {
  /** problemas diferentes, inéditos, resolvidos sozinho */
  problems: 3,
  /** tipos ou fontes diferentes (técnicas confirmadas também contam) */
  variety: 2,
  /** dias entre o primeiro e o último resolvido */
  gapDays: 7,
  /** últimas tentativas da faixa que entram na taxa */
  window: 6,
  /** fração mínima de "sozinho" ou "achei o caminho" nessa janela: 2/3 */
  rate: [2, 3] as const,
}

/** "A revalidar" (D6). */
export const REVALIDATE = {
  /** falhas seguidas na faixa mais alta conquistada */
  fails: 2,
  /** dias sem tentativa na faixa ou acima */
  idleDays: 120,
  /** sucessos sem ajuda para voltar a "conquistada" */
  successes: 2,
}

/** Confiança "sólida": a conquista reforçada em quantidade, variedade e tempo (D1). */
export const SOLID_CONFIDENCE = { problems: 5, variety: 3, spanDays: 30 }

/** Faixas que cada declaração marca como declaradas (D4). O trabalho começa na seguinte. */
export const DECLARED_BANDS: Record<DeclaredLevel, Band[]> = {
  'nao-estudei': [],
  teoria: [],
  uso: ['aquecimento'],
  domino: ['aquecimento', 'solido'],
}

/**
 * Fim da regra antiga "2 desafios diferentes resolvidos sozinho → dominada" (meia-noite
 * de 16/11/2026 em Brasília, a data deste PR). O que ela deu até aqui vira o selo
 * "dominada (regra antiga), a revalidar"; resoluções a partir daqui só contam por faixa.
 */
export const LEGACY_RULE_END = '2026-11-16T03:00:00.000Z'
const LEGACY_SOLVED = 2

/** O que a evidência precisa da classificação v2 de um problema. */
export type EvidenceClassification = Pick<OlympicProblemV2, 'id' | 'mainSkill' | 'alsoSkills' | 'band' | 'source'> & { type: string }

export interface BandEvidence {
  band: Band
  state: BandState
  /** é a faixa de trabalho: a primeira acima da maior conquistada ou declarada */
  work: boolean
  /** está abaixo da maior faixa conquistada, que já a cobre (D6) */
  covered: boolean
  /** problemas diferentes, inéditos, resolvidos sozinho, com a habilidade como principal */
  solved: number
  /** tipos, fontes e técnicas confirmadas diferentes entre esses resolvidos */
  types: number
  sources: number
  techniques: number
  /** a maior das três: é o que o critério 2 olha */
  variety: number
  /** 0: nenhum resolvido; 1: resolvidos em menos de 7 dias; 2: separados por 7 dias ou mais */
  days: 0 | 1 | 2
  /** as últimas tentativas da faixa (até 6): quantas foram "sozinho" ou "achei o caminho" */
  recent: { good: number; total: number }
  /** todas as tentativas na faixa com a habilidade como principal, revanches incluídas */
  attempts: number
  /** 1ªs tentativas com apoio (dica, solução ou ideia que não fechou): não conquistam */
  supported: number
  /** tentativas em problema já visto: não contam */
  rematches: number
  /** sucessos como habilidade auxiliar: evidência de uso, não de conquista */
  used: number
  conqueredAt?: string
  /** por que está a revalidar, desde quando e quantos sucessos já vieram depois */
  revalidate?: { reason: 'falhas' | 'tempo'; since: string; successes: number }
}

export interface SkillEvidence {
  skillId: string
  /** as cinco faixas, da mais fácil à mais difícil */
  bands: BandEvidence[]
  /** capacidade independente: a maior faixa conquistada (mesmo a revalidar) */
  capacity?: Band
  /** fronteira com apoio: a maior faixa acima da capacidade com dica, ideia ou caminho */
  frontier?: Band
  confidence: Confidence
  /** a primeira faixa acima da maior conquistada ou declarada; ausente depois de Extremo */
  workBand?: Band
  /** sugestão (D4): as 2 primeiras tentativas na faixa de trabalho foram "não soube começar" */
  checkDeclared?: Band
  /** selo da regra antiga: "dominada (regra antiga), a revalidar" */
  legacyMastered?: { at: string }
  /** tentativas em problemas sem faixa (pessoais, a reclassificar) */
  unclassified: number
  /** o "por quê", com as contas */
  reasons: string[]
}

export interface EvidenceInput {
  skillIds: string[]
  /** todos os problemas (banco e pessoais): as habilidades de quem não tem classificação */
  problems: Array<Pick<OlympicProblem, 'id' | 'skills'>>
  /** classificação v2 dos problemas do banco */
  classifications: EvidenceClassification[]
  attempts: Attempt[]
  declared: Record<string, { level: DeclaredLevel; at: string } | undefined>
  /** hoje: só entra no prazo de 120 dias */
  now: Date
}

interface Entry {
  attempt: Attempt
  time: number
  /** dia de calendário, no fuso local */
  day: string
  /** primeira tentativa registrada deste problema (inédito) */
  first: boolean
  meaning: AttemptMeaning
  /** habilidades do problema: da classificação, ou as cadastradas se não há */
  skills: string[]
  classification?: EvidenceClassification
  /** índice da faixa; -1 sem classificação */
  band: number
}

const fmt = (iso: string) => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`
}

/** Índice do último item que passa no teste; -1 se nenhum. */
const lastIndex = <T>(list: T[], test: (item: T, index: number) => boolean) => {
  for (let i = list.length - 1; i >= 0; i--) if (test(list[i], i)) return i
  return -1
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** "sozinho" ou "achei o caminho", sem ajuda, num problema inédito (D6). */
const isSuccess = (e: Entry) => e.first && (e.meaning === 'independente' || e.meaning === 'estrategia')

const sourceOf = (c: EvidenceClassification) => `${c.source.contest}|${c.source.kind}`.trim().toLocaleLowerCase('pt-BR')

/** Quantidade, variedade e tempo de um conjunto de resolvidos (em ordem cronológica). */
function tally(solves: Entry[]) {
  const types = new Set(solves.map((e) => e.classification!.type)).size
  const sources = new Set(solves.map((e) => sourceOf(e.classification!))).size
  // técnicas que você confirmou; um problema só não dá duas técnicas diferentes
  const confirmed = solves.map((e) => e.attempt.techniques ?? []).filter((t) => t.length)
  const techniques = Math.min(new Set(confirmed.flat().map((t) => t.toLocaleLowerCase('pt-BR'))).size, confirmed.length)
  const span = solves.length ? daysBetween(solves[0].day, solves.at(-1)!.day) : 0
  return { solved: solves.length, types, sources, techniques, variety: Math.max(types, sources, techniques), span }
}

const recentOf = (counted: Entry[]) => {
  const last = counted.slice(-CONQUEST.window)
  return { good: last.filter(isSuccess).length, total: last.length }
}

const rateOk = (recent: { good: number; total: number }) => recent.good * CONQUEST.rate[1] >= recent.total * CONQUEST.rate[0]

function evidenceOf(skillId: string, entries: Entry[], declared: { level: DeclaredLevel; at: string } | undefined, now: Date): SkillEvidence {
  const isMain = (e: Entry) => e.classification?.mainSkill === skillId
  const declaredBands = declared ? DECLARED_BANDS[declared.level] : []

  // cada faixa, repassando as tentativas em ordem: a conquista vale desde o momento em
  // que os quatro critérios foram verdadeiros juntos, e não se desfaz depois
  const conqueredBy: Array<Entry | undefined> = []
  const bands: BandEvidence[] = OLYMPIC_BANDS.map((band, index) => {
    const all = entries.filter((e) => isMain(e) && e.band === index)
    const counted = all.filter((e) => e.first)
    const solves: Entry[] = []
    let conquered: Entry | undefined
    counted.forEach((e, i) => {
      if (e.meaning === 'independente') solves.push(e)
      if (conquered) return
      const t = tally(solves)
      if (t.solved >= CONQUEST.problems && t.variety >= CONQUEST.variety && t.span >= CONQUEST.gapDays && rateOk(recentOf(counted.slice(0, i + 1)))) conquered = e
    })
    conqueredBy.push(conquered)
    const t = tally(solves)
    return {
      band,
      state: conquered ? 'conquistada' : declaredBands.includes(band) ? 'declarada' : all.length ? 'em-treino' : 'nao-iniciada',
      work: false,
      covered: false,
      solved: t.solved,
      types: t.types,
      sources: t.sources,
      techniques: t.techniques,
      variety: t.variety,
      days: !t.solved ? 0 : t.span >= CONQUEST.gapDays ? 2 : 1,
      recent: recentOf(counted),
      attempts: all.length,
      supported: counted.filter((e) => e.meaning === 'apoio').length,
      rematches: all.length - counted.length,
      used: entries.filter((e) => !isMain(e) && e.band === index && isSuccess(e)).length,
      ...(conquered && { conqueredAt: conquered.attempt.at }),
    }
  })

  const top = lastIndex(bands, (b) => !!b.conqueredAt)
  for (const b of bands.slice(0, Math.max(top, 0))) b.covered = true

  // manutenção (D6): só a faixa mais alta conquistada; conquistar Forte já cobre Sólido
  if (top >= 0) {
    const from = conqueredBy[top]!
    let lastDay = from.day
    let fails = 0
    let pending: BandEvidence['revalidate']
    const expire = (day: string, at: string) => {
      if (!pending && daysBetween(lastDay, day) > REVALIDATE.idleDays) pending = { reason: 'tempo', since: at, successes: 0 }
    }
    for (const e of entries.slice(entries.indexOf(from) + 1)) {
      // na faixa ou acima, como principal ou auxiliar
      if (e.band < top) continue
      expire(e.day, e.attempt.at)
      lastDay = e.day
      if (isSuccess(e)) {
        fails = 0
        if (pending && (pending.successes += 1) >= REVALIDATE.successes) pending = undefined
      } else if (e.first && isMain(e) && e.band === top) {
        // falhar num problema mais difícil, ou de outra habilidade, não diz nada desta faixa
        fails += 1
        if (!pending && fails >= REVALIDATE.fails) pending = { reason: 'falhas', since: e.attempt.at, successes: 0 }
      }
    }
    expire(toDateKey(now), now.toISOString())
    if (pending) {
      bands[top].state = 'a-revalidar'
      bands[top].revalidate = pending
    }
  }

  const declaredTop = declaredBands.length ? OLYMPIC_BANDS.indexOf(declaredBands.at(-1)!) : -1
  const workIndex = Math.max(top, declaredTop) + 1
  const work = bands[workIndex] as BandEvidence | undefined
  if (work) work.work = true

  // fronteira com apoio: onde você resolve com dica ou chega perto, acima do que já é seu
  const frontier = lastIndex(bands, (_, index) => index > top && entries.some((e) => isMain(e) && e.band === index && (e.meaning === 'apoio' || e.meaning === 'estrategia')))

  // confiança: quantidade, variedade e tempo do que foi resolvido na capacidade ou acima
  let confidence: Confidence = 'pouca'
  if (top >= 0) {
    const t = tally(entries.filter((e) => isMain(e) && e.band >= top && e.first && e.meaning === 'independente'))
    const solid = !bands[top].revalidate && t.solved >= SOLID_CONFIDENCE.problems && t.variety >= SOLID_CONFIDENCE.variety && t.span >= SOLID_CONFIDENCE.spanDays
    confidence = solid ? 'solida' : 'alguma'
  }

  // D4: as 2 primeiras tentativas na faixa de trabalho foram "não soube começar", logo
  // acima de uma faixa só declarada, ainda não conferida depois disso
  let checkDeclared: Band | undefined
  if (work && declaredTop >= 0 && workIndex === declaredTop + 1 && bands[declaredTop].state === 'declarada') {
    const firstTwo = entries.filter((e) => isMain(e) && e.band === workIndex && e.first).slice(0, 2)
    const stuck = firstTwo.length === 2 && firstTwo.every((e) => e.attempt.result === 'nao-comecei')
    if (stuck && !entries.some((e) => isMain(e) && e.band === declaredTop && e.time > firstTwo[1].time)) checkDeclared = OLYMPIC_BANDS[declaredTop]
  }

  // selo da regra antiga: 2 desafios diferentes resolvidos sozinho depois da declaração,
  // em qualquer habilidade do problema, enquanto a regra valia
  const end = Date.parse(LEGACY_RULE_END)
  const declaredAt = declared ? Date.parse(declared.at) : NaN
  const since = declaredAt < end ? declaredAt : -Infinity
  const legacySolved = new Set<string>()
  let legacyMastered: SkillEvidence['legacyMastered']
  for (const e of entries) {
    if (legacyMastered || e.time < since || e.time >= end || e.meaning !== 'independente') continue
    legacySolved.add(e.attempt.problemId)
    if (legacySolved.size >= LEGACY_SOLVED) legacyMastered = { at: e.attempt.at }
  }

  const unclassified = entries.filter((e) => !e.classification).length

  const reasons: string[] = []
  if (declared && declaredBands.length) {
    const names = declaredBands.map((b) => BAND_LABEL[b]).join(' e ')
    const plural = declaredBands.length > 1
    reasons.push(
      `Você declarou "${DECLARED_SHORT[declared.level]}": ${names} ${plural ? 'declaradas, não demonstradas' : 'declarada, não demonstrada'}; o trabalho começa em ${BAND_LABEL[OLYMPIC_BANDS[declaredTop + 1]]}.`,
    )
  }
  for (const b of bands) {
    if (b.revalidate) {
      const why = b.revalidate.reason === 'falhas' ? `${REVALIDATE.fails} falhas seguidas (${fmt(b.revalidate.since)})` : `mais de ${REVALIDATE.idleDays} dias sem tentativa na faixa`
      const left = REVALIDATE.successes - b.revalidate.successes
      reasons.push(`${BAND_LABEL[b.band]} a revalidar: ${why}. A conquista de ${fmt(b.conqueredAt!)} continua valendo; ${count(left, 'falta', 'faltam')} ${count(left, 'sucesso', 'sucessos')} sem ajuda, na faixa ou acima.`)
    } else if (b.conqueredAt || b.work || b.attempts) reasons.push(bandLine(b))
  }
  const sum = (pick: (b: BandEvidence) => number) => bands.reduce((n, b) => n + pick(b), 0)
  const supported = sum((b) => b.supported)
  if (supported) reasons.push(`${count(supported, 'tentativa', 'tentativas')} com apoio (dica, solução ou ideia que não fechou): não conta para conquistar.`)
  const rematches = sum((b) => b.rematches)
  if (rematches) reasons.push(`${count(rematches, 'revanche', 'revanches')} (problema já visto): não conta para conquistar.`)
  const used = sum((b) => b.used)
  if (used) reasons.push(`Usada como auxiliar em ${count(used, 'problema', 'problemas')}: conta como uso, não como conquista.`)
  if (unclassified) reasons.push(`${count(unclassified, 'tentativa em problema', 'tentativas em problemas')} sem faixa (a reclassificar): no histórico, sem contar para as faixas.`)
  if (checkDeclared) reasons.push(`As 2 primeiras tentativas em ${BAND_LABEL[work!.band]} foram "não soube começar": vale conferir com um problema de ${BAND_LABEL[checkDeclared]} (sugestão).`)
  if (legacyMastered) reasons.push(`Dominada pela regra antiga (${LEGACY_SOLVED} desafios diferentes resolvidos sozinho) em ${fmt(legacyMastered.at)}: o selo fica, a revalidar pelas faixas.`)

  return {
    skillId,
    bands,
    ...(top >= 0 && { capacity: OLYMPIC_BANDS[top] }),
    ...(frontier >= 0 && { frontier: OLYMPIC_BANDS[frontier] }),
    confidence,
    ...(work && { workBand: work.band }),
    ...(checkDeclared && { checkDeclared }),
    ...(legacyMastered && { legacyMastered }),
    unclassified,
    reasons,
  }
}

/** A conta de uma faixa, sem o nome dela: "2 de 3 resolvidos sozinho · 1 tipo de 2 · 1 dia de 2". */
export function bandCount(b: BandEvidence): string {
  if (b.revalidate) {
    const why = b.revalidate.reason === 'falhas' ? `${REVALIDATE.fails} falhas seguidas` : `mais de ${REVALIDATE.idleDays} dias sem tentativa`
    return `a revalidar · ${why} · ${b.revalidate.successes} de ${REVALIDATE.successes} sucessos`
  }
  if (b.conqueredAt) return `conquistada em ${fmt(b.conqueredAt)} · ${b.solved} resolvidos sozinho`
  // a variedade é dita pelo que a deu: tipos, fontes ou técnicas confirmadas
  const variety = Math.min(b.variety, CONQUEST.variety)
  const kind = b.types >= b.variety ? count(variety, 'tipo', 'tipos') : b.sources >= b.variety ? count(variety, 'fonte', 'fontes') : count(variety, 'técnica', 'técnicas')
  const parts = [
    `${Math.min(b.solved, CONQUEST.problems)} de ${CONQUEST.problems} resolvidos sozinho`,
    `${kind} de ${CONQUEST.variety}`,
    `${count(b.days, 'dia', 'dias')} de 2`,
  ]
  // o 4º critério só aparece quando é ele que segura
  if (b.recent.total && !rateOk(b.recent)) parts.push(`${b.recent.good} de ${b.recent.total} nas últimas tentativas (mínimo ${CONQUEST.rate.join('/')})`)
  return parts.join(' · ')
}

/** A conta de uma faixa, como a tela mostra: "Forte: 2 de 3 resolvidos sozinho · 1 tipo de 2 · 1 dia de 2". */
export const bandLine = (b: BandEvidence): string => `${BAND_LABEL[b.band]}: ${bandCount(b)}`

/** O selo de quem foi "dominada" pela regra antiga (D6): fica, sem valer como conquista. */
export const LEGACY_SEAL = 'Dominada (regra antiga), a revalidar'

/**
 * A linha da habilidade na Trilha: a faixa a revalidar, se houver; senão, a conta da
 * faixa de trabalho. Sem tentativa, declaração de faixa nem selo, não há o que mostrar.
 */
export function evidenceHeadline(e: SkillEvidence): string | undefined {
  const touched = e.bands.some((b) => b.attempts > 0 || b.state === 'declarada') || !!e.legacyMastered
  if (!touched) return undefined
  const band = e.bands.find((b) => b.revalidate) ?? e.bands.find((b) => b.work) ?? e.bands.at(-1)!
  return [bandLine(band), e.legacyMastered && LEGACY_SEAL.toLowerCase()].filter(Boolean).join(' · ')
}

/** Evidência por faixa de cada habilidade, derivada do histórico inteiro. */
export function buildEvidence(input: EvidenceInput): Map<string, SkillEvidence> {
  const classificationById = new Map(input.classifications.map((c) => [c.id, c]))
  const skillsById = new Map(input.problems.map((p) => [p.id, p.skills]))
  const seen = new Set<string>()
  const bySkill = new Map<string, Entry[]>()
  const ordered = input.attempts
    .map((attempt, index) => ({ attempt, index, time: Date.parse(attempt.at) }))
    .filter((x) => Number.isFinite(x.time))
    .sort((a, b) => a.time - b.time || a.index - b.index)
  for (const { attempt, time } of ordered) {
    const classification = classificationById.get(attempt.problemId)
    const first = !seen.has(attempt.problemId)
    seen.add(attempt.problemId)
    const entry: Entry = {
      attempt,
      time,
      day: toDateKey(new Date(time)),
      first,
      meaning: attemptMeaning(attempt),
      skills: classification ? [classification.mainSkill, ...classification.alsoSkills] : (skillsById.get(attempt.problemId) ?? []),
      ...(classification && { classification }),
      band: classification ? OLYMPIC_BANDS.indexOf(classification.band) : -1,
    }
    for (const skillId of new Set(entry.skills)) {
      const list = bySkill.get(skillId)
      if (list) list.push(entry)
      else bySkill.set(skillId, [entry])
    }
  }
  return new Map(input.skillIds.map((id) => [id, evidenceOf(id, bySkill.get(id) ?? [], input.declared[id], input.now)]))
}
