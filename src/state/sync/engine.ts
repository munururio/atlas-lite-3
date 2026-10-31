import { catalogItems } from '../../data/courseCatalog'
import { toDateKey } from '../../lib/dateKey'
import { EXAMS_STORAGE_KEY, type KeyValueStorage } from '../examStore'
import { migrateCatalogIds } from '../migrations'
import { SETTINGS_STORAGE_KEY, sanitizeSettings } from '../settingsStore'
import { sanitizeExamState } from '../agenda'
import { fromSaved, STATE_STORAGE_KEY, type AtlasState } from '../store'
import {
  publishedEdits,
  readSyncLocal,
  updateSyncLocal,
  type Cursor,
  type HistoryEdit,
  type SyncLocal,
} from './history'
import {
  atlasStateToItems,
  editId,
  examStateToItems,
  hashData,
  itemKey,
  itemsToAtlasState,
  itemsToExamState,
  itemsToSettings,
  ITEM_KINDS,
  ITEM_SCHEMA,
  readVersions,
  settingsToItems,
  stampVersions,
  withVersions,
  SYNC_FIELD,
  type Clock,
  type ItemData,
  type ItemKind,
  type ItemVersion,
  type ItemVersions,
  type SyncArea,
  type SyncItem,
} from './items'

/*
 * Motor de sincronização (plano E3 a E5), sem Firebase: fala com qualquer servidor que
 * siga `SyncServer` (o simulado nos testes; o Firestore a partir do PR-S3).
 *
 *  • Histórico imutável: cada edição é um documento novo, criado e nunca alterado.
 *    O estado de cada item sai do conjunto de edições dele (`itemHeads`): as pontas são
 *    as edições que nenhuma outra do item cita; a atual é a ponta de maior par
 *    (`rev`, aparelho); as outras pontas são os conflitos. Não depende da ordem de chegada.
 *  • Pendências calculadas: pendente é a versão local (gravada com o estado, PR-S1) que
 *    ainda não está no histórico. Nada é anotado à parte, então fechar o navegador no
 *    meio não deixa mudança de fora.
 *  • Envio só de criação. Confirmação perdida: o reenvio é recusado (o documento já
 *    existe), o motor lê o documento e, sendo a mesma edição, marca como confirmada.
 *  • Recebimento com cursor composto (horário do servidor + id do documento), releitura
 *    dos últimos 10 minutos e conferência diária por contagem.
 *  • O histórico é gravado antes do estado. Ao abrir (e antes de cada sincronização), o
 *    motor recalcula os itens cujo estado não bate com o histórico (`reconcile`).
 *  • Uma aba por vez, pela trava do navegador (`navigator.locks`).
 *  • Nada é apagado: nem no servidor (não há como), nem no aparelho (apagar é lápide).
 */

// ── Documento no servidor ────────────────────────────────────────────────

/** Campos de um documento `users/{uid}/edits/{editId}` (plano E3), sem `serverAt`. */
export interface EditFields {
  kind: ItemKind
  /** id do item, codificado (`encodeId`) */
  id: string
  rev: number
  device: string
  /** id da edição de base, codificado; `null` na primeira edição do item */
  base: string | null
  /** edições concorrentes que esta resolve, codificadas */
  merges: string[]
  deleted: boolean
  schema: number
  /** conteúdo completo do item depois da edição (`{}` na lápide) */
  data: ItemData
}

/** Documento lido do servidor. */
export interface ServerEdit extends EditFields {
  docId: string
  /** horário do servidor em ms (pode ter fração) */
  serverAt: number
}

export type ServerErrorCode = 'unavailable' | 'denied' | 'failed'

/**
 * Erro do servidor. `unavailable`: sem conexão (o resultado de uma criação é
 * desconhecido); `denied`: recusado pelas regras (inclusive documento que já existe).
 */
export class SyncServerError extends Error {
  readonly code: ServerErrorCode
  constructor(code: ServerErrorCode, message: string = code) {
    super(message)
    this.code = code
    this.name = 'SyncServerError'
  }
}

/** O que o motor precisa do servidor. O Firestore (PR-S3) implementa a mesma interface. */
export interface SyncServer {
  /** cria o documento; recusa (`denied`) se ele já existe */
  create(docId: string, fields: EditFields): Promise<void>
  get(docId: string): Promise<ServerEdit | undefined>
  /** documentos estritamente depois de `after` na ordem (`serverAt`, `docId`), até `limit` */
  list(after: Cursor | null, limit: number): Promise<ServerEdit[]>
  /** quantos documentos há (consulta de contagem) */
  count(): Promise<number>
}

