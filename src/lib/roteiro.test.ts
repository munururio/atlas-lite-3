import { describe, expect, it } from 'vitest'
import type { PlannedTask } from '../planner/types'
import { etapaContext, etapasOf } from './roteiro'

const task = (itemId: string, kind: PlannedTask['kind'], source: PlannedTask['source'] = 'skill', title = itemId): PlannedTask =>
  ({ itemId, title, kind, minutes: 5, estimated: false, source }) as PlannedTask

describe('etapasOf', () => {
  it('mantém a ordem do plano: aula 1, os exemplos dela, aula 2, o exemplo dela (o caso de "Divisão euclidiana")', () => {
    const tasks = [task('aula-1', 'aula'), task('a1-ex-01', 'exemplo'), task('a1-ex-02', 'exemplo'), task('aula-2', 'aula'), task('a2-ex-01', 'exemplo')]
    const etapas = etapasOf(tasks)
    expect(etapas.map((e) => [e.kind, e.tasks.map((t) => t.itemId)])).toEqual([
      ['aula', ['aula-1']],
      ['exemplo', ['a1-ex-01', 'a1-ex-02']],
      ['aula', ['aula-2']],
      ['exemplo', ['a2-ex-01']],
    ])
    // a ordem exibida (as etapas em sequência) é exatamente a do plano
    expect(etapas.flatMap((e) => e.tasks)).toEqual(tasks)
    // chaves únicas, mesmo com o tipo repetido
    expect(new Set(etapas.map((e) => e.key)).size).toBe(etapas.length)
  })

  it('junta só atividades seguidas do mesmo tipo; revisões ficam à parte', () => {
    const tasks = [task('aula', 'aula'), task('ex-1', 'exemplo'), task('ex-2', 'exemplo'), task('ex-3', 'exemplo'), task('fix-1', 'fixacao'), task('rev', 'resumo', 'review')]
    expect(etapasOf(tasks).map((e) => [e.kind, e.tasks.length])).toEqual([
      ['aula', 1],
      ['exemplo', 3],
      ['fixacao', 1],
      ['review', 1],
    ])
  })

  it('a chave de uma etapa não muda quando uma atividade de outra etapa sai (a etapa aberta continua aberta)', () => {
    const tasks = [task('aula', 'aula'), task('ex-1', 'exemplo'), task('ex-2', 'exemplo'), task('fix-1', 'fixacao'), task('fix-2', 'fixacao')]
    const before = etapasOf(tasks).map((e) => e.key)
    const after = etapasOf(tasks.slice(1)).map((e) => e.key)
    expect(before).toEqual(['aula#0', 'exemplo#0', 'fixacao#0'])
    expect(after).toEqual(['exemplo#0', 'fixacao#0'])
  })

  it('o contexto distingue duas etapas do mesmo tipo: o começo comum dos títulos ou a aula de antes', () => {
    const tasks = [
      task('aula-s', 'aula', 'skill', 'Aula A'),
      task('s-1', 'exemplo', 'skill', 'Aula A - Exemplo 01'),
      task('s-2', 'exemplo', 'skill', 'Aula A - Exemplo 02'),
      task('aula-c', 'aula', 'skill', 'Aula B'),
      task('c-1', 'exemplo', 'skill', 'Aula B - Exemplo 01'),
      task('c-2', 'exemplo', 'skill', 'Aula B - Exemplo 02'),
      task('f-1', 'fixacao', 'skill', 'Exercício 1'),
      task('f-2', 'fixacao', 'skill', 'Exercício 2'),
    ]
    const etapas = etapasOf(tasks)
    // aula S (nada antes) · exemplos S · aula C (a aula de antes é S) · exemplos C · fixação (a aula de antes é C).
    // Só as etapas de várias atividades viram botão e usam o contexto: exemplos S, exemplos C e fixação.
    expect(etapas.map((e) => etapaContext(e, tasks))).toEqual([undefined, 'Aula A', 'Aula A', 'Aula B', 'Aula B'])
    // sem começo comum nos títulos (Fixação), vale a aula que vem antes no plano, mesmo se ela já saiu da lista
    expect(etapaContext(etapasOf(tasks.slice(6))[0], tasks)).toBe('Aula B')
    // nada antes e títulos sem começo comum: sem contexto
    expect(etapaContext(etapasOf([task('x', 'fixacao', 'skill', 'Lista A'), task('y', 'fixacao', 'skill', 'Lista B')])[0], [])).toBeUndefined()
  })
})
