import { isTimestamp, stageIndex, type SkillStage } from './knowledge'
import { ANSWER_CHOICES, isProblemAnswer, PROBLEM_ANSWER_ERROR } from './answer'
import { validateAnswerItems, type AnswerItem } from './answerItems'

/*
 * Banco olímpico do Atlas — independente do curso.
 *
 * Cada problema referencia a prova original por ano, nível, fase, questão e link.
 * Quando há conteúdo local, a questão pode ser lida no Atlas.
 *
 *  • origem "atlas": seleção do Atlas, só com link conferido (`verifiedAt`).
 *  • origem "pessoal": problemas que você cadastrou (fonte + link).
 *  • `skills` são as habilidades treinadas; `requires`, os pré-requisitos reais.
 *    O desafio só é recomendado quando todas elas estão prontas (nível 3).
 *  • `difficulty` 1–5 dá a progressão dentro do nível olímpico.
 * Entrada inválida é recusada com o motivo, nunca "consertada" no chute.
 */

export interface OlympicSource {
  /** ex.: "Olimpíada Regional" */
  competition: string
  year: number
  /** ex.: "Nível 2" */
  level?: string
  /** ex.: "1ª fase" */
  phase?: string
  /** número da questão (ou item) como aparece na prova */
  number: string
}

export type OlympicOrigin = 'atlas' | 'pessoal'

export interface ProblemFigure {
  src: string
  alt: string
}

export interface ProblemContent {
  statement: string
  choices?: string[]
  figures?: ProblemFigure[]
  /** Solução em texto. Opcional: sem ela, a solução continua sendo o link oficial (`links.solution`). */
  solution?: string
  credit: string
}

// `[[fig:1]]` insere a primeira figura no ponto em que ela aparece no texto.
export const PROBLEM_FIGURE_MARKER = String.raw`\[\[fig:(\d+)\]\]`

export interface OlympicProblem {
  id: string
  source: OlympicSource
  /** link https da prova ou da questão */
  url: string
  /** link https da solução oficial */
  solutionUrl?: string
  content?: ProblemContent
  /** Formato e resposta final curta, quando vindos do banco v2. */
  format?: OlympicProblemV2['format']
  answer?: string
  /** Resposta por item (a, b, c…), quando o banco a modela. Sem ela, `answer` é um item único. */
  answerItems?: AnswerItem[]
  /** Aviso de curadoria da fonte (ex.: questão anulada). Aparece junto da questão, onde quer que ela seja estudada. */
  warning?: string
  /** Tipo da solução: `oficial` (da banca), `atlas` (produzida pelo Atlas), `gabarito` (só respostas) ou `nenhuma`. */
  solutionKind?: OlympicProblemV2['links']['solutionKind']
  /** habilidades que o problema treina */
  skills: string[]
  /** habilidades que ele exige além dessas */
  requires: string[]
  difficulty: 1 | 2 | 3 | 4 | 5
  techniques?: string[]
  /** quando o link foi conferido (obrigatório na seleção do Atlas) */
  verifiedAt?: string
  origin: OlympicOrigin
  /**
   * Dicas próprias e confiáveis (até duas: a técnica, depois a observação-chave). Só
   * vêm da classificação v2 (PR-B2): o validador legado não as aceita, e sem elas
   * "Pedir dica" vai direto à solução oficial (plano D9).
   */
  hints?: string[]
  /** Legado: ainda não passou pela classificação v2. Só é acrescentado na leitura. */
  review?: { status: 'a-reclassificar' }
}

// ── Schema v2 (C1/C2 do plano) ────────────────────────────────────────────
// O app continua usando OlympicProblem e a progressão antiga nesta etapa.
// Estes metadados não são deduzidos de difficulty, da prova ou de skills[0].

// Atlas Lite: sem banco de problemas, os vocabulários de classificação começam vazios.
export const PROBLEM_TYPES: Record<string, string> = {}
export const SOLUTION_TECHNIQUES: Record<string, string> = {}
export type OlympicProblemType = string
export type OlympicTechnique = string

export const SOURCE_KINDS = ['olimpiada', 'vestibular', 'banco', 'revista', 'livro', 'outro'] as const
export const PROBLEM_FORMATS = ['multipla-escolha', 'resposta', 'discursiva', 'demonstracao'] as const
export const SOLUTION_KINDS = ['oficial', 'atlas', 'gabarito', 'nenhuma'] as const
export const REQUIREMENT_LEVELS = ['teoria', 'aplicacao', 'fluencia'] as const
export const OLYMPIC_BANDS = ['aquecimento', 'solido', 'forte', 'profundo', 'extremo'] as const
export const CLASSIFICATION_LEVELS = ['baixa', 'media', 'alta'] as const
export const REVIEW_STATUSES = ['ia', 'ia-dupla', 'conferida'] as const
export const REVIEW_SOURCES = ['solucao-oficial', 'solucao-atlas', 'gabarito'] as const

export interface OlympicSourceV2 {
  contest: string
  kind: typeof SOURCE_KINDS[number]
  year: number
  level?: string
  phase?: string
  number: string
}

export interface OlympicRequirement {
  skill: string
  as: typeof REQUIREMENT_LEVELS[number]
  why: string
}

