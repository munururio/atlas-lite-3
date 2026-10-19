import { describe, expect, it } from 'vitest'
import type { CreatedExam, SchoolExam } from '../data/exams'
import {
  applyFormChanges,
  examReducer,
  groupByDate,
  initialExamState,
  mergeExams,
  parseSchoolCalendar,
  reconcile,
  type ExamAction,
  type ExamState,
} from './agenda'

// DADOS DE TESTE — fictícios, só para os testes. Não são provas reais.
const fisica: SchoolExam = { id: 't3-fisica', subject: 'Física', date: '2026-11-10', type: 'trimestral', difficulty: 'normal' }
const quimica: SchoolExam = { id: 't3-quimica', subject: 'Química', date: '2026-11-10', type: 'trimestral', difficulty: 'dificil' }
const simulado: SchoolExam = { id: 'sim-2', subject: 'Simulado geral', date: '2026-11-21', type: 'simulado', difficulty: 'normal' }

const created = (id: string, fields: Partial<CreatedExam> = {}): CreatedExam => ({
  id,
  subject: 'Inglês',
  date: '2026-11-12',
  type: 'formativa',
  difficulty: 'leve',
  done: false,
  ...fields,
})

function run(state: ExamState, imported: SchoolExam[], ...actions: ExamAction[]): ExamState {
  return actions.reduce((s, action) => examReducer(s, action, imported), state)
}

describe('parseSchoolCalendar', () => {
  it('lê provas válidas, completa a dificuldade e limpa espaços', () => {
    const { exams, issues } = parseSchoolCalendar({
      version: 1,
      exams: [{ id: 'a', subject: ' Física ', date: '2026-11-10', type: 'trimestral', notes: '  cap. 4 ' }],
    })
    expect(issues).toEqual([])
    expect(exams).toEqual([
      { id: 'a', subject: 'Física', date: '2026-11-10', type: 'trimestral', difficulty: 'normal', notes: 'cap. 4' },
    ])
  })

  it('ignora itens inválidos sem inventar dados e explica o motivo', () => {
    const { exams, issues } = parseSchoolCalendar({
      exams: [
        { id: 'ok', subject: 'Física', date: '2026-11-10', type: 'simulado' },
        { id: 'ok', subject: 'Química', date: '2026-11-11', type: 'simulado' },
        { subject: 'Sem id', date: '2026-11-11', type: 'simulado' },
        { id: 'b', subject: 'Biologia', date: '2026-02-30', type: 'simulado' },
        { id: 'c', subject: 'Arte', date: '2026-11-11', type: 'prova' },
        { id: 'd', subject: 'Arte', date: '2026-11-11', type: 'outro', difficulty: 'média' },
        { id: 'local-x', subject: 'Arte', date: '2026-11-11', type: 'outro' },
      ],
    })
    expect(exams.map((e) => e.id)).toEqual(['ok'])
    expect(issues).toHaveLength(6)
    expect(issues.join('\n')).toMatch(/id repetido/)
    expect(issues.join('\n')).toMatch(/data inválida/)
  })

  it('aceita lista vazia e recusa arquivo sem lista', () => {
    expect(parseSchoolCalendar({ version: 1, exams: [] })).toEqual({ exams: [], issues: [] })
    expect(parseSchoolCalendar({}).issues).toHaveLength(1)
  })
})

