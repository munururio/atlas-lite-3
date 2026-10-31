import type { KeyValueStorage } from '../examStore'
import { ITEM_KINDS, type ItemData, type ItemKind } from './items'

/*
 * Histórico de edições guardado no aparelho (plano E5), numa chave própria.
 *
 *  • Os metadados de todas as edições que o servidor confirmou ou que vieram dele
 *    (id, rev, aparelho, base, merges, lápide, schema) e o conteúdo só das edições que
 *    importam: a atual e os conflitos de cada item (as pontas).
 *  • O cursor do recebimento, as edições enviadas sem confirmação e as resoluções de
 *    conflito que ainda vão sair na próxima edição do item.
 *  • Fica fora do backup e pode se perder: nesse caso o motor relê tudo do servidor.
 *    Nada aqui é a única cópia de um dado: cada edição está no servidor, e o estado
 *    do app continua nas três chaves de sempre.
 */

export const SYNC_STORAGE_KEY = 'atlas.sync.v1'

/** Uma edição conhecida (os campos do documento, sem `serverAt`). */
export interface HistoryEdit {
  kind: ItemKind
  id: string
  rev: number
  device: string
  /** edição de base (`tipo:id:rev:aparelho`, id do item sem codificar) */
  base: string | null
  merges: string[]
  deleted: boolean
  schema: number
  /** só nas pontas (atual e conflitos) */
  data?: ItemData
}

/** Posição do recebimento: horário do servidor (ms) e id do documento. */
export interface Cursor {
  at: number
  id: string
}

export interface SentEdit {
  /** `tipo:id` do item */
  key: string
  /** base com que a edição foi enviada */
  base: string | null
}

export interface SyncLocal {
  version: 1
  /** edições confirmadas ou recebidas, pelo id (`tipo:id:rev:aparelho`) */
  edits: Record<string, HistoryEdit>
  cursor: Cursor | null
  /** enviadas sem confirmação: podem ou não ter chegado ao servidor */
  sent: Record<string, SentEdit>
  /** conflitos resolvidos aqui que vão no `merges` da próxima edição do item, por `tipo:id` */
  resolving: Record<string, string[]>
  /** ids de documentos do servidor que este aparelho não sabe ler (contam na conferência) */
  ignored: string[]
  /** dia (AAAA-MM-DD) da última conferência por contagem */
  checkedOn?: string
  /** última sincronização completa (ISO), só para mostrar */
  syncedAt?: string
}

export const emptySyncLocal = (): SyncLocal => ({ version: 1, edits: {}, cursor: null, sent: {}, resolving: {}, ignored: [] })

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isKind = (value: unknown): value is ItemKind => typeof value === 'string' && (ITEM_KINDS as readonly string[]).includes(value)
const isStringList = (value: unknown): value is string[] => Array.isArray(value) && value.every((v) => typeof v === 'string')

function readEdit(value: unknown): HistoryEdit | undefined {
  if (!isRecord(value)) return undefined
  const { kind, id, rev, device, base, merges, deleted, schema, data } = value
  if (
    !isKind(kind) || typeof id !== 'string' || !id ||
    !Number.isSafeInteger(rev) || (rev as number) < 1 ||
    typeof device !== 'string' || !device ||
    !(base === null || typeof base === 'string') ||
    !isStringList(merges) || typeof deleted !== 'boolean' ||
    !Number.isSafeInteger(schema) || (schema as number) < 1 ||
    !(data === undefined || isRecord(data))
  ) return undefined
  return { kind, id, rev: rev as number, device, base, merges, deleted, schema: schema as number, ...(data !== undefined && { data }) }
}

/**
 * Lê o histórico salvo. Entrada estragada é descartada (a edição volta na próxima
 * releitura completa); chave ilegível vale como vazia, e o motor relê tudo.
 */
