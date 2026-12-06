import { describe, expect, it } from 'vitest'
import type { StudyItem } from '../data/types'
import { buildCatalog } from '../state/catalog'
import { buildSkillsView } from '../state/skills'
import { initialState } from '../state/store'
import { activityOf } from './activities'

const catalog = buildCatalog(initialState)
const view = buildSkillsView(initialState, catalog)

describe('classificação pedagógica (campos separados)', () => {

  it('atividade criada por você: origem pessoal, sem nível padrão (o Atlas não supõe)', () => {
    const custom: StudyItem = { id: 'i-1', moduleId: 'mod-4', title: 'Lista da escola', type: 'list', custom: true }
    expect(activityOf(custom, view.skillsByItem)).toEqual({ id: 'i-1', title: 'Lista da escola', kind: 'embasamento', source: 'pessoal', skillIds: [] })
  })

})
