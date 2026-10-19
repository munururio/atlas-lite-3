import { isAvailable, stageIndex, type SkillStage, type SkillStatus } from './knowledge'
import type { SkillMaterials } from './materials'
import type { AreaInfo, Skill } from './types'

/*
 * Roadmap — o caminho de habilidades que o Atlas propõe, recalculado a cada
 * mudança no que você sabe ou faz. Puro e determinístico.
 *
 *  1. Caminho olímpico: habilidades de peso 2 e 3, mais as complementares em
 *     que você marcou "quero aprofundar".
 *  2. Uma habilidade entra numa etapa quando os pré-requisitos dela já estão
 *     disponíveis (teoria conhecida), de verdade ou nas etapas anteriores.
 *  3. Entre as que podem entrar, a ordem é pelos critérios abaixo. Cada um que
 *     pesa vira um motivo visível.
 *  4. Supõe cada etapa levada até os desafios olímpicos para calcular a
 *     seguinte. As semanas são estimativa pelos tempos nominais do material do
 *     Curso, nunca datas antigas do curso.
 */

export interface RoadmapSkill {
  skill: Skill
  /** estágio atual (o passo desta etapa) */
  stage: SkillStage
  assessed: boolean
  /** por que agora */
  reasons: string[]
  /** habilidades que ela ajuda a liberar */
  unlocks: Skill[]
  /**
   * minutos nominais do que falta no material do curso até os desafios. O já feito não
   * conta, e uma lista do módulo inteiro (compartilhada por várias habilidades) conta
   * uma vez só: na primeira habilidade do caminho que a usa.
   */
  minutes: number
  /** tem material no curso (aula, Fixação ou Embasamento); sem ele, o tempo é desconhecido */
  material: boolean
}

export interface RoadmapStage {
  /** 1 = agora */
  index: number
  skills: RoadmapSkill[]
  /** habilidades que ficam disponíveis ao fim desta etapa */
  unlocks: Skill[]
  /**
   * sessões estimadas e semanas acumuladas (estimativa). Sem material do curso em
   * nenhuma habilidade da etapa, a duração é desconhecida: `sessions` fica
   * indefinido e as semanas não andam (o Atlas não inventa tempo).
   */
  sessions?: number
  weekFrom: number
  weekTo: number
  /** alguma habilidade da etapa não tem material do curso */
  missingMaterial: boolean
}

export interface Roadmap {
  stages: RoadmapStage[]
  /** prontas para desafios olímpicos (ou dominadas) */
  ready: Skill[]
  /** quantas habilidades do caminho ainda não foram avaliadas */
  notAssessed: number
  notes: string[]
}

export interface RoadmapInput {
  skills: Skill[]
  areas: AreaInfo[]
  status: Map<string, SkillStatus>
  materials: Map<string, SkillMaterials>
  sessionsPerWeek: number
  /** atividade já concluída (não entra no que falta) */
  done?: (itemId: string) => boolean
  /** habilidades por etapa */
  perStage?: number
  /** minutos úteis de uma sessão (90 nominais menos revisões) */
  sessionMinutes?: number
  maxStages?: number
}

const PER_STAGE = 3
const SESSION_MINUTES = 80
const MAX_STAGES = 12
/** sem duas de três habilidades da mesma área numa etapa, quando há alternativa */
const MAX_PER_AREA = 2

const done = (stage: SkillStage) => stageIndex(stage) >= stageIndex('desafiar')

const hasMaterial = (materials: SkillMaterials) => materials.theory.length + materials.fixacao.length + materials.embasamento.length > 0

/** Material do curso que falta até os desafios, a partir do estágio atual. */
function pendingToChallenges(stage: SkillStage, materials: SkillMaterials, done: (itemId: string) => boolean) {
  return [
    ...(stage === 'aprender' ? materials.theory : []),
    ...(stageIndex(stage) <= stageIndex('fixar') ? materials.fixacao : []),
    ...(stageIndex(stage) <= stageIndex('consolidar') ? materials.embasamento : []),
  ].filter((item) => !done(item.id))
}