export interface OlympicProblemV2 {
  /** Estável: as tentativas continuam apontando para este mesmo id. */
  id: string
  source: OlympicSourceV2
  links: {
    statement: string
    solution?: string
    solutionKind: typeof SOLUTION_KINDS[number]
  }
  content?: ProblemContent
  format: typeof PROBLEM_FORMATS[number]
  /** Resposta final curta opcional, de até 60 caracteres. */
  answer?: string
  /**
   * Resposta por item, com a forma de cada uma (número, conjunto, tuplas, expressão, texto ou demonstração).
   * Exige `answer` (o resumo da resposta) e só vale para respostas e discursivas.
   */
  answerItems?: AnswerItem[]
  type: OlympicProblemType
  mainSkill: string
  alsoSkills: string[]
  requires: OlympicRequirement[]
  solutionTechniques: OlympicTechnique[]
  band: typeof OLYMPIC_BANDS[number]
  withinBand: typeof CLASSIFICATION_LEVELS[number]
  comparedTo: string[]
  confidence: typeof CLASSIFICATION_LEVELS[number]
  minutes: number
  /** Até duas frases próprias e distintas, de até 160 caracteres; nunca a resposta. */
  hints?: string[]
  /** Aviso de curadoria sobre a fonte, sem corrigir ou reproduzir a solução. */
  warning?: string
  review: {
    status: typeof REVIEW_STATUSES[number]
    from: typeof REVIEW_SOURCES[number]
    at: string
  }
  sameAs: string[]
  verifiedAt: string
  origin: OlympicOrigin
}

// ── Registro da tentativa (plano D2 e D9) ─────────────────────────────────

/**
 * Resultado do 1º toque. As cinco opções de D2, na ordem da tela; "Pausar" não é
 * resultado (o problema fica em andamento, ver `InProgress`). `nao-resolvi` só existe
 * em registros antigos: o app não grava mais esse valor, mas lê e preserva o que existe.
 */
export type AttemptResult = 'sozinho' | 'caminho' | 'ideia' | 'com-dica' | 'nao-comecei' | 'nao-resolvi'

/** As opções do 1º toque, na ordem de D2. */
export const ATTEMPT_OPTIONS = ['sozinho', 'caminho', 'ideia', 'com-dica', 'nao-comecei'] as const satisfies readonly AttemptResult[]

/** Todos os valores que podem estar gravados (as opções e o registro antigo). */
export const ATTEMPT_RESULTS: readonly AttemptResult[] = [...ATTEMPT_OPTIONS, 'nao-resolvi']

/** Ajuda usada, da menor para a maior: dica 1 (a técnica), dica 2 (a observação-chave), solução. */
export const HELP_LEVELS = ['dica-1', 'dica-2', 'solucao'] as const
export type HelpLevel = (typeof HELP_LEVELS)[number]

/** O que faltou (2º toque, opcional, só quando não foi "sozinho"). */
export const MISSING_PIECES = ['teoria', 'ideia', 'conta', 'tempo'] as const
export type MissingPiece = (typeof MISSING_PIECES)[number]

/** Técnicas que você confirmou depois de "sozinho": no máximo estas, de até este tamanho. */
export const MAX_TECHNIQUES = 8
export const MAX_TECHNIQUE_LENGTH = 60

export interface Attempt {
  id: string
  problemId: string
  at: string
  result: AttemptResult
  /** a maior ajuda usada nesta tentativa (ausente: nenhuma, ou não informada) */
  help?: HelpLevel
  /** "o que faltou?" (opcional; nunca em "sozinho") */
  missing?: MissingPiece
  /** "técnicas que usei" (opcional; só em "sozinho") */
  techniques?: string[]
  minutes?: number
  notes?: string
}

/**
 * Problema em andamento: pausado, ou com ajuda já pedida, ainda sem resultado final.
 * Um por problema (item `inProgress` da sincronização, plano E3). O resultado final
 * vira uma `Attempt`, que leva a ajuda usada, e o andamento some.
 */
export interface InProgress {
  /** cada vez que você pausou (ISO), da mais antiga para a mais recente */
  pauses: string[]
  /** a maior ajuda já vista neste problema enquanto ele está em andamento */
  help?: HelpLevel
}

export const ATTEMPT_LABEL: Record<AttemptResult, string> = {
  sozinho: 'Resolvi sozinho',
  caminho: 'Achei o caminho, mas não concluí',
  ideia: 'Tive uma ideia, mas não fechou',
  'com-dica': 'Resolvi com dica',
  'nao-comecei': 'Não soube começar',
  'nao-resolvi': 'Não resolvi (registro antigo)',
}

export const HELP_LABEL: Record<HelpLevel, string> = { 'dica-1': 'dica 1', 'dica-2': 'dica 2', solucao: 'solução' }

export const MISSING_LABEL: Record<MissingPiece, string> = { teoria: 'Teoria', ideia: 'A ideia', conta: 'A conta', tempo: 'Tempo' }

/**
 * O que uma tentativa conta (D2), sem depender de quando foi gravada:
 *  • independente: resolveu sozinho;
 *  • estratégia: achou o caminho sozinho, mas não concluiu (não é resolução independente);
 *  • apoio: fronteira com apoio (ideia que não fechou, ou qualquer resultado com ajuda);
 *  • sem evidência: não soube começar, ou o "não resolvi" antigo.
 */
export type AttemptMeaning = 'independente' | 'estrategia' | 'apoio' | 'sem-evidencia'

export function attemptMeaning(attempt: Pick<Attempt, 'result' | 'help'>): AttemptMeaning {
  switch (attempt.result) {
    case 'nao-comecei':
    case 'nao-resolvi':
      return 'sem-evidencia'
    case 'ideia':
    case 'com-dica':
      return 'apoio'
    // com ajuda, nem "sozinho" nem "achei o caminho" são seus sem apoio (D9)
    case 'caminho':
      return attempt.help ? 'apoio' : 'estrategia'
    case 'sozinho':
      return attempt.help ? 'apoio' : 'independente'
  }
}

