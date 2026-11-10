import { useSyncExternalStore } from 'react'
import type {
  Module,
  ModuleOrigin,
  PracticeResult,
  Review,
  ReviewResult,
  Settings,
  StudyItem,
  StudyRecord,
  StudyStatus,
} from '../data/types'
import { catalogItems } from '../data/courseCatalog'
import { knowledgeFrom, type DeclaredLevel, type KnowledgeState } from '../curriculum/knowledge'
import { amendAttempt, finalizeAttempt, moreHelp, type Attempt, type HelpLevel, type InProgress, type MissingPiece, type OlympicProblem } from '../curriculum/olympic'
import { unansweredGroups } from '../curriculum/onboarding'
import { addDays, startOfDay } from '../lib/date'
import { uid } from '../lib/text'
import { CATALOG_VERSION, migrateCatalogIds } from './migrations'
import { deviceClock } from './sync/device'
import { publishedEdits } from './sync/history'
import { atlasStateToItems, observeVersions, readVersions, stampVersions, versionsOnLoad, withoutVersions, withVersions, SYNC_FIELD, type ItemVersions } from './sync/items'

/** Ajustes do plano semanal feitos por você. */
export interface PlannerState {
  /** dias (AAAA-MM-DD) marcados como indisponíveis */
  unavailable: string[]
  /** atividade → primeiro dia em que pode voltar ao plano */
  postponed: Record<string, string>
}

export const emptyPlanner: PlannerState = { unavailable: [], postponed: {} }

export interface AtlasState {
  version: 1
  /** versão dos ids do catálogo (ver migrations.ts) */
  catalogVersion?: number
  records: Record<string, StudyRecord>
  reviews: Review[]
  focusModuleId?: string
  moduleOrigins: Record<string, ModuleOrigin>
  customModules: Module[]
  customItems: StudyItem[]
  settings: Settings
  planner?: PlannerState
  /** ponto de partida e autoavaliação por habilidade (ver curriculum/knowledge.ts) */
  knowledge?: KnowledgeState
  /** banco olímpico: problemas que você cadastrou, as suas tentativas e os problemas em andamento (validados na leitura) */
  olympic?: OlympicState
}

export interface OlympicState {
  problems: OlympicProblem[]
  attempts: Attempt[]
  /** problema → andamento (pausado ou com ajuda pedida); ausente quando não há nenhum */
  inProgress?: Record<string, InProgress>
}

export type Action =
  | { type: 'setStatus'; itemId: string; moduleId: string; status: StudyStatus }
  | { type: 'setNotes'; itemId: string; notes: string }
  | { type: 'setResult'; itemId: string; result: PracticeResult | null }
  | { type: 'setCompared'; itemId: string; value: boolean }
  | { type: 'focusModule'; moduleId: string }
  | { type: 'scheduleReview'; itemId: string; inDays: number }
  | { type: 'cancelReview'; itemId: string }
  | { type: 'answerReview'; reviewId: string; result: ReviewResult }
  | { type: 'revealSolution'; reviewId: string }
  | { type: 'loadDemoReviews'; itemIds: string[] }
  | { type: 'setModuleOrigin'; moduleId: string; origin: ModuleOrigin }
  | { type: 'addModule'; module: Module }
  | { type: 'removeModule'; moduleId: string }
  | { type: 'addItem'; item: StudyItem }
  | { type: 'removeItem'; itemId: string }
  | { type: 'revertStatus'; itemId: string; previous?: StudyRecord }
  | { type: 'revertReview'; previous: Review }
  | { type: 'setUnavailable'; date: string; unavailable: boolean }
  | { type: 'postpone'; itemId: string; until: string }
  | { type: 'cancelPostpone'; itemId: string }
  | { type: 'declareSkills'; skillIds: string[]; level: DeclaredLevel | null }
  | { type: 'setSkillFlag'; skillIds: string[]; flag: 'difficulty' | 'deepen'; value: boolean }
  | { type: 'setModuleWatched'; moduleId: string; watched: boolean }
  | { type: 'setKeepUnPractice'; value: boolean }
  | { type: 'completeOnboarding' }
  /** `attempts` e `inProgress`: ao desfazer a remoção, as tentativas e o andamento voltam junto */
  | { type: 'addProblem'; problem: OlympicProblem; attempts?: Attempt[]; inProgress?: InProgress }
  | { type: 'removeProblem'; problemId: string }
  /** o 1º toque: grava a tentativa (com a ajuda do andamento) e encerra o andamento */
  | { type: 'recordAttempt'; attempt: Attempt }
  /** desfazer o registro; `inProgress` devolve o andamento que ele encerrou */
  | { type: 'removeAttempt'; attemptId: string; inProgress?: InProgress }
  /** o 2º toque, opcional: `null` apaga a resposta */
  | { type: 'amendAttempt'; attemptId: string; missing?: MissingPiece | null; techniques?: string[] | null; help?: HelpLevel | null }
  /** "Pausar": o problema continua em andamento na próxima sessão */
  | { type: 'pauseProblem'; problemId: string }
  /** "Pedir dica": anota a ajuda vista no andamento do problema */
  | { type: 'useHelp'; problemId: string; help: HelpLevel }
  /** desfazer uma pausa: tira só aquela pausa; a ajuda vista depois dela fica */
  | { type: 'undoPause'; problemId: string; pausedAt: string }
  | { type: 'reset' }

