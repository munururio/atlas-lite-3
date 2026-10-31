import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { restoreBackup } from '../backup'
import { createExamStore, type ExamStore, type KeyValueStorage } from '../examStore'
import { createSettingsStore, type SettingsStore } from '../settingsStore'
import { fromSaved, reducer, STATE_STORAGE_KEY, type Action } from '../store'
import type { CreatedExam } from '../../data/exams'
import { deviceClock, DEVICE_STORAGE_KEY } from './device'
import {
  comparePair,
  createSyncEngine,
  decodeId,
  docIdOf,
  editIdOf,
  encodeId,
  fromServer,
  itemHeads,
  REREAD_MS,
  SYNC_AREAS,
  SyncServerError,
  toFields,
  type EditFields,
  type SyncEngine,
  type SyncEngineOptions,
  type SyncLocks,
  type SyncReport,
  type SyncServer,
} from './engine'
import { publishedEdits, readSyncLocal, SYNC_STORAGE_KEY, type Cursor, type HistoryEdit } from './history'
import {
  atlasStateToItems,
  hashData,
  ITEM_KINDS,
  itemKey,
  readVersions,
  stampVersions,
  withVersions,
  SYNC_FIELD,
  type ItemData,
  type ItemKind,
} from './items'
import { rulesAccept, SimServer } from './simServer'

// ── Aparelhos de teste ───────────────────────────────────────────────────

class MemoryStorage implements KeyValueStorage {
  data = new Map<string, string>()
  /** a próxima gravação numa destas chaves "fecha o navegador" (lança) */
  crashOn = new Set<string>()
  getItem(key: string) {
    return this.data.get(key) ?? null
  }
  setItem(key: string, value: string) {
    if (this.crashOn.delete(key)) throw new Error('navegador fechado')
    this.data.set(key, value)
  }
  removeItem(key: string) {
    this.data.delete(key)
  }
}

/** A conexão de um aparelho com o servidor compartilhado. */
class Link implements SyncServer {
  online = true
  /** criações que gravam e respondem erro de conexão */
  loseConfirmations = 0
  /** a próxima criação "fecha o navegador": antes ou depois de chegar ao servidor */
  crash: 'before' | 'after' | undefined
  /** documentos que a consulta ainda não mostra */
  hidden: (docId: string) => boolean = () => false
  constructor(readonly server: SimServer) {}
  private check() {
    if (!this.online) throw new SyncServerError('unavailable', 'sem conexão')
  }
  async create(docId: string, fields: EditFields) {
    this.check()
    if (this.crash === 'before') {
      this.crash = undefined
      throw new Error('navegador fechado')
    }
    await this.server.create(docId, fields)
    if (this.crash === 'after') {
      this.crash = undefined
      throw new Error('navegador fechado')
    }
    if (this.loseConfirmations > 0) {
      this.loseConfirmations--
      throw new SyncServerError('unavailable', 'a conexão caiu antes da resposta')
    }
  }
  async get(docId: string) {
    this.check()
    return this.server.get(docId)
  }
  async list(after: Cursor | null, limit: number) {
    this.check()
    return (await this.server.list(after, limit)).filter((doc) => !this.hidden(doc.docId))
  }
  async count() {
    this.check()
    return this.server.count()
  }
}

/** Trava de teste com a mesma semântica de `navigator.locks.request(nome, { ifAvailable: true })`. */
function testLocks(): SyncLocks {
  const held = new Set<string>()
  return {
    async request(name, _options, callback) {
      if (held.has(name)) return callback(null)
      held.add(name)
      try {
        return await callback({ name })
      } finally {
        held.delete(name)
      }
    },
  }
}

const DAY = 24 * 60 * 60 * 1000

/**
 * Um aparelho (ou uma aba): o armazenamento dele, os stores de verdade da agenda e das
 * preferências, o progresso gravado como o store do app grava, e o motor.
 */
class Device {
  exams!: ExamStore
  settings!: SettingsStore
  engine!: SyncEngine
  link: Link
  today = new Date(2026, 9, 31, 10)
  constructor(
    readonly server: SimServer,
    readonly name: string,
    readonly storage = new MemoryStorage(),
    readonly extra: Partial<SyncEngineOptions> = {},
  ) {
    if (!storage.getItem(DEVICE_STORAGE_KEY)) storage.setItem(DEVICE_STORAGE_KEY, JSON.stringify({ version: 1, id: name, clock: 0, migrated: [] }))
    this.link = new Link(server)
    this.open()
  }

  /** Abre o app (de novo): stores e motor novos sobre o mesmo armazenamento. */
  open() {
    this.exams = createExamStore(this.storage, [])
    this.settings = createSettingsStore(this.storage)
    this.engine = createSyncEngine({
      storage: this.storage,
      server: this.link,
      clock: deviceClock(this.storage),
      now: () => this.today,
      pageSize: 3,
      batchSize: 4,
      onChange: () => {
        this.exams.reload()
        this.settings.reload()
      },
      ...this.extra,
    })
    this.engine.reconcile()
  }

  /** Outra aba do mesmo aparelho. */
  tab(extra: Partial<SyncEngineOptions> = {}) {
    return new Device(this.server, this.name, this.storage, { ...this.extra, ...extra })
  }

  sync() {
    return this.engine.sync()
  }

  // edições pelos stores de verdade
  minutes(value: number) {
    this.settings.dispatch({ type: 'setPreference', key: 'dailyMinutes', value })
  }
  resetMinutes() {
    this.settings.dispatch({ type: 'resetPreference', key: 'dailyMinutes' })
  }
  createExam(id: string, subject = id) {
    const exam: CreatedExam = { id, subject, date: '2026-11-20', type: 'formativa', difficulty: 'normal', done: false }
    this.exams.dispatch({ type: 'create', exam })
  }
  renameExam(id: string, subject: string) {
    this.exams.dispatch({ type: 'update', id, fields: { subject, date: '2026-11-20', type: 'formativa', difficulty: 'normal' } })
  }
  removeExam(id: string) {
    this.exams.dispatch({ type: 'remove', id })
  }

