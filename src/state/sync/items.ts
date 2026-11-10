import type { CreatedExam, ImportedChange } from '../../data/exams'
import type { Module, ModuleOrigin, Review, Settings, StudyItem, StudyRecord } from '../../data/types'
import type { Attempt, InProgress, OlympicProblem } from '../../curriculum/olympic'
import type { KnowledgeState } from '../../curriculum/knowledge'
import type { ExamState, PrepRecord } from '../agenda'
import { CATALOG_VERSION } from '../migrations'
import type { SettingsState } from '../settingsStore'
import type { AtlasState, PlannerState } from '../store'

/*
 * Itens com versão (plano E3 a E5), ainda sem rede.
 *
 *  • Cada pedaço do estado é um item (`kind`, `id`) com o conteúdo completo em `data`.
 *    As funções estado → itens e itens → estado são puras; a ida e volta devolve o
 *    mesmo estado (só um contêiner opcional vazio, como `planner` sem nada, volta
 *    ausente: não há item para ele, e o app lê os dois do mesmo jeito).
 *  • Ao lado do estado, na mesma chave e na mesma gravação, fica a versão de cada item:
 *    `rev` (contador de Lamport do aparelho), o aparelho, a edição de base, a lápide e o
 *    `schema` do tipo. `hash` é a impressão do conteúdo: é ela que diz quais itens uma
 *    gravação mudou, então cada ação muda só a versão dos itens que mexeu.
 *  • Nada aqui apaga dado: item que some do estado vira lápide.
 */

/** Tipos de item, como em `firestore.rules` (plano E7). */
export const ITEM_KINDS = [
  'record',
  'review',
  'attempt',
  'problem',
  'declared',
  'flag',
  'watched',
  'unavailable',
  'postponed',
  'moduleOrigin',
  'customModule',
  'customItem',
  'exam',
  'examChange',
  'prep',
  'prefs',
  'inProgress',
] as const

export type ItemKind = (typeof ITEM_KINDS)[number]

/**
 * Formato do conteúdo de cada tipo. Ao mudar um formato, suba o número e migre.
 *  • `attempt` 2: novo registro da tentativa (PR-P1): resultados `caminho`, `ideia` e
 *    `nao-comecei`, e os campos `help`, `missing` e `techniques`. O formato 1 cabe
 *    inteiro no 2 (as tentativas antigas são lidas como estão, sem conversão).
 */
export const ITEM_SCHEMA: Record<ItemKind, number> = {
  ...(Object.fromEntries(ITEM_KINDS.map((kind) => [kind, 1])) as Record<ItemKind, number>),
  attempt: 2,
}

export type ItemData = Record<string, unknown>

export interface SyncItem {
  kind: ItemKind
  id: string
  /** conteúdo completo do item (cópia, não o objeto do estado) */
  data: ItemData
}

export interface ItemVersion {
  /** contador de Lamport: maior versão já vista neste aparelho + 1 */
  rev: number
  /** aparelho que fez esta versão */
  device: string
  /** edição sobre a qual esta foi feita (`tipo:id:rev:aparelho`); `null` na primeira */
  base: string | null
  /** lápide: o item foi apagado */
  deleted?: true
  /** formato do conteúdo (`ITEM_SCHEMA` do tipo quando a versão foi feita) */
  schema: number
  /** impressão do conteúdo; a lápide não tem */
  hash?: string
}

/** Versão de cada item, por `tipo:id`. */
export type ItemVersions = Record<string, ItemVersion>

/** O que vai junto com o estado na mesma chave do armazenamento. */
export interface SyncMeta {
  version: 1
  items: ItemVersions
}

/** Campo do JSON salvo, em cada uma das três chaves, que guarda as versões. */
export const SYNC_FIELD = 'sync'

/** As três chaves do aparelho. */
export type SyncArea = 'state' | 'exams' | 'settings'

export const itemKey = (kind: ItemKind, id: string) => `${kind}:${id}`