/**
 * O estágio da habilidade (o caminho pelo material do curso, em `knowledge.ts`) só conhece
 * três resultados. Cada tentativa entra nele pelo sentido novo: só a resolução
 * independente é "sozinho"; estratégia e apoio são neutros, como o "com dica" antigo;
 * sem evidência é o "não resolvi" de antes. A conquista por faixa não passa por aqui:
 * vem de `evidence.ts`, direto de `attemptMeaning`.
 */
export function legacyChallengeResult(attempt: Pick<Attempt, 'result' | 'help'>): 'sozinho' | 'com-dica' | 'nao-resolvi' {
  const meaning = attemptMeaning(attempt)
  return meaning === 'independente' ? 'sozinho' : meaning === 'sem-evidencia' ? 'nao-resolvi' : 'com-dica'
}

/** O resultado em texto, com a ajuda quando ela foi registrada: "Resolvi com dica (dica 2)". */
export function attemptLabel(attempt: Pick<Attempt, 'result' | 'help'>): string {
  return attempt.help ? `${ATTEMPT_LABEL[attempt.result]} (${HELP_LABEL[attempt.help]})` : ATTEMPT_LABEL[attempt.result]
}

const helpRank = (help: HelpLevel | undefined) => (help ? HELP_LEVELS.indexOf(help) : -1)

/** A maior das duas ajudas (ver solução depois da dica 1 é ter visto a solução). */
export const moreHelp = (a: HelpLevel | undefined, b: HelpLevel | undefined): HelpLevel | undefined => (helpRank(b) > helpRank(a) ? b : a)

/**
 * A ajuda que o problema oferece, em ordem (D9): dica 1 e dica 2 quando há dicas
 * confiáveis na classificação, depois a solução oficial. Sem dica, vai direto à solução.
 */
type ProblemHelp = Pick<OlympicProblem, 'hints' | 'solutionUrl' | 'content' | 'warning' | 'answer' | 'format'>

/**
 * Questão sem gabarito válido (anulada pela fonte): objetiva, com aviso de curadoria e sem `answer`. Não há resposta
 * para conferir nem resolução a consultar: o link da fonte só mostra a anulação. É só consulta (decisão de produto, PR37):
 *  • consultá-la não é ajuda de resolução (não grava `help`, não leva o problema a "em andamento" em Hoje);
 *  • ela não conta para nada: tentativa, faixa, evidência, histórico, progresso nem plano. `olympicOf` deixa as
 *    tentativas e o andamento que já estiverem salvos fora das contas, sem apagar nada do que foi guardado.
 */
export const isAnswerless = (problem: Pick<OlympicProblem, 'warning' | 'answer' | 'format'>) =>
  !!problem.warning && problem.answer === undefined && problem.format !== 'demonstracao'

export function helpSteps(problem: ProblemHelp): HelpLevel[] {
  const hints = (problem.hints ?? []).slice(0, 2).map((_, i) => HELP_LEVELS[i])
  if (isAnswerless(problem)) return hints
  return problem.content?.solution || problem.solutionUrl ? [...hints, 'solucao'] : hints
}

/** A próxima ajuda depois da que você já viu, ou nada se não há mais. */
export function nextHelp(problem: ProblemHelp, seen: HelpLevel | undefined): HelpLevel | undefined {
  return helpSteps(problem).find((step) => helpRank(step) > helpRank(seen))
}

/**
 * Depois de "faltou a ideia" num problema que você não resolveu (D9): a próxima ajuda a
 * oferecer. Primeiro a dica 1 (a técnica), depois a dica 2 (a observação-chave), e só
 * então a solução oficial; sem dica confiável, vai direto à solução. `open` é o andamento
 * do problema, que guarda a ajuda vista depois da tentativa.
 */
export function helpAfterMissingIdea(
  problem: ProblemHelp,
  attempt: Pick<Attempt, 'result' | 'help' | 'missing'>,
  open?: Pick<InProgress, 'help'>,
): HelpLevel | undefined {
  const stuck = attempt.result === 'ideia' || attempt.result === 'nao-comecei' || attempt.result === 'nao-resolvi'
  if (attempt.missing !== 'ideia' || !stuck) return undefined
  return nextHelp(problem, moreHelp(attempt.help, open?.help))
}

/** Técnicas digitadas ou marcadas: sem espaços nas pontas, sem repetir, no limite. */
export function cleanTechniques(values: string[]): string[] {
  const out: string[] = []
  for (const value of values) {
    const t = value.trim().replace(/\s+/g, ' ')
    if (!t || t.length > MAX_TECHNIQUE_LENGTH || out.some((x) => x.toLowerCase() === t.toLowerCase())) continue
    out.push(t)
    if (out.length === MAX_TECHNIQUES) break
  }
  return out
}

/**
 * Fecha uma tentativa: junta a ajuda já vista no andamento e mantém as regras do
 * registro. Depois de qualquer ajuda, "resolvi sozinho" é "resolvi com dica"; "o que
 * faltou?" não cabe em "sozinho" e "técnicas que usei" só cabe nele.
 */
export function finalizeAttempt(attempt: Attempt, open?: InProgress): Attempt {
  const help = moreHelp(attempt.help, open?.help)
  const result: AttemptResult = attempt.result === 'sozinho' && help ? 'com-dica' : attempt.result
  const { help: _h, missing, techniques, ...rest } = attempt
  const tech = result === 'sozinho' && techniques ? cleanTechniques(techniques) : []
  return {
    ...rest,
    result,
    ...(help && { help }),
    ...(result !== 'sozinho' && missing && { missing }),
    ...(tech.length && { techniques: tech }),
  }
}