export function buildRoadmap(input: RoadmapInput): Roadmap {
  const perStage = input.perStage ?? PER_STAGE
  const sessionMinutes = input.sessionMinutes ?? SESSION_MINUTES
  const byId = new Map(input.skills.map((s) => [s.id, s]))
  const order = new Map(input.skills.map((s, i) => [s.id, i]))
  const priorityAreas = new Set(input.areas.filter((a) => a.priority).map((a) => a.id))
  const statusOf = (id: string) => input.status.get(id)!
  const itemDone = input.done ?? (() => false)

  const onPath = (skill: Skill) => skill.weight >= 2 || statusOf(skill.id).deepen
  const path = input.skills.filter(onPath)

  // descendentes no caminho: quanto uma habilidade destrava
  const children = new Map<string, string[]>()
  for (const skill of path) for (const p of skill.prerequisites) children.set(p.skillId, [...(children.get(p.skillId) ?? []), skill.id])
  const descendants = (id: string, seen = new Set<string>()): Set<string> => {
    for (const child of children.get(id) ?? []) {
      if (!seen.has(child)) {
        seen.add(child)
        descendants(child, seen)
      }
    }
    return seen
  }
  const reach = new Map(path.map((s) => [s.id, descendants(s.id).size]))

  // simulação: estágio de cada habilidade supondo as etapas anteriores feitas
  const sim = new Map(input.skills.map((s) => [s.id, statusOf(s.id).stage]))
  const available = (id: string) => isAvailable(sim.get(id)!)
  const ready = (skill: Skill) => skill.prerequisites.every((p) => available(p.skillId))

  const score = (skill: Skill): { value: number; reasons: string[] } => {
    const status = statusOf(skill.id)
    const reasons: string[] = []
    let value = 0
    const started = status.watched.done + status.fixacao.done + status.embasamento.done > 0
    if (started && !done(status.stage)) {
      value += 3
      reasons.push('Você já começou')
    }
    if (status.difficulty) {
      value += 3
      reasons.push('Você marcou dificuldade')
    }
    if (status.deepen) {
      value += 2
      reasons.push('Você quer aprofundar')
    }
    if (priorityAreas.has(skill.area)) {
      value += 3
      reasons.push('Prioridade: combinatória')
    }
    const opens = reach.get(skill.id) ?? 0
    if (opens) {
      value += Math.min(3, opens * 0.4)
      const only = children.get(skill.id)?.[0]
      reasons.push(opens === 1 && only ? `Base para ${byId.get(only)!.name}` : `Base para ${opens} habilidades`)
    }
    if (skill.weight === 3) {
      value += 2
      reasons.push('Central em olimpíadas')
    } else if (skill.weight === 2) {
      reasons.push('Útil em olimpíadas')
    }
    // mais perto dos desafios: terminar antes de abrir muitas frentes
    value += stageIndex(status.stage) * 0.5
    const prereqs = skill.prerequisites.map((p) => byId.get(p.skillId)!.name)
    if (prereqs.length) reasons.push(`Pré-requisitos prontos: ${prereqs.join(', ')}`)
    return { value, reasons }
  }

  const stages: RoadmapStage[] = []
  let week = 0
  /** atividades do curso já contadas numa habilidade anterior do caminho */
  const counted = new Set<string>()
  const minutesFor = (skill: Skill) => {
    const items = pendingToChallenges(sim.get(skill.id)!, input.materials.get(skill.id)!, itemDone).filter((item) => !counted.has(item.id))
    for (const item of items) counted.add(item.id)
    return Math.round(items.reduce((total, item) => total + (item.estimatedMinutes ?? 0), 0))
  }
  const maxStages = input.maxStages ?? MAX_STAGES
  while (stages.length < maxStages) {
    const frontier = path.filter((s) => !done(sim.get(s.id)!) && ready(s))
    if (!frontier.length) break
    const ranked = frontier
      .map((skill) => ({ skill, ...score(skill) }))
      .sort((a, b) => b.value - a.value || (order.get(a.skill.id) ?? 0) - (order.get(b.skill.id) ?? 0))

    const picked: typeof ranked = []
    const perArea = new Map<string, number>()
    for (const candidate of ranked) {
      if (picked.length >= perStage) break
      if ((perArea.get(candidate.skill.area) ?? 0) >= MAX_PER_AREA) continue
      picked.push(candidate)
      perArea.set(candidate.skill.area, (perArea.get(candidate.skill.area) ?? 0) + 1)
    }
    // só uma área liberada: completa com ela
    for (const candidate of ranked) {
      if (picked.length >= perStage) break
      if (!picked.includes(candidate)) picked.push(candidate)
    }

    const availableBefore = new Set(path.filter((s) => ready(s)).map((s) => s.id))
    const skills: RoadmapSkill[] = picked.map(({ skill, reasons }) => ({
      skill,
      stage: sim.get(skill.id)!,
      assessed: statusOf(skill.id).assessed,
      reasons,
      unlocks: (children.get(skill.id) ?? []).map((id) => byId.get(id)!),
      minutes: minutesFor(skill),
      material: hasMaterial(input.materials.get(skill.id)!),
    }))
    for (const { skill } of picked) sim.set(skill.id, 'desafiar')
    const unlocks = path.filter((s) => !availableBefore.has(s.id) && !done(sim.get(s.id)!) && ready(s))

    const minutes = skills.reduce((sum, s) => sum + s.minutes, 0)
    // só o material do curso dá tempo; sem nenhum, a etapa não tem estimativa
    const sessions = skills.some((s) => s.material) ? Math.ceil(minutes / sessionMinutes) : undefined
    const weeks = (sessions ?? 0) / Math.max(1, input.sessionsPerWeek)
    stages.push({
      index: stages.length + 1,
      skills,
      unlocks,
      ...(sessions !== undefined && { sessions }),
      weekFrom: Math.floor(week) + 1,
      weekTo: Math.max(Math.floor(week) + 1, Math.ceil(week + weeks)),
      missingMaterial: skills.some((s) => !s.material),
    })
    week += weeks
  }

  const notes: string[] = []
  const notAssessed = path.filter((s) => !statusOf(s.id).assessed).length
  if (notAssessed) notes.push(`${notAssessed} habilidades do caminho ainda não foram avaliadas: o Atlas as trata como novas.`)
  const left = path.filter((s) => !done(sim.get(s.id)!)).length
  if (left) notes.push(`Mais ${left} habilidades depois destas etapas.`)
  if (stages.some((s) => s.missingMaterial)) notes.push('Algumas habilidades não têm aula no curso: o treino delas depende do banco olímpico.')

  return {
    stages,
    ready: path.filter((s) => done(statusOf(s.id).stage)),
    notAssessed,
    notes,
  }
}

/** Habilidades fora do caminho olímpico (complementares sem interesse marcado). */
export function offPath(skills: Skill[], status: Map<string, SkillStatus>): Skill[] {
  return skills.filter((s) => s.weight < 2 && !status.get(s.id)?.deepen)
}