/** Intervalos de demonstração; o produto real terá agendamento adaptável. */
export const REVIEW_INTERVAL_DAYS: Record<ReviewResult, number> = { solo: 7, helped: 2 }

export const STATE_STORAGE_KEY = 'atlas.state.v1'

export const initialState: AtlasState = {
  version: 1,
  catalogVersion: CATALOG_VERSION,
  records: {},
  reviews: [],
  moduleOrigins: {},
  customModules: [],
  customItems: [],
  settings: {},
}

const now = () => new Date().toISOString()

function withoutKey<T>(record: Record<string, T>, key: string): Record<string, T> {
  const copy = { ...record }
  delete copy[key]
  return copy
}

function patchRecord(state: AtlasState, itemId: string, patch: Partial<StudyRecord>): AtlasState {
  const previous: StudyRecord = state.records[itemId] ?? { itemId, status: 'pending', updatedAt: now() }
  return {
    ...state,
    records: { ...state.records, [itemId]: { ...previous, ...patch, updatedAt: now() } },
  }
}

function withoutItems(state: AtlasState, itemIds: Set<string>): AtlasState {
  const records = Object.fromEntries(Object.entries(state.records).filter(([id]) => !itemIds.has(id)))
  return { ...state, records, reviews: state.reviews.filter((r) => !itemIds.has(r.itemId)) }
}

const olympicFrom = (state: AtlasState): OlympicState => state.olympic ?? { problems: [], attempts: [] }

/** Grava o banco olímpico; sem andamento nenhum, a chave `inProgress` não fica vazia no estado. */
function withOlympic(state: AtlasState, olympic: OlympicState): AtlasState {
  const { inProgress, ...rest } = olympic
  return { ...state, olympic: inProgress && Object.keys(inProgress).length ? { ...rest, inProgress } : rest }
}