export function parseSyncLocal(raw: string | null): SyncLocal {
  let value: unknown
  try {
    value = JSON.parse(raw ?? 'null')
  } catch {
    return emptySyncLocal()
  }
  if (!isRecord(value) || value.version !== 1) return emptySyncLocal()
  const local = emptySyncLocal()
  if (isRecord(value.edits)) {
    for (const [editId, entry] of Object.entries(value.edits)) {
      const edit = readEdit(entry)
      if (edit) local.edits[editId] = edit
    }
  }
  const cursor = value.cursor
  // sem as edições, o cursor não vale: relê tudo
  if (isRecord(cursor) && typeof cursor.at === 'number' && Number.isFinite(cursor.at) && typeof cursor.id === 'string' && Object.keys(local.edits).length) {
    local.cursor = { at: cursor.at, id: cursor.id }
  }
  if (isRecord(value.sent)) {
    for (const [editId, entry] of Object.entries(value.sent)) {
      if (isRecord(entry) && typeof entry.key === 'string' && (entry.base === null || typeof entry.base === 'string')) {
        local.sent[editId] = { key: entry.key, base: entry.base }
      }
    }
  }
  if (isRecord(value.resolving)) {
    for (const [key, merges] of Object.entries(value.resolving)) if (isStringList(merges) && merges.length) local.resolving[key] = merges
  }
  if (isStringList(value.ignored)) local.ignored = value.ignored
  if (typeof value.checkedOn === 'string') local.checkedOn = value.checkedOn
  if (typeof value.syncedAt === 'string') local.syncedAt = value.syncedAt
  return local
}

const parsed = new WeakMap<object, { raw: string | null; local: SyncLocal }>()

function rawOf(storage: KeyValueStorage): string | null {
  try {
    return storage.getItem(SYNC_STORAGE_KEY)
  } catch {
    return null
  }
}

/**
 * O histórico como está gravado. **Só para ler:** o objeto é compartilhado enquanto a
 * chave não muda (o histórico pode ter milhares de edições). Para mudar, `updateSyncLocal`.
 */
export function readSyncLocal(storage: KeyValueStorage): SyncLocal {
  const raw = rawOf(storage)
  const cached = parsed.get(storage)
  if (cached && cached.raw === raw) return cached.local
  const local = parseSyncLocal(raw)
  parsed.set(storage, { raw, local })
  return local
}

/** Grava o histórico. Lança se não der (o motor para e tenta de novo depois). */
export function writeSyncLocal(storage: KeyValueStorage, local: SyncLocal) {
  const raw = JSON.stringify(local)
  storage.setItem(SYNC_STORAGE_KEY, raw)
  parsed.set(storage, { raw, local })
}

/**
 * Lê, muda e grava, sem `await` no meio: nada que outra aba ou a própria página grave
 * entre a leitura e a gravação se perde por uma cópia velha guardada em memória.
 * Muda uma cópia nova: se a gravação falhar, o que foi lido continua valendo.
 */
export function updateSyncLocal<T>(storage: KeyValueStorage, change: (local: SyncLocal) => T): T {
  const local = parseSyncLocal(rawOf(storage))
  const result = change(local)
  writeSyncLocal(storage, local)
  return result
}

// ── Edições publicadas (para a base das novas versões) ───────────────────

const ids = new WeakMap<SyncLocal, Set<string>>()

/**
 * Diz se uma edição já está no histórico compartilhado (confirmada, recebida ou enviada
 * sem confirmação). É o `published` de `stampVersions`: a nova versão de um item tem
 * como base a edição publicada anterior; enquanto a anterior não foi publicada, as duas
 * viram uma edição só (plano E3). Sem sincronização, nada está publicado.
 */
export function publishedEdits(storage: KeyValueStorage | undefined): (editId: string) => boolean {
  if (!storage) return () => false
  return (editId) => {
    if (rawOf(storage) === null) return false
    const local = readSyncLocal(storage)
    let known = ids.get(local)
    if (!known) {
      known = new Set([...Object.keys(local.edits), ...Object.keys(local.sent)])
      ids.set(local, known)
    }
    return known.has(editId)
  }
}
