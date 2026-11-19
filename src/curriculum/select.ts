import { addDaysToKey, toDateKey } from '../lib/dateKey'
import { BAND_LABEL, type Band, type SkillEvidence } from './evidence'
import { attemptMeaning, isRecommendable, nextHelp, OLYMPIC_BANDS, type Attempt, type HelpLevel, type InProgress, type OlympicProblemV2, type OlympicRequirement } from './olympic'
import { skillById } from './skills'

/*
 * Seletor de problemas (plano D7 e D8) — funções puras.
 *
 * Duas perguntas, respondidas só com o banco classificado, o histórico e a evidência
 * por faixa (`evidence.ts`):
 *   • `chooseProblem`: qual é o próximo problema desta habilidade (D8)?
 *   • `planSession`: como o tempo de uma sessão se divide entre problemas e curso (D7)?
 *
 * Regras que valem em tudo aqui:
 *   • candidato é o problema classificado (schema v2) que tem a habilidade como
 *     principal, é inédito (nunca tentado, nem em andamento, nem o mesmo problema em
 *     outra fonte), tem link conferido e pré-requisitos atendidos no nível pedido.
 *     Problema sem classificação (os pessoais) não tem faixa: não é escolhido, mas
 *     continua na sessão se estava em andamento;
 *   • a faixa é a de trabalho (a primeira acima da maior conquistada ou declarada).
 *     Sair dela tem sempre um motivo, dito em `why`: esticar, parte baixa, faixa
 *     anterior ou um botão;
 *   • sem candidato, o seletor diz o motivo (`gaps`) e não põe outra coisa no lugar;
 *   • o tempo olímpico é um mínimo, não um teto, e o curso só entra com motivo concreto
 *     informado por quem chama (D10). O curso nunca completa carga horária;
 *   • nada aqui grava, rebaixa ou apaga: os sinais ("2 seguidos", "faltou ideia", os
 *     botões) são lidos do histórico e valem só para a próxima escolha.
 *
 * O plano da semana e a tela Hoje usam estas funções (`planner/plan.ts`, PR-P4). O que
 * fica para o PR-P5: quais habilidades são a frente da sessão e quando a manutenção vence
 * (D5 e D6) chegam prontos em `focus` e `maintenance`.
 */

/** Números do seletor (provisórios, ajustáveis depois do uso real). */
export const SELECT = {
  /** sessão padrão e tempo olímpico mínimo dentro dela (D7) */
  sessionMinutes: 90,
  olympicMinutes: 50,
  /**
   * As estimativas são aproximadas ("cerca de 20 min"): faltando até isto, um bloco
   * conta como cheio, e um item pode passar disto do fim da sessão. É o que faz os
   * exemplos de D12 fecharem: 25 + 20 e 20 + 20 enchem o tempo olímpico de 50.
   */
  slackMinutes: 10,
  /** problemas seguidos da mesma habilidade: um longo ou dois curtos */
  perSkill: 2,
  /** resultados seguidos sem ajuda na faixa de trabalho que liberam 1 problema da faixa acima */
  stretchAfter: 2,
  /** "não soube começar" seguidos que levam à parte baixa da faixa */
  easierAfter: 2,
  /** sessões em andamento até o Atlas oferecer a próxima dica */
  helpAfterSessions: 3,
  /** orçamento da manutenção (D6) */
  maintenancePerSession: 1,
  maintenancePerWeek: 2,
  /** dias até a revanche de um problema em que faltou a ideia (D9) */
  rematchDays: 14,
  /** problema em andamento sem classificação (pessoal): tempo nominal */
  unclassifiedMinutes: 25,
} as const

export type RequirementLevel = OlympicRequirement['as']

/** O que cada nível de pré-requisito pede (D8). */
export const REQUIREMENT_MEANING: Record<RequirementLevel, string> = {
  teoria: 'teoria conhecida',
  aplicacao: 'Aquecimento conquistado ou declarado',
  fluencia: 'Sólido conquistado ou declarado',
}

/** O que o seletor lê. Nada aqui é alterado. */
export interface SelectorState {
  /** o banco classificado (schema v2) */
  problems: OlympicProblemV2[]
  attempts: Attempt[]
  /** problemas em andamento (pausados ou com ajuda pedida), por id do problema */
  inProgress: Record<string, InProgress>
  /** evidência por faixa de cada habilidade (`buildEvidence`) */
  evidence: ReadonlyMap<string, SkillEvidence>
  /** habilidades com a teoria conhecida: aulas assistidas, ou declaração "sei a teoria" ou acima */
  theoryKnown: ReadonlySet<string>
}

/** Os botões da tela (D8): valem só para a próxima escolha da habilidade. */
export type NudgeKind = 'mais-facil' | 'mais-dificil' | 'outro'

export interface Nudge {
  skillId: string
  kind: NudgeKind
  /** o problema que estava na tela quando você tocou */
  problemId: string
  /** quando você tocou: uma tentativa ou pausa na habilidade depois disso encerra o pedido */
  at: string
}

