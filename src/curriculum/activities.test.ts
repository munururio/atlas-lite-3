import { describe, expect, it } from 'vitest'
import type { StudyItem } from '../data/types'
import { buildCatalog } from '../state/catalog'
import { buildSkillsView } from '../state/skills'
import { initialState } from '../state/store'
import { activityOf } from './activities'

const catalog = buildCatalog(initialState)
const view = buildSkillsView(initialState, catalog)
const first = (moduleId: string, type: StudyItem['type']) => catalog.itemsByModule.get(moduleId)!.find((i) => i.type === type)!

describe('classificação pedagógica (campos separados)', () => {
  it('Exercício do curso: tipo fixação, origem curso, nível 1, habilidade treinada', () => {
    const a = activityOf(first('mod-4', 'exercise'), view.skillsByItem)
    expect(a).toMatchObject({ kind: 'fixacao', source: 'curso', practiceLevel: 1, skillIds: ['cnt.pfc'] })
    expect(a.difficulty).toBeUndefined()
  })

  it('Embasamento do curso: nível 2, e treina todas as habilidades do módulo', () => {
    const a = activityOf(first('mod-3', 'list'), view.skillsByItem)
    expect(a).toMatchObject({ kind: 'embasamento', source: 'curso', practiceLevel: 2 })
    expect(a.skillIds).toEqual(expect.arrayContaining(['num.divisibilidade', 'num.primos', 'num.mdc-mmc']))
  })

  it('aula e exemplo não têm nível de prática', () => {
    const aula = activityOf(first('mod-4', 'lesson'), view.skillsByItem)
    expect(aula.kind).toBe('aula')
    expect(aula.practiceLevel).toBeUndefined()
    expect(activityOf(first('mod-5', 'example'), view.skillsByItem).practiceLevel).toBeUndefined()
  })

  it('uma aula pode treinar mais de uma habilidade', () => {
    const uniao = catalog.itemsByModule.get('mod-7')!.find((i) => i.title === 'Aula E')!
    expect(activityOf(uniao, view.skillsByItem).skillIds).toEqual(['log.conjuntos', 'cnt.inclusao-exclusao'])
  })

  it('atividade criada por você: origem pessoal, sem nível padrão (o Atlas não supõe)', () => {
    const custom: StudyItem = { id: 'i-1', moduleId: 'mod-4', title: 'Lista da escola', type: 'list', custom: true }
    expect(activityOf(custom, view.skillsByItem)).toEqual({ id: 'i-1', title: 'Lista da escola', kind: 'embasamento', source: 'pessoal', skillIds: [] })
  })

  it('"Exercício 7" é Fixação, não aula', () => {
    const item = catalog.itemsByModule.get('mod-7')!.find((i) => i.title === 'Exercício 7')!
    expect(activityOf(item, view.skillsByItem)).toMatchObject({ kind: 'fixacao', practiceLevel: 1 })
  })
})