export function reducer(state: AtlasState, action: Action): AtlasState {
  switch (action.type) {
    case 'setStatus': {
      const next = patchRecord(state, action.itemId, {
        status: action.status,
        completedAt: action.status === 'done' ? now() : undefined,
        // desmarcada, o "como foi" deixa de valer
        ...(action.status !== 'done' && { result: undefined, resultAt: undefined }),
      })
      // concluída, a atividade não está mais adiada
      const planner = next.planner?.postponed[action.itemId] && action.status === 'done'
        ? { ...next.planner, postponed: withoutKey(next.planner.postponed, action.itemId) }
        : next.planner
      return { ...next, planner, focusModuleId: action.moduleId }
    }
    case 'setNotes':
      return patchRecord(state, action.itemId, { notes: action.notes })
    case 'setResult':
      return patchRecord(state, action.itemId, action.result ? { result: action.result, resultAt: now() } : { result: undefined, resultAt: undefined })
    case 'setCompared':
      return patchRecord(state, action.itemId, { comparedWithTeacher: action.value })
    case 'focusModule':
      return state.focusModuleId === action.moduleId ? state : { ...state, focusModuleId: action.moduleId }
    case 'scheduleReview': {
      const dueAt = addDays(startOfDay(), action.inDays).toISOString()
      const existing = state.reviews.find((r) => r.itemId === action.itemId)
      if (existing) {
        return {
          ...state,
          reviews: state.reviews.map((r) => (r === existing ? { ...r, dueAt, demo: false } : r)),
        }
      }
      return { ...state, reviews: [...state.reviews, { id: uid('rv'), itemId: action.itemId, dueAt }] }
    }
    case 'cancelReview':
      return { ...state, reviews: state.reviews.filter((r) => r.itemId !== action.itemId) }
    case 'answerReview':
      return {
        ...state,
        reviews: state.reviews.map((r) =>
          r.id === action.reviewId
            ? {
                ...r,
                result: action.result,
                reviewedAt: now(),
                solutionViewed: false,
                dueAt: addDays(startOfDay(), REVIEW_INTERVAL_DAYS[action.result]).toISOString(),
              }
            : r,
        ),
      }
    case 'revealSolution':
      return {
        ...state,
        reviews: state.reviews.map((r) => (r.id === action.reviewId ? { ...r, solutionViewed: true } : r)),
      }
    case 'loadDemoReviews': {
      const present = new Set(state.reviews.map((r) => r.itemId))
      const added: Review[] = action.itemIds
        .filter((id) => !present.has(id))
        .map((itemId) => ({ id: uid('rv'), itemId, dueAt: now(), demo: true }))
      return added.length ? { ...state, reviews: [...state.reviews, ...added] } : state
    }
    case 'setModuleOrigin':
      return { ...state, moduleOrigins: { ...state.moduleOrigins, [action.moduleId]: action.origin } }
    case 'addModule':
      return { ...state, customModules: [...state.customModules, action.module] }
    case 'removeModule': {
      const itemIds = new Set(state.customItems.filter((i) => i.moduleId === action.moduleId).map((i) => i.id))
      const next = withoutItems(state, itemIds)
      return {
        ...next,
        customModules: next.customModules.filter((m) => m.id !== action.moduleId),
        customItems: next.customItems.filter((i) => i.moduleId !== action.moduleId),
        focusModuleId: next.focusModuleId === action.moduleId ? undefined : next.focusModuleId,
      }
    }
    case 'addItem':
      return { ...state, customItems: [...state.customItems, action.item] }
    case 'removeItem': {
      const next = withoutItems(state, new Set([action.itemId]))
      return { ...next, customItems: next.customItems.filter((i) => i.id !== action.itemId) }
    }
    // Desfazer: inverte só o que a ação mudou, sem apagar o que outra aba gravou nesse meio-tempo
    case 'revertStatus':
      return patchRecord(state, action.itemId, {
        status: action.previous?.status ?? 'pending',
        completedAt: action.previous?.completedAt,
        result: action.previous?.result,
        resultAt: action.previous?.resultAt,
      })
    case 'revertReview': {
      const { id, dueAt, result, reviewedAt, solutionViewed } = action.previous
      return {
        ...state,
        reviews: state.reviews.map((r) => (r.id === id ? { ...r, dueAt, result, reviewedAt, solutionViewed } : r)),
      }
    }
    case 'setUnavailable': {
      const planner = state.planner ?? emptyPlanner
      const others = planner.unavailable.filter((d) => d !== action.date)
      const unavailable = action.unavailable ? [...others, action.date].sort() : others
      return { ...state, planner: { ...planner, unavailable } }
    }
    case 'postpone': {
      const planner = state.planner ?? emptyPlanner
      return { ...state, planner: { ...planner, postponed: { ...planner.postponed, [action.itemId]: action.until } } }
    }
    case 'cancelPostpone': {
      const planner = state.planner ?? emptyPlanner
      if (!(action.itemId in planner.postponed)) return state
      return { ...state, planner: { ...planner, postponed: withoutKey(planner.postponed, action.itemId) } }
    }
    case 'declareSkills': {
      const knowledge = knowledgeFrom(state.knowledge)
      const declared = { ...knowledge.declared }
      const at = now()
      for (const id of action.skillIds) {
        if (action.level === null) delete declared[id]
        // repetir a mesma resposta não apaga a evidência que veio depois dela
        else if (declared[id]?.level !== action.level) declared[id] = { level: action.level, at }
      }
      return { ...state, knowledge: { ...knowledge, declared } }
    }
    case 'setSkillFlag': {
      const knowledge = knowledgeFrom(state.knowledge)
      const flags = { ...knowledge.flags }
      for (const id of action.skillIds) {
        const next = { ...flags[id], [action.flag]: action.value || undefined }
        if (!next.difficulty) delete next.difficulty
        if (!next.deepen) delete next.deepen
        if (Object.keys(next).length) flags[id] = next
        else delete flags[id]
      }
      return { ...state, knowledge: { ...knowledge, flags } }
    }
    case 'setModuleWatched': {
      const knowledge = knowledgeFrom(state.knowledge)
      if (!!knowledge.watchedModules[action.moduleId] === action.watched) return state
      const watchedModules = action.watched
        ? { ...knowledge.watchedModules, [action.moduleId]: now() }
        : withoutKey(knowledge.watchedModules, action.moduleId)
      return { ...state, knowledge: { ...knowledge, watchedModules } }
    }
    case 'setKeepUnPractice': {
      const knowledge = knowledgeFrom(state.knowledge)
      return knowledge.keepUnPractice === action.value ? state : { ...state, knowledge: { ...knowledge, keepUnPractice: action.value } }
    }
    case 'completeOnboarding': {
      const knowledge = knowledgeFrom(state.knowledge)
      if (unansweredGroups(knowledge).length) return state
      return { ...state, knowledge: { ...knowledge, onboardedAt: now() } }
    }
    case 'addProblem': {
      const olympic = olympicFrom(state)
      if (olympic.problems.some((p) => p.id === action.problem.id)) return state
      // O desfazer pode devolver um objeto da leitura: o marcador não é dado persistido.
      const problem = { ...action.problem }
      if (problem.review?.status === 'a-reclassificar') delete problem.review
      const restored = (action.attempts ?? []).filter((a) => a.problemId === action.problem.id && !olympic.attempts.some((x) => x.id === a.id))
      const open = olympic.inProgress?.[problem.id] ?? action.inProgress
      return withOlympic(state, {
        ...olympic,
        problems: [...olympic.problems, problem],
        attempts: [...olympic.attempts, ...restored].sort((a, b) => a.at.localeCompare(b.at)),
        inProgress: open ? { ...olympic.inProgress, [problem.id]: open } : olympic.inProgress,
      })
    }
    case 'removeProblem': {
      const olympic = olympicFrom(state)
      return withOlympic(state, {
        problems: olympic.problems.filter((p) => p.id !== action.problemId),
        attempts: olympic.attempts.filter((a) => a.problemId !== action.problemId),
        inProgress: olympic.inProgress && withoutKey(olympic.inProgress, action.problemId),
      })
    }
    case 'recordAttempt': {
      const olympic = olympicFrom(state)
      if (olympic.attempts.some((a) => a.id === action.attempt.id)) return state
      const { problemId } = action.attempt
      const attempt = finalizeAttempt(action.attempt, olympic.inProgress?.[problemId])
      return withOlympic(state, {
        ...olympic,
        attempts: [...olympic.attempts, attempt],
        inProgress: olympic.inProgress && withoutKey(olympic.inProgress, problemId),
      })
    }
    case 'removeAttempt': {
      const olympic = olympicFrom(state)
      const removed = olympic.attempts.find((a) => a.id === action.attemptId)
      if (!removed) return state
      // o andamento volta só se nenhum outro começou depois (outra aba, outro toque)
      const restore = action.inProgress && !olympic.inProgress?.[removed.problemId]
      return withOlympic(state, {
        ...olympic,
        attempts: olympic.attempts.filter((a) => a.id !== action.attemptId),
        inProgress: restore ? { ...olympic.inProgress, [removed.problemId]: action.inProgress! } : olympic.inProgress,
      })
    }
    case 'amendAttempt': {
      const olympic = olympicFrom(state)
      const { type: _type, attemptId, ...patch } = action
      let changed = false
      const attempts = olympic.attempts.map((a) => {
        if (a.id !== attemptId) return a
        const next = amendAttempt(a, patch)
        changed = JSON.stringify(next) !== JSON.stringify(a)
        return changed ? next : a
      })
      return changed ? withOlympic(state, { ...olympic, attempts }) : state
    }
    case 'pauseProblem': {
      const olympic = olympicFrom(state)
      const open = olympic.inProgress?.[action.problemId]
      return withOlympic(state, {
        ...olympic,
        inProgress: { ...olympic.inProgress, [action.problemId]: { ...open, pauses: [...(open?.pauses ?? []), now()] } },
      })
    }
    case 'useHelp': {
      const olympic = olympicFrom(state)
      const open = olympic.inProgress?.[action.problemId]
      const help = moreHelp(open?.help, action.help)
      if (open?.help === help) return state
      return withOlympic(state, {
        ...olympic,
        inProgress: { ...olympic.inProgress, [action.problemId]: { pauses: open?.pauses ?? [], help: help! } },
      })
    }
    case 'undoPause': {
      // Não volta a um retrato de antes: a ajuda pedida depois da pausa continua valendo,
      // e um andamento já encerrado (resultado final) não renasce.
      const olympic = olympicFrom(state)
      const open = olympic.inProgress?.[action.problemId]
      const index = open ? open.pauses.lastIndexOf(action.pausedAt) : -1
      if (!open || index < 0) return state
      const pauses = open.pauses.filter((_, i) => i !== index)
      const inProgress =
        pauses.length || open.help
          ? { ...olympic.inProgress, [action.problemId]: { ...open, pauses } }
          : withoutKey(olympic.inProgress!, action.problemId)
      return withOlympic(state, { ...olympic, inProgress })
    }
    case 'reset':
      return initialState
  }
}