  /** Progresso: como `dispatch` de store.ts (redutor, versão com base publicada, uma gravação). */
  act(action: Action) {
    const raw = this.storage.getItem(STATE_STORAGE_KEY)
    const saved = raw ? JSON.parse(raw) : { version: 1 }
    const state = fromSaved(saved)
    const next = reducer(state, action)
    const versions = stampVersions(readVersions(saved[SYNC_FIELD]) ?? {}, atlasStateToItems(next), deviceClock(this.storage), publishedEdits(this.storage))
    this.storage.setItem(STATE_STORAGE_KEY, JSON.stringify(withVersions(next, versions)))
  }

  get dailyMinutes() {
    return this.settings.getState().planner.dailyMinutes
  }
  examSubjects() {
    return Object.fromEntries(this.exams.getState().created.map((e) => [e.id, e.subject]))
  }

  /** O que o aparelho mostra: conteúdo de cada item e pontas do histórico. */
  view() {
    const items: Record<string, string> = {}
    for (const key of [STATE_STORAGE_KEY, 'atlas.exams.v1', 'atlas.settings.v1']) {
      const raw = this.storage.getItem(key)
      if (!raw) continue
      const saved = JSON.parse(raw)
      const versions = readVersions(saved[SYNC_FIELD]) ?? {}
      for (const [k, v] of Object.entries(versions)) if (!v.deleted) items[k] = v.hash!
    }
    const heads = Object.fromEntries([...itemHeads(readSyncLocal(this.storage).edits)].map(([k, h]) => [k, h]))
    return { items, heads }
  }
}

/** Pontas calculadas direto dos documentos do servidor. */
function serverHeads(server: SimServer) {
  const edits: Record<string, HistoryEdit> = {}
  for (const doc of server.docs.values()) {
    const edit = fromServer(doc)!
    edits[editIdOf(edit)] = edit
  }
  return { edits, heads: itemHeads(edits) }
}

async function syncAll(devices: Device[], rounds = 2) {
  for (let r = 0; r < rounds; r++) for (const d of devices) expectOk(await d.sync())
}

function expectOk(report: SyncReport) {
  expect(report.error).toBeUndefined()
  expect(report.status).toBe('ok')
}

/** Mesmos itens, mesmas pontas, e iguais ao que o servidor diz. */
function expectConverged(devices: Device[], server: SimServer) {
  const { edits, heads } = serverHeads(server)
  const expected: Record<string, string> = {}
  for (const [key, head] of heads) {
    const edit = edits[head.current]
    if (!edit.deleted) expected[key] = hashData(edit.data!)
  }
  for (const device of devices) {
    const view = device.view()
    expect(view.heads, device.name).toEqual(Object.fromEntries(heads))
    expect(view.items, device.name).toEqual(expected)
    expect(device.engine.status().pending, device.name).toBe(0)
    // toda ponta (atual ou conflito) com o conteúdo completo, igual ao do servidor
    for (const conflict of device.engine.conflicts()) {
      for (const edit of [conflict.current, ...conflict.others]) {
        const doc = server.docs.get(docIdOf(edits[edit.editId]))!
        expect(edit.deleted).toBe(doc.deleted)
        if (!doc.deleted) expect(edit.data).toEqual(doc.data)
      }
    }
  }
}

const snapshotDocs = (server: SimServer) => new Map([...server.docs].map(([id, doc]) => [id, JSON.stringify(doc)]))

/** Nenhum documento que existia foi alterado nem apagado. */
function expectOnlyAdded(before: Map<string, string>, server: SimServer) {
  for (const [id, doc] of before) expect(JSON.stringify(server.docs.get(id)), id).toBe(doc)
}

/** Dois aparelhos que partem da mesma versão `h0` das preferências. */
async function twoDevicesFromSameBase(nameA = 'daaaaaaaa1', nameB = 'dbbbbbbbb1') {
  const server = new SimServer()
  const A = new Device(server, nameA)
  const B = new Device(server, nameB)
  A.minutes(90)
  await syncAll([A, B])
  expect(B.dailyMinutes).toBe(90)
  return { server, A, B }
}

const prefsKey = itemKey('prefs', 'planner')

// ── Peças puras ──────────────────────────────────────────────────────────

describe('documento da edição', () => {
  it('id com "/" é codificado e volta igual', () => {
    for (const id of ['a/b', '100%', 'a%2Fb', '%25/%', 'x']) expect(decodeId(encodeId(id))).toBe(id)
    expect(encodeId('mod-1/x')).not.toContain('/')
    const edit = { kind: 'record' as const, id: 'a/b%c', rev: 3, device: 'dabcdefgh1', base: 'record:a/b%c:2:dabcdefgh1', merges: ['record:a/b%c:2:dzzzzzzzz1'], deleted: false, schema: 1, data: { x: 1 } }
    const docId = docIdOf(edit)
    expect(docId).toBe('record:a%2Fb%25c:3:dabcdefgh1')
    expect(rulesAccept(docId, toFields(edit) as never)).toBe(true)
    expect(fromServer({ ...toFields(edit), docId, serverAt: 1 })).toEqual(edit)
  })

  it('documento fora do formato é deixado de lado', () => {
    const fields = toFields({ kind: 'prefs', id: 'planner', rev: 1, device: 'dabcdefgh1', base: null, merges: [], deleted: false, schema: 1, data: {} })
    const docId = 'prefs:planner:1:dabcdefgh1'
    expect(fromServer({ ...fields, docId, serverAt: 1 })).toBeDefined()
    expect(fromServer({ ...fields, docId: 'prefs:planner:2:dabcdefgh1', serverAt: 1 })).toBeUndefined()
    expect(fromServer({ ...fields, kind: 'outro' as ItemKind, docId, serverAt: 1 })).toBeUndefined()
    expect(fromServer({ ...fields, rev: 1.5, docId, serverAt: 1 })).toBeUndefined()
    expect(fromServer({ ...fields, data: [] as unknown as ItemData, docId, serverAt: 1 })).toBeUndefined()
  })

  it('firestore.rules aceita exatamente os tipos e os campos do motor', () => {
    const rules = readFileSync(new URL('../../../firestore.rules', import.meta.url), 'utf8')
    const kinds = /d\.kind in \[([^\]]+)\]/.exec(rules)![1].match(/'([^']+)'/g)!.map((k) => k.slice(1, -1))
    expect(kinds).toEqual([...ITEM_KINDS])
    const fields = /hasOnly\(\[([^\]]+)\]\)/.exec(rules)![1].match(/'([^']+)'/g)!.map((k) => k.slice(1, -1))
    const edit = toFields({ kind: 'prefs', id: 'x', rev: 1, device: 'dabcdefgh1', base: null, merges: [], deleted: false, schema: 1, data: {} })
    expect(fields.sort()).toEqual([...Object.keys(edit), 'serverAt'].sort())
  })
})

