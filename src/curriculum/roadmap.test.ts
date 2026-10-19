import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { StudyRecord } from '../data/types'
import { buildCatalog } from '../state/catalog'
import { buildSkillsView } from '../state/skills'
import { initialState, reducer, type Action, type AtlasState } from '../state/store'
import { offPath, buildRoadmap, type Roadmap } from './roadmap'
import { AREAS, skillById } from './skills'

const catalog = buildCatalog(initialState)
const run = (state: AtlasState, ...actions: Action[]) => actions.reduce(reducer, state)
const roadmapOf = (state: AtlasState): Roadmap => {
  const view = buildSkillsView(state, catalog)
  return buildRoadmap({
    skills: view.skills,
    areas: AREAS,
    status: view.status,
    materials: view.materials,
    sessionsPerWeek: 2,
    done: (id) => view.completed.has(id),
  })
}
const ids = (r: Roadmap, stage = 0) => r.stages[stage]?.skills.map((s) => s.skill.id) ?? []
const position = (r: Roadmap) => {
  const at = new Map<string, number>()
  r.stages.forEach((stage, i) => stage.skills.forEach((s) => at.set(s.skill.id, i)))
  return at
}
const doneAt = (at: string, ...itemIds: string[]): Record<string, StudyRecord> =>
  Object.fromEntries(itemIds.map((id) => [id, { itemId: id, status: 'done' as const, completedAt: at, updatedAt: at }]))
const declare = (level: 'nao-estudei' | 'teoria' | 'uso' | 'domino', ...skillIds: string[]): Action => ({ type: 'declareSkills', skillIds, level })

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-10-21T10:00:00Z'))
})
afterEach(() => vi.useRealTimers())

