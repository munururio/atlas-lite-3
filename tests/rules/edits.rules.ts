import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import {
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  type Firestore,
} from 'firebase/firestore'
import { docIdOf, toFields } from '../../src/state/sync/engine'
import type { HistoryEdit } from '../../src/state/sync/history'
import { ITEM_KINDS, type ItemData } from '../../src/state/sync/items'

/*
 * firestore.rules no emulador (plano E7 e E9). Roda com `npm run test:rules`, que sobe
 * o emulador. Os documentos são montados pelo próprio motor (`toFields`), então os
 * testes também conferem que o que o app envia passa nas regras de verdade.
 *
 * A única mudança no arquivo de regras é trocar SEU_UID pelo UID de teste, como o dono
 * faz ao publicar. O arquivo sem a troca também é testado: ninguém lê nem grava.
 */

const OWNER = 'uid-do-dono'
const OTHER = 'uid-de-outra-pessoa'
const RULES = readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8')

let env: RulesTestEnvironment

const asDb = (db: unknown) => db as Firestore
const ownerDb = () => asDb(env.authenticatedContext(OWNER).firestore())
const otherDb = () => asDb(env.authenticatedContext(OTHER).firestore())
const anonDb = () => asDb(env.unauthenticatedContext().firestore())

const sample: HistoryEdit & { data: ItemData } = {
  kind: 'prefs',
  id: 'planner',
  rev: 3,
  device: 'dabc123xyz9',
  base: 'prefs:planner:2:dabc123xyz9',
  merges: [],
  deleted: false,
  schema: 1,
  data: { dailyMinutes: 120 },
}

/** Documento como o motor envia: campos de `toFields` e `serverAt` do servidor. */
const docOf = (edit: HistoryEdit & { data: ItemData } = sample) => ({ ...toFields(edit), serverAt: serverTimestamp() })
const editRef = (db: Firestore, docId: string, uid = OWNER) => doc(db, 'users', uid, 'edits', docId)

beforeAll(async () => {
  if (!RULES.includes("'SEU_UID'")) throw new Error('firestore.rules sem o marcador SEU_UID')
  env = await initializeTestEnvironment({ projectId: 'demo-atlas', firestore: { rules: RULES.replace("'SEU_UID'", `'${OWNER}'`) } })
})

afterAll(async () => {
  await env?.cleanup()
})

beforeEach(async () => {
  await env.clearFirestore()
})

/** Grava por fora das regras (o que já estaria no servidor). */
async function seed(docId: string, data: Record<string, unknown>, uid = OWNER) {
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(editRef(asDb(context.firestore()), docId, uid), data)
  })
}

describe('o dono', () => {
  it('cria uma edição no formato do motor e lê de volta', async () => {
    const db = ownerDb()
    await assertSucceeds(setDoc(editRef(db, docIdOf(sample)), docOf()))
    const read = await assertSucceeds(getDoc(editRef(db, docIdOf(sample))))
    expect(read.data()).toMatchObject({ kind: 'prefs', rev: 3, data: { dailyMinutes: 120 } })
  })

  it('cria edições de todos os tipos, lápide, merges e id com "/" codificado', async () => {
    const db = ownerDb()
    for (const kind of ITEM_KINDS) {
      const edit = { ...sample, kind, id: `item/${kind}%`, base: null }
      await assertSucceeds(setDoc(editRef(db, docIdOf(edit)), docOf(edit)))
    }
    const tomb = { ...sample, rev: 4, deleted: true, data: {}, merges: ['prefs:planner:3:dzzzzzzzz1'] }
    await assertSucceeds(setDoc(editRef(db, docIdOf(tomb)), docOf(tomb)))
  })

  it('lista em ordem de servidor e conta (recebimento e conferência)', async () => {
    const db = ownerDb()
    await assertSucceeds(setDoc(editRef(db, docIdOf(sample)), docOf()))
    const list = await assertSucceeds(getDocs(query(collection(db, 'users', OWNER, 'edits'), orderBy('serverAt'))))
    expect(list.size).toBe(1)
    const count = await assertSucceeds(getCountFromServer(collection(db, 'users', OWNER, 'edits')))
    expect(count.data().count).toBe(1)
  })
})