describe('pontas (atual e conflitos)', () => {
  const e = (id: string, rev: number, device: string, base: string | null = null, merges: string[] = []): [string, HistoryEdit] => [
    `prefs:x:${rev}:${device}`,
    { kind: 'prefs', id: 'x', rev, device, base, merges, deleted: false, schema: 1, data: { id } },
  ]

  it('a atual é a ponta de maior par (rev, aparelho); as outras pontas são conflitos', () => {
    const edits = Object.fromEntries([
      e('h0', 1, 'da'),
      e('a1', 2, 'da', 'prefs:x:1:da'),
      e('b1', 2, 'db', 'prefs:x:1:da'),
    ])
    expect(itemHeads(edits).get('prefs:x')).toEqual({ current: 'prefs:x:2:db', conflicts: ['prefs:x:2:da'] })
    expect(comparePair({ rev: 3, device: 'da' }, { rev: 2, device: 'dz' })).toBeGreaterThan(0)
  })

  it('uma edição só esconde outra do mesmo item', () => {
    const [id, edit] = e('a', 1, 'da')
    const other: HistoryEdit = { kind: 'prefs', id: 'y', rev: 5, device: 'db', base: id, merges: [id], deleted: false, schema: 1 }
    expect(itemHeads({ [id]: edit, 'prefs:y:5:db': other }).get('prefs:x')).toEqual({ current: id, conflicts: [] })
  })

  it('o resultado não depende da ordem das edições (conjuntos aleatórios)', () => {
    const random = rng(7)
    for (let round = 0; round < 200; round++) {
      const list: [string, HistoryEdit][] = []
      const devices = ['da', 'db', 'dc']
      for (let i = 0; i < 8; i++) {
        const base = list.length && random() < 0.8 ? list[Math.floor(random() * list.length)][0] : null
        const merges = list.length && random() < 0.2 ? [list[Math.floor(random() * list.length)][0]] : []
        // pares (rev, aparelho) distintos, com empates de rev entre aparelhos
        const entry = e(`v${i}`, 1 + Math.floor(random() * 6), devices[Math.floor(random() * 3)], base, merges)
        if (!list.some(([id]) => id === entry[0])) list.push(entry)
      }
      const reference = itemHeads(Object.fromEntries(list))
      for (let k = 0; k < 4; k++) expect(itemHeads(Object.fromEntries(shuffle(list, random)))).toEqual(reference)
    }
  })
})

// ── Os 14 cenários automáticos de E9 ─────────────────────────────────────

