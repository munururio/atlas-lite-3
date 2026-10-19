import { describe, expect, it } from 'vitest'
import { catalogItems, catalogModules } from '../data/courseCatalog'
import { buildCatalog } from '../state/catalog'
import { initialState } from '../state/store'
import { materialsOf } from './materials'
import { AREAS, SKILLS, skillById } from './skills'

const catalog = buildCatalog(initialState)

describe('grafo de habilidades', () => {
  it('ids únicos, áreas conhecidas e pesos válidos', () => {
    expect(new Set(SKILLS.map((s) => s.id)).size).toBe(SKILLS.length)
    const areas = new Set(AREAS.map((a) => a.id))
    for (const skill of SKILLS) {
      expect(areas.has(skill.area), skill.id).toBe(true)
      expect([1, 2, 3]).toContain(skill.weight)
      expect(skill.objectives.length, skill.id).toBeGreaterThan(0)
      expect(skill.olympic.length, skill.id).toBeGreaterThan(0)
    }
  })

  it('todo pré-requisito existe, tem motivo e não forma ciclo', () => {
    for (const skill of SKILLS) {
      for (const p of skill.prerequisites) {
        expect(skillById.has(p.skillId), `${skill.id} → ${p.skillId}`).toBe(true)
        expect(p.reason.trim().length, `${skill.id} → ${p.skillId}`).toBeGreaterThan(0)
      }
    }
    const state = new Map<string, 'visiting' | 'done'>()
    const visit = (id: string, path: string[]) => {
      if (state.get(id) === 'done') return
      expect(state.get(id), `ciclo: ${[...path, id].join(' → ')}`).not.toBe('visiting')
      state.set(id, 'visiting')
      for (const p of skillById.get(id)!.prerequisites) visit(p.skillId, [...path, id])
      state.set(id, 'done')
    }
    for (const skill of SKILLS) visit(skill.id, [])
  })

  it('não depende da ordem do curso: fundamentos não bloqueiam tudo', () => {
    // contagem, lógica, números e geometria têm pontos de entrada sem pré-requisito
    for (const area of ['contagem', 'logica', 'numeros', 'geometria']) {
      expect(SKILLS.some((s) => s.area === area && s.prerequisites.length === 0), area).toBe(true)
    }
    expect(skillById.get('cnt.pfc')!.prerequisites).toEqual([])
  })
})

describe('vínculo com o material do curso', () => {
  it('só aponta para módulos e aulas que existem no curso (títulos exatos)', () => {
    const lessonTitles = new Map<string, Set<string>>()
    for (const item of catalogItems) {
      if (item.type !== 'lesson') continue
      lessonTitles.set(item.moduleId, (lessonTitles.get(item.moduleId) ?? new Set()).add(item.title))
    }
    for (const skill of SKILLS) {
      for (const resource of skill.resources) {
        expect(catalog.moduleById.has(resource.moduleId), `${skill.id}: ${resource.moduleId}`).toBe(true)
        for (const title of resource.lessons ?? []) {
          expect(lessonTitles.get(resource.moduleId)?.has(title), `${skill.id}: "${title}"`).toBe(true)
        }
      }
    }
  })

  it('nenhum conteúdo do curso se perde: toda aula pertence a alguma habilidade', () => {
    const covered = new Set(SKILLS.flatMap((skill) => materialsOf(skill, catalog.itemsByModule).theory.map((i) => i.id)))
    const orphans = catalogItems.filter((i) => i.type === 'lesson' && !covered.has(i.id)).map((i) => i.id)
    expect(orphans).toEqual([])
    const modules = new Set(SKILLS.flatMap((s) => s.resources.map((r) => r.moduleId)))
    expect(catalogModules.filter((m) => !modules.has(m.id)).map((m) => m.code)).toEqual([])
  })

  it('trecho de uma aula: a aula, os exemplos e os exercícios que vêm depois dela', () => {
    const primos = materialsOf(skillById.get('num.primos')!, catalog.itemsByModule)
    expect(primos.theory[0].title).toBe('Número Primo')
    expect(primos.theory.map((i) => i.title)).not.toContain('MMC')
    expect(primos.fixacao.length).toBeGreaterThan(0)
    // listas de Embasamento são do módulo inteiro
    const mdc = materialsOf(skillById.get('num.mdc-mmc')!, catalog.itemsByModule)
    expect(primos.embasamento.map((i) => i.id)).toEqual(mdc.embasamento.map((i) => i.id))
    expect(primos.embasamento.length).toBeGreaterThan(0)
  })

  it('habilidade sem aula no curso fica sem material e diz isso', () => {
    const pombos = skillById.get('cnt.casa-pombos')!
    expect(materialsOf(pombos, catalog.itemsByModule).theory).toEqual([])
    expect(pombos.note).toMatch(/não tem aula/)
  })
})