describe('provas criadas no app', () => {
  it('cria, edita, marca como realizada e exclui', () => {
    let state = run(initialExamState, [], { type: 'create', exam: created('local-1') })
    expect(mergeExams(state, [])).toMatchObject([{ id: 'local-1', subject: 'Inglês', source: 'created', done: false }])

    state = run(state, [], {
      type: 'update',
      id: 'local-1',
      fields: { subject: 'Inglês oral', date: '2026-11-13', type: 'outro', difficulty: 'dificil', notes: 'trazer dicionário' },
    })
    state = run(state, [], { type: 'setDone', id: 'local-1', done: true })
    expect(mergeExams(state, [])[0]).toMatchObject({
      subject: 'Inglês oral',
      date: '2026-11-13',
      type: 'outro',
      difficulty: 'dificil',
      notes: 'trazer dicionário',
      done: true,
    })

    state = run(state, [], { type: 'remove', id: 'local-1' })
    expect(mergeExams(state, [])).toEqual([])
  })

  it('não guarda observação vazia nem espaços sobrando', () => {
    const state = run(initialExamState, [], { type: 'create', exam: created('local-1', { subject: '  Inglês ', notes: '   ' }) })
    expect(state.created[0]).toEqual({ ...created('local-1'), subject: 'Inglês' })
    expect('notes' in state.created[0]).toBe(false)
  })

  it('desfaz a exclusão na mesma posição', () => {
    const a = created('local-a')
    const b = created('local-b')
    let state = run(initialExamState, [], { type: 'create', exam: a }, { type: 'create', exam: b })
    state = run(state, [], { type: 'remove', id: 'local-a' }, { type: 'restoreCreated', exam: a, index: 0 })
    expect(state.created.map((e) => e.id)).toEqual(['local-a', 'local-b'])
  })
})

describe('várias provas na mesma data', () => {
  it('mantém avaliações distintas no mesmo dia, do JSON e do app', () => {
    const state = run(initialExamState, [fisica, quimica], {
      type: 'create',
      exam: created('local-1', { subject: 'História', date: '2026-11-10', type: 'formativa' }),
    })
    const views = mergeExams(state, [fisica, quimica])
    expect(views.map((e) => e.subject)).toEqual(['Física', 'História', 'Química'])
    expect(groupByDate(views).get('2026-11-10')).toHaveLength(3)
  })

  it('editar ou concluir uma não afeta a outra do mesmo dia', () => {
    const state = run(initialExamState, [fisica, quimica], { type: 'setDone', id: 't3-fisica', done: true })
    const [f, q] = mergeExams(state, [fisica, quimica])
    expect(f).toMatchObject({ id: 't3-fisica', done: true })
    expect(q).toMatchObject({ id: 't3-quimica', done: false })
  })
})

describe('salvar o formulário', () => {
  it('não desfaz o que outra aba salvou nos campos que você não mexeu', () => {
    const opened = { ...fisica, notes: 'nota antiga' }
    const current = { ...fisica, notes: 'nota nova' } // outra aba salvou
    const form = { ...opened, difficulty: 'dificil' as const } // esta aba só mudou a dificuldade
    expect(applyFormChanges(current, opened, form)).toEqual({ ...fisica, notes: 'nota nova', difficulty: 'dificil' })
  })

  it('o campo que você mudou vale, mesmo se a outra aba também mudou', () => {
    const opened = { ...fisica, notes: 'antes' }
    const current = { ...fisica, notes: 'da outra aba' }
    expect(applyFormChanges(current, opened, { ...opened, notes: 'desta aba' }).notes).toBe('desta aba')
  })
})

describe('provas do JSON com alterações locais', () => {
  it('guarda só os campos editados', () => {
    const state = run(initialExamState, [fisica], {
      type: 'update',
      id: 't3-fisica',
      fields: { ...fisica, difficulty: 'dificil', notes: 'óptica' },
    })
    expect(state.imported['t3-fisica'].edits).toEqual({ difficulty: 'dificil', notes: 'óptica' })
  })

  it('voltar ao valor do JSON remove a edição', () => {
    let state = run(initialExamState, [fisica], { type: 'update', id: 't3-fisica', fields: { ...fisica, difficulty: 'leve' } })
    state = run(state, [fisica], { type: 'update', id: 't3-fisica', fields: { ...fisica } })
    expect(state.imported['t3-fisica'].edits).toBeUndefined()
  })

  it('excluir esconde a prova; desfazer traz de volta', () => {
    let state = run(initialExamState, [fisica, quimica], { type: 'remove', id: 't3-fisica' })
    expect(mergeExams(state, [fisica, quimica]).map((e) => e.id)).toEqual(['t3-quimica'])
    state = run(state, [fisica, quimica], { type: 'undelete', id: 't3-fisica' })
    expect(mergeExams(state, [fisica, quimica]).map((e) => e.id)).toEqual(['t3-fisica', 't3-quimica'])
  })
})

