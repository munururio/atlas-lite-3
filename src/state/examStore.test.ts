import { describe, expect, it } from 'vitest'
import calendarFile from '../data/schoolCalendar2026.json'
import type { SchoolExam } from '../data/exams'
import { mergeExams, parseSchoolCalendar } from './agenda'
import { createExamStore, EXAMS_STORAGE_KEY, type ExamStore, type KeyValueStorage } from './examStore'

class MemoryStorage implements KeyValueStorage {
  data = new Map<string, string>()
  getItem(key: string) {
    return this.data.get(key) ?? null
  }
  setItem(key: string, value: string) {
    this.data.set(key, value)
  }
  removeItem(key: string) {
    this.data.delete(key)
  }
}

// DADOS DE TESTE — fictícios, só para os testes. Não são provas reais.
const fisica: SchoolExam = { id: 't3-fisica', subject: 'Física', date: '2026-11-10', type: 'trimestral', difficulty: 'normal' }
const quimica: SchoolExam = { id: 't3-quimica', subject: 'Química', date: '2026-11-10', type: 'trimestral', difficulty: 'normal' }

const viewsOf = (storage: KeyValueStorage, imported: SchoolExam[]) =>
  mergeExams(createExamStore(storage, imported).getState(), imported)

describe('persistência local', () => {
  it('criação, edição, conclusão e exclusão sobrevivem a reabrir o app', () => {
    const storage = new MemoryStorage()
    const store = createExamStore(storage, [fisica, quimica])
    store.dispatch({
      type: 'create',
      exam: { id: 'local-1', subject: 'Inglês', date: '2026-11-12', type: 'formativa', difficulty: 'leve', done: false },
    })
    store.dispatch({ type: 'update', id: 't3-fisica', fields: { ...fisica, notes: 'óptica' } })
    store.dispatch({ type: 'setDone', id: 'local-1', done: true })
    store.dispatch({ type: 'remove', id: 't3-quimica' })

    const reopened = viewsOf(storage, [fisica, quimica])
    expect(reopened).toEqual(mergeExams(store.getState(), [fisica, quimica]))
    expect(reopened.map((e) => [e.id, e.done, e.notes])).toEqual([
      ['t3-fisica', false, 'óptica'],
      ['local-1', true, undefined],
    ])
  })

  it('atualizar o JSON preserva o que estava salvo', () => {
    const storage = new MemoryStorage()
    const store = createExamStore(storage, [fisica])
    store.dispatch({ type: 'setDone', id: 't3-fisica', done: true })
    store.dispatch({ type: 'update', id: 't3-fisica', fields: { ...fisica, difficulty: 'dificil' } })

    const updated = [{ ...fisica, date: '2026-11-11' }, quimica]
    expect(viewsOf(storage, updated).map((e) => [e.id, e.date, e.difficulty, e.done])).toEqual([
      ['t3-quimica', '2026-11-10', 'normal', false],
      ['t3-fisica', '2026-11-11', 'dificil', true],
    ])
  })

  it('não toca no progresso de matemática', () => {
    const storage = new MemoryStorage()
    const math = JSON.stringify({ version: 1, records: { 'mod-1-01': { itemId: 'mod-1-01', status: 'done' } } })
    storage.setItem('atlas.state.v1', math)
    const store = createExamStore(storage, [fisica])
    store.dispatch({ type: 'setDone', id: 't3-fisica', done: true })
    expect(storage.getItem('atlas.state.v1')).toBe(math)
    expect(storage.getItem(EXAMS_STORAGE_KEY)).not.toBeNull()
  })

  it('armazenamento corrompido ou indisponível não quebra o app', () => {
    const storage = new MemoryStorage()
    storage.setItem(EXAMS_STORAGE_KEY, '{nao é json')
    expect(viewsOf(storage, [fisica]).map((e) => e.id)).toEqual(['t3-fisica'])

    const memoryOnly = createExamStore(undefined, [fisica])
    memoryOnly.dispatch({ type: 'setDone', id: 't3-fisica', done: true })
    expect(mergeExams(memoryOnly.getState(), [fisica])[0].done).toBe(true)
  })

  it('dados salvos com formato quebrado não derrubam Hoje nem a Agenda', () => {
    const cases = [
      { version: 1, created: [], imported: { x: null } },
      { version: 1, created: [null, { id: 'local-1' }], imported: [] },
      { version: 1, created: [], imported: { 't3-fisica': { edits: null, done: 'sim', snapshot: 3 } } },
    ]
    for (const value of cases) {
      const storage = new MemoryStorage()
      storage.setItem(EXAMS_STORAGE_KEY, JSON.stringify(value))
      expect(() => viewsOf(storage, [fisica])).not.toThrow()
      expect(viewsOf(storage, [fisica]).map((e) => e.id)).toEqual(['t3-fisica'])
    }
  })

  it('aproveita o que é válido e descarta só o que está quebrado', () => {
    const storage = new MemoryStorage()
    storage.setItem(
      EXAMS_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        created: [
          { id: 'local-ok', subject: 'Inglês', date: '2026-11-12', type: 'formativa', difficulty: 'leve', done: true },
          { id: 'local-ruim', subject: 'Arte', date: '2026-13-40', type: 'outro', difficulty: 'leve', done: false },
        ],
        imported: { 't3-fisica': { edits: { notes: 'óptica', difficulty: 'impossível' }, done: true } },
      }),
    )
    expect(viewsOf(storage, [fisica]).map((e) => [e.id, e.difficulty, e.notes, e.done])).toEqual([
      ['t3-fisica', 'normal', 'óptica', true],
      ['local-ok', 'leve', undefined, true],
    ])
  })

  it('preparações concluídas sobrevivem a reabrir; registros quebrados são descartados', () => {
    const storage = new MemoryStorage()
    const store = createExamStore(storage, [fisica])
    store.dispatch({ type: 'setPrepDone', date: '2026-11-05', examId: 't3-fisica', done: true })
    expect(createExamStore(storage, [fisica]).getState().prep).toEqual([{ date: '2026-11-05', examId: 't3-fisica' }])

    const broken = new MemoryStorage()
    broken.setItem(
      EXAMS_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        created: [],
        imported: {},
        prep: [{ date: '2026-11-05', examId: 'a' }, { date: '2026-11-05', examId: 'a' }, { date: 'ontem', examId: 'b' }, null, { date: '2026-11-06' }],
      }),
    )
    expect(createExamStore(broken, []).getState().prep).toEqual([{ date: '2026-11-05', examId: 'a' }])
  })

  it('abrir o app sem alterações não grava nada', () => {
    const storage = new MemoryStorage()
    createExamStore(storage, [fisica])
    expect(storage.getItem(EXAMS_STORAGE_KEY)).toBeNull()
  })
})