// ── Persistência local ────────────────────────────────────────────────────

/**
 * O progresso salvo (versão 1, já lido do JSON) como estado do app: o que falta vem do
 * estado inicial. As versões dos itens (`sync`) ficam fora do estado. As migrações ficam
 * com quem lê (`migrateCatalogIds`).
 */
export function fromSaved(saved: Partial<AtlasState>): AtlasState {
  return { ...initialState, ...withoutVersions(saved), catalogVersion: saved.catalogVersion }
}

function browserStorage(): Storage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage
  } catch {
    return undefined
  }
}

const clock = deviceClock(browserStorage())
/** edições já no histórico compartilhado: a próxima versão de um item tem a dele como base */
const published = publishedEdits(browserStorage())

interface Loaded {
  state: AtlasState
  /** versão de cada item, gravada junto com o estado (ver sync/items.ts) */
  versions: ItemVersions
}

const EMPTY: Loaded = { state: initialState, versions: {} }

/**
 * Lê o progresso salvo. Ao abrir (`current` ausente), confere as versões com o conteúdo
 * e faz a migração. Ao reler (outra aba gravou), usa as versões que vieram com o estado;
 * se a outra aba gravou sem versões (versão antiga do app), mantém as que já estavam em
 * memória. Itens que mudaram sem versão nova ganham a deles na próxima gravação.
 */