/**
 * O 2º toque (opcional), sobre uma tentativa já gravada. `null` apaga a resposta;
 * ausente mantém. O que não cabe no resultado (ver `finalizeAttempt`) é ignorado.
 */
export function amendAttempt(
  attempt: Attempt,
  patch: { missing?: MissingPiece | null; techniques?: string[] | null; help?: HelpLevel | null },
): Attempt {
  const next: Attempt = { ...attempt }
  if (patch.missing === null) delete next.missing
  else if (patch.missing) next.missing = patch.missing
  if (patch.techniques === null) delete next.techniques
  else if (patch.techniques) next.techniques = patch.techniques
  // a ajuda informada depois só vale para "com dica" sem ajuda registrada pelo app
  if (patch.help === null && attempt.result === 'com-dica') delete next.help
  else if (patch.help && attempt.result === 'com-dica') next.help = patch.help
  return finalizeAttempt(next)
}

const isAttemptResult = (value: unknown): value is AttemptResult => ATTEMPT_RESULTS.includes(value as AttemptResult)
export const isHelpLevel = (value: unknown): value is HelpLevel => HELP_LEVELS.includes(value as HelpLevel)
export const isMissingPiece = (value: unknown): value is MissingPiece => MISSING_PIECES.includes(value as MissingPiece)

const ATTEMPT_FIELDS = ['id', 'problemId', 'at', 'result', 'help', 'missing', 'techniques', 'minutes', 'notes']

/**
 * Confere uma tentativa como o app a grava. Devolve a tentativa ou o motivo. Lê os
 * registros antigos (`sozinho`, `com-dica`, `nao-resolvi`, sem os campos novos) sem
 * mudar nada neles.
 */
export function validateAttempt(raw: unknown): Attempt | string {
  if (!isRecord(raw)) return 'formato inválido'
  const extra = Object.keys(raw).find((key) => !ATTEMPT_FIELDS.includes(key))
  if (extra) return `campo desconhecido (${extra})`
  const { id, problemId, at, result, help, missing, techniques, minutes, notes } = raw
  if (typeof id !== 'string' || !id.trim()) return 'falta o id'
  if (typeof problemId !== 'string' || !problemId.trim()) return 'falta o problema'
  if (!isTimestamp(at)) return 'data inválida'
  if (!isAttemptResult(result)) return 'resultado desconhecido'
  if (help !== undefined && !isHelpLevel(help)) return 'ajuda desconhecida'
  if (help !== undefined && result === 'sozinho') return '"resolvi sozinho" não tem ajuda'
  if (missing !== undefined && !isMissingPiece(missing)) return '"o que faltou" desconhecido'
  if (missing !== undefined && result === 'sozinho') return '"o que faltou" não cabe em "resolvi sozinho"'
  if (techniques !== undefined) {
    if (result !== 'sozinho') return '"técnicas que usei" só cabe em "resolvi sozinho"'
    if (!Array.isArray(techniques) || !techniques.length || techniques.some((t) => typeof t !== 'string') || cleanTechniques(techniques as string[]).length !== techniques.length || (techniques as string[]).some((t) => t !== t.trim()))
      return 'técnicas inválidas'
  }
  if (minutes !== undefined && !(typeof minutes === 'number' && Number.isFinite(minutes) && minutes > 0)) return 'minutos inválidos'
  if (notes !== undefined && typeof notes !== 'string') return 'anotação inválida'
  return {
    id,
    problemId,
    at,
    result,
    ...(help !== undefined && { help }),
    ...(missing !== undefined && { missing }),
    ...(techniques !== undefined && { techniques: [...(techniques as string[])] }),
    ...(minutes !== undefined && { minutes }),
    ...(notes !== undefined && { notes }),
  }
}

/** Confere um andamento como o app o grava. Devolve o andamento ou o motivo. */
export function validateInProgress(raw: unknown): InProgress | string {
  if (!isRecord(raw)) return 'formato inválido'
  const extra = Object.keys(raw).find((key) => key !== 'pauses' && key !== 'help')
  if (extra) return `campo desconhecido (${extra})`
  if (!Array.isArray(raw.pauses) || ![...raw.pauses].every(isTimestamp)) return 'pausas inválidas'
  if (raw.help !== undefined && !isHelpLevel(raw.help)) return 'ajuda desconhecida'
  if (!raw.pauses.length && raw.help === undefined) return 'andamento vazio'
  return { pauses: [...raw.pauses], ...(raw.help !== undefined && { help: raw.help }) }
}

export const DIFFICULTY_LABEL: Record<OlympicProblem['difficulty'], string> = {
  1: 'acessível',
  2: 'moderado',
  3: 'desafiador',
  4: 'difícil',
  5: 'muito difícil',
}

/**
 * Recomendação automática (sessão de Hoje e desafios da trilha): só problemas cuja ajuda final é uma solução.
 * Fonte que publica só o gabarito (vestibular) fica no banco, com filtros, contagens e enunciado, mas não é sugerida:
 * a "ajuda final" dela seria entregar a resposta. Problemas seus (sem tipo de solução) continuam elegíveis.
 */
export const isRecommendable = (problem: { solutionKind?: OlympicProblemV2['links']['solutionKind'] }) => problem.solutionKind !== 'gabarito'

/** Como chamar a ajuda final do problema: a solução produzida pelo Atlas, a solução em texto, a solução oficial ou, quando a fonte só publica respostas, o gabarito oficial. */
export function solutionNoun(problem: Pick<OlympicProblem, 'content' | 'solutionKind'>): string {
  if (problem.solutionKind === 'atlas') return 'a solução produzida pelo Atlas'
  if (problem.content?.solution) return 'a solução'
  return problem.solutionKind === 'gabarito' ? 'o gabarito oficial' : 'a solução oficial'
}