describe('atualização do JSON sem perder dados locais', () => {
  const edited = run(
    initialExamState,
    [fisica, quimica, simulado],
    { type: 'update', id: 't3-fisica', fields: { ...fisica, notes: 'revisar óptica' } },
    { type: 'setDone', id: 't3-quimica', done: true },
    { type: 'remove', id: 'sim-2' },
    { type: 'create', exam: created('local-1') },
  )

  it('campo não editado segue o JSON novo; campo editado mantém o seu valor', () => {
    const v2: SchoolExam[] = [
      { ...fisica, date: '2026-11-11', notes: 'nota da escola' },
      { ...quimica, difficulty: 'normal' },
    ]
    const views = mergeExams(reconcile(edited, v2), v2)
    expect(views.find((e) => e.id === 't3-fisica')).toMatchObject({ date: '2026-11-11', notes: 'revisar óptica' })
    expect(views.find((e) => e.id === 't3-quimica')).toMatchObject({ difficulty: 'normal', done: true })
    expect(views.find((e) => e.id === 'local-1')).toBeDefined()
  })

  it('não duplica e não ressuscita provas excluídas', () => {
    const v2 = [fisica, quimica, simulado]
    const once = mergeExams(reconcile(edited, v2), v2)
    const twice = mergeExams(reconcile(reconcile(edited, v2), v2), v2)
    expect(once.map((e) => e.id)).toEqual(['t3-fisica', 't3-quimica', 'local-1'])
    expect(twice).toEqual(once)
  })

  it('prova que saiu do JSON continua visível se você a tinha alterado', () => {
    const state = reconcile(edited, [fisica, quimica])
    const views = mergeExams(state, [fisica])
    expect(views.find((e) => e.id === 't3-quimica')).toMatchObject({ subject: 'Química', done: true, orphan: true })
  })

  it('prova que saiu do JSON sem alterações suas some', () => {
    const views = mergeExams(initialExamState, [quimica])
    expect(views.map((e) => e.id)).toEqual(['t3-quimica'])
  })

  it('prova criada à mão que depois chega no JSON vira uma só, levando o que era seu', () => {
    let state = run(initialExamState, [], {
      type: 'create',
      exam: created('local-9', { subject: 'fisica', date: '2026-11-10', type: 'trimestral', difficulty: 'dificil', notes: 'lista 3', done: true }),
    })
    state = reconcile(state, [fisica])
    const views = mergeExams(state, [fisica])
    expect(views).toHaveLength(1)
    expect(views[0]).toMatchObject({ id: 't3-fisica', subject: 'Física', difficulty: 'dificil', notes: 'lista 3', done: true })
    expect(reconcile(state, [fisica])).toBe(state)
  })

  it('reconcile não muda nada quando não há o que ajustar', () => {
    expect(reconcile(initialExamState, [fisica])).toBe(initialExamState)
  })
})

describe('preparação escolar concluída', () => {
  it('marcar, repetir e desmarcar, sem duplicar', () => {
    const mark = { type: 'setPrepDone', date: '2026-11-05', examId: 't3-fisica', done: true } as const
    const once = run(initialExamState, [fisica], mark)
    expect(once.prep).toEqual([{ date: '2026-11-05', examId: 't3-fisica' }])
    expect(run(once, [fisica], mark)).toBe(once)
    expect(run(once, [fisica], { ...mark, done: false }).prep).toEqual([])
  })

  it('não mexe nas provas', () => {
    const state = run(initialExamState, [fisica], { type: 'setPrepDone', date: '2026-11-05', examId: 't3-fisica', done: true })
    expect(mergeExams(state, [fisica])).toEqual(mergeExams(initialExamState, [fisica]))
  })
})