function load(current?: ItemVersions): Loaded {
  try {
    const raw = localStorage.getItem(STATE_STORAGE_KEY)
    if (!raw) {
      clock.markMigrated('state')
      return EMPTY
    }
    const parsed = JSON.parse(raw) as Partial<AtlasState> & { [SYNC_FIELD]?: unknown }
    if (parsed?.version !== 1) return EMPTY
    const saved = readVersions(parsed[SYNC_FIELD])
    const loaded = fromSaved(parsed)
    const migrated = migrateCatalogIds(loaded, catalogItems)
    const versions = current
      ? migrated === loaded
        ? (saved ?? current)
        : stampVersions(saved ?? current, atlasStateToItems(migrated), clock, published)
      : versionsOnLoad('state', saved, atlasStateToItems(migrated), clock, published)
    observeVersions(versions, clock)
    // grava já migrado, para a migração não rodar de novo sobre dados mais novos;
    // ao reler, só se o catálogo migrou (como antes): nada de gravar de volta o que a outra aba gravou
    if (migrated !== loaded || (!current && versions !== saved)) persist(migrated, versions)
    return { state: migrated, versions }
  } catch {
    return EMPTY
  }
}

/** Estado e versões numa gravação só. */
function persist(state: AtlasState, versions: ItemVersions) {
  try {
    // sem nenhum item nem lápide, não há o que guardar
    if (state === initialState && !Object.keys(versions).length) localStorage.removeItem(STATE_STORAGE_KEY)
    else localStorage.setItem(STATE_STORAGE_KEY, JSON.stringify(withVersions(state, versions)))
  } catch {
    // modo privado ou cota cheia: o app segue funcionando em memória
  }
}

let { state, versions } = load()
const listeners = new Set<() => void>()

function emit() {
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function getState(): AtlasState {
  return state
}

export function dispatch(action: Action) {
  const next = reducer(state, action)
  if (next === state) return
  // "Apagar progresso" também é versionado: cada item vira lápide, gravada com o estado vazio
  versions = stampVersions(versions, atlasStateToItems(next), clock, published)
  state = next
  persist(state, versions)
  emit()
}

/** Relê o armazenamento (outra aba gravou, ou um backup foi restaurado). */
export function reloadState() {
  ;({ state, versions } = load(versions))
  emit()
}

// mantém abas abertas em sincronia
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === STATE_STORAGE_KEY) reloadState()
  })
}

export function useAtlasState(): AtlasState {
  return useSyncExternalStore(subscribe, getState)
}