export function problemLabel(problem: OlympicProblem): string {
  const { competition, year, level, phase, number } = problem.source
  return [`${competition} ${year}`, level, phase, `Questão ${number}`].filter(Boolean).join(' · ')
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isHttpsUrl = (value: unknown): value is string => {
  if (typeof value !== 'string') return false
  try {
    return new URL(value).protocol === 'https:'
  } catch {
    return false
  }
}

const strings = (value: unknown) => (Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string' && !!v.trim()) : [])

/**
 * Valida um problema. Devolve o problema ou o motivo da recusa. A seleção do
 * Atlas exige link conferido; o que você cadastra exige fonte, link e habilidade.
 */
export function validateProblem(raw: unknown, origin: OlympicOrigin, knownSkills: Set<string>): OlympicProblem | string {
  if (!isRecord(raw)) return 'formato inválido'
  if (['links', 'content', 'format', 'answer', 'answerItems', 'type', 'mainSkill', 'alsoSkills', 'solutionTechniques', 'band', 'withinBand', 'comparedTo', 'confidence', 'minutes', 'hints', 'warning', 'sameAs'].some(key => key in raw)) return 'schema v2: use validateProblemV2 para preservar os metadados'
  const { id, source, url, solutionUrl, skills, requires, difficulty, techniques, verifiedAt } = raw
  if (typeof id !== 'string' || !id.trim()) return 'falta o id'
  // Tolera o marcador derivado de uma leitura anterior, mas não descarta uma revisão real.
  if (raw.review !== undefined && (!isRecord(raw.review) || raw.review.status !== 'a-reclassificar' || Object.keys(raw.review).some(key => key !== 'status'))) return `${id}: review incompatível com o legado: use validateProblemV2 para preservar os metadados v2`
  if (!isRecord(source)) return `${id}: falta a fonte`
  const competition = typeof source.competition === 'string' ? source.competition.trim() : ''
  const year = source.year
  const number = typeof source.number === 'string' || typeof source.number === 'number' ? String(source.number).trim() : ''
  if (!competition) return `${id}: falta a competição`
  if (typeof year !== 'number' || !Number.isInteger(year) || year < 1900 || year > 2100) return `${id}: ano inválido`
  if (!number) return `${id}: falta o número da questão`
  if (!isHttpsUrl(url)) return `${id}: o link precisa ser https`
  if (solutionUrl !== undefined && !isHttpsUrl(solutionUrl)) return `${id}: o link da solução precisa ser https`
  const trained = strings(skills)
  if (!trained.length) return `${id}: indique ao menos uma habilidade`
  const required = strings(requires)
  const unknown = [...trained, ...required].filter((s) => !knownSkills.has(s))
  if (unknown.length) return `${id}: habilidade desconhecida (${unknown.join(', ')})`
  if (![1, 2, 3, 4, 5].includes(difficulty as number)) return `${id}: dificuldade deve ser de 1 a 5`
  if (origin === 'atlas' && typeof verifiedAt !== 'string') return `${id}: link ainda não conferido (verifiedAt)`
  const level = typeof source.level === 'string' && source.level.trim() ? source.level.trim() : undefined
  const phase = typeof source.phase === 'string' && source.phase.trim() ? source.phase.trim() : undefined
  const tech = strings(techniques)
  return {
    id,
    source: { competition, year, number, ...(level && { level }), ...(phase && { phase }) },
    url,
    ...(typeof solutionUrl === 'string' && { solutionUrl }),
    skills: [...new Set(trained)],
    requires: [...new Set(required)].filter((s) => !trained.includes(s)),
    difficulty: difficulty as OlympicProblem['difficulty'],
    ...(tech.length && { techniques: tech }),
    ...(typeof verifiedAt === 'string' && { verifiedAt }),
    origin,
  }
}

const isText = (value: unknown): value is string => typeof value === 'string' && !!value && value === value.trim()
const isBankId = (value: unknown): value is string => isText(value) && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(value)
// O spread materializa lacunas como undefined: every sozinho pula posições vazias.
const isStringList = (value: unknown): value is string[] => Array.isArray(value) && [...value].every(isText)
const isUnique = (values: string[]) => new Set(values).size === values.length
const oneOf = <T extends string>(value: unknown, values: readonly T[]): value is T =>
  typeof value === 'string' && values.includes(value as T)
const vocabularyKey = <T extends object>(value: unknown, vocabulary: T): value is Extract<keyof T, string> =>
  typeof value === 'string' && Object.hasOwn(vocabulary, value)
const extraField = (record: Record<string, unknown>, allowed: readonly string[]) => Object.keys(record).find(key => !allowed.includes(key))

function validateProblemContent(raw: unknown, format: OlympicProblemV2['format']): ProblemContent | string {
  if (!isRecord(raw)) return 'content precisa ser um objeto'
  const extra = extraField(raw, ['statement', 'choices', 'figures', 'solution', 'credit'])
  if (extra) return `content: campo não permitido (${extra})`
  const { statement, choices, figures, solution, credit } = raw
  if (!isText(statement)) return 'content.statement precisa ter o enunciado'
  if (solution !== undefined && !isText(solution)) return 'content.solution, quando existe, precisa ser um texto sem espaços nas extremidades'
  if (!isText(credit)) return 'content.credit precisa ter o crédito da fonte'
  let localChoices: string[] | undefined
  if (format === 'multipla-escolha') {
    if (!isStringList(choices) || choices.length !== ANSWER_CHOICES.length) return 'content.choices precisa ter as alternativas de A a E'
    localChoices = [...choices]
  } else if (choices !== undefined) return 'content.choices só é permitido em múltipla escolha'
  const localFigures: ProblemFigure[] = []
  if (figures !== undefined) {
    if (!Array.isArray(figures) || !figures.length) return 'content.figures precisa ser uma lista de figuras'
    for (const [i, figure] of figures.entries()) {
      if (!isRecord(figure) || extraField(figure, ['src', 'alt']) || !isText(figure.alt) ||
        !isText(figure.src) || !/^\/figuras\/(?:[a-z0-9-]+\/)*[a-z0-9-]+\.(?:png|webp|jpe?g)$/.test(figure.src)) {
        return `content.figures[${i}] precisa ter imagem local em /figuras/ e descrição alternativa`
      }
      localFigures.push({ src: figure.src, alt: figure.alt })
    }
  }
  const marker = new RegExp(PROBLEM_FIGURE_MARKER, 'g')
  for (const text of [statement, ...(solution !== undefined ? [solution] : []), ...(localChoices ?? [])]) {
    for (const [, index] of text.matchAll(marker)) {
      if (+index < 1 || +index > localFigures.length) return `content: referência a figura inexistente ([[fig:${index}]])`
    }
  }
  return { statement, ...(solution !== undefined && { solution }), credit, ...(localChoices && { choices: localChoices }), ...(localFigures.length && { figures: localFigures }) }
}

/** ISO, com dia do calendário válido; Date.parse sozinho aceita 30 de fevereiro. */
const isBankDate = (value: unknown): value is string => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)?)?$/.test(value)) return false
  if (!Number.isFinite(Date.parse(value))) return false
  return new Date(`${value.slice(0, 10)}T00:00:00Z`).toISOString().slice(0, 10) === value.slice(0, 10)
}