/** Id da edição (plano E3): `tipo:id:rev:aparelho`. */
export const editId = (key: string, version: Pick<ItemVersion, 'rev' | 'device'>) => `${key}:${version.rev}:${version.device}`

// ── Conteúdo ─────────────────────────────────────────────────────────────

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isEmpty = (value: Record<string, unknown>) => Object.keys(value).length === 0

/** JSON com as chaves em ordem: a ordem das chaves não muda a impressão. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) => (isRecord(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v))
}

/** Impressão do conteúdo (cyrb53): 53 bits, em base 36. Não é criptográfica; só detecta mudança. */
export function hashData(data: ItemData): string {
  const text = canonical(data)
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 2654435761)
    h2 = Math.imul(h2 ^ c, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)
}

/** Cópia como fica gravada (JSON): o item não divide objetos com o estado. */
const clone = <T>(value: T): T => (value === undefined ? value : JSON.parse(JSON.stringify(value)))

/**
 * `data` é sempre um objeto. Um valor salvo que não é objeto (dado estragado) vai embrulhado,
 * para não sumir na ida e volta.
 */
const RAW = '$raw'
const toData = (value: unknown): ItemData => (isRecord(value) ? clone(value) : { [RAW]: clone(value) ?? null })
const fromData = <T>(data: ItemData): T => clone((Object.keys(data).length === 1 && RAW in data ? data[RAW] : data) as T)

/**
 * Itens de uma lista, na ordem dela. Id repetido ou ausente (dado estragado) ganha um
 * sufixo, para nenhum elemento se perder; o elemento continua inteiro em `data`. Os ids
 * que já existem na lista ficam reservados: um sufixo gerado nunca coincide com eles.
 */
function listItems(kind: ItemKind, list: unknown, idOf: (entry: unknown) => unknown = (e) => (isRecord(e) ? e.id : undefined)): SyncItem[] {
  if (!Array.isArray(list)) return []
  const ids = list.map((entry) => {
    const raw = idOf(entry)
    return typeof raw === 'string' && raw ? raw : undefined
  })
  const reserved = new Set(ids.filter((id): id is string => id !== undefined))
  const used = new Set<string>()
  return list.map((entry, index) => {
    let id = ids[index]
    if (id === undefined || used.has(id)) {
      const prefix = id ?? ''
      let n = index
      while (reserved.has(`${prefix}#${n}`) || used.has(`${prefix}#${n}`)) n++
      id = `${prefix}#${n}`
    }
    used.add(id)
    return { kind, id, data: toData(entry) }
  })
}

function mapItems(kind: ItemKind, map: unknown, dataOf: (value: unknown) => ItemData = toData): SyncItem[] {
  return isRecord(map) ? Object.entries(map).map(([id, value]) => ({ kind, id, data: dataOf(value) })) : []
}

/** Itens agrupados por tipo, na ordem em que vieram. */
function byKind(items: SyncItem[]): Map<ItemKind, SyncItem[]> {
  const groups = new Map<ItemKind, SyncItem[]>()
  for (const item of items) groups.set(item.kind, [...(groups.get(item.kind) ?? []), item])
  return groups
}

const PREFS = { focus: 'focus', knowledge: 'knowledge', settings: 'settings', planner: 'planner' } as const

const DEFAULT_KNOWLEDGE_PREFS = { keepUnPractice: true }

// ── Progresso (atlas.state.v1) ───────────────────────────────────────────

/**
 * Progresso → itens. As preferências ficam em itens `prefs` separados (`focus`,
 * `knowledge`, `settings`), para que o módulo em foco, que muda a todo momento, não
 * entre em conflito com as opções.
 */
