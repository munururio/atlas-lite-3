import type { KeyValueStorage } from '../examStore'
import type { Clock, Migrations, SyncArea } from './items'

/*
 * Identidade deste aparelho e o relógio de Lamport (plano E4), numa chave própria.
 *
 *  • Fica fora do backup: restaurar o backup do PC no Android não pode dar ao Android
 *    o id do PC, ou as edições dos dois teriam o mesmo id.
 *  • O relógio guardado é só um piso. A versão nova é sempre maior que ele e que todas
 *    as versões da chave que está sendo gravada (ver `stampVersions`), então perder
 *    esta chave não repete versões já gravadas.
 *  • É relido a cada uso: outra aba do mesmo aparelho pode ter avançado o relógio.
 */

export const DEVICE_STORAGE_KEY = 'atlas.device.v1'

interface DeviceRecord {
  version: 1
  /** id do aparelho: sem ":" (separador do id da edição), até 40 caracteres */
  id: string
  /** maior versão já vista neste aparelho */
  clock: number
  /** áreas que já passaram pela migração do PR-S1 neste aparelho */
  migrated: SyncArea[]
}

const AREAS: SyncArea[] = ['state', 'exams', 'settings']

export const isDeviceId = (value: unknown): value is string => typeof value === 'string' && /^[a-z0-9]{8,40}$/.test(value)

/** Id novo: "d" + 15 caracteres aleatórios em base 36. */
export function newDeviceId(): string {
  const bytes = new Uint8Array(15)
  try {
    crypto.getRandomValues(bytes)
  } catch {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256)
  }
  return `d${Array.from(bytes, (b) => (b % 36).toString(36)).join('')}`
}

function parse(raw: string | null): DeviceRecord | undefined {
  try {
    const value = JSON.parse(raw ?? 'null') as Partial<DeviceRecord> | null
    if (value?.version !== 1 || !isDeviceId(value.id)) return undefined
    return {
      version: 1,
      id: value.id,
      clock: Number.isSafeInteger(value.clock) && (value.clock as number) > 0 ? (value.clock as number) : 0,
      migrated: Array.isArray(value.migrated) ? AREAS.filter((area) => value.migrated!.includes(area)) : [],
    }
  } catch {
    return undefined
  }
}

/** Sem armazenamento (modo privado), o aparelho vale só enquanto a página está aberta. */
const memory = new WeakMap<object, DeviceRecord>()
const NO_STORAGE = {}

export type DeviceClock = Clock & Migrations

export function deviceClock(storage: KeyValueStorage | undefined): DeviceClock {
  const read = (): DeviceRecord => {
    let stored: DeviceRecord | undefined
    try {
      stored = parse(storage?.getItem(DEVICE_STORAGE_KEY) ?? null)
    } catch {
      stored = undefined
    }
    const cached = memory.get(storage ?? NO_STORAGE)
    if (stored) {
      // a cópia em memória nunca fica atrás: uma gravação que falhou não faz o relógio voltar
      const record = cached && cached.id === stored.id
        ? { ...stored, clock: Math.max(stored.clock, cached.clock), migrated: AREAS.filter((a) => stored.migrated.includes(a) || cached.migrated.includes(a)) }
        : stored
      memory.set(storage ?? NO_STORAGE, record)
      return record
    }
    if (cached) return cached
    // só é gravado junto com a primeira versão dada: antes disso, nenhum dado usa este id
    const created: DeviceRecord = { version: 1, id: newDeviceId(), clock: 0, migrated: [] }
    memory.set(storage ?? NO_STORAGE, created)
    return created
  }
  const write = (record: DeviceRecord) => {
    memory.set(storage ?? NO_STORAGE, record)
    try {
      storage?.setItem(DEVICE_STORAGE_KEY, JSON.stringify(record))
    } catch {
      // modo privado ou cota cheia: fica em memória
    }
  }
  return {
    get device() {
      return read().id
    },
    seen: () => read().clock,
    observe(rev) {
      const record = read()
      if (rev > record.clock) write({ ...record, clock: rev })
    },
    migrated: (area) => read().migrated.includes(area),
    markMigrated(area) {
      const record = read()
      if (!record.migrated.includes(area)) write({ ...record, migrated: AREAS.filter((a) => a === area || record.migrated.includes(a)) })
    },
  }
}