/**
 * Valida C1/C2 sem converter o formato legado nem adivinhar classificação.
 * Campos extras são recusados. A validade estrutural não certifica links ou a
 * qualidade da curadoria (tarefa B2).
 */
export function validateProblemV2(raw: unknown, origin: OlympicOrigin, knownSkills: Set<string>): OlympicProblemV2 | string {
  if (!isRecord(raw)) return 'schema v2: formato inválido'
  const { id, source, links, review, answer } = raw
  if (!isBankId(id)) return 'schema v2: id deve seguir o padrão [a-z0-9]+(-[a-z0-9]+)*'
  const fail = (reason: string) => `${id}: ${reason}`
  const extra = extraField(raw, ['id', 'source', 'links', 'content', 'format', 'answer', 'answerItems', 'type', 'mainSkill', 'alsoSkills', 'requires', 'solutionTechniques', 'band', 'withinBand', 'comparedTo', 'confidence', 'minutes', 'hints', 'warning', 'review', 'sameAs', 'verifiedAt', 'origin'])
  if (extra) return fail(`campo não permitido (${extra})`)
  if (raw.origin !== undefined && raw.origin !== origin) return fail('origin não corresponde à origem informada')
  if (!isRecord(source)) return fail('falta source')
  const sourceExtra = extraField(source, ['contest', 'kind', 'year', 'level', 'phase', 'number'])
  if (sourceExtra) return fail(`source: campo não permitido (${sourceExtra})`)
  if (!isText(source.contest)) return fail('source.contest: falta a competição ou há espaços nas extremidades')
  if (!oneOf(source.kind, SOURCE_KINDS)) return fail('source.kind inválido')
  if (typeof source.year !== 'number' || !Number.isInteger(source.year) || source.year < 1900 || source.year > 2100) return fail('source.year inválido')
  if (!isText(source.number)) return fail('source.number: falta o número da questão ou há espaços nas extremidades')
  for (const key of ['level', 'phase'] as const) {
    if (source[key] !== undefined && !isText(source[key])) return fail(`source.${key} inválido`)
  }
  if (!isRecord(links)) return fail('falta links')
  const linksExtra = extraField(links, ['statement', 'solution', 'solutionKind'])
  if (linksExtra) return fail(`links: campo não permitido (${linksExtra})`)
  if (!isText(links.statement) || !isHttpsUrl(links.statement)) return fail('links.statement precisa ser https, sem espaços nas extremidades')
  if (!oneOf(links.solutionKind, SOLUTION_KINDS)) return fail('links.solutionKind inválido')
  if (!oneOf(raw.format, PROBLEM_FORMATS)) return fail('format inválido')
  const content = raw.content === undefined ? undefined : validateProblemContent(raw.content, raw.format)
  if (typeof content === 'string') return fail(content)
  if (links.solutionKind === 'nenhuma') {
    if (links.solution !== undefined || content?.solution !== undefined) return fail('links.solution e content.solution devem estar ausentes quando solutionKind é nenhuma')
  } else if (links.solutionKind === 'atlas') {
    if (links.solution !== undefined) return fail('links.solution deve estar ausente quando solutionKind é atlas')
    if (content?.solution === undefined) return fail('content.solution é obrigatório quando solutionKind é atlas')
  } else if ((links.solution !== undefined || content?.solution === undefined) && (!isText(links.solution) || !isHttpsUrl(links.solution))) {
    return fail('links.solution precisa ser https para solução oficial ou gabarito, sem espaços nas extremidades')
  }
  if (answer !== undefined && !isProblemAnswer(answer, raw.format)) return fail(PROBLEM_ANSWER_ERROR)
  let answerItems: AnswerItem[] | undefined
  if (raw.answerItems !== undefined) {
    if (answer === undefined || raw.format === 'multipla-escolha' || raw.format === 'demonstracao') return fail('answerItems exige answer e formato resposta ou discursiva')
    const checked = validateAnswerItems(raw.answerItems)
    if (typeof checked === 'string') return fail(checked)
    if (links.solutionKind === 'atlas' && checked.some(item => item.disputed)) return fail('answerItems.disputed não se aplica quando solutionKind é atlas')
    answerItems = checked
  }
  if (!vocabularyKey(raw.type, PROBLEM_TYPES)) return fail('type fora do vocabulário')
  if (!isText(raw.mainSkill) || !knownSkills.has(raw.mainSkill)) return fail('mainSkill desconhecida ou ausente')
  if (!isStringList(raw.alsoSkills) || !isUnique(raw.alsoSkills) || raw.alsoSkills.includes(raw.mainSkill) || raw.alsoSkills.some(skill => !knownSkills.has(skill))) return fail('alsoSkills inválidas, repetidas ou iguais à principal')
  if (!Array.isArray(raw.requires)) return fail('requires precisa ser uma lista')
  const requires: OlympicRequirement[] = []
  for (const [i, required] of raw.requires.entries()) {
    if (!isRecord(required)) return fail(`requires[${i}] precisa ter skill, as e why`)
    const requiredExtra = extraField(required, ['skill', 'as', 'why'])
    if (requiredExtra) return fail(`requires[${i}]: campo não permitido (${requiredExtra})`)
    if (!isText(required.skill) || !knownSkills.has(required.skill)) return fail(`requires[${i}].skill desconhecida ou ausente`)
    if (required.skill === raw.mainSkill || raw.alsoSkills.includes(required.skill)) return fail(`requires[${i}].skill repete a principal ou uma auxiliar`)
    if (!oneOf(required.as, REQUIREMENT_LEVELS)) return fail(`requires[${i}].as inválido`)
    if (!isText(required.why)) return fail(`requires[${i}].why: falta o motivo ou há espaços nas extremidades`)
    if (requires.some(r => r.skill === required.skill)) return fail(`requires[${i}]: habilidade repetida`)
    requires.push({ skill: required.skill, as: required.as, why: required.why })
  }
  if (!isStringList(raw.solutionTechniques) || !isUnique(raw.solutionTechniques) || !raw.solutionTechniques.every(t => vocabularyKey(t, SOLUTION_TECHNIQUES))) return fail('solutionTechniques fora do vocabulário ou repetidas')
  if (!oneOf(raw.band, OLYMPIC_BANDS)) return fail('band inválida')
  if (!oneOf(raw.withinBand, CLASSIFICATION_LEVELS)) return fail('withinBand inválida')
  if (!oneOf(raw.confidence, CLASSIFICATION_LEVELS)) return fail('confidence inválida')
  if (typeof raw.minutes !== 'number' || !Number.isFinite(raw.minutes) || raw.minutes <= 0) return fail('minutes deve ser um número positivo e finito')
  for (const key of ['comparedTo', 'sameAs'] as const) {
    const values = raw[key]
    if (!isStringList(values) || !values.every(isBankId) || !isUnique(values) || values.includes(id)) return fail(`${key} precisa ser uma lista de ids válidos e distintos, sem o próprio problema`)
    if (key === 'comparedTo' && !values.length) return fail('comparedTo precisa indicar ao menos uma âncora')
  }
  if (!isRecord(review)) return fail('falta review')
  const reviewExtra = extraField(review, ['status', 'from', 'at'])
  if (reviewExtra) return fail(`review: campo não permitido (${reviewExtra})`)
  if (!oneOf(review.status, REVIEW_STATUSES)) return fail('review.status inválido')
  if (!oneOf(review.from, REVIEW_SOURCES)) return fail('review.from inválido')
  if (review.from === 'solucao-oficial' && links.solutionKind !== 'oficial') return fail('review.from solucao-oficial exige links.solutionKind oficial')
  if (review.from === 'solucao-atlas' && links.solutionKind !== 'atlas') return fail('review.from solucao-atlas exige links.solutionKind atlas')
  if (review.from === 'gabarito' && (links.solutionKind === 'nenhuma' || links.solutionKind === 'atlas')) return fail('review.from gabarito exige links.solutionKind oficial ou gabarito')
  if (!isBankDate(review.at)) return fail('review.at: data inválida')
  if (!isBankDate(raw.verifiedAt)) return fail('verifiedAt: data inválida')
  if (raw.warning !== undefined && !isText(raw.warning)) return fail('warning deve ser um texto não vazio, sem espaços nas extremidades')
  if (raw.hints !== undefined) {
    if (!isStringList(raw.hints) || raw.hints.length > 2 || !isUnique(raw.hints) || raw.hints.some(hint => hint.length > 160)) return fail('hints deve conter até duas frases distintas de 1 a 160 caracteres, sem espaços nas extremidades')
    if (raw.hints.length && (review.status === 'ia' || raw.confidence === 'baixa' || review.from !== 'solucao-oficial' || links.solutionKind !== 'oficial')) return fail('hints exige solução oficial, revisão confirmada e confiança ao menos média')
  }
  if (review.status === 'ia' && raw.confidence !== 'baixa') return fail('confidence deve ser baixa com uma única passada (ia)')
  if (review.status === 'ia-dupla' && raw.confidence === 'baixa') return fail('confidence de ia-dupla exige passadas concordantes (ao menos média)')
  return {
    id,
    source: {
      contest: source.contest, kind: source.kind, year: source.year, number: source.number,
      ...(typeof source.level === 'string' && { level: source.level }),
      ...(typeof source.phase === 'string' && { phase: source.phase }),
    },
    links: { statement: links.statement, solutionKind: links.solutionKind, ...(typeof links.solution === 'string' && { solution: links.solution }) },
    ...(content && { content }),
    format: raw.format,
    ...(answer !== undefined && { answer }),
    ...(answerItems && { answerItems }),
    type: raw.type,
    mainSkill: raw.mainSkill,
    alsoSkills: [...raw.alsoSkills],
    requires,
    solutionTechniques: [...raw.solutionTechniques] as OlympicTechnique[],
    band: raw.band,
    withinBand: raw.withinBand,
    comparedTo: [...raw.comparedTo as string[]],
    confidence: raw.confidence,
    minutes: raw.minutes,
    ...(Array.isArray(raw.hints) && { hints: [...raw.hints] as string[] }),
    ...(typeof raw.warning === 'string' && { warning: raw.warning }),
    review: { status: review.status, from: review.from, at: review.at },
    sameAs: [...raw.sameAs as string[]],
    verifiedAt: raw.verifiedAt,
    origin,
  }
}