export type ChoiceMode =
  /** a faixa de trabalho, pela variedade e da parte baixa para a alta */
  | 'trabalho'
  /** 1 problema da faixa acima, depois de 2 resultados seguidos sem ajuda */
  | 'esticar'
  /** depois de 2 "não soube começar" seguidos */
  | 'parte-baixa'
  /** depois de "faltou a ideia": o mesmo tipo, na mesma faixa */
  | 'mesmo-tipo'
  /** o topo da faixa anterior, quando a de trabalho não tem o que servir a quem travou */
  | 'faixa-anterior'
  | 'mais-facil'
  | 'mais-dificil'

export interface Choice {
  problem: OlympicProblemV2
  /** a habilidade para a qual o problema foi escolhido */
  skillId: string
  band: Band
  mode: ChoiceMode
  /** por que este problema, em uma frase */
  why: string
}

export type GapKind =
  /** o banco não tem problema da habilidade nessa faixa */
  | 'falta-problema'
  /** há problemas, e você já passou por todos (ou estão em andamento) */
  | 'tudo-resolvido'
  /** os inéditos pedem algo que ainda não está pronto */
  | 'pre-requisito'
  /** os inéditos estão sem link conferido */
  | 'link-invalido'
  /** as cinco faixas estão conquistadas */
  | 'faixas-conquistadas'
  /** o botão pediu algo que não existe agora; a escolha normal fica */
  | 'sem-alternativa'

export interface Unmet {
  skill: string
  as: RequirementLevel
}

/** Por que não há problema: dito, nunca preenchido com outra coisa. */
export interface Gap {
  skillId: string
  band?: Band
  kind: GapKind
  message: string
  /** em `pre-requisito`: o que falta, e em que nível */
  blockedBy?: Unmet[]
}

export interface ChoiceResult {
  choice?: Choice
  /** motivos ditos. Pode vir junto de uma escolha: "não há outro em Forte; vai o topo do Sólido" */
  gaps: Gap[]
}

export interface ChoiceOptions {
  /** problemas que não podem ser escolhidos agora (já estão na sessão) */
  exclude?: Iterable<string>
  /** só problemas com estimativa até este tempo */
  maxMinutes?: number
  nudge?: Nudge
}