export function atlasStateToItems(state: AtlasState): SyncItem[] {
  const items: SyncItem[] = [
    ...mapItems('record', state.records),
    ...listItems('review', state.reviews),
    ...mapItems('moduleOrigin', state.moduleOrigins, (origin) => ({ origin })),
    ...listItems('customModule', state.customModules),
    ...listItems('customItem', state.customItems),
  ]
  if (state.planner) {
    const unavailable = Array.isArray(state.planner.unavailable) ? state.planner.unavailable : []
    // o dia é o id; dia repetido ou valor que não é texto (dado estragado) vai inteiro em `data`
    items.push(...listItems('unavailable', unavailable, (day) => day).map((item, i) => ({ ...item, data: item.id === unavailable[i] ? {} : { [RAW]: clone(unavailable[i]) ?? null } })))
    items.push(...mapItems('postponed', state.planner.postponed, (until) => ({ until })))
  }
  if (isRecord(state.knowledge)) {
    const { declared, flags, watchedModules, ...rest } = state.knowledge as unknown as Record<string, unknown>
    items.push(...mapItems('declared', declared), ...mapItems('flag', flags), ...mapItems('watched', watchedModules, (at) => ({ at })))
    if (canonical(rest) !== canonical(DEFAULT_KNOWLEDGE_PREFS)) items.push({ kind: 'prefs', id: PREFS.knowledge, data: clone(rest) })
  }
  if (isRecord(state.olympic)) {
    items.push(
      ...listItems('problem', state.olympic.problems),
      ...listItems('attempt', state.olympic.attempts),
      ...mapItems('inProgress', state.olympic.inProgress),
    )
  }
  if (typeof state.focusModuleId === 'string') items.push({ kind: 'prefs', id: PREFS.focus, data: { moduleId: state.focusModuleId } })
  if (isRecord(state.settings) && !isEmpty(state.settings)) items.push({ kind: 'prefs', id: PREFS.settings, data: clone(state.settings) })
  return items
}

/** Itens → progresso. Itens de outros tipos são ignorados. */
export function itemsToAtlasState(items: SyncItem[]): AtlasState {
  const groups = byKind(items)
  const list = <T>(kind: ItemKind) => (groups.get(kind) ?? []).map((item) => fromData<T>(item.data))
  const map = <T>(kind: ItemKind, valueOf: (data: ItemData) => T = (data) => fromData<T>(data)) =>
    Object.fromEntries((groups.get(kind) ?? []).map((item) => [item.id, valueOf(item.data)])) as Record<string, T>
  const prefs = new Map((groups.get('prefs') ?? []).map((item) => [item.id, item.data]))

  const state: AtlasState = {
    version: 1,
    catalogVersion: CATALOG_VERSION,
    records: map<StudyRecord>('record'),
    reviews: list<Review>('review'),
    moduleOrigins: map<ModuleOrigin>('moduleOrigin', (data) => data.origin as ModuleOrigin),
    customModules: list<Module>('customModule'),
    customItems: list<StudyItem>('customItem'),
    settings: prefs.has(PREFS.settings) ? fromData<Settings>(prefs.get(PREFS.settings)!) : {},
  }
  const focus = prefs.get(PREFS.focus)?.moduleId
  if (typeof focus === 'string') state.focusModuleId = focus

  if (groups.has('unavailable') || groups.has('postponed')) {
    const planner: PlannerState = {
      unavailable: (groups.get('unavailable') ?? []).map((item) => (RAW in item.data ? fromData<string>(item.data) : item.id)),
      postponed: map<string>('postponed', (data) => data.until as string),
    }
    state.planner = planner
  }
  if (groups.has('declared') || groups.has('flag') || groups.has('watched') || prefs.has(PREFS.knowledge)) {
    state.knowledge = {
      declared: map('declared'),
      flags: map('flag'),
      watchedModules: map<string>('watched', (data) => data.at as string),
      ...DEFAULT_KNOWLEDGE_PREFS,
      ...clone(prefs.get(PREFS.knowledge)),
    } as KnowledgeState
  }
  if (groups.has('problem') || groups.has('attempt') || groups.has('inProgress')) {
    state.olympic = { problems: list<OlympicProblem>('problem'), attempts: list<Attempt>('attempt') }
    if (groups.has('inProgress')) state.olympic.inProgress = map<InProgress>('inProgress')
  }
  return state
}

// ── Agenda (atlas.exams.v1) ──────────────────────────────────────────────

const prepId = (entry: unknown) => (isRecord(entry) ? `${String(entry.date)}|${String(entry.examId)}` : undefined)