/** Lê o arquivo do banco. Itens inválidos ficam de fora, com o motivo. */
export function parseOlympicBank(raw: unknown, knownSkills: Set<string>): { problems: OlympicProblem[]; issues: string[] } {
  const list = isRecord(raw) && Array.isArray(raw.problems) ? raw.problems : undefined
  if (!list) return { problems: [], issues: ['O arquivo precisa ter uma lista "problems".'] }
  const problems: OlympicProblem[] = []
  const issues: string[] = []
  const ids = new Set<string>()
  for (const entry of list) {
    const result = validateProblem(entry, 'atlas', knownSkills)
    if (typeof result === 'string') issues.push(result)
    else if (ids.has(result.id)) issues.push(`${result.id}: id repetido`)
    else {
      ids.add(result.id)
      problems.push({ ...result, review: { status: 'a-reclassificar' } })
    }
  }
  return { problems, issues }
}

// ── Recomendação ─────────────────────────────────────────────────────────

/** Uma habilidade está pronta para desafios no nível 3 (ou dominada). */
export const readyForChallenges = (stage: SkillStage | undefined) => !!stage && stageIndex(stage) >= stageIndex('desafiar')

export interface ChallengeView {
  problem: OlympicProblem
  attempts: Attempt[]
  solved: boolean
  /** habilidades que ainda faltam para o desafio ser recomendado */
  missing: string[]
  /**
   * Pode ser sugerido automaticamente (ver `isRecommendable`). Quem não pode (vestibular, só gabarito) continua na lista: o
   * histórico e a contagem de tentativas da habilidade são de todos os problemas, a recomendação é só dos recomendáveis.
   */
  recommendable: boolean
}