const bandIndex = (band: Band) => OLYMPIC_BANDS.indexOf(band)
const bandName = (index: number) => BAND_LABEL[OLYMPIC_BANDS[index]]
const WITHIN = { baixa: 0, media: 1, alta: 2 } as const
const nameOf = (skillId: string) => skillById.get(skillId)?.name ?? skillId
const lower = (text: string) => text.toLocaleLowerCase('pt-BR')
const sourceOf = (p: OlympicProblemV2) => lower(`${p.source.contest}|${p.source.kind}`.trim())
const listPt = (items: string[]) => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} e ${items.at(-1)}`)
const linkOk = (p: OlympicProblemV2) => !!p.verifiedAt && p.links.statement.startsWith('https://')

/** Índice da maior faixa conquistada ou declarada da habilidade; -1 se nenhuma. */
function reached(state: SelectorState, skillId: string): number {
  const evidence = state.evidence.get(skillId)
  if (!evidence) return -1
  return evidence.workBand ? bandIndex(evidence.workBand) - 1 : OLYMPIC_BANDS.length - 1
}

/** A habilidade está pronta no nível pedido (D8)? */
export function meetsRequirement(state: SelectorState, skillId: string, level: RequirementLevel): boolean {
  const top = reached(state, skillId)
  // quem conquistou ou declarou uma faixa conhece a teoria
  if (level === 'teoria') return state.theoryKnown.has(skillId) || top >= 0
  return top >= (level === 'aplicacao' ? 0 : 1)
}

/**
 * O que ainda falta para um problema ser candidato. A habilidade principal e as
 * auxiliares pedem a teoria; mais do que isso, só o que a classificação justificou em
 * `requires`.
 */
export function unmetRequirements(state: SelectorState, problem: OlympicProblemV2): Unmet[] {
  const wanted: Unmet[] = [
    ...[problem.mainSkill, ...problem.alsoSkills].map((skill) => ({ skill, as: 'teoria' as const })),
    ...problem.requires.map((r) => ({ skill: r.skill, as: r.as })),
  ]
  return wanted.filter((r) => !meetsRequirement(state, r.skill, r.as))
}

// ── Histórico, lido uma vez ───────────────────────────────────────────────

/** Tentativa de um problema classificado, na habilidade principal dele. */
interface Entry {
  problem: OlympicProblemV2
  attempt: Attempt
  band: number
  /** 1ª tentativa do problema (inédito). Uma revanche não é sucesso nem falha, mas encerra os sinais */
  first: boolean
  /** "sozinho" ou "achei o caminho", sem ajuda, num problema inédito */
  success: boolean
}

interface Context {
  state: SelectorState
  byId: Map<string, OlympicProblemV2>
  /** já tentados ou em andamento, com o mesmo problema em outra fonte (`sameAs`) */
  seen: Set<string>
  /** cada problema com os que são o mesmo em outra fonte (`sameAs`, nos dois sentidos) */
  same: Map<string, Set<string>>
  /** por habilidade principal: todas as tentativas, em ordem (revanches incluídas) */
  trails: Map<string, Entry[]>
  /** por habilidade principal: o último problema tentado */
  lastOf: Map<string, OlympicProblemV2>
  /** técnicas que você confirmou em "técnicas que usei" */
  confirmed: Set<string>
}

function contextOf(state: SelectorState): Context {
  const byId = new Map(state.problems.map((p) => [p.id, p]))
  const same = new Map<string, Set<string>>()
  const link = (a: string, b: string) => {
    const set = same.get(a)
    if (set) set.add(b)
    else same.set(a, new Set([b]))
  }
  for (const p of state.problems) {
    for (const other of p.sameAs) {
      link(p.id, other)
      link(other, p.id)
    }
  }
  const seen = new Set<string>()
  const mark = (id: string) => {
    seen.add(id)
    same.get(id)?.forEach((other) => seen.add(other))
  }
  const trails = new Map<string, Entry[]>()
  const lastOf = new Map<string, OlympicProblemV2>()
  const confirmed = new Set<string>()
  const ordered = state.attempts
    .map((attempt, index) => ({ attempt, index, time: Date.parse(attempt.at) }))
    .filter((x) => Number.isFinite(x.time))
    .sort((a, b) => a.time - b.time || a.index - b.index)
  for (const { attempt } of ordered) {
    const first = !seen.has(attempt.problemId)
    mark(attempt.problemId)
    for (const technique of attempt.techniques ?? []) confirmed.add(lower(technique))
    const problem = byId.get(attempt.problemId)
    if (!problem) continue
    lastOf.set(problem.mainSkill, problem)
    const meaning = attemptMeaning(attempt)
    const entry: Entry = { problem, attempt, band: bandIndex(problem.band), first, success: first && (meaning === 'independente' || meaning === 'estrategia') }
    const trail = trails.get(problem.mainSkill)
    if (trail) trail.push(entry)
    else trails.set(problem.mainSkill, [entry])
  }
  for (const id of Object.keys(state.inProgress)) mark(id)
  return { state, byId, seen, same, trails, lastOf, confirmed }
}

// ── Sinais do histórico (valem só para a próxima escolha) ─────────────────

/**
 * O que as últimas tentativas da habilidade pedem da próxima escolha. Só olha o fim do
 * histórico: a tentativa seguinte, em qualquer faixa, já encerra o sinal. Só problemas
 * inéditos dão sinal; uma revanche não dá nenhum, mas é uma tentativa seguinte: encerra
 * o que havia.
 *   • faltou-teoria: a última, na faixa de trabalho, falhou com "faltou teoria". É a
 *     única rota para a teoria (D9): quem chama põe a aula; o problema segue na faixa;
 *   • parte-baixa: as 2 últimas foram "não soube começar" na faixa de trabalho;
 *   • mesmo-tipo: a última, na faixa de trabalho, falhou com "faltou a ideia";
 *   • esticar: as 2 últimas foram "sozinho" ou "achei o caminho" na faixa de trabalho.
 */
export type Signal = 'faltou-teoria' | 'parte-baixa' | 'mesmo-tipo' | 'esticar'

function signalOf(ctx: Context, skillId: string, work: number): Signal | undefined {
  const trail = ctx.trails.get(skillId) ?? []
  const last = trail.at(-1)
  if (!last || !last.first || last.band !== work) return undefined
  const stuck = !last.success
  if (stuck && last.attempt.missing === 'teoria') return 'faltou-teoria'
  const tail = (n: number, test: (e: Entry) => boolean) => trail.length >= n && trail.slice(-n).every((e) => e.first && e.band === work && test(e))
  if (tail(SELECT.easierAfter, (e) => e.attempt.result === 'nao-comecei')) return 'parte-baixa'
  if (stuck && last.attempt.missing === 'ideia') return 'mesmo-tipo'
  if (tail(SELECT.stretchAfter, (e) => e.success)) return 'esticar'
  return undefined
}

const workIndex = (state: SelectorState, skillId: string) => {
  const evidence = state.evidence.get(skillId)
  // sem evidência calculada, o trabalho começa no começo
  if (!evidence) return 0
  return evidence.workBand ? bandIndex(evidence.workBand) : -1
}

/** O sinal da habilidade agora (ver `Signal`), para quem monta a sessão e a tela. */
export function skillSignal(state: SelectorState, skillId: string): Signal | undefined {
  return signalOf(contextOf(state), skillId, workIndex(state, skillId))
}

// ── Candidatos ────────────────────────────────────────────────────────────

interface PickOptions {
  exclude?: ReadonlySet<string>
  maxMinutes?: number
  nudge?: Nudge
  /** o problema anterior da habilidade nesta sessão, para a variedade */
  previous?: OlympicProblemV2
  /** não é a 1ª escolha da habilidade na sessão: sinais e botões já foram usados */
  plain?: boolean
}

interface Pool {
  list: OlympicProblemV2[]
  /** por que não há candidato; ausente quando há, ou quando só não coube agora */
  gap?: Gap
}

/**
 * Os candidatos de uma faixa, ou o motivo de não haver. `match` diz quais problemas
 * servem à habilidade (como principal; na manutenção, também como auxiliar).
 */
function candidates(
  ctx: Context,
  target: { skillId: string; band: number; subject: string; match: (p: OlympicProblemV2) => boolean },
  opts: Pick<PickOptions, 'exclude' | 'maxMinutes'>,
): Pool {
  const { skillId, subject } = target
  const band = OLYMPIC_BANDS[target.band]
  const gap = (kind: GapKind, message: string, extra: Partial<Gap> = {}): Pool => ({ list: [], gap: { skillId, band, kind, message: `${subject}: ${message}`, ...extra } })

  const all = ctx.state.problems.filter((p) => bandIndex(p.band) === target.band && target.match(p) && isRecommendable({ solutionKind: p.links.solutionKind }))
  if (!all.length) return gap('falta-problema', 'o banco ainda não tem problema nessa faixa.')
  const unseen = all.filter((p) => !ctx.seen.has(p.id))
  if (!unseen.length) {
    const which = all.length === 1 ? 'pelo único problema' : `pelos ${all.length} problemas`
    return gap('tudo-resolvido', `você já passou ${which} que o banco tem nessa faixa. Falta problema novo.`)
  }
  const linked = unseen.filter(linkOk)
  if (!linked.length) return gap('link-invalido', `${unseen.length === 1 ? 'o problema inédito está' : `os ${unseen.length} problemas inéditos estão`} sem link conferido.`)
  const ready = linked.filter((p) => !unmetRequirements(ctx.state, p).length)
  if (!ready.length) {
    const blockedBy: Unmet[] = []
    for (const p of linked) {
      for (const u of unmetRequirements(ctx.state, p)) if (!blockedBy.some((x) => x.skill === u.skill && x.as === u.as)) blockedBy.push(u)
    }
    const wants = listPt(blockedBy.map((u) => `${nameOf(u.skill)} (${REQUIREMENT_MEANING[u.as]})`))
    return gap('pre-requisito', `${linked.length === 1 ? 'o problema inédito pede' : `os ${linked.length} problemas inéditos pedem`} antes ${wants}.`, { blockedBy })
  }
  // o que já está na sessão (o problema, ou o mesmo em outra fonte) ou não cabe no tempo não
  // é lacuna do banco: só não entra agora
  const excluded = (id: string) => !!opts.exclude && (opts.exclude.has(id) || [...(ctx.same.get(id) ?? [])].some((other) => opts.exclude!.has(other)))
  return { list: ready.filter((p) => !excluded(p.id) && p.minutes <= (opts.maxMinutes ?? Infinity)) }
}

// ── Ordem dentro dos candidatos ───────────────────────────────────────────

type Key = (p: OlympicProblemV2) => number

const sorted = (list: OlympicProblemV2[], keys: Key[]) =>
  [...list].sort((a, b) => {
    for (const key of keys) {
      const d = key(a) - key(b)
      if (d) return d
    }
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  })

/** Da parte baixa da faixa para a alta, e o contrário. */
const fromLow: Key = (p) => WITHIN[p.withinBand]
const fromTop: Key = (p) => -WITHIN[p.withinBand]

/** Variedade (D8): tipo e fonte diferentes do último; técnica que você ainda não confirmou. */
const variety = (ctx: Context, last: OlympicProblemV2 | undefined): Key[] => [
  (p) => (last && p.type === last.type ? 1 : 0),
  (p) => (last && sourceOf(p) === sourceOf(last) ? 1 : 0),
  (p) => (p.solutionTechniques.some((t) => !ctx.confirmed.has(lower(t))) ? 0 : 1),
]

/** Parecido com o problema em que faltou a ideia: o mesmo tipo, depois as técnicas em comum. */
const alike = (to: OlympicProblemV2): Key[] => [
  (p) => (p.type === to.type ? 0 : 1),
  (p) => -p.solutionTechniques.filter((t) => to.solutionTechniques.includes(t)).length,
]

// ── A escolha (D8) ────────────────────────────────────────────────────────

function activeNudge(ctx: Context, skillId: string, nudge: Nudge | undefined): Nudge | undefined {
  if (!nudge || nudge.skillId !== skillId || !ctx.byId.has(nudge.problemId)) return undefined
  const since = Date.parse(nudge.at)
  if (!Number.isFinite(since)) return undefined
  const mine = (problemId: string) => ctx.byId.get(problemId)?.mainSkill === skillId
  const used =
    ctx.state.attempts.some((a) => mine(a.problemId) && Date.parse(a.at) > since) ||
    Object.entries(ctx.state.inProgress).some(([id, open]) => mine(id) && open.pauses.some((p) => Date.parse(p) > since))
  return used ? undefined : nudge
}

function pick(ctx: Context, skillId: string, opts: PickOptions): ChoiceResult {
  const name = nameOf(skillId)
  const work = workIndex(ctx.state, skillId)
  if (work < 0) return { gaps: [{ skillId, kind: 'faixas-conquistadas', message: `${name}: as cinco faixas estão conquistadas.` }] }

  const pool = (band: number, o: Pick<PickOptions, 'exclude' | 'maxMinutes'> = opts): Pool =>
    band < 0 || band >= OLYMPIC_BANDS.length
      ? { list: [] }
      : candidates(ctx, { skillId, band, subject: `${name} em ${bandName(band)}`, match: (p) => p.mainSkill === skillId }, o)
  const chosen = (problem: OlympicProblemV2, mode: ChoiceMode, why: string, gaps: Gap[] = []): ChoiceResult => ({
    choice: { problem, skillId, band: problem.band, mode, why },
    gaps,
  })
  const last = opts.previous ?? ctx.lastOf.get(skillId)
  const varied = variety(ctx, last)

  // os botões: só para a próxima escolha, e só enquanto nada foi tentado depois do toque
  const nudge = opts.plain ? undefined : activeNudge(ctx, skillId, opts.nudge)
  if (nudge) {
    const shown = ctx.byId.get(nudge.problemId)!
    const without = { ...opts, nudge: undefined, exclude: new Set([...(opts.exclude ?? []), shown.id]) }
    const keep = (message: string): ChoiceResult => {
      const normal = pick(ctx, skillId, { ...opts, nudge: undefined })
      return { ...normal, gaps: [{ skillId, band: shown.band, kind: 'sem-alternativa', message: `${name}: ${message}` }, ...normal.gaps] }
    }
    if (nudge.kind === 'outro') {
      const other = pick(ctx, skillId, without)
      return other.choice ? other : keep('não há outro problema disponível agora.')
    }
    const easier = nudge.kind === 'mais-facil'
    const band = bandIndex(shown.band)
    const level = WITHIN[shown.withinBand]
    const order = [easier ? fromTop : fromLow, ...varied]
    const found =
      sorted(pool(band, without).list.filter((p) => (easier ? WITHIN[p.withinBand] < level : WITHIN[p.withinBand] > level)), order)[0] ??
      sorted(pool(band + (easier ? -1 : 1), without).list, order)[0]
    if (!found) return keep(`não há problema mais ${easier ? 'fácil' : 'difícil'} disponível agora.`)
    return chosen(found, nudge.kind, `Você pediu um problema mais ${easier ? 'fácil' : 'difícil'}: ${bandName(bandIndex(found.band))}. Vale só para esta escolha.`)
  }

  const signal = opts.plain ? undefined : signalOf(ctx, skillId, work)
  const here = pool(work)
  const said = here.gap ? [here.gap] : []
  const previousBand = (order: Key[], why: string): ChoiceResult | undefined => {
    const found = sorted(pool(work - 1).list, order)[0]
    return found && chosen(found, 'faixa-anterior', `${why} Vai um problema do topo de ${bandName(work - 1)}, sem contar para conquistar ${bandName(work)}.`, said)
  }

  if (signal === 'esticar') {
    const up = sorted(pool(work + 1).list, [...varied, fromLow])[0]
    if (up) return chosen(up, 'esticar', `Esticar: ${SELECT.stretchAfter} resultados seguidos sem ajuda em ${bandName(work)}. Um problema de ${bandName(work + 1)}.`)
  }
  if (signal === 'parte-baixa') {
    const why = `${SELECT.easierAfter} "não soube começar" seguidos em ${bandName(work)}.`
    const low = sorted(here.list.filter((p) => p.withinBand === 'baixa'), varied)[0]
    if (low) return chosen(low, 'parte-baixa', `${why} Vai um problema da parte baixa da faixa.`)
    const before = previousBand([fromTop, ...varied], why)
    if (before) return before
  }
  if (signal === 'mesmo-tipo') {
    const failed = ctx.trails.get(skillId)!.at(-1)!.problem
    const why = 'No último faltou a ideia.'
    const similar = sorted(here.list, [...alike(failed), fromLow])[0]
    if (similar) return chosen(similar, 'mesmo-tipo', `${why} Vai outro problema ${similar.type === failed.type ? 'do mesmo tipo' : 'parecido'}, em ${bandName(work)}.`)
    const before = previousBand([fromTop, ...alike(failed)], why)
    if (before) return before
  }

  const next = sorted(here.list, [...varied, fromLow])[0]
  if (!next) return { gaps: said }
  return chosen(next, 'trabalho', `${name} em ${bandName(work)}, a faixa de trabalho.`)
}

/**
 * O próximo problema de uma habilidade (D8), ou o motivo de não haver.
 *
 * Faixa de trabalho, com variedade (tipo e fonte diferentes do último, técnica ainda não
 * confirmada) e da parte baixa da faixa para a alta. Os sinais do histórico e os botões
 * mudam só esta escolha (ver `Signal` e `Nudge`).
 */
export function chooseProblem(state: SelectorState, skillId: string, options: ChoiceOptions = {}): ChoiceResult {
  return pick(contextOf(state), skillId, {
    ...(options.exclude && { exclude: new Set(options.exclude) }),
    ...(options.maxMinutes !== undefined && { maxMinutes: options.maxMinutes }),
    ...(options.nudge && { nudge: options.nudge }),
  })
}

// ── Revanche (D9) ─────────────────────────────────────────────────────────

export interface Rematch {
  problemId: string
  skillId: string
  band: Band
  /** primeiro dia (AAAA-MM-DD, fuso local) em que a revanche pode vir */
  from: string
  due: boolean
}

/**
 * Problemas em que faltou a ideia na última tentativa: a revanche vem depois de 14
 * dias. Problema já visto não é candidato do seletor e a revanche não conta para
 * conquistar (isso é da evidência); a lista só diz o que pode ser oferecido, e quando.
 */
export function rematches(state: SelectorState, now: Date): Rematch[] {
  const today = toDateKey(now)
  const latest = new Map<string, Attempt>()
  for (const attempt of state.attempts) {
    const time = Date.parse(attempt.at)
    const known = latest.get(attempt.problemId)
    if (Number.isFinite(time) && (!known || time >= Date.parse(known.at))) latest.set(attempt.problemId, attempt)
  }
  const out: Rematch[] = []
  for (const problem of state.problems) {
    const attempt = latest.get(problem.id)
    if (!attempt || attempt.missing !== 'ideia' || attemptMeaning(attempt) === 'independente' || state.inProgress[problem.id]) continue
    const from = addDaysToKey(toDateKey(new Date(attempt.at)), SELECT.rematchDays)
    out.push({ problemId: problem.id, skillId: problem.mainSkill, band: problem.band, from, due: from <= today })
  }
  return out.sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : a.problemId < b.problemId ? -1 : 1))
}

// ── A sessão (D7) ─────────────────────────────────────────────────────────

/**
 * Os únicos motivos para o curso entrar numa sessão (D10): a teoria que falta, a aula
 * depois de "faltou teoria" (D9), a Fixação sugerida ou a sua escolha.
 */
export type UnReason = 'teoria' | 'faltou-teoria' | 'fixacao' | 'escolha'

export const UN_REASON_LABEL: Record<UnReason, string> = {
  teoria: 'A teoria desta habilidade ainda não foi estudada.',
  'faltou-teoria': 'Você marcou "faltou teoria": a aula e uma Fixação antes do próximo problema.',
  fixacao: 'Fixação sugerida: Aquecimento ainda não conquistado nem declarado.',
  escolha: 'Você escolheu continuar com o curso.',
}

/** Uma atividade do curso com motivo concreto, na ordem em que deve entrar. */
export interface UnNeed {
  /** id da atividade do curso */
  id: string
  skillId?: string
  reason: UnReason
  minutes: number
}

/** Manutenção vencida (D6), já na ordem de prioridade: quem decide é o PR-P5. */
export interface MaintenanceDue {
  skillId: string
  /** a faixa mais alta conquistada da habilidade */
  band: Band
}

export interface SessionRequest extends SelectorState {
  /** habilidades da frente da sessão (expandir ou aprofundar), em ordem de prioridade */
  focus: string[]
  /** carga da sessão (padrão: 90 min) */
  sessionMinutes?: number
  /** tempo olímpico mínimo (padrão: 50 min); pode ocupar a sessão inteira */
  olympicMinutes?: number
  /** atividades do curso com motivo concreto. Sem isto, a sessão inteira é de problemas */
  un?: UnNeed[]
  /** "só problemas hoje": o curso fica de fora, mesmo com motivo */
  onlyProblems?: boolean
  maintenance?: {
    due: MaintenanceDue[]
    /** problemas de manutenção já feitos nesta semana */
    usedThisWeek?: number
  }
  /** minutos já gastos em cada problema em andamento, quando o app souber */
  minutesSpent?: Record<string, number>
  nudge?: Nudge
  /**
   * Problemas que não entram nesta sessão: já estão em outra sessão do plano da semana.
   * Não é lacuna do banco (nenhum motivo é dito por causa deles), e vale também para o
   * problema em andamento, que continua na sessão em que já está.
   */
  exclude?: Iterable<string>
}

export type ProblemRole =
  /** pausado antes: continua */
  | 'andamento'
  | 'manutencao'
  /** a frente da sessão, até o tempo olímpico */
  | 'frente'
  /** depois do curso (ou sem curso), no tempo que sobrou */
  | 'extra'

export interface SessionProblem {
  kind: 'problema'
  role: ProblemRole
  problemId: string
  /** ausentes num problema sem classificação (pessoal) que estava em andamento */
  skillId?: string
  band?: Band
  minutes: number
  mode: ChoiceMode | 'andamento' | 'manutencao'
  why: string
  /** depois de 3 sessões em andamento: a próxima ajuda a oferecer (a solução só depois das dicas) */
  offerHelp?: HelpLevel
}

export interface SessionUn {
  kind: 'un'
  id: string
  skillId?: string
  reason: UnReason
  minutes: number
  why: string
}

export type SessionItem = SessionProblem | SessionUn

export interface SessionPlan {
  /** na ordem de D7: em andamento, manutenção, frente, curso com motivo, mais problemas */
  items: SessionItem[]
  sessionMinutes: number
  olympicMinutes: number
  problemMinutes: number
  unMinutes: number
  plannedMinutes: number
  /** por que faltou problema: dito, sem preencher com outra coisa */
  gaps: Gap[]
  /** Curso com motivo que ficou de fora: você pediu só problemas, ou não coube */
  unLeftOut: Array<{ id: string; why: 'so-problemas' | 'nao-coube' }>
}

const involves = (p: OlympicProblemV2, skillId: string) => p.mainSkill === skillId || p.alsoSkills.includes(skillId)

/** O problema de manutenção: o primeiro vencido que tem candidato, cobrindo o máximo de vencidos de uma vez. */
function pickMaintenance(ctx: Context, due: MaintenanceDue[], opts: Pick<PickOptions, 'exclude' | 'maxMinutes'>): { choice?: { problem: OlympicProblemV2; due: MaintenanceDue }; gaps: Gap[] } {
  const gaps: Gap[] = []
  const covers: Key = (p) => -due.filter((d) => involves(p, d.skillId) && bandIndex(p.band) >= bandIndex(d.band)).length
  for (const d of due) {
    const band = bandIndex(d.band)
    const subject = `Manutenção de ${nameOf(d.skillId)} (${bandName(band)})`
    const pool = candidates(ctx, { skillId: d.skillId, band, subject, match: (p) => involves(p, d.skillId) }, opts)
    if (pool.gap) gaps.push(pool.gap)
    const problem = sorted(pool.list, [covers, ...variety(ctx, ctx.lastOf.get(d.skillId)), fromLow])[0]
    if (problem) return { choice: { problem, due: d }, gaps }
  }
  return { gaps }
}

/**
 * A sessão, na ordem de D7:
 *   1. problema em andamento (pausado antes);
 *   2. manutenção, dentro do orçamento (1 por sessão, 2 por semana);
 *   3. problemas da frente, pelos minutos estimados, até o tempo olímpico: um longo ou
 *      dois curtos de cada habilidade;
 *   4. Curso, só o que tem motivo concreto, no que resta da sessão;
 *   5. se ainda sobra tempo, mais problemas (começando por outra habilidade da frente).
 *
 * Depois de "faltou teoria", o problema da habilidade só entra depois da aula e da
 * Fixação dela: se alguma não coube na sessão, ele espera a próxima.
 *
 * Sem motivo para o curso, ou com "só problemas hoje", a sessão inteira é de problemas. Sem
 * candidato, o motivo vai em `gaps` e o tempo fica vazio.
 */
export function planSession(request: SessionRequest): SessionPlan {
  const ctx = contextOf(request)
  const sessionMinutes = request.sessionMinutes ?? SELECT.sessionMinutes
  const olympicMinutes = Math.min(request.olympicMinutes ?? SELECT.olympicMinutes, sessionMinutes)
  const slack = SELECT.slackMinutes

  const items: SessionItem[] = []
  const gaps: Gap[] = []
  const elsewhere = new Set(request.exclude ?? [])
  const picked = new Set<string>(elsewhere)
  let planned = 0
  /** faltam menos de `slack` minutos para o alvo */
  const full = (target: number) => planned >= target - slack
  /** o maior item que ainda cabe; o primeiro da sessão entra sempre (um longo, que se pausa) */
  const room = () => (items.length ? sessionMinutes + slack - planned : Infinity)
  const add = (item: SessionItem) => {
    items.push(item)
    planned += item.minutes
    if (item.kind === 'problema') picked.add(item.problemId)
  }
  const say = (list: Gap[]) => {
    for (const gap of list) if (!gaps.some((g) => g.skillId === gap.skillId && g.kind === gap.kind && g.band === gap.band)) gaps.push(gap)
  }

  // 1. em andamento: o mais antigo primeiro. Bater o tempo não é falha: o problema continua
  const firstPause = (open: InProgress) => Math.min(Infinity, ...open.pauses.map((p) => Date.parse(p)).filter(Number.isFinite))
  const ongoing = Object.entries(request.inProgress)
    .map(([problemId, open]) => ({ problemId, open, since: firstPause(open) }))
    .sort((a, b) => (a.since === b.since ? (a.problemId < b.problemId ? -1 : 1) : a.since - b.since))
  for (const { problemId, open } of ongoing) {
    if (elsewhere.has(problemId)) continue
    const problem = ctx.byId.get(problemId)
    const estimate = problem?.minutes ?? SELECT.unclassifiedMinutes
    const spent = request.minutesSpent?.[problemId]
    const minutes = spent === undefined ? estimate : Math.max(slack, estimate - spent)
    if (minutes > room()) continue
    const sessions = new Set(open.pauses.map((p) => toDateKey(new Date(p)))).size
    const offerHelp = problem && sessions >= SELECT.helpAfterSessions ? nextHelp({ hints: problem.hints, solutionUrl: problem.links.solution, content: problem.content, warning: problem.warning, answer: problem.answer, format: problem.format }, open.help) : undefined
    add({
      kind: 'problema',
      role: 'andamento',
      problemId,
      ...(problem && { skillId: problem.mainSkill, band: problem.band }),
      minutes,
      mode: 'andamento',
      why: sessions ? `Em andamento: pausado em ${sessions === 1 ? '1 sessão' : `${sessions} sessões`}. Continua de onde parou.` : 'Em andamento: continua de onde parou.',
      ...(offerHelp && { offerHelp }),
    })
  }

  // 2. manutenção: uma tentativa por sessão, dentro do orçamento. O que não cabe espera
  let maintenanceTried = false
  const maintain = () => {
    const maintenance = request.maintenance
    if (maintenanceTried || !maintenance?.due.length) return
    maintenanceTried = true
    if (Math.min(SELECT.maintenancePerSession, SELECT.maintenancePerWeek - (maintenance.usedThisWeek ?? 0)) <= 0) return
    const result = pickMaintenance(ctx, maintenance.due, { exclude: picked, maxMinutes: room() })
    say(result.gaps)
    if (!result.choice) return
    const { problem, due } = result.choice
    add({
      kind: 'problema',
      role: 'manutencao',
      problemId: problem.id,
      skillId: due.skillId,
      band: problem.band,
      minutes: problem.minutes,
      mode: 'manutencao',
      why: `Manutenção de ${nameOf(due.skillId)} (${BAND_LABEL[due.band]}): um problema novo para manter a faixa.`,
    })
  }

  // 3 e 5. a frente: cada habilidade recebe um longo ou dois curtos, em rodízio
  const focus = [...new Set(request.focus)]
  const asked = request.nudge && activeNudge(ctx, request.nudge.skillId, request.nudge)
  /** o problema que o botão "outro" tirou da frente (ver o rodízio abaixo) */
  let aside: string | undefined
  const taken = new Map<string, OlympicProblemV2[]>()
  let cursor = 0
  const fill = (target: number, role: 'frente' | 'extra', skip: ReadonlySet<string>) => {
    if (!full(target)) maintain()
    let idle = 0
    while (focus.length && idle < focus.length && !full(target)) {
      const skillId = focus[cursor % focus.length]
      cursor += 1
      let took = 0
      while (!skip.has(skillId) && took < SELECT.perSkill && !full(target)) {
        const before = taken.get(skillId) ?? []
        const choose = (exclude: ReadonlySet<string>) =>
          pick(ctx, skillId, {
            exclude,
            maxMinutes: room(),
            ...(before.length && { previous: before.at(-1), plain: true }),
            ...(request.nudge && { nudge: request.nudge }),
          })
        let result = choose(aside && skillId === asked?.skillId ? new Set([...picked, aside]) : picked)
        // "outro" só adia: sem mais nenhum, o problema trocado ainda pode fechar a sessão
        if (!result.choice && aside && skillId === asked?.skillId) result = choose(picked)
        say(result.gaps)
        if (!result.choice) break
        const { problem, mode, why } = result.choice
        add({ kind: 'problema', role, problemId: problem.id, skillId, band: problem.band, minutes: problem.minutes, mode, why })
        // o botão achou outro problema: o que estava na tela sai da frente. Pedido "mais fácil" ou
        // "mais difícil", ele não volta nesta sessão; pedido "outro", só se não houver mais nenhum
        if (asked && asked.skillId === skillId && !before.length && problem.id !== asked.problemId) {
          if (asked.kind === 'outro') aside = asked.problemId
          else picked.add(asked.problemId)
        }
        taken.set(skillId, [...before, problem])
        took += 1
      }
      idle = took ? 0 : idle + 1
    }
  }

  // depois de "faltou teoria", o problema da habilidade vem depois da aula (D9)
  const un = request.un ?? []
  const afterLesson = new Set(request.onlyProblems ? [] : un.flatMap((need) => (need.reason === 'faltou-teoria' && need.skillId ? [need.skillId] : [])))
  fill(olympicMinutes, 'frente', afterLesson)

  // 4. Curso: só o que tem motivo, e só no que resta. Nunca completa carga horária
  const unLeftOut: SessionPlan['unLeftOut'] = []
  for (const need of un) {
    if (request.onlyProblems) unLeftOut.push({ id: need.id, why: 'so-problemas' })
    else if (need.minutes > room()) unLeftOut.push({ id: need.id, why: 'nao-coube' })
    else add({ kind: 'un', id: need.id, ...(need.skillId && { skillId: need.skillId }), reason: need.reason, minutes: need.minutes, why: UN_REASON_LABEL[need.reason] })
  }

  // 5. o tempo olímpico pode ocupar a sessão inteira. Se a aula de "faltou teoria" não coube,
  // o problema da habilidade continua esperando por ela; "só problemas hoje" dispensa a aula
  const leftOut = new Set(unLeftOut.flatMap((left) => (left.why === 'nao-coube' ? [left.id] : [])))
  const stillWaiting = new Set(un.flatMap((need) => (need.reason === 'faltou-teoria' && need.skillId && leftOut.has(need.id) ? [need.skillId] : [])))
  // a habilidade que esperou pela aula é a primeira depois dela: "depois, um problema da mesma faixa" (D9)
  const released = focus.findIndex((skillId) => afterLesson.has(skillId) && !stillWaiting.has(skillId))
  if (released >= 0) cursor = released
  fill(sessionMinutes, 'extra', stillWaiting)

  const sum = (kind: SessionItem['kind']) => items.reduce((n, item) => n + (item.kind === kind ? item.minutes : 0), 0)
  return {
    items,
    sessionMinutes,
    olympicMinutes,
    problemMinutes: sum('problema'),
    unMinutes: sum('un'),
    plannedMinutes: planned,
    gaps,
    unLeftOut,
  }
}
