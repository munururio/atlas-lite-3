import { activityOf } from '../curriculum/activities'
import { isAvailable, STAGE_LABEL, type SkillStage } from '../curriculum/knowledge'
import { challengesFor, problemLabel, type Attempt, type OlympicProblem } from '../curriculum/olympic'
import type { Roadmap } from '../curriculum/roadmap'
import { skillSignal, type SelectorState } from '../curriculum/select'
import { skillById } from '../curriculum/skills'
import type { StudyItem, StudyRecord } from '../data/types'
import type { Catalog } from '../state/catalog'
import type { SkillsView } from '../state/skills'
import type { PlanGap, PlannerActivity, SkillBlock, UnmappedModule } from './types'

/*
 * Do roadmap para a fila do planejador.
 *
 * Ordem: as habilidades da etapa atual; depois as prontas para desafios
 * (problemas olímpicos acessíveis); depois as etapas seguintes. Cada
 * habilidade entra no passo em que está, só com o que esse passo pede:
 *   aprender   → teoria do curso por trecho + a Fixação do trecho
 *   fixar      → Fixação (sem Fixação no material: Embasamento)
 *   consolidar → Embasamento
 *   desafiar   → desafios do banco olímpico cujos pré-requisitos reais você tem
 *   dominada   → nada (a prática opcional fica na página da habilidade)
 * Sem atividade adequada, a habilidade vira aviso (`gaps`). A única troca é a
 * prática do curso no lugar de desafios que faltam, se você pediu para continuar
 * com o curso, e ela vem marcada.
 *
 * Com o seletor (`selector`, plano D7 a D10), os problemas não passam pela fila: quem os
 * escolhe é `planSession`, pela faixa de trabalho de cada habilidade da frente (`focus`).
 * A fila fica só com o curso que tem motivo concreto para entrar numa sessão:
 *   teoria        → a habilidade ainda não teve a teoria estudada (as aulas e a Fixação do trecho)
 *   fixacao       → teoria conhecida, e Aquecimento ainda não conquistado nem declarado
 *   faltou-teoria → você marcou "faltou teoria" num problema: a aula e 1 Fixação, antes do
 *                   próximo problema da habilidade. É a única rota de volta à teoria
 * Quem já tem Aquecimento declarado ou conquistado não recebe Fixação nem Embasamento na
 * sessão (continuam na página da habilidade, como prática opcional), e nenhuma prática do
 * Curso entra no lugar de um problema que falta.
 */

export interface Queue {
  queue: SkillBlock[]
  activities: PlannerActivity[]
  gaps: PlanGap[]
  /** com o seletor: habilidades da frente (teoria conhecida), na ordem do caminho */
  focus: string[]
}

export const challengeActivityId = (problemId: string) => `ob:${problemId}`

function itemActivity(item: StudyItem, catalog: Catalog, skills: Map<string, string[]>, unit?: number): PlannerActivity {
  const activity = activityOf(item, skills)
  const module = catalog.moduleById.get(item.moduleId)
  return {
    id: item.id,
    title: item.title,
    kind: activity.kind,
    ...(activity.practiceLevel && { practiceLevel: activity.practiceLevel }),
    ...(item.estimatedMinutes !== undefined && { estimatedMinutes: item.estimatedMinutes }),
    ...(item.durationMinutes && { confirmedMinutes: item.durationMinutes }),
    moduleId: item.moduleId,
    ...(module && { moduleCode: module.code }),
    ...(unit !== undefined && { unit }),
    ...(activity.skillIds[0] && { skillId: activity.skillIds[0] }),
  }
}

function problemActivity(problem: OlympicProblem, minutes?: number): PlannerActivity {
  return {
    id: challengeActivityId(problem.id),
    title: problemLabel(problem),
    kind: 'desafio',
    practiceLevel: 3,
    ...(minutes !== undefined && { estimatedMinutes: minutes }),
    url: problem.url,
    skillId: problem.skills[0],
  }
}

const timeOf = (iso: string | undefined) => (iso ? Date.parse(iso) : NaN)