export function examStateToItems(state: ExamState): SyncItem[] {
  return [...listItems('exam', state.created), ...mapItems('examChange', state.imported), ...listItems('prep', state.prep, prepId)]
}

export function itemsToExamState(items: SyncItem[]): ExamState {
  const groups = byKind(items)
  const exams: ExamState = {
    version: 1,
    created: (groups.get('exam') ?? []).map((item) => fromData<CreatedExam>(item.data)),
    imported: Object.fromEntries((groups.get('examChange') ?? []).map((item) => [item.id, fromData<ImportedChange>(item.data)])),
  }
  if (groups.has('prep')) exams.prep = groups.get('prep')!.map((item) => fromData<PrepRecord>(item.data))
  return exams
}

// ── Preferências (atlas.settings.v1) ─────────────────────────────────────

export function settingsToItems(state: SettingsState): SyncItem[] {
  return isRecord(state.planner) && !isEmpty(state.planner) ? [{ kind: 'prefs', id: PREFS.planner, data: clone(state.planner) }] : []
}

export function itemsToSettings(items: SyncItem[]): SettingsState {
  const planner = items.find((item) => item.kind === 'prefs' && item.id === PREFS.planner)
  return { version: 1, planner: planner ? fromData<SettingsState['planner']>(planner.data) : {} }
}

export const AREA_ITEMS = {
  state: atlasStateToItems,
  exams: examStateToItems,
  settings: settingsToItems,
} satisfies Record<SyncArea, (state: never) => SyncItem[]>

// ── Versões ──────────────────────────────────────────────────────────────

/** Relógio de Lamport do aparelho (ver `device.ts`). */
export interface Clock {
  readonly device: string
  /** maior versão já vista neste aparelho */
  seen(): number
  /** anota uma versão dada ou recebida */
  observe(rev: number): void
}

/**
 * Edição de base da nova versão de um item. Mudanças no mesmo item antes de sincronizar
 * viram uma edição só (plano E3): enquanto a versão anterior não está no histórico
 * compartilhado (`published`, ver `history.ts`), a nova herda a base dela. Sem
 * sincronização, nada está publicado.
 */
function baseOf(key: string, previous: ItemVersion | undefined, published: (editId: string) => boolean): string | null {
  if (!previous) return null
  const id = editId(key, previous)
  return published(id) ? id : previous.base
}

const maxRev = (versions: ItemVersions) => Object.values(versions).reduce((max, v) => Math.max(max, v.rev), 0)

/**
 * Anota no relógio a maior versão de uma chave (plano E4: a próxima versão supera tudo o
 * que o aparelho já viu). Vale para versões lidas sem mudança e para as relidas de outra aba.
 */
export function observeVersions(versions: ItemVersions, clock: Clock) {
  const known = maxRev(versions)
  if (known > clock.seen()) clock.observe(known)
}

/**
 * Versões depois de uma gravação. Item com o mesmo conteúdo e formato mantém a versão;
 * item novo ou mudado ganha uma versão nova deste aparelho; item que sumiu vira lápide.
 * Todas as versões novas de uma gravação têm o mesmo `rev`, maior que todos os já vistos.
 * Sem nenhuma mudança, devolve o mesmo objeto.
 */
export function stampVersions(
  previous: ItemVersions,
  items: SyncItem[],
  clock: Clock,
  published: (editId: string) => boolean = () => false,
): ItemVersions {
  // o relógio passa a conhecer as versões lidas, mesmo sem mudança (lápides incluídas)
  observeVersions(previous, clock)
  let rev = 0
  const nextRev = () => rev || (rev = Math.max(clock.seen(), maxRev(previous)) + 1)
  const next: ItemVersions = {}
  for (const item of items) {
    const key = itemKey(item.kind, item.id)
    const hash = hashData(item.data)
    const schema = ITEM_SCHEMA[item.kind]
    const before = previous[key]
    next[key] =
      before && !before.deleted && before.hash === hash && before.schema === schema
        ? before
        : { rev: nextRev(), device: clock.device, base: baseOf(key, before, published), schema, hash }
  }
  for (const [key, before] of Object.entries(previous)) {
    if (key in next) continue
    next[key] = before.deleted ? before : { rev: nextRev(), device: clock.device, base: baseOf(key, before, published), deleted: true, schema: before.schema }
  }
  if (!rev) return previous
  clock.observe(rev)
  return next
}