describe('E9: cenários automáticos com servidor simulado', () => {
  it('1. dois aparelhos offline editam itens diferentes: os dois itens aparecem nos dois', async () => {
    const server = new SimServer()
    const A = new Device(server, 'daaaaaaaa1')
    const B = new Device(server, 'dbbbbbbbb1')
    A.link.online = false
    B.link.online = false
    A.minutes(150)
    B.createExam('local-b', 'Química')
    B.act({ type: 'setStatus', itemId: 'mod-1.aula-3', moduleId: 'mod-1', status: 'done' })
    expect((await A.sync()).status).toBe('offline')
    expect((await B.sync()).status).toBe('offline')
    A.link.online = true
    B.link.online = true
    await syncAll([A, B])
    expect(A.examSubjects()).toEqual({ 'local-b': 'Química' })
    expect(B.dailyMinutes).toBe(150)
    expect(A.view().items['record:mod-1.aula-3']).toBeDefined()
    expect(A.engine.conflicts()).toEqual([])
    expectConverged([A, B], server)
  })

  describe('2. primeira escrita aceita, segunda aceita e "substitui" a primeira', () => {
    for (const a1First of [true, false]) {
      for (const a1Bigger of [true, false]) {
        it(`a1 chega ${a1First ? 'antes' : 'depois'}, a1 tem par ${a1Bigger ? 'maior' : 'menor'}`, async () => {
          // mesmo rev nas duas edições: o par é decidido pelo id do aparelho
          const { server, A, B } = await twoDevicesFromSameBase(a1Bigger ? 'dzzzzzzzz1' : 'daaaaaaaa1', a1Bigger ? 'daaaaaaaa1' : 'dzzzzzzzz1')
          A.link.online = false
          B.link.online = false
          A.minutes(100) // a1, base h0
          B.minutes(200) // b1, base h0
          const [first, second] = a1First ? [A, B] : [B, A]
          first.link.online = true
          expectOk(await first.sync()) // aceita e confirmada
          second.link.online = true
          expectOk(await second.sync()) // também aceita: outro documento
          await syncAll([A, B])

          const winner = a1Bigger ? 100 : 200
          const loser = a1Bigger ? 200 : 100
          for (const device of [A, B]) {
            expect(device.dailyMinutes).toBe(winner)
            const [conflict] = device.engine.conflicts()
            expect(conflict.key).toBe(prefsKey)
            expect(conflict.current.data).toEqual({ dailyMinutes: winner })
            expect(conflict.others).toHaveLength(1)
            expect(conflict.others[0].data).toEqual({ dailyMinutes: loser })
          }
          expectConverged([A, B], server)

          // restaurável: a perdedora volta nos dois aparelhos
          B.engine.resolve(prefsKey, B.engine.conflicts()[0].others[0].editId, 'restore')
          await syncAll([A, B])
          expect(A.dailyMinutes).toBe(loser)
          expect(B.dailyMinutes).toBe(loser)
          expect(A.engine.conflicts()).toEqual([])
          expectConverged([A, B], server)
        })
      }
    }
  })

  it('3. cadeia a1 → a2 → a3 concorrente com b1: só um conflito (a3 × b1)', async () => {
    const { server, A, B } = await twoDevicesFromSameBase()
    B.link.online = false
    B.minutes(200) // b1, base h0
    for (const value of [100, 110, 120]) {
      A.minutes(value)
      expectOk(await A.sync())
    }
    B.link.online = true
    await syncAll([A, B])
    const { edits } = serverHeads(server)
    const chain = Object.values(edits).filter((e) => e.device === A.name && e.kind === 'prefs')
    expect(chain).toHaveLength(4) // h0, a1, a2, a3: cada uma tem a anterior como base
    for (const device of [A, B]) {
      const conflicts = device.engine.conflicts()
      expect(conflicts).toHaveLength(1)
      const values = [conflicts[0].current, ...conflicts[0].others].map((e) => e.data?.dailyMinutes).sort()
      expect(values).toEqual([120, 200])
    }
    expectConverged([A, B], server)
  })

  it('3b. mudanças no mesmo item antes de sincronizar viram uma edição só', async () => {
    const { server, A, B } = await twoDevicesFromSameBase()
    A.minutes(100)
    A.minutes(110)
    A.minutes(120)
    await syncAll([A, B])
    expect([...server.docs.keys()].filter((id) => id.startsWith('prefs:'))).toHaveLength(2) // h0 e a última
    expect(B.dailyMinutes).toBe(120)
    expect(B.engine.conflicts()).toEqual([])
  })

  it('4. apagar num aparelho e editar no outro: conflito visível e igual nos dois', async () => {
    const server = new SimServer()
    const A = new Device(server, 'daaaaaaaa1')
    const B = new Device(server, 'dbbbbbbbb1')
    A.createExam('local-x', 'História')
    await syncAll([A, B])
    A.link.online = false
    B.link.online = false
    A.removeExam('local-x') // lápide
    B.renameExam('local-x', 'História do Brasil')
    A.link.online = true
    B.link.online = true
    await syncAll([B, A])
    for (const device of [A, B]) {
      const [conflict] = device.engine.conflicts()
      expect(conflict.key).toBe('exam:local-x')
      const all = [conflict.current, ...conflict.others]
      expect(all.map((e) => e.deleted).sort()).toEqual([false, true])
      expect(all.find((e) => !e.deleted)!.data).toMatchObject({ subject: 'História do Brasil' })
    }
    expect(A.examSubjects()).toEqual(B.examSubjects())
    expectConverged([A, B], server)
  })

  for (const choice of ['restore', 'keep'] as const) {
    it(`5. "${choice === 'restore' ? 'restaurar' : 'manter a atual'}" cria edição nova; o conflito some nos dois; nada é alterado nem apagado`, async () => {
      const { server, A, B } = await twoDevicesFromSameBase()
      A.link.online = false
      A.minutes(100)
      B.minutes(200)
      expectOk(await B.sync())
      A.link.online = true
      await syncAll([A, B])
      const [conflict] = A.engine.conflicts()
      const before = snapshotDocs(server)
      A.engine.resolve(prefsKey, conflict.others[0].editId, choice)
      expect(A.engine.status().pending).toBe(1)
      await syncAll([A, B])
      expectOnlyAdded(before, server)
      expect(server.docs.size).toBe(before.size + 1)
      const added = [...server.docs.values()].find((doc) => !before.has(doc.docId))!
      expect(added.merges).toEqual([encodeId(conflict.others[0].editId)])
      expect(added.base).toBe(encodeId(conflict.current.editId))
      const expected = (choice === 'restore' ? conflict.others[0] : conflict.current).data
      for (const device of [A, B]) {
        expect(device.engine.conflicts()).toEqual([])
        expect({ dailyMinutes: device.dailyMinutes }).toEqual(expected)
      }
      expectConverged([A, B], server)
    })
  }

  it('5b. o servidor nega alterar e apagar: só existe criar', async () => {
    const server = new SimServer()
    const A = new Device(server, 'daaaaaaaa1')
    A.minutes(100)
    expectOk(await A.sync())
    const [docId, doc] = [...server.docs][0]
    const { serverAt: _at, docId: _id, ...fields } = doc
    void _at
    void _id
    await expect(server.create(docId, { ...fields, data: { dailyMinutes: 1 } })).rejects.toMatchObject({ code: 'denied' })
    expect(server.docs.get(docId)!.data).toEqual({ dailyMinutes: 100 })
  })

  it('6. confirmação perdida: o reenvio não duplica e fica confirmado', async () => {
    const server = new SimServer()
    const A = new Device(server, 'daaaaaaaa1')
    A.minutes(100)
    A.link.loseConfirmations = 1
    // a consulta ainda não mostra o documento: o motor reenvia em vez de recebê-lo
    A.link.hidden = () => true
    expect((await A.sync()).status).toBe('offline')
    expect(server.docs.size).toBe(1) // chegou ao servidor
    expect(A.engine.status()).toMatchObject({ pending: 1, unconfirmed: 1 })
    expectOk(await A.sync())
    expect(server.docs.size).toBe(1)
    expect(server.denied).toBe(1) // o reenvio foi recusado (documento já existe)...
    expect(A.engine.status()).toMatchObject({ pending: 0, unconfirmed: 0 }) // ...e marcado como confirmado
  })

  it('6a. confirmação perdida e a edição chega pelo recebimento: confirmada sem reenviar', async () => {
    const server = new SimServer()
    const A = new Device(server, 'daaaaaaaa1')
    A.minutes(100)
    A.link.loseConfirmations = 1
    expect((await A.sync()).status).toBe('offline')
    expectOk(await A.sync())
    expect(server.docs.size).toBe(1)
    expect(server.denied).toBe(0)
    expect(A.engine.status()).toMatchObject({ pending: 0, unconfirmed: 0 })
  })

  it('6b. confirmação perdida e outra mudança antes de reenviar: a cadeia continua, sem conflito falso', async () => {
    const { server, A, B } = await twoDevicesFromSameBase()
    A.minutes(100)
    A.link.loseConfirmations = 1
    expect((await A.sync()).status).toBe('offline')
    A.minutes(110) // base: a edição enviada sem confirmação
    await syncAll([A, B])
    expect(A.engine.conflicts()).toEqual([])
    expect(B.dailyMinutes).toBe(110)
    expectConverged([A, B], server)
  })

  it('6c. envio que não chegou e outra mudança: a nova edição cita a base certa, sem conflito falso', async () => {
    const { server, A, B } = await twoDevicesFromSameBase()
    A.minutes(100)
    A.link.crash = 'before'
    expect((await A.sync()).status).toBe('error')
    A.open()
    A.minutes(110)
    await syncAll([A, B])
    expect(A.engine.conflicts()).toEqual([])
    expect(B.dailyMinutes).toBe(110)
    expect([...server.docs.keys()].filter((id) => id.startsWith('prefs:'))).toHaveLength(2)
    expectConverged([A, B], server)
  })

  it('7. recarregar a página com pendências: nada se perde', async () => {
    const server = new SimServer()
    const A = new Device(server, 'daaaaaaaa1')
    const B = new Device(server, 'dbbbbbbbb1')
    A.link.online = false
    A.minutes(100)
    A.createExam('local-1', 'Física')
    A.act({ type: 'setUnavailable', date: '2026-11-02', unavailable: true })
    expect(A.engine.status().pending).toBe(3)
    A.open() // recarregar
    expect(A.engine.status().pending).toBe(3)
    A.link.online = true
    await syncAll([A, B])
    expect(B.dailyMinutes).toBe(100)
    expect(B.examSubjects()).toEqual({ 'local-1': 'Física' })
    expect(B.view().items['unavailable:2026-11-02']).toBeDefined()
    expectConverged([A, B], server)
  })

  for (const when of ['before', 'after'] as const) {
    it(`8. navegador fechado entre a mudança e o envio (${when === 'before' ? 'antes' : 'depois'} de chegar ao servidor): enviada ao reabrir`, async () => {
      const server = new SimServer()
      const A = new Device(server, 'daaaaaaaa1')
      const B = new Device(server, 'dbbbbbbbb1')
      A.minutes(100)
      A.link.crash = when
      expect((await A.sync()).status).toBe('error')
      A.open() // reabrir
      expectOk(await A.sync())
      await syncAll([A, B])
      expect(server.docs.size).toBe(1)
      expect(B.dailyMinutes).toBe(100)
      expectConverged([A, B], server)
    })
  }

  it('9. navegador fechado entre receber uma edição e aplicá-la: o estado é recalculado do histórico', async () => {
    const server = new SimServer()
    const A = new Device(server, 'daaaaaaaa1')
    const B = new Device(server, 'dbbbbbbbb1')
    A.minutes(100)
    A.createExam('local-1', 'Física')
    expectOk(await A.sync())
    B.storage.crashOn.add('atlas.settings.v1')
    expect((await B.sync()).status).toBe('error')
    // o histórico foi gravado antes; o estado não
    expect(Object.keys(readSyncLocal(B.storage).edits)).toHaveLength(2)
    expect(B.storage.getItem('atlas.settings.v1')).toBeNull()
    B.open() // ao abrir, recalcula
    expect(B.dailyMinutes).toBe(100)
    expect(B.examSubjects()).toEqual({ 'local-1': 'Física' })
    expect(B.engine.status().pending).toBe(0)
    expectConverged([A, B], server)
  })

  it('9b. outra aba regrava uma versão velha por cima do que foi aplicado: o motor reaplica', async () => {
    const { server, A, B } = await twoDevicesFromSameBase()
    const stale = B.storage.getItem('atlas.settings.v1')!
    A.minutes(100)
    expectOk(await A.sync())
    expectOk(await B.sync())
    expect(B.dailyMinutes).toBe(100)
    B.storage.setItem('atlas.settings.v1', stale) // a outra aba gravou o que tinha em memória
    B.open()
    expect(B.dailyMinutes).toBe(100)
    expect(B.engine.status().pending).toBe(0)
    expectConverged([A, B], server)
  })

  it('10. duas abas abertas: só uma sincroniza, e nada é duplicado', async () => {
    const server = new SimServer()
    const locks = testLocks()
    const tab1 = new Device(server, 'daaaaaaaa1', undefined, { locks })
    const tab2 = tab1.tab()
    for (let i = 0; i < 6; i++) tab1.createExam(`local-${i}`)
    const [r1, r2] = await Promise.all([tab1.sync(), tab2.sync()])
    expect([r1.status, r2.status].sort()).toEqual(['busy', 'ok'])
    expect(server.docs.size).toBe(6)
    expect(server.denied).toBe(0)
    expectOk(await tab2.sync())
    expect(server.docs.size).toBe(6)
    expect(tab1.engine.status().pending).toBe(0)
  })

  it('10b. sem a trava do navegador, duas abas ao mesmo tempo também não duplicam nada', async () => {
    const server = new SimServer()
    const tab1 = new Device(server, 'daaaaaaaa1')
    const tab2 = tab1.tab()
    for (let i = 0; i < 6; i++) tab1.createExam(`local-${i}`)
    const reports = await Promise.all([tab1.sync(), tab2.sync()])
    reports.forEach(expectOk)
    expect(server.docs.size).toBe(6)
    expect(tab1.engine.status()).toMatchObject({ pending: 0, unconfirmed: 0 })
  })

  it('11. várias edições com o mesmo horário do servidor: nenhuma é pulada', async () => {
    const server = new SimServer()
    server.ticking = false
    const A = new Device(server, 'daaaaaaaa1')
    const B = new Device(server, 'dbbbbbbbb1')
    for (const id of ['m3', 'm5', 'm8']) A.createExam(id)
    expectOk(await A.sync())
    expectOk(await B.sync()) // cursor no meio de um grupo de horários iguais
    for (const id of ['m1', 'm4', 'm6', 'm9', 'm2']) A.createExam(id) // ids antes e depois do cursor
    expectOk(await A.sync())
    expectOk(await B.sync())
    expect(Object.keys(B.examSubjects()).sort()).toEqual(['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm8', 'm9'])
    expect(new Set([...server.docs.values()].map((d) => d.serverAt)).size).toBe(1)
    expectConverged([A, B], server)
  })

  it('12. reconexão interrompida no meio do recebimento: na seguinte, nada fica de fora', async () => {
    const server = new SimServer()
    const A = new Device(server, 'daaaaaaaa1')
    const B = new Device(server, 'dbbbbbbbb1')
    for (let i = 0; i < 10; i++) A.createExam(`local-${i}`)
    expectOk(await A.sync())
    server.dropListAfter(2) // páginas de 3: cai depois de 6 edições
    expect((await B.sync()).status).toBe('offline')
    expect(Object.keys(readSyncLocal(B.storage).edits)).toHaveLength(6)
    expectOk(await B.sync())
    expect(Object.keys(B.examSubjects())).toHaveLength(10)
    expectConverged([A, B], server)
  })

  it('12b. edição que aparece depois com horário anterior ao cursor (até 10 min): a releitura pega', async () => {
    const server = new SimServer()
    const A = new Device(server, 'daaaaaaaa1')
    const B = new Device(server, 'dbbbbbbbb1')
    A.createExam('local-1')
    expectOk(await A.sync())
    expectOk(await B.sync())
    const cursor = readSyncLocal(B.storage).cursor!
    const fields = toFields({ kind: 'exam', id: 'tarde', rev: 7, device: 'dcccccccc1', base: null, merges: [], deleted: false, schema: 1, data: { id: 'tarde', subject: 'Tarde', date: '2026-11-21', type: 'formativa', difficulty: 'normal', done: false } })
    server.plant('exam:tarde:7:dcccccccc1', fields, cursor.at - REREAD_MS + 1000)
    expectOk(await B.sync())
    expect(B.examSubjects()).toMatchObject({ tarde: 'Tarde' })
  })

  it('13. propriedade: qualquer conjunto de edições, qualquer ordem de entrega → mesma atual, mesmos conflitos, nada perdido', async () => {
    // SEEDS=2000 npm test -- engine para procurar casos raros (padrão: 40 sementes)
    for (let seed = 1; seed <= Number(process.env.SEEDS ?? 40); seed++) await randomRun(seed)
  }, 600_000)

  it('14. a conferência por contagem acha uma edição faltando, plantada de propósito, e a busca', async () => {
    const server = new SimServer()
    const A = new Device(server, 'daaaaaaaa1')
    const B = new Device(server, 'dbbbbbbbb1')
    A.createExam('local-1')
    expectOk(await A.sync())
    expect((await B.sync()).check).toBe('equal')
    // gravada com horário bem antes do cursor: o recebimento normal não a vê
    const fields = toFields({ kind: 'exam', id: 'perdida', rev: 3, device: 'dcccccccc1', base: null, merges: [], deleted: false, schema: 1, data: { id: 'perdida', subject: 'Perdida', date: '2026-11-21', type: 'formativa', difficulty: 'normal', done: false } })
    server.plant('exam:perdida:3:dcccccccc1', fields, readSyncLocal(B.storage).cursor!.at - 2 * REREAD_MS)
    const sameDay = await B.sync()
    expect(sameDay.check).toBeUndefined() // já conferiu hoje
    expect(B.examSubjects().perdida).toBeUndefined()
    B.today = new Date(B.today.getTime() + DAY)
    const nextDay = await B.sync()
    expect(nextDay.check).toBe('fixed')
    expect(B.examSubjects().perdida).toBe('Perdida')
    expect((await B.engine.verify()).check).toBe('equal')
  })

  it('14b. "verificar sincronização" relê tudo e confere na hora', async () => {
    const server = new SimServer()
    const A = new Device(server, 'daaaaaaaa1')
    const B = new Device(server, 'dbbbbbbbb1')
    A.createExam('local-1')
    await syncAll([A, B])
    const fields = toFields({ kind: 'exam', id: 'perdida', rev: 3, device: 'dcccccccc1', base: null, merges: [], deleted: false, schema: 1, data: { id: 'perdida', subject: 'Perdida', date: '2026-11-21', type: 'formativa', difficulty: 'normal', done: false } })
    server.plant('exam:perdida:3:dcccccccc1', fields, 0)
    const report = await B.engine.verify()
    expect(report.check).toBe('fixed')
    expect(B.examSubjects().perdida).toBe('Perdida')
  })
})