describe('roadmap', () => {
  it('cada habilidade só aparece depois dos pré-requisitos (na mesma etapa, nunca)', () => {
    const r = roadmapOf(initialState)
    const at = position(r)
    for (const [id, stage] of at) {
      for (const p of skillById.get(id)!.prerequisites) {
        if (at.has(p.skillId)) expect(at.get(p.skillId)!, `${p.skillId} antes de ${id}`).toBeLessThan(stage)
      }
    }
  })

  it('sem ponto de partida: começa pelas entradas sem pré-requisito, com combinatória primeiro, e avisa', () => {
    const r = roadmapOf(initialState)
    expect(ids(r)[0]).toBe('cnt.pfc')
    for (const id of ids(r)) expect(skillById.get(id)!.prerequisites).toEqual([])
    expect(r.notes.join(' ')).toMatch(/não foram avaliadas/)
    expect(r.stages[0].skills.length).toBeLessThanOrEqual(3)
  })

  it('não segue a ordem do curso: combinatória antes de potências e de funções', () => {
    const at = position(roadmapOf(initialState))
    expect(at.get('cnt.pfc')!).toBeLessThan(at.get('fun.potencias')!)
    expect(at.get('cnt.combinacoes')!).toBeLessThan(at.get('alg.funcoes')!)
  })

  it('Cenário B: frações conhecidas não começam pela aula e já liberam o que depende delas', () => {
    const uso = roadmapOf(run(initialState, declare('uso', 'fun.fracoes')))
    const fracoes = uso.stages.flatMap((s) => s.skills).find((s) => s.skill.id === 'fun.fracoes')
    // "sei usar": só o Embasamento, sem aulas
    expect(fracoes?.stage).toBe('consolidar')
    const material = buildSkillsView(initialState, catalog).materials.get('fun.fracoes')!
    expect(fracoes?.minutes).toBe(Math.round(material.embasamento.reduce((m, i) => m + (i.estimatedMinutes ?? 0), 0)))
    // e o que depende de frações não espera por ela
    const before = position(roadmapOf(initialState)).get('fun.algebra-basica')!
    expect(position(uso).get('fun.algebra-basica')!).toBeLessThan(before)
    // "domino": fora do caminho, pronta
    const known = roadmapOf(run(initialState, declare('domino', 'fun.fracoes')))
    expect(position(known).has('fun.fracoes')).toBe(false)
    expect(known.ready.map((s) => s.id)).toContain('fun.fracoes')
  })

  it('Cenário C: teoria de combinatória com dificuldade → consolidar com exercícios primeiro, pelos motivos certos', () => {
    const state = run(
      initialState,
      declare('teoria', 'cnt.pfc', 'cnt.permutacoes', 'cnt.combinacoes'),
      { type: 'setSkillFlag', skillIds: ['cnt.pfc', 'cnt.permutacoes', 'cnt.combinacoes'], flag: 'difficulty', value: true },
    )
    const r = roadmapOf(state)
    const first = r.stages[0].skills
    expect(first.map((s) => s.skill.id).slice(0, 2)).toEqual(['cnt.pfc', 'cnt.permutacoes'])
    for (const s of first.filter((x) => x.skill.area === 'contagem')) {
      expect(s.stage).toBe('fixar')
      expect(s.reasons).toContain('Você marcou dificuldade')
    }
    // depois de consolidar (Fixação e Embasamento feitos), sai do caminho e fica pronta para desafios
    const view = buildSkillsView(state, catalog)
    const material = view.materials.get('cnt.pfc')!
    const later = { ...state, records: doneAt('2026-10-28T10:00:00.000Z', ...material.fixacao.map((i) => i.id), ...material.embasamento.map((i) => i.id)) }
    const after = roadmapOf(later)
    expect(position(after).has('cnt.pfc')).toBe(false)
    expect(after.ready.map((s) => s.id)).toContain('cnt.pfc')
  })

  it('Cenário E: etapas explicáveis, com motivos, desbloqueios e semanas estimadas, sem datas do curso', () => {
    const r = roadmapOf(run(initialState, declare('uso', 'fun.fracoes', 'fun.algebra-basica')))
    expect(r.stages.length).toBeGreaterThan(3)
    let previous = 0
    for (const stage of r.stages) {
      expect(stage.weekFrom).toBeGreaterThanOrEqual(previous)
      expect(stage.weekTo).toBeGreaterThanOrEqual(stage.weekFrom)
      previous = stage.weekFrom
      for (const s of stage.skills) {
        expect(s.reasons.length, s.skill.id).toBeGreaterThan(0)
        expect(s.skill.objectives.length).toBeGreaterThan(0)
      }
    }
    expect(r.stages.some((s) => s.unlocks.length > 0)).toBe(true)
    expect(JSON.stringify(r)).not.toMatch(/courseDate|2026-0[7-9]-|2026-1[01]-/)
  })

  it('complementares ficam fora do caminho, a não ser que você queira aprofundar', () => {
    const view = buildSkillsView(initialState, catalog)
    expect(offPath(view.skills, view.status).map((s) => s.id)).toContain('alg.exp-log')
    expect(position(roadmapOf(initialState)).has('alg.exp-log')).toBe(false)
    const deepen = run(initialState, { type: 'setSkillFlag', skillIds: ['alg.exp-log'], flag: 'deepen', value: true })
    expect(position(roadmapOf(deepen)).has('alg.exp-log')).toBe(true)
  })

  it('no máximo duas habilidades da mesma área por etapa quando há alternativa', () => {
    for (const stage of roadmapOf(initialState).stages) {
      const areas = stage.skills.map((s) => s.skill.area)
      const others = new Set(areas).size
      if (others > 1) for (const area of areas) expect(areas.filter((a) => a === area).length).toBeLessThanOrEqual(2)
    }
  })

  it('habilidade sem material do curso é sinalizada, sem inventar tempo', () => {
    const r = roadmapOf(initialState)
    const pombos = r.stages.flatMap((s) => s.skills).find((s) => s.skill.id === 'cnt.casa-pombos')!
    expect(pombos).toMatchObject({ minutes: 0, material: false })
    expect(r.stages.find((s) => s.skills.includes(pombos))!.missingMaterial).toBe(true)
  })

  it('o que já foi feito sai da estimativa (inclusive módulo marcado como feito no curso)', () => {
    // uma habilidade do caminho com mais de uma aula: concluir uma não muda o estágio
    const { materials } = buildSkillsView(initialState, catalog)
    const lessons = (id: string) => materials.get(id)!.theory.filter((i) => i.type === 'lesson')
    const all = roadmapOf(initialState).stages.flatMap((s) => s.skills)
    const id = all.find((s) => lessons(s.skill.id).length >= 2 && lessons(s.skill.id)[0].estimatedMinutes)!.skill.id
    const skillOf = (r: Roadmap) => r.stages.flatMap((s) => s.skills).find((s) => s.skill.id === id)!
    const before = skillOf(roadmapOf(initialState))
    const [first] = lessons(id)
    const after = skillOf(roadmapOf({ ...initialState, records: doneAt('2026-10-21T09:00:00.000Z', first.id) }))
    expect(after.stage).toBe('aprender')
    expect(after.minutes).toBe(before.minutes - Math.round(first.estimatedMinutes!))
    const watched = skillOf(roadmapOf(run(initialState, { type: 'setModuleWatched', moduleId: first.moduleId, watched: true })))
    expect(watched.minutes).toBeLessThan(before.minutes)
  })

  it('lista do curso compartilhada por várias habilidades conta uma vez só na estimativa', () => {
    // a lista de Embasamento do MOD-3 é do módulo inteiro: serve a divisibilidade, primos, MDC e restos
    const state = run(initialState, declare('domino', 'num.divisibilidade'), declare('uso', 'num.primos', 'num.restos'))
    const view = buildSkillsView(state, catalog)
    const ids = ['num.divisibilidade', 'num.primos', 'num.restos']
    const r = buildRoadmap({
      skills: view.skills.filter((sk) => ids.includes(sk.id)),
      areas: AREAS,
      status: view.status,
      materials: view.materials,
      sessionsPerWeek: 2,
      done: (id) => view.completed.has(id),
    })
    const [stage] = r.stages
    expect(stage.skills.map((sk) => sk.skill.id).sort()).toEqual(['num.primos', 'num.restos'])
    const lists = new Map([...view.materials.get('num.primos')!.embasamento, ...view.materials.get('num.restos')!.embasamento].map((i) => [i.id, i]))
    expect(lists.has('mod-3.lista-1')).toBe(true)
    const unique = [...lists.values()].reduce((sum, i) => sum + (i.estimatedMinutes ?? 0), 0)
    const total = stage.skills.reduce((sum, sk) => sum + sk.minutes, 0)
    expect(Math.abs(total - unique)).toBeLessThanOrEqual(1)
  })

  it('etapa sem material do curso: sem estimativa de sessões, e as semanas não andam (nada de tempo inventado)', () => {
    const view = buildSkillsView(initialState, catalog)
    const none = { theory: [], fixacao: [], embasamento: [], summaries: [], moduleIds: [] }
    const r = buildRoadmap({
      skills: view.skills,
      areas: AREAS,
      status: view.status,
      materials: new Map(view.skills.map((s) => [s.id, none])),
      sessionsPerWeek: 2,
    })
    expect(r.stages.length).toBeGreaterThan(1)
    for (const stage of r.stages) expect(stage).toMatchObject({ weekFrom: 1, weekTo: 1, missingMaterial: true })
    expect(r.stages.every((s) => s.sessions === undefined)).toBe(true)
  })

  it('determinístico e atualizado pelo que você sabe', () => {
    expect(roadmapOf(initialState)).toEqual(roadmapOf(initialState))
    const r = roadmapOf(run(initialState, declare('domino', 'cnt.pfc')))
    expect(ids(r)).not.toContain('cnt.pfc')
    expect(position(r).get('cnt.permutacoes')).toBe(0)
  })
})