export function buildQueue(args: {
  view: SkillsView
  roadmap: Roadmap
  catalog: Catalog
  records: Record<string, StudyRecord>
  problems: OlympicProblem[]
  attempts: Attempt[]
  /** o estado do seletor (até ontem): com ele, os problemas vêm de `planSession` e o curso só entra com motivo */
  selector?: SelectorState
}): Queue {
  const { view, roadmap, catalog, records, selector } = args
  const done = (id: string) => records[id]?.status === 'done'
  const stageOf = (id: string) => view.status.get(id)?.stage

  // trecho de cada aula: numeração contínua na ordem do curso (o que vem antes da
  // primeira aula de um módulo fica no trecho dela)
  const unitOf = new Map<string, number>()
  let unit = 0
  for (const module of catalog.modules) {
    const first = unit + 1
    let seen = false
    for (const item of catalog.itemsByModule.get(module.id) ?? []) {
      if (item.type === 'lesson') {
        unit += 1
        seen = true
      }
      unitOf.set(item.id, seen ? unit : first)
    }
    if (!seen) unit += 1
  }

  const minutesOf = new Map((selector?.problems ?? []).map((p) => [p.id, p.minutes]))
  // com o trecho: o que você concluiu hoje diz qual Fixação vem em seguida
  const activities: PlannerActivity[] = [
    ...[...catalog.itemById.values()].map((item) => itemActivity(item, catalog, view.skillsByItem, unitOf.get(item.id))),
    // o tempo estimado de cada problema é o da classificação do banco
    ...args.problems.map((problem) => problemActivity(problem, minutesOf.get(problem.id))),
  ]

  const queue: SkillBlock[] = []
  const gaps: PlanGap[] = []
  const gap = (skillId: string, kind: PlanGap['kind']) =>
    gaps.push({ skillId, skillName: skillById.get(skillId)?.name ?? skillId, kind })

  const block = (skillId: string, step: SkillStage, reason: string, unlocks: string[]) => {
    const skill = skillById.get(skillId)!
    const materials = view.materials.get(skillId)!
    const hasMaterial = materials.theory.length + materials.fixacao.length + materials.embasamento.length > 0
    // com o seletor, quem já tem Aquecimento declarado ou conquistado (ou está nos desafios) não
    // depende do curso: Fixação e Embasamento só são sugeridos antes disso (D10)
    if (selector && step !== 'aprender' && ((step !== 'fixar' && step !== 'consolidar') || view.evidence.get(skillId)?.workBand !== 'aquecimento')) return
    if (step !== 'desafiar' && step !== 'dominada' && !hasMaterial) return gap(skillId, 'no-material')
    const pending = (items: StudyItem[]) => items.filter((i) => !done(i.id)).map((i) => itemActivity(i, catalog, view.skillsByItem, unitOf.get(i.id)))
    const base = {
      skillId,
      skillName: skill.name,
      reason,
      olympic: skill.olympic,
      unlocks,
      // pré-requisitos ainda não conhecidos: só depois de os blocos deles serem planejados
      requires: skill.prerequisites.map((p) => p.skillId).filter((id) => !isAvailable(stageOf(id) ?? 'aprender')),
    }

    if (step === 'aprender') {
      const theory = pending(materials.theory)
      if (!theory.length) return gap(skillId, 'nothing-pending')
      queue.push({ ...base, step, ...(selector && { unReason: 'teoria' as const }), activities: [...theory, ...pending(materials.fixacao)] })
    } else if (selector) {
      // Fixação e Embasamento sugeridos: o que estiver pendente no passo. Sem nada pendente,
      // nada entra e nada é avisado: os problemas da habilidade seguem pela faixa de trabalho
      const fix = step === 'fixar' ? pending(materials.fixacao) : []
      const lists = pending(materials.embasamento)
      if (fix.length) queue.push({ ...base, step: 'fixar', unReason: 'fixacao', activities: fix })
      else if (lists.length) queue.push({ ...base, step: 'consolidar', unReason: 'fixacao', activities: lists })
    } else if (step === 'fixar') {
      const fix = pending(materials.fixacao)
      const lists = pending(materials.embasamento)
      if (fix.length) queue.push({ ...base, step, activities: fix })
      else if (lists.length) queue.push({ ...base, step: 'consolidar', reason: `${reason} · sem Fixação pendente no material`, activities: lists })
      else gap(skillId, 'nothing-pending')
    } else if (step === 'consolidar') {
      const lists = pending(materials.embasamento)
      if (lists.length) queue.push({ ...base, step, activities: lists })
      else gap(skillId, 'nothing-pending')
    } else if (step === 'desafiar') {
      const views = challengesFor(skillId, args.problems, args.attempts, stageOf)
      const ready = views.filter((v) => !v.missing.length && !v.solved).map((v) => problemActivity(v.problem))
      if (ready.length) {
        queue.push({ ...base, step, activities: ready })
        return
      }
      gap(skillId, 'no-challenges')
      // prática do curso no lugar, só se você pediu para continuar com o curso — e dito
      const practice = [...pending(materials.embasamento), ...pending(materials.fixacao)]
      if (view.knowledge.keepUnPractice && practice.length) {
        queue.push({ ...base, step, substitute: true, reason: 'Sem desafio cadastrado: prática do curso no lugar', activities: practice })
      }
    }
  }

  const reasonOf = (reasons: string[]) => reasons.slice(0, 2).join(' · ')
  const [current, ...later] = roadmap.stages

  // a frente: quem já conhece a teoria, na ordem do caminho (etapa atual, prontas, etapas seguintes)
  const focus = selector
    ? [...new Set([...(current?.skills ?? []).map((i) => i.skill.id), ...roadmap.ready.map((s) => s.id), ...later.flatMap((stage) => stage.skills.map((i) => i.skill.id))])].filter((id) =>
        isAvailable(stageOf(id) ?? 'aprender'),
      )
    : []

  // "faltou teoria" (D9): a aula e 1 Fixação, antes de tudo. Vale até a próxima tentativa na
  // habilidade; o que você estudou depois da tentativa já conta como feito
  const lessonFirst = new Set<string>()
  if (selector) {
    const mainSkillOf = new Map(selector.problems.map((p) => [p.id, p.mainSkill]))
    const labelOf = new Map(args.problems.map((p) => [p.id, problemLabel(p)]))
    for (const skillId of focus) {
      if (skillSignal(selector, skillId) !== 'faltou-teoria') continue
      const last = selector.attempts.filter((a) => mainSkillOf.get(a.problemId) === skillId).sort((a, b) => timeOf(a.at) - timeOf(b.at)).at(-1)
      const materials = view.materials.get(skillId)
      const skill = skillById.get(skillId)
      if (!last || !materials || !skill) continue
      lessonFirst.add(skillId)
      const since = timeOf(last.at)
      const studiedAfter = (items: StudyItem[]) =>
        items.some((i) => {
          const r = records[i.id]
          return r?.status === 'done' && timeOf(r.completedAt ?? r.updatedAt) >= since
        })
      const open = (items: StudyItem[]) => items.filter((i) => !done(i.id))
      const theory = studiedAfter(materials.theory) ? [] : open(materials.theory)
      // "a aula específica": a primeira aula pendente da habilidade (sem os exemplos do trecho)
      const first = theory.find((i) => i.type === 'lesson') ?? theory[0]
      const unit = first ? unitOf.get(first.id) : undefined
      const lesson = first ? [first] : []
      const exercises = studiedAfter(materials.fixacao) ? [] : open(materials.fixacao)
      const exercise = exercises.find((i) => unitOf.get(i.id) === unit) ?? exercises[0]
      const activities = [
        ...lesson.map((i) => itemActivity(i, catalog, view.skillsByItem, unit)),
        // a Fixação acompanha a aula, mesmo sendo de outro trecho
        ...(exercise ? [itemActivity(exercise, catalog, view.skillsByItem, unit ?? unitOf.get(exercise.id))] : []),
      ]
      if (!activities.length) continue
      queue.push({
        skillId,
        skillName: skill.name,
        step: lesson.length ? 'aprender' : 'fixar',
        unReason: 'faltou-teoria',
        reason: `Você marcou "faltou teoria" em ${labelOf.get(last.problemId) ?? 'um problema'}`,
        olympic: skill.olympic,
        unlocks: [],
        requires: [],
        activities,
      })
    }
  }

  const blockOnce = (skillId: string, step: SkillStage, reason: string, unlocks: string[]) => {
    if (!lessonFirst.has(skillId)) block(skillId, step, reason, unlocks)
  }
  for (const item of current?.skills ?? []) blockOnce(item.skill.id, item.stage, reasonOf(item.reasons), item.unlocks.map((s) => s.name))
  for (const skill of roadmap.ready) {
    if (!selector && stageOf(skill.id) === 'desafiar') block(skill.id, 'desafiar', `Pronta para ${STAGE_LABEL.desafiar.toLowerCase()} olímpicos`, [])
  }
  for (const stage of later) {
    for (const item of stage.skills) blockOnce(item.skill.id, item.stage, reasonOf(item.reasons), item.unlocks.map((s) => s.name))
  }

  return { queue, activities, gaps, focus }
}

/**
 * Módulos que você criou não estão no grafo de habilidades: ficam fora do plano,
 * mas não somem em silêncio (estudam-se pela Trilha). Conta o que está pendente agora.
 */
export function unmappedModules(catalog: Catalog, view: SkillsView, records: Record<string, StudyRecord>): UnmappedModule[] {
  return catalog.modules
    .filter((m) => m.custom)
    .map((m) => ({
      moduleId: m.id,
      code: m.code,
      pending: (catalog.itemsByModule.get(m.id) ?? []).filter((i) => records[i.id]?.status !== 'done' && !view.skillsByItem.get(i.id)?.length).length,
    }))
    .filter((m) => m.pending > 0)
}