// ── Outros comportamentos ────────────────────────────────────────────────

describe('motor: outros comportamentos', () => {
  it('nuvem vazia: cada item vira uma edição sem base, e o aparelho fica sem pendências', async () => {
    const server = new SimServer()
    const A = new Device(server, 'daaaaaaaa1')
    A.minutes(100)
    A.createExam('local-1')
    A.act({ type: 'setStatus', itemId: 'mod-1.aula-3', moduleId: 'mod-1', status: 'done' })
    const items = A.engine.status().pending
    expect(items).toBeGreaterThanOrEqual(3)
    const report = await A.sync()
    expectOk(report)
    expect(report).toMatchObject({ sent: items, pending: 0, conflicts: 0 })
    expect(server.docs.size).toBe(items)
    for (const doc of server.docs.values()) expect(doc.base).toBeNull()
  })

  it('a nova versão de um item tem como base a edição publicada (stores de verdade)', async () => {
    const { server, A } = await twoDevicesFromSameBase()
    const [h0] = [...server.docs.keys()]
    A.minutes(100)
    expectOk(await A.sync())
    const a1 = [...server.docs.values()].find((doc) => doc.docId !== h0)!
    expect(a1.base).toBe(h0)
  })

  it('restaurar um backup depois de sincronizar: as versões novas citam as edições publicadas', async () => {
    const { server, A, B } = await twoDevicesFromSameBase()
    const [h0] = [...server.docs.keys()]
    restoreBackup(A.storage, {
      state: { ...fromSaved({ version: 1 }) },
      exams: { version: 1, created: [], imported: {} },
      settings: { version: 1, planner: { dailyMinutes: 180 } },
    })
    A.open()
    expectOk(await A.sync())
    const restored = [...server.docs.values()].find((doc) => doc.docId !== h0)!
    expect(restored.base).toBe(h0)
    expectOk(await B.sync())
    expect(B.dailyMinutes).toBe(180)
    expect(B.engine.conflicts()).toEqual([])
  })

  it('mudança durante o preparo do lote: a versão velha não é enviada (revisão do PR #22)', async () => {
    const server = new SimServer()
    const A = new Device(server, 'daaaaaaaa1')
    // a edição das preferências vai sem confirmação, e a consulta ainda não a mostra
    A.link.hidden = () => true
    A.minutes(100)
    A.link.loseConfirmations = 1
    expect((await A.sync()).status).toBe('offline')
    A.minutes(110) // base: a enviada sem confirmação; o envio vai perguntar ao servidor
    A.createExam('x') // preparada antes, no mesmo lote
    // enquanto o motor pergunta ao servidor, a prova é apagada (nunca foi publicada)
    server.onCall = (op) => {
      if (op === 'get' && 'x' in A.examSubjects()) A.removeExam('x')
    }
    expectOk(await A.sync())
    server.onCall = undefined
    expect([...server.docs.keys()].filter((id) => id.startsWith('exam:'))).toEqual([])
    expect(A.examSubjects()).toEqual({})
    expect(A.engine.status()).toMatchObject({ pending: 0, conflicts: 0 })
    A.link.hidden = () => false
    const B = new Device(server, 'dbbbbbbbb1')
    await syncAll([A, B])
    expect(B.examSubjects()).toEqual({})
    expect(B.dailyMinutes).toBe(110)
    expectConverged([A, B], server)
  })

  it('resolver é recusado quando a atual tem um formato mais novo (revisão do PR #22)', async () => {
    const server = new SimServer()
    const B = new Device(server, 'dbbbbbbbb1')
    B.minutes(100)
    expectOk(await B.sync())
    const h0 = [...server.docs.keys()][0]
    // outro aparelho, já atualizado, edita sobre h0 com schema 2; B edita offline sobre h0
    const fields = toFields({ kind: 'prefs', id: 'planner', rev: 9, device: 'dcccccccc1', base: h0, merges: [], deleted: false, schema: 2, data: { novo: true } })
    server.plant('prefs:planner:9:dcccccccc1', fields, server.time + 1)
    B.link.online = false
    B.minutes(120)
    B.link.online = true
    expectOk(await B.sync())
    const [conflict] = B.engine.conflicts()
    expect(conflict.current.editId).toBe('prefs:planner:9:dcccccccc1')
    const loser = conflict.others[0].editId
    expect(() => B.engine.resolve(prefsKey, loser, 'keep')).toThrow(/app mais novo/)
    expect(() => B.engine.resolve(prefsKey, loser, 'restore')).toThrow(/app mais novo/)
    expect(B.engine.status().pending).toBe(0)
  })

  it('item criado e apagado antes de sincronizar não vira edição', async () => {
    const server = new SimServer()
    const A = new Device(server, 'daaaaaaaa1')
    A.createExam('local-1')
    A.removeExam('local-1')
    expect(A.engine.status().pending).toBe(0)
    expectOk(await A.sync())
    expect(server.docs.size).toBe(0)
  })

  it('o aparelho que recebe passa a numerar depois do que recebeu (Lamport)', async () => {
    const { server, A, B } = await twoDevicesFromSameBase()
    for (let i = 0; i < 5; i++) {
      A.minutes(100 + i)
      expectOk(await A.sync())
    }
    expectOk(await B.sync())
    B.minutes(250)
    expectOk(await B.sync())
    expectOk(await A.sync())
    expect(A.dailyMinutes).toBe(250) // edição em sequência, sem conflito
    expect(A.engine.conflicts()).toEqual([])
    expectConverged([A, B], server)
  })

  it('edição de um formato mais novo fica no histórico e não é aplicada', async () => {
    const server = new SimServer()
    const B = new Device(server, 'dbbbbbbbb1')
    B.minutes(100)
    expectOk(await B.sync())
    const base = [...server.docs.keys()][0]
    const fields = toFields({ kind: 'prefs', id: 'planner', rev: 9, device: 'dcccccccc1', base, merges: [], deleted: false, schema: 2, data: { novo: true } })
    server.plant('prefs:planner:9:dcccccccc1', fields, server.time + 1)
    expectOk(await B.sync())
    expect(B.dailyMinutes).toBe(100)
    expect(B.engine.status().pending).toBe(0)
    expect(() => B.engine.resolve(prefsKey, 'x', 'keep')).toThrow()
  })

  it('não lê nem grava uma chave num formato que o app não conhece', async () => {
    const server = new SimServer()
    const A = new Device(server, 'daaaaaaaa1')
    const B = new Device(server, 'dbbbbbbbb1')
    A.minutes(100)
    A.createExam('local-1')
    expectOk(await A.sync())
    const future = JSON.stringify({ version: 2, planner: { coisaNova: 1 } })
    B.storage.setItem('atlas.settings.v1', future)
    expectOk(await B.sync())
    expect(B.storage.getItem('atlas.settings.v1')).toBe(future)
    expect(B.examSubjects()).toEqual({ 'local-1': 'local-1' })
  })

  it('o servidor recusando por outro motivo vira erro, e a edição continua pendente', async () => {
    const server = new SimServer()
    const A = new Device(server, 'daaaaaaaa1')
    A.minutes(100)
    const create = server.create.bind(server)
    server.create = async () => {
      throw new SyncServerError('denied', 'permission-denied')
    }
    const report = await A.sync()
    expect(report.status).toBe('error')
    expect(report.error).toMatch(/recusou/)
    server.create = create
    expectOk(await A.sync())
    expect(A.engine.status().pending).toBe(0)
  })

  it('mesmo id de edição com outro conteúdo (rev repetido): vai de novo com outro rev, sem perder nada', async () => {
    const server = new SimServer()
    const A = new Device(server, 'daaaaaaaa1')
    A.minutes(100)
    const [key, version] = Object.entries(readVersions(JSON.parse(A.storage.getItem('atlas.settings.v1')!)[SYNC_FIELD])!)[0]
    // um documento com o mesmo id e outro conteúdo já está lá (o aparelho perdeu o relógio, por exemplo)
    const fields = toFields({ kind: 'prefs', id: 'planner', rev: version.rev, device: version.device, base: null, merges: [], deleted: false, schema: 1, data: { dailyMinutes: 61 } })
    server.plant(`${key}:${version.rev}:${version.device}`, fields, 1)
    expectOk(await A.sync())
    expect(A.dailyMinutes).toBe(100)
    expect(server.docs.size).toBe(2)
    const B = new Device(server, 'dbbbbbbbb1')
    await syncAll([A, B])
    expect(B.dailyMinutes).toBe(100)
  })

  it('perder o histórico do aparelho não perde nada: o motor relê tudo', async () => {
    const { server, A, B } = await twoDevicesFromSameBase()
    B.minutes(130)
    expectOk(await B.sync())
    A.storage.removeItem(SYNC_STORAGE_KEY)
    A.open()
    await syncAll([A, B])
    expect(A.dailyMinutes).toBe(130)
    expectConverged([A, B], server)
  })

  it('resolver um conflito que não existe é recusado', () => {
    const A = new Device(new SimServer(), 'daaaaaaaa1')
    expect(() => A.engine.resolve(prefsKey, 'prefs:planner:1:dx', 'keep')).toThrow(/não existe/)
  })

  it('todas as áreas são cobertas', () => {
    expect(SYNC_AREAS).toEqual(['state', 'exams', 'settings'])
  })
})