describe('outras pessoas', () => {
  it('outro usuário não lê, não lista, não conta e não cria nas edições do dono', async () => {
    await seed(docIdOf(sample), { ...toFields(sample), serverAt: Timestamp.now() })
    const db = otherDb()
    await assertFails(getDoc(editRef(db, docIdOf(sample))))
    await assertFails(getDocs(collection(db, 'users', OWNER, 'edits')))
    await assertFails(getCountFromServer(collection(db, 'users', OWNER, 'edits')))
    await assertFails(setDoc(editRef(db, docIdOf({ ...sample, rev: 9 })), docOf({ ...sample, rev: 9 })))
  })

  it('outro usuário também não usa o próprio caminho', async () => {
    const db = otherDb()
    await assertFails(setDoc(editRef(db, docIdOf(sample), OTHER), docOf()))
    await assertFails(getDoc(editRef(db, docIdOf(sample), OTHER)))
  })

  it('sem login, nada', async () => {
    const db = anonDb()
    await assertFails(setDoc(editRef(db, docIdOf(sample)), docOf()))
    await assertFails(getDoc(editRef(db, docIdOf(sample))))
  })

  it('qualquer outro caminho é negado, inclusive para o dono', async () => {
    const db = ownerDb()
    await assertFails(setDoc(doc(db, 'users', OWNER), { a: 1 }))
    await assertFails(setDoc(doc(db, 'users', OWNER, 'outra', 'x'), { a: 1 }))
    await assertFails(setDoc(doc(db, 'edits', docIdOf(sample)), docOf()))
    await assertFails(getDoc(doc(db, 'users', OWNER, 'outra', 'x')))
  })
})

describe('histórico imutável', () => {
  it('alterar uma edição é negado', async () => {
    await seed(docIdOf(sample), { ...toFields(sample), serverAt: Timestamp.now() })
    const db = ownerDb()
    await assertFails(updateDoc(editRef(db, docIdOf(sample)), { data: { dailyMinutes: 60 } }))
    await assertFails(setDoc(editRef(db, docIdOf(sample)), docOf({ ...sample, data: { dailyMinutes: 60 } })))
  })

  it('apagar uma edição é negado', async () => {
    await seed(docIdOf(sample), { ...toFields(sample), serverAt: Timestamp.now() })
    await assertFails(deleteDoc(editRef(ownerDb(), docIdOf(sample))))
  })

  it('recriar uma edição que já existe é negado, mesmo com o mesmo conteúdo', async () => {
    const db = ownerDb()
    await assertSucceeds(setDoc(editRef(db, docIdOf(sample)), docOf()))
    await assertFails(setDoc(editRef(db, docIdOf(sample)), docOf()))
  })
})

describe('formato', () => {
  const create = (docId: string, data: Record<string, unknown>) => setDoc(editRef(ownerDb(), docId), data)
  const id = docIdOf(sample)

  it('id que não bate com tipo:id:rev:aparelho é recusado', async () => {
    await assertFails(create('prefs:planner:4:dabc123xyz9', docOf()))
    await assertFails(create('prefs:outro:3:dabc123xyz9', docOf()))
    await assertFails(create('record:planner:3:dabc123xyz9', docOf()))
    await assertFails(create('prefs:planner:3:doutroaparelho', docOf()))
    await assertFails(create('prefs-planner-3-dabc123xyz9', docOf()))
  })

  it('campo extra é recusado; campo faltando também', async () => {
    await assertFails(create(id, { ...docOf(), extra: true }))
    const { merges: _merges, ...missing } = docOf()
    void _merges
    await assertFails(create(id, missing))
  })

  it('tipos errados são recusados', async () => {
    const bad: Record<string, unknown>[] = [
      { kind: 'outroTipo' },
      { rev: 0 },
      { rev: 1.5 },
      { rev: '3' },
      { device: 'ABC' },
      { base: 7 },
      { merges: 'x' },
      { merges: Array.from({ length: 21 }, (_, i) => `m${i}`) },
      { deleted: 'não' },
      { schema: '1' },
      { data: [1, 2] },
      { data: 'texto' },
      { id: '' },
    ]
    for (const change of bad) {
      const fields = { ...docOf(), ...change }
      const docId = `${String(fields.kind)}:${String(fields.id)}:${String(fields.rev)}:${String(fields.device)}`
      await assertFails(create(docId, fields))
    }
  })

  it('aparelho com ":" (que tornaria o id ambíguo) é recusado', async () => {
    const edit = { ...sample, device: 'dabc:123xyz' }
    await assertFails(create(`prefs:planner:3:dabc:123xyz`, { ...toFields(edit), serverAt: serverTimestamp() }))
  })

  it('serverAt precisa ser o horário do servidor', async () => {
    await assertFails(create(id, { ...toFields(sample), serverAt: Timestamp.fromMillis(Date.now() - 60_000) }))
    await assertFails(create(id, { ...toFields(sample), serverAt: Date.now() }))
  })
})

describe('arquivo sem o UID trocado', () => {
  it('ninguém lê nem grava (seguro por padrão)', async () => {
    const placeholder = await initializeTestEnvironment({ projectId: 'demo-atlas-padrao', firestore: { rules: RULES } })
    try {
      const db = asDb(placeholder.authenticatedContext(OWNER).firestore())
      await assertFails(setDoc(doc(db, 'users', OWNER, 'edits', docIdOf(sample)), docOf()))
      await assertFails(getDoc(doc(db, 'users', OWNER, 'edits', docIdOf(sample))))
    } finally {
      await placeholder.cleanup()
    }
  })
})