/** Migração (plano F, PR-S1): tudo o que existe ganha `rev` 1, deste aparelho, com base vazia. */
export function initialVersions(items: SyncItem[], clock: Clock): ItemVersions {
  const versions: ItemVersions = {}
  for (const item of items) {
    versions[itemKey(item.kind, item.id)] = { rev: 1, device: clock.device, base: null, schema: ITEM_SCHEMA[item.kind], hash: hashData(item.data) }
  }
  if (items.length) clock.observe(1)
  return versions
}

const isKind = (value: string): value is ItemKind => (ITEM_KINDS as readonly string[]).includes(value)

/**
 * Versões lidas do JSON salvo. `undefined` quando não há (estado de antes do PR-S1).
 * Entrada estragada é descartada; o item dela ganha uma versão nova na próxima conferência.
 */
export function readVersions(raw: unknown): ItemVersions | undefined {
  if (!isRecord(raw) || raw.version !== 1 || !isRecord(raw.items)) return undefined
  const versions: ItemVersions = {}
  for (const [key, v] of Object.entries(raw.items)) {
    const kind = key.slice(0, key.indexOf(':'))
    if (!isKind(kind) || !isRecord(v)) continue
    const valid =
      Number.isSafeInteger(v.rev) && (v.rev as number) > 0 &&
      typeof v.device === 'string' && v.device.length > 0 &&
      (v.base === null || typeof v.base === 'string') &&
      (v.deleted === undefined || v.deleted === true) &&
      Number.isSafeInteger(v.schema) && (v.schema as number) > 0 &&
      (v.deleted ? v.hash === undefined : typeof v.hash === 'string')
    if (!valid) continue
    versions[key] = {
      rev: v.rev as number,
      device: v.device as string,
      base: v.base as string | null,
      ...(v.deleted === true && { deleted: true as const }),
      schema: v.schema as number,
      ...(typeof v.hash === 'string' && { hash: v.hash }),
    }
  }
  return versions
}

/**
 * Versões de uma chave ao abrir. Com versões salvas, confere cada item com a impressão
 * (uma aba de versão antiga do app pode ter gravado sem atualizar a versão). Sem versões
 * salvas, é a migração: `rev` 1 na primeira vez desta área neste aparelho; depois disso
 * (versões perdidas por uma aba antiga), versões novas, para nunca repetir um `rev`.
 */
export function versionsOnLoad(
  area: SyncArea,
  saved: ItemVersions | undefined,
  items: SyncItem[],
  clock: Clock & Migrations,
  published: (editId: string) => boolean = () => false,
): ItemVersions {
  if (saved) {
    clock.markMigrated(area)
    return stampVersions(saved, items, clock, published)
  }
  if (clock.migrated(area)) return stampVersions({}, items, clock, published)
  const versions = initialVersions(items, clock)
  clock.markMigrated(area)
  return versions
}

export interface Migrations {
  /** esta área já passou pela migração neste aparelho */
  migrated(area: SyncArea): boolean
  markMigrated(area: SyncArea): void
}

/** Estado e versões no formato salvo: as versões vão no mesmo JSON, na mesma gravação. */
export function withVersions<T extends object>(state: T, versions: ItemVersions): T & { [SYNC_FIELD]: SyncMeta } {
  return { ...state, [SYNC_FIELD]: { version: 1, items: versions } }
}

/** O JSON salvo sem as versões. */
export function withoutVersions<T extends object>(saved: T): T {
  if (!(SYNC_FIELD in saved)) return saved
  const copy = { ...saved } as Record<string, unknown>
  delete copy[SYNC_FIELD]
  return copy as T
}