// ── Execução aleatória (propriedade 13) ──────────────────────────────────

function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function shuffle<T>(list: T[], random: () => number): T[] {
  const copy = [...list]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

async function randomRun(seed: number) {
  const random = rng(seed)
  const pick = <T>(list: T[]) => list[Math.floor(random() * list.length)]
  const server = new SimServer()
  server.ticking = random() < 0.7
  const devices = ['daaaaaaaa1', 'dbbbbbbbb1', 'dcccccccc1'].map((name) => new Device(server, name))
  const examIds = ['e1', 'e2', 'e3']

  const edit = (device: Device) => {
    const roll = random()
    if (roll < 0.3) device.minutes(60 + Math.floor(random() * 20) * 10)
    else if (roll < 0.4) device.resetMinutes()
    else if (roll < 0.55) device.act({ type: 'setStatus', itemId: 'mod-1.aula-3', moduleId: 'mod-1', status: pick(['done', 'in_progress', 'pending'] as const) })
    else {
      const id = pick(examIds)
      const exists = id in device.examSubjects()
      if (!exists) device.createExam(id, `s${Math.floor(random() * 100)}`)
      else if (random() < 0.7) device.renameExam(id, `s${Math.floor(random() * 100)}`)
      else device.removeExam(id)
    }
  }

  // edições locais no meio de um envio ou recebimento (ordem de chegada aleatória)
  server.onCall = () => {
    if (random() < 0.15) edit(pick(devices))
  }

  for (let step = 0; step < 30; step++) {
    const roll = random()
    if (roll < 0.45) edit(pick(devices))
    else if (roll < 0.55) {
      const device = pick(devices)
      device.link.online = !device.link.online
    } else if (roll < 0.62) {
      const device = pick(devices)
      device.link.loseConfirmations = 1
    } else if (roll < 0.67) {
      const device = pick(devices)
      const conflict = device.engine.conflicts()[0]
      if (conflict) {
        try {
          device.engine.resolve(conflict.key, pick(conflict.others).editId, random() < 0.5 ? 'restore' : 'keep')
        } catch {
          // formato mais novo ou limite de merges: não acontece aqui, mas não é falha do teste
        }
      }
    } else if (roll < 0.7) pick(devices).open() // recarregar
    else {
      // de 1 a 3 aparelhos sincronizando ao mesmo tempo, em ordem aleatória
      const group = shuffle(devices, random).slice(0, 1 + Math.floor(random() * 3))
      const reports = await Promise.all(group.map((d) => d.sync()))
      for (const report of reports) expect(report.error, `semente ${seed}`).toBeUndefined()
    }
  }

  server.onCall = undefined
  // tudo o que cada aparelho tem de pendente agora precisa chegar ao servidor
  const pendingNow = devices.flatMap((d) => {
    const ids: string[] = []
    for (const key of ['atlas.state.v1', 'atlas.exams.v1', 'atlas.settings.v1']) {
      const raw = d.storage.getItem(key)
      if (!raw) continue
      const versions = readVersions(JSON.parse(raw)[SYNC_FIELD]) ?? {}
      const history = readSyncLocal(d.storage).edits
      for (const [k, v] of Object.entries(versions)) {
        const id = `${k}:${v.rev}:${v.device}`
        if (!history[id] && !(v.deleted && v.base === null)) ids.push(id)
      }
    }
    return ids
  })
  for (const device of devices) {
    device.link.online = true
    device.link.loseConfirmations = 0
  }
  await syncAll(devices, 3)
  const known = new Set([...server.docs.values()].map((doc) => editIdOf(fromServer(doc)!)))
  for (const id of pendingNow) expect(known.has(id), `semente ${seed}: ${id} se perdeu`).toBe(true)
  // nenhuma edição recusada por formato, nenhuma ignorada
  for (const device of devices) expect(readSyncLocal(device.storage).ignored, `semente ${seed}`).toEqual([])
  expectConverged(devices, server)
}