/** O Firestore não aceita `/` no id do documento (plano E3). `%` também, para poder voltar. */
export const encodeId = (value: string) => value.replace(/%/g, '%25').replace(/\//g, '%2F')
export const decodeId = (value: string) => value.replace(/%(25|2F)/g, (match) => (match === '%25' ? '%' : '/'))

/** Id do documento de uma edição: `tipo:id:rev:aparelho`, com o id do item codificado. */
export const docIdOf = (edit: Pick<HistoryEdit, 'kind' | 'id' | 'rev' | 'device'>) => `${edit.kind}:${encodeId(edit.id)}:${edit.rev}:${edit.device}`

/** Id da edição no aparelho: `tipo:id:rev:aparelho`, com o id do item como está. */
export const editIdOf = (edit: Pick<HistoryEdit, 'kind' | 'id' | 'rev' | 'device'>) => editId(itemKey(edit.kind, edit.id), edit)

/** Uma edição do aparelho como documento. */
export function toFields(edit: HistoryEdit & { data: ItemData }): EditFields {
  return {
    kind: edit.kind,
    id: encodeId(edit.id),
    rev: edit.rev,
    device: edit.device,
    base: edit.base === null ? null : encodeId(edit.base),
    merges: edit.merges.map(encodeId),
    deleted: edit.deleted,
    schema: edit.schema,
    data: edit.deleted ? {} : edit.data,
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isKind = (value: unknown): value is ItemKind => typeof value === 'string' && (ITEM_KINDS as readonly string[]).includes(value)
const DEVICE = /^[a-z0-9]{8,40}$/

/**
 * Documento do servidor como edição do aparelho, ou `undefined` se ele não segue o
 * formato (o motor o deixa de lado e conta como conhecido, para a conferência).
 */
export function fromServer(doc: ServerEdit): (HistoryEdit & { data: ItemData }) | undefined {
  const { kind, id, rev, device, base, merges, deleted, schema, data } = doc
  if (
    !isKind(kind) || typeof id !== 'string' || !id ||
    !Number.isSafeInteger(rev) || rev < 1 ||
    typeof device !== 'string' || !DEVICE.test(device) ||
    !(base === null || typeof base === 'string') ||
    !Array.isArray(merges) || !merges.every((m) => typeof m === 'string') ||
    typeof deleted !== 'boolean' || !Number.isSafeInteger(schema) || schema < 1 || !isRecord(data)
  ) return undefined
  const edit = { kind, id: decodeId(id), rev, device, base: base === null ? null : decodeId(base), merges: merges.map(decodeId), deleted, schema, data }
  return docIdOf(edit) === doc.docId ? edit : undefined
}

// ── Pontas: a atual e os conflitos ───────────────────────────────────────

/** Ordem total entre edições (plano E4): maior `rev`; no empate, maior id do aparelho. */
export function comparePair(a: Pick<HistoryEdit, 'rev' | 'device'>, b: Pick<HistoryEdit, 'rev' | 'device'>): number {
  return a.rev - b.rev || (a.device < b.device ? -1 : a.device > b.device ? 1 : 0)
}

export interface Heads {
  /** id da edição atual */
  current: string
  /** ids das outras pontas, do maior par para o menor */
  conflicts: string[]
}

/**
 * Pontas de cada item, calculadas só do conjunto de edições (a ordem em que chegaram
 * não importa). Uma edição só esconde outra do mesmo item: citação de outro item não conta.
 */
export function itemHeads(edits: Record<string, HistoryEdit>): Map<string, Heads> {
  const byItem = new Map<string, string[]>()
  for (const [id, edit] of Object.entries(edits)) {
    const key = itemKey(edit.kind, edit.id)
    const list = byItem.get(key)
    if (list) list.push(id)
    else byItem.set(key, [id])
  }
  const heads = new Map<string, Heads>()
  for (const [key, ids] of byItem) {
    const cited = new Set<string>()
    for (const id of ids) {
      const edit = edits[id]
      if (edit.base !== null) cited.add(edit.base)
      for (const merged of edit.merges) cited.add(merged)
    }
    const tips = ids.filter((id) => !cited.has(id)).sort((a, b) => comparePair(edits[b], edits[a]))
    // todas citadas (ciclo: só com dado estragado): vale a de maior par, para nada sumir
    if (!tips.length) tips.push([...ids].sort((a, b) => comparePair(edits[b], edits[a]))[0])
    heads.set(key, { current: tips[0], conflicts: tips.slice(1) })
  }
  return heads
}

/** Guarda o conteúdo só das pontas dos itens dados (plano E5). */
function pruneContent(local: SyncLocal, keys: Iterable<string>) {
  const wanted = new Set(keys)
  if (!wanted.size) return
  const heads = itemHeads(local.edits)
  const tips = new Set<string>()
  for (const key of wanted) {
    const head = heads.get(key)
    if (head) [head.current, ...head.conflicts].forEach((id) => tips.add(id))
  }
  for (const [id, edit] of Object.entries(local.edits)) {
    if (edit.data !== undefined && !tips.has(id) && wanted.has(itemKey(edit.kind, edit.id))) delete edit.data
  }
}

/** Acrescenta uma edição ao histórico. `false` se ela já estava. */
function ingest(local: SyncLocal, edit: HistoryEdit & { data: ItemData }, clock: Clock): boolean {
  const id = editIdOf(edit)
  delete local.sent[id]
  clock.observe(edit.rev)
  if (local.edits[id]) return false
  local.edits[id] = { ...edit, data: edit.deleted ? {} : edit.data }
  return true
}

// ── As três chaves do aparelho ───────────────────────────────────────────

interface AreaIO {
  key: string
  /** itens de um JSON salvo (versão 1); `undefined` se o app não sabe ler */
  items(saved: Record<string, unknown>): SyncItem[] | undefined
  /** o JSON a gravar */
  build(items: SyncItem[]): object
}

const AREA_IO: Record<SyncArea, AreaIO> = {
  state: {
    key: STATE_STORAGE_KEY,
    items: (saved) => (saved.version === 1 ? atlasStateToItems(migrateCatalogIds(fromSaved(saved as Partial<AtlasState>), catalogItems)) : undefined),
    build: itemsToAtlasState,
  },
  exams: {
    key: EXAMS_STORAGE_KEY,
    items: (saved) => (saved.version === 1 ? examStateToItems(sanitizeExamState(saved)) : undefined),
    build: itemsToExamState,
  },
  settings: {
    key: SETTINGS_STORAGE_KEY,
    items: (saved) => (saved.version === 1 ? settingsToItems(sanitizeSettings(saved)) : undefined),
    build: itemsToSettings,
  },
}

export const SYNC_AREAS: SyncArea[] = ['state', 'exams', 'settings']

/** Em que chave fica cada item. */
export function areaOf(kind: ItemKind, id: string): SyncArea {
  if (kind === 'exam' || kind === 'examChange' || kind === 'prep') return 'exams'
  if (kind === 'prefs' && id === 'planner') return 'settings'
  return 'state'
}

interface LocalArea {
  area: SyncArea
  items: SyncItem[]
  versions: ItemVersions
}

const areaCache = new WeakMap<object, Map<SyncArea, { raw: string; local: LocalArea }>>()

/**
 * Lê uma área e confere as versões com o conteúdo (como os stores fazem ao abrir).
 * `undefined` se a chave tem um formato que este app não conhece, ou se o store dela
 * ainda não abriu nesta versão do app (sem versões): o motor não lê nem grava nada nela.
 * O resultado é compartilhado enquanto a chave não muda: **só para ler**.
 */
function readArea(storage: KeyValueStorage, area: SyncArea, clock: Clock, published: (id: string) => boolean): { local: LocalArea; stamped: boolean } | undefined {
  const io = AREA_IO[area]
  const raw = storage.getItem(io.key)
  if (raw === null) return { local: { area, items: [], versions: {} }, stamped: false }
  let cache = areaCache.get(storage)
  if (!cache) areaCache.set(storage, (cache = new Map()))
  const cached = cache.get(area)
  if (cached && cached.raw === raw) return { local: cached.local, stamped: false }
  let saved: unknown
  try {
    saved = JSON.parse(raw)
  } catch {
    return undefined
  }
  if (!isRecord(saved)) return undefined
  const items = io.items(saved)
  const savedVersions = readVersions(saved[SYNC_FIELD])
  if (!items || !savedVersions) return undefined
  const versions = stampVersions(savedVersions, items, clock, published)
  const local = { area, items, versions }
  if (versions === savedVersions) cache.set(area, { raw, local })
  return { local, stamped: versions !== savedVersions }
}

function writeArea(storage: KeyValueStorage, local: LocalArea) {
  storage.setItem(AREA_IO[local.area].key, JSON.stringify(withVersions(AREA_IO[local.area].build(local.items), local.versions)))
}

/** Versão local que corresponde a uma edição do histórico. */
function versionOf(edit: HistoryEdit, hash: string | undefined): ItemVersion {
  return {
    rev: edit.rev,
    device: edit.device,
    base: edit.base,
    ...(edit.deleted && { deleted: true as const }),
    schema: edit.schema,
    ...(!edit.deleted && hash !== undefined && { hash }),
  }
}

/**
 * Pendente: a versão local ainda não está no histórico. Lápide de um item que nunca foi
 * publicado (criado e apagado antes de sincronizar) não é edição: não há o que apagar.
 */
function isPending(key: string, version: ItemVersion, local: SyncLocal): boolean {
  if (local.edits[editId(key, version)]) return false
  return !(version.deleted && version.base === null)
}

// ── Motor ────────────────────────────────────────────────────────────────

/** O que o motor usa de `navigator.locks`. */
export interface SyncLocks {
  request<T>(name: string, options: { ifAvailable: true }, callback: (lock: unknown) => Promise<T>): Promise<T>
}

export const SYNC_LOCK = 'atlas.sync'
/** Releitura antes do cursor a cada reconexão (plano E5). */
export const REREAD_MS = 10 * 60 * 1000
export const PAGE_SIZE = 200
export const BATCH_SIZE = 20
/** Limite de `merges` por edição (`firestore.rules`). */
export const MAX_MERGES = 20

export interface SyncEngineOptions {
  storage: KeyValueStorage
  server: SyncServer
  clock: Clock
  /** `navigator.locks`; sem ela, cada aba sincroniza por conta própria (o servidor não duplica nada) */
  locks?: SyncLocks
  /** hora local, para a conferência diária e o "sincronizado às" */
  now?: () => Date
  /** chamado depois que o motor grava uma das três chaves: o app relê o store dela */
  onChange?: (areas: SyncArea[]) => void
  pageSize?: number
  /** quantas criações vão juntas */
  batchSize?: number
}

export type CheckResult = 'equal' | 'fixed' | 'different'

export interface SyncReport {
  /** `busy`: outra aba está sincronizando; `offline`: sem conexão; `error`: ver `error` */
  status: 'ok' | 'busy' | 'offline' | 'error'
  error?: string
  /** edições novas recebidas */
  received: number
  /** edições enviadas e confirmadas */
  sent: number
  pending: number
  conflicts: number
  /** resultado da conferência por contagem, quando ela rodou */
  check?: CheckResult
}

export interface EditView {
  editId: string
  rev: number
  device: string
  deleted: boolean
  /** conteúdo completo (ausente só se o histórico do aparelho o perdeu) */
  data?: ItemData
}

export interface ConflictView {
  key: string
  kind: ItemKind
  id: string
  current: EditView
  others: EditView[]
}

export interface SyncStatus {
  pending: number
  conflicts: number
  /** enviadas sem confirmação */
  unconfirmed: number
  syncedAt?: string
}

export interface SyncEngine {
  /** recebe, envia e (uma vez por dia) confere por contagem */
  sync(): Promise<SyncReport>
  /** "verificar sincronização": relê o histórico inteiro e confere a contagem */
  verify(): Promise<SyncReport>
  /** só local: aplica ao estado o que o histórico diz (ao abrir o app) */
  reconcile(): SyncArea[]
  status(): SyncStatus
  conflicts(): ConflictView[]
  /** "restaurar esta versão" ou "manter a atual": uma edição nova, enviada na próxima sincronização */
  resolve(key: string, loser: string, choice: 'restore' | 'keep'): void
}

class Busy extends Error {}

export function createSyncEngine(options: SyncEngineOptions): SyncEngine {
  const { storage, server, clock } = options
  const now = options.now ?? (() => new Date())
  const pageSize = options.pageSize ?? PAGE_SIZE
  const batchSize = options.batchSize ?? BATCH_SIZE
  const published = publishedEdits(storage)

  const notify = (areas: SyncArea[]) => {
    if (areas.length) options.onChange?.(areas)
  }

  /** Áreas que o app sabe ler, já conferidas; grava as que ganharam versão nova. */
  function readAreas(): LocalArea[] {
    const areas: LocalArea[] = []
    const stamped: SyncArea[] = []
    for (const area of SYNC_AREAS) {
      const read = readArea(storage, area, clock, published)
      if (!read) continue
      if (read.stamped) {
        writeArea(storage, read.local)
        stamped.push(area)
      }
      areas.push(read.local)
    }
    notify(stamped)
    return areas
  }

  /**
   * Aplica ao estado a atual de cada item cujo estado não bate com o histórico. Item com
   * versão local pendente fica como está (a edição local sai no próximo envio).
   * Síncrono do começo ao fim: nada grava entre a leitura e a gravação.
   */
  function apply(): SyncArea[] {
    const local = readSyncLocal(storage)
    const heads = itemHeads(local.edits)
    const changed: SyncArea[] = []
    for (const area of readAreas()) {
      const applied = new Map<string, HistoryEdit>()
      const index = new Map(area.items.map((item, i) => [itemKey(item.kind, item.id), i]))
      let items = area.items
      for (const [key, head] of heads) {
        const edit = local.edits[head.current]
        if (areaOf(edit.kind, edit.id) !== area.area) continue
        const version = area.versions[key]
        if (version && (editId(key, version) === head.current || isPending(key, version, local))) continue
        // formato mais novo que este app (outro aparelho atualizado): fica no histórico, sem aplicar
        if (edit.schema > ITEM_SCHEMA[edit.kind]) continue
        if (!edit.deleted && !edit.data) continue
        if (items === area.items) items = [...area.items]
        const at = index.get(key)
        if (edit.deleted) {
          if (at !== undefined) items[at] = undefined as unknown as SyncItem
        } else {
          const item = { kind: edit.kind, id: edit.id, data: edit.data! }
          if (at !== undefined) items[at] = item
          else index.set(key, items.push(item) - 1)
        }
        applied.set(key, edit)
      }
      if (!applied.size) continue
      const kept = items.filter(Boolean)
      // a impressão é a do conteúdo como o app o relê, para a próxima gravação não ver mudança
      const reread = AREA_IO[area.area].items(JSON.parse(JSON.stringify(AREA_IO[area.area].build(kept)))) ?? []
      const hashes = new Map(reread.map((item) => [itemKey(item.kind, item.id), hashData(item.data)]))
      const versions = { ...area.versions }
      for (const [key, edit] of applied) versions[key] = versionOf(edit, hashes.get(key) ?? hashData(edit.data ?? {}))
      writeArea(storage, { area: area.area, items: kept, versions })
      changed.push(area.area)
    }
    notify(changed)
    return changed
  }

  /** Recebe as edições depois de `after`, página por página; grava o histórico a cada página. */
  async function receive(after: Cursor | null): Promise<number> {
    let received = 0
    for (;;) {
      const page = await server.list(after, pageSize)
      if (!page.length) break
      checkCollisions(page)
      received += updateSyncLocal(storage, (local) => {
        let added = 0
        const keys = new Set<string>()
        for (const doc of page) {
          const edit = fromServer(doc)
          if (!edit) {
            if (!local.ignored.includes(doc.docId)) local.ignored.push(doc.docId)
            continue
          }
          if (ingest(local, edit, clock)) {
            added++
            keys.add(itemKey(edit.kind, edit.id))
          }
        }
        pruneContent(local, keys)
        const last = page[page.length - 1]
        if (!local.cursor || last.serverAt > local.cursor.at || (last.serverAt === local.cursor.at && last.docId > local.cursor.id)) {
          local.cursor = { at: last.serverAt, id: last.docId }
        }
        return added
      })
      after = { at: page[page.length - 1].serverAt, id: page[page.length - 1].docId }
      if (page.length < pageSize) break
    }
    return received
  }

  /**
   * Uma edição deste aparelho que chega do servidor com o mesmo id da versão local, mas
   * com outro conteúdo (o aparelho repetiu um `rev`, por exemplo depois de perder o
   * relógio): a versão local ganha outro `rev` antes, para não passar por confirmada.
   */
  function checkCollisions(page: ServerEdit[]) {
    const local = readSyncLocal(storage)
    for (const doc of page) {
      const edit = fromServer(doc)
      if (!edit || edit.device !== clock.device) continue
      const id = editIdOf(edit)
      if (local.edits[id]) continue
      const key = itemKey(edit.kind, edit.id)
      const area = areaOf(edit.kind, edit.id)
      const version = readArea(storage, area, clock, published)?.local.versions[key]
      if (version && editId(key, version) === id && !sameVersion(version, edit)) restamp(key, area)
    }
  }

  /** Recebe a partir do cursor, relendo os últimos 10 minutos. */
  function pull(): Promise<number> {
    const { cursor } = readSyncLocal(storage)
    return receive(cursor ? { at: cursor.at - REREAD_MS, id: '' } : null)
  }

  /** Conferência por contagem; se não bate, relê tudo. */
  async function countCheck(full: boolean): Promise<{ result: CheckResult; received: number }> {
    let received = 0
    const known = () => {
      const local = readSyncLocal(storage)
      return Object.keys(local.edits).length + local.ignored.length
    }
    if (full || (await server.count()) !== known()) {
      received = await receive(null)
      const equal = (await server.count()) === known()
      if (!equal) return { result: 'different', received }
      return { result: received ? 'fixed' : 'equal', received }
    }
    return { result: 'equal', received }
  }

  /**
   * Base com que a edição vai: se a base foi enviada sem confirmação, pergunta ao servidor.
   * Chegou: confirma. Não chegou: a base dela passa a ser a desta (as duas viram uma).
   */
  async function resolveBase(base: string | null): Promise<string | null> {
    for (;;) {
      if (base === null) return null
      const local = readSyncLocal(storage)
      const sent = local.sent[base]
      if (local.edits[base] || !sent) return base
      const [kind, ...rest] = sent.key.split(':')
      const id = rest.join(':')
      const [rev, device] = base.slice(sent.key.length + 1).split(':')
      const doc = await server.get(docIdOf({ kind: kind as ItemKind, id, rev: Number(rev), device }))
      const edit = doc && fromServer(doc)
      const next: string | null = updateSyncLocal(storage, (l) => {
        if (edit) {
          ingest(l, edit, clock)
          pruneContent(l, [sent.key])
          return base
        }
        delete l.sent[base!]
        return sent.base
      })
      if (next === base) return base
      base = next
    }
  }

  const sameVersion = (version: ItemVersion, edit: HistoryEdit & { data: ItemData }) =>
    !!version.deleted === edit.deleted && version.schema === edit.schema && (edit.deleted || version.hash === hashData(edit.data))

  const sameContent = (a: { deleted: boolean; schema: number; data: ItemData }, b: { deleted: boolean; schema: number; data: ItemData }) =>
    a.deleted === b.deleted && a.schema === b.schema && (a.deleted || hashData(a.data) === hashData(b.data))

  /** Nova versão local de um item (outro `rev`), com o mesmo conteúdo e a mesma base. */
  function restamp(key: string, area: SyncArea) {
    const read = readArea(storage, area, clock, published)
    if (!read) return
    const version = read.local.versions[key]
    if (!version) return
    const rev = Math.max(clock.seen(), ...Object.values(read.local.versions).map((v) => v.rev)) + 1
    clock.observe(rev)
    writeArea(storage, { ...read.local, versions: { ...read.local.versions, [key]: { ...version, rev, device: clock.device } } })
    notify([area])
  }

  /**
   * Primeira fase do preparo (com espera): se a base da versão foi enviada sem confirmação,
   * pergunta ao servidor e, se ela não chegou, a versão local passa a citar a base dela.
   */
  async function settleBase(key: string, area: SyncArea, id: string) {
    const read = readArea(storage, area, clock, published)
    const version = read?.local.versions[key]
    if (!version || editId(key, version) !== id) return
    const base = await resolveBase(version.base)
    // relê: a página pode ter gravado enquanto o servidor respondia
    const now = readArea(storage, area, clock, published)
    const current = now?.local.versions[key]
    if (!now || !current || editId(key, current) !== id || base === current.base) return
    writeArea(storage, { ...now.local, versions: { ...now.local.versions, [key]: { ...current, base } } })
    notify([area])
  }

  /**
   * Segunda fase (sem espera): a edição a enviar, montada do que está gravado agora, ou
   * `undefined` se a versão mudou (sai na próxima rodada) ou se a base dela ainda está
   * enviada sem confirmação.
   */
  function build(key: string, area: SyncArea, id: string, local: SyncLocal): (HistoryEdit & { data: ItemData }) | undefined {
    const read = readArea(storage, area, clock, published)
    const version = read?.local.versions[key]
    if (!read || !version || editId(key, version) !== id || !isPending(key, version, local)) return undefined
    if (version.base !== null && !local.edits[version.base] && local.sent[version.base]) return undefined
    const kind = key.slice(0, key.indexOf(':')) as ItemKind
    const itemId = key.slice(kind.length + 1)
    const item = version.deleted ? undefined : read.local.items.find((it) => it.kind === kind && it.id === itemId)
    return {
      kind,
      id: itemId,
      rev: version.rev,
      device: version.device,
      base: version.base,
      merges: (local.resolving[key] ?? []).slice(0, MAX_MERGES),
      deleted: !!version.deleted,
      schema: version.schema,
      data: item?.data ?? {},
    }
  }

  /** Anota as edições confirmadas no histórico, numa gravação só. */
  function confirm(edits: (HistoryEdit & { data: ItemData })[]) {
    if (!edits.length) return
    updateSyncLocal(storage, (l) => {
      for (const edit of edits) {
        const key = itemKey(edit.kind, edit.id)
        ingest(l, edit, clock)
        const left = (l.resolving[key] ?? []).filter((m) => !edit.merges.includes(m))
        if (left.length) l.resolving[key] = left
        else delete l.resolving[key]
      }
      pruneContent(l, edits.map((edit) => itemKey(edit.kind, edit.id)))
    })
  }

  /** Envia as versões pendentes, em lotes. Devolve quantas foram confirmadas. */
  async function push(): Promise<number> {
    let sent = 0
    for (let round = 0; round < 3; round++) {
      let again = false
      const local = readSyncLocal(storage)
      const pending: { key: string; area: SyncArea; id: string }[] = []
      for (const area of readAreas()) {
        for (const [key, version] of Object.entries(area.versions)) {
          if (isPending(key, version, local)) pending.push({ key, area: area.area, id: editId(key, version) })
        }
      }
      for (let start = 0; start < pending.length; start += batchSize) {
        const entries = pending.slice(start, start + batchSize)
        for (const { key, area, id } of entries) await settleBase(key, area, id)
        // Daqui até a criação, sem `await`: o que vai é exatamente o que está gravado agora,
        // e as edições ficam anotadas como enviadas antes de qualquer outra mudança da página
        // (que passa a citá-las como base). Versão que mudou durante a espera não vai.
        const batch: { key: string; area: SyncArea; id: string; edit: HistoryEdit & { data: ItemData } }[] = []
        const current = readSyncLocal(storage)
        for (const entry of entries) {
          const edit = build(entry.key, entry.area, entry.id, current)
          if (edit) batch.push({ ...entry, edit })
        }
        if (!batch.length) continue
        updateSyncLocal(storage, (l) => batch.forEach(({ key, id, edit }) => (l.sent[id] = { key, base: edit.base })))
        const results = await Promise.allSettled(batch.map(({ edit }) => server.create(docIdOf(edit), toFields(edit))))
        const confirmed: (HistoryEdit & { data: ItemData })[] = []
        const denied: typeof batch = []
        let failure: unknown
        results.forEach((result, i) => {
          if (result.status === 'fulfilled') confirmed.push(batch[i].edit)
          else if (result.reason instanceof SyncServerError && result.reason.code === 'denied') denied.push(batch[i])
          else failure ??= result.reason
        })
        confirm(confirmed)
        sent += confirmed.length
        for (const { key, area, id, edit } of denied) {
          // já existe? (confirmação perdida, ou outra aba enviou)
          const doc = await server.get(docIdOf(edit))
          const existing = doc && fromServer(doc)
          if (!existing) throw new SyncServerError('denied', `o servidor recusou a edição ${docIdOf(edit)}`)
          if (sameContent(existing, edit)) {
            confirm([existing])
            sent++
          } else {
            // mesmo id, outro conteúdo (o aparelho repetiu um rev): vai com outro rev
            updateSyncLocal(storage, (l) => void delete l.sent[id])
            restamp(key, area)
            again = true
          }
        }
        if (failure) throw failure
      }
      if (!again) break
    }
    return sent
  }

  function counts(): { pending: number; conflicts: number } {
    const local = readSyncLocal(storage)
    let pending = 0
    for (const area of SYNC_AREAS) {
      const read = readArea(storage, area, clock, published)
      if (!read) continue
      for (const [key, version] of Object.entries(read.local.versions)) if (isPending(key, version, local)) pending++
    }
    let conflicts = 0
    for (const head of itemHeads(local.edits).values()) conflicts += head.conflicts.length
    return { pending, conflicts }
  }

  async function exclusive(task: () => Promise<SyncReport>): Promise<SyncReport> {
    if (!options.locks) return task()
    try {
      return await options.locks.request(SYNC_LOCK, { ifAvailable: true }, async (lock) => {
        if (!lock) throw new Busy()
        return task()
      })
    } catch (error) {
      if (error instanceof Busy) return { status: 'busy', received: 0, sent: 0, ...counts() }
      throw error
    }
  }

  async function run(full: boolean): Promise<SyncReport> {
    let received = 0
    let sent = 0
    let check: CheckResult | undefined
    try {
      apply()
      received += await pull()
      apply()
      sent = await push()
      const today = toDateKey(now())
      if (full || readSyncLocal(storage).checkedOn !== today) {
        const result = await countCheck(full)
        check = result.result
        received += result.received
        if (check !== 'different') updateSyncLocal(storage, (l) => void (l.checkedOn = today))
      }
      apply()
      updateSyncLocal(storage, (l) => void (l.syncedAt = now().toISOString()))
      return { status: 'ok', received, sent, ...counts(), ...(check && { check }) }
    } catch (error) {
      const offline = error instanceof SyncServerError && error.code === 'unavailable'
      return {
        status: offline ? 'offline' : 'error',
        ...(!offline && { error: error instanceof Error ? error.message : String(error) }),
        received,
        sent,
        ...safeCounts(),
      }
    }
  }

  function safeCounts() {
    try {
      return counts()
    } catch {
      return { pending: 0, conflicts: 0 }
    }
  }

  const view = (local: SyncLocal, id: string): EditView => {
    const edit = local.edits[id]
    return { editId: id, rev: edit.rev, device: edit.device, deleted: edit.deleted, ...(edit.data && { data: edit.data }) }
  }

  return {
    sync: () => exclusive(() => run(false)),
    verify: () => exclusive(() => run(true)),
    reconcile: apply,
    status() {
      const local = readSyncLocal(storage)
      return { ...counts(), unconfirmed: Object.keys(local.sent).length, ...(local.syncedAt && { syncedAt: local.syncedAt }) }
    },
    conflicts() {
      const local = readSyncLocal(storage)
      const list: ConflictView[] = []
      for (const [key, head] of itemHeads(local.edits)) {
        if (!head.conflicts.length) continue
        const edit = local.edits[head.current]
        list.push({ key, kind: edit.kind, id: edit.id, current: view(local, head.current), others: head.conflicts.map((id) => view(local, id)) })
      }
      return list
    },
    resolve(key, loser, choice) {
      const local = readSyncLocal(storage)
      const head = itemHeads(local.edits).get(key)
      if (!head || !head.conflicts.includes(loser)) throw new Error('Esse conflito não existe mais.')
      const resolving = local.resolving[key] ?? []
      if (resolving.length >= MAX_MERGES) throw new Error('Sincronize antes de resolver mais conflitos deste item.')
      const lost = local.edits[loser]
      if (choice === 'restore' && !lost.deleted && !lost.data) throw new Error('O conteúdo dessa versão não está neste aparelho. Use "verificar sincronização" e tente de novo.')
      // a atual também: com formato mais novo, o app não a aplicou e não sabe mantê-la
      const newer = [lost, local.edits[head.current]].some((edit) => edit.schema > ITEM_SCHEMA[edit.kind])
      if (newer) throw new Error('Esse conflito tem uma versão feita por um app mais novo. Atualize o app neste aparelho.')
      const area = areaOf(lost.kind, lost.id)
      // o estado precisa estar em dia com o histórico antes de resolver
      apply()
      const read = readArea(storage, area, clock, published)
      if (!read) throw new Error('Os dados deste aparelho estão num formato que este app não conhece.')
      const { items, versions } = read.local
      const before = versions[key]
      const rev = Math.max(clock.seen(), ...Object.values(versions).map((v) => v.rev)) + 1
      const base = !before ? null : published(editId(key, before)) ? editId(key, before) : before.base
      let nextItems = items
      let hash = before && !before.deleted ? before.hash : undefined
      let deleted = !!before?.deleted || !before
      if (choice === 'restore') {
        const others = items.filter((it) => itemKey(it.kind, it.id) !== key)
        const at = items.findIndex((it) => itemKey(it.kind, it.id) === key)
        if (lost.deleted) {
          nextItems = others
          deleted = true
          hash = undefined
        } else {
          const item = { kind: lost.kind, id: lost.id, data: lost.data! }
          nextItems = at >= 0 ? items.map((it, i) => (i === at ? item : it)) : [...items, item]
          deleted = false
          const reread = AREA_IO[area].items(JSON.parse(JSON.stringify(AREA_IO[area].build(nextItems)))) ?? []
          const again = reread.find((it) => itemKey(it.kind, it.id) === key)
          hash = hashData(again?.data ?? lost.data!)
        }
      }
      clock.observe(rev)
      const version: ItemVersion = { rev, device: clock.device, base, ...(deleted && { deleted: true as const }), schema: ITEM_SCHEMA[lost.kind], ...(!deleted && hash !== undefined && { hash }) }
      // o merge é anotado antes do estado: se a página fechar entre os dois, só falta reaplicar
      updateSyncLocal(storage, (l) => void (l.resolving[key] = [...(l.resolving[key] ?? []), loser]))
      writeArea(storage, { area, items: nextItems, versions: { ...versions, [key]: version } })
      notify([area])
    },
  }
}