describe('várias abas abertas', () => {
  /** Abas no mesmo navegador: gravar numa aba dispara o evento `storage` (reload) nas outras. */
  function openTabs(saved: string | null, versions: SchoolExam[][]) {
    const shared = new MemoryStorage()
    if (saved) shared.setItem(EXAMS_STORAGE_KEY, saved)
    let writes = 0
    const tabs: ExamStore[] = []
    versions.forEach((imported, index) => {
      const storage: KeyValueStorage = {
        getItem: (key) => shared.getItem(key),
        removeItem: (key) => shared.removeItem(key),
        setItem: (key, value) => {
          shared.setItem(key, value)
          // o app só relê a agenda quando muda a chave dela (a do aparelho não conta)
          if (key !== EXAMS_STORAGE_KEY) return
          // trava do teste: sem ela, um laço de gravações nunca terminaria
          if (++writes > 50) return
          tabs.forEach((other, i) => i !== index && other.reload())
        },
      }
      tabs.push(createExamStore(storage, imported))
    })
    return { tabs, writes: () => writes }
  }

  it('abas com versões diferentes do JSON não entram em laço de gravações', () => {
    const oldJson = [fisica]
    const newJson = [{ ...fisica, date: '2026-11-11' }]
    const seed = new MemoryStorage()
    createExamStore(seed, oldJson).dispatch({ type: 'setDone', id: 't3-fisica', done: true })

    const { tabs, writes } = openTabs(seed.getItem(EXAMS_STORAGE_KEY), [oldJson, newJson])
    expect(writes()).toBeLessThanOrEqual(1)

    tabs[1].dispatch({ type: 'update', id: 't3-fisica', fields: { ...newJson[0], notes: 'óptica' } })
    expect(writes()).toBeLessThanOrEqual(2)

    // cada aba segue a própria versão do JSON e vê as alterações da outra
    expect(mergeExams(tabs[0].getState(), oldJson)[0]).toMatchObject({ date: '2026-11-10', done: true, notes: 'óptica' })
    expect(mergeExams(tabs[1].getState(), newJson)[0]).toMatchObject({ date: '2026-11-11', done: true, notes: 'óptica' })
  })
})

describe('src/data/schoolCalendar2026.json', () => {
  it('é um calendário válido', () => {
    const { issues } = parseSchoolCalendar(calendarFile)
    expect(issues).toEqual([])
  })
})