/**
 * Ordem das fontes do plano (B4), só para desempatar problemas da mesma faixa: a primeira fonte da lista fica na
 * frente, como era antes de o banco ter outras fontes (sem isto o desempate seria a ordem alfabética
 * do id). Fonte fora da lista empata com a primeira.
 * Provisório: o seletor do PR-P3 (plano D8) escolhe por faixa de trabalho e variedade.
 */
const SOURCE_ORDER = ['OLIMPÍADA EXEMPLO', 'OLIMPÍADA MODELO']
const sourceRank = (problem: OlympicProblem) => Math.max(0, SOURCE_ORDER.indexOf(problem.source.competition.trim().toUpperCase()))

/**
 * Desafios de uma habilidade, em ordem de progressão: os acessíveis (todos os
 * pré-requisitos reais prontos) primeiro, do mais fácil ao mais difícil; os
 * resolvidos sozinho saem da frente.
 */
export function challengesFor(
  skillId: string,
  problems: OlympicProblem[],
  attempts: Attempt[],
  stageOf: (skillId: string) => SkillStage | undefined,
): ChallengeView[] {
  return problems
    .filter((p) => p.skills.includes(skillId))
    .map((problem) => {
      const mine = attempts.filter((a) => a.problemId === problem.id).sort((a, b) => a.at.localeCompare(b.at))
      return {
        problem,
        attempts: mine,
        solved: mine.some((a) => attemptMeaning(a) === 'independente'),
        missing: [...problem.skills, ...problem.requires].filter((id) => !readyForChallenges(stageOf(id))),
        recommendable: isRecommendable(problem),
      }
    })
    .sort(
      (a, b) =>
        Number(a.missing.length > 0) - Number(b.missing.length > 0) ||
        Number(a.solved) - Number(b.solved) ||
        a.problem.difficulty - b.problem.difficulty ||
        sourceRank(a.problem) - sourceRank(b.problem) ||
        a.problem.id.localeCompare(b.problem.id),
    )
}

/** O próximo desafio recomendado: acessível, não resolvido sozinho, o mais fácil primeiro. */
export const nextChallenge = (views: ChallengeView[]) => views.find((v) => v.recommendable && !v.missing.length && !v.solved)

/** Por que não há desafio para recomendar — dito, nunca preenchido com outra coisa. */
export function challengeGap(all: ChallengeView[]): 'none-registered' | 'blocked' | 'all-solved' | undefined {
  // a lacuna é do que se pode recomendar; o que só entra no histórico não preenche nem cria lacuna
  const views = all.filter((v) => v.recommendable)
  if (!views.length) return 'none-registered'
  if (nextChallenge(views)) return undefined
  if (views.some((v) => v.missing.length)) return 'blocked'
  return 'all-solved'
}
