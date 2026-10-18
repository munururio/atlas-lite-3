import type { StudyItem, StudyRecord } from '../data/types'
import type { SkillMaterials } from './materials'
import type { Skill } from './types'

/*
 * O que o Atlas sabe sobre você, separado por origem:
 *   • conhecimento declarado — a sua autoavaliação, assumida provisoriamente;
 *   • aula assistida — aulas do curso concluídas (ou módulos que você disse já ter feito);
 *   • prática feita — Fixação e Embasamento concluídos (o "como foi" chega na v0.8);
 *   • domínio demonstrado — problemas olímpicos resolvidos (banco olímpico, v0.8).
 * O estágio parte da declaração e só muda com evidência POSTERIOR a ela:
 * declarar de novo é recomeçar dali.
 */

export type DeclaredLevel = 'nao-estudei' | 'teoria' | 'uso' | 'domino'

export const DECLARED_LEVELS: DeclaredLevel[] = ['nao-estudei', 'teoria', 'uso', 'domino']

export const DECLARED_LABEL: Record<DeclaredLevel, string> = {
  'nao-estudei': 'Ainda não estudei',
  teoria: 'Conheço a teoria, preciso praticar',
  uso: 'Sei usar em exercícios',
  domino: 'Domino',
}

/** Rótulo curto, para botões. */
export const DECLARED_SHORT: Record<DeclaredLevel, string> = {
  'nao-estudei': 'Não estudei',
  teoria: 'Sei a teoria',
  uso: 'Sei usar',
  domino: 'Domino',
}

/** aprender (aula) → fixar (nível 1) → consolidar (nível 2) → desafiar (nível 3) → dominada */
export type SkillStage = 'aprender' | 'fixar' | 'consolidar' | 'desafiar' | 'dominada'

export const STAGES: SkillStage[] = ['aprender', 'fixar', 'consolidar', 'desafiar', 'dominada']

export const STAGE_LABEL: Record<SkillStage, string> = {
  aprender: 'Aprender',
  fixar: 'Fixação',
  consolidar: 'Embasamento',
  desafiar: 'Desafios',
  dominada: 'Dominada',
}

/** O próximo passo em cada estágio. */
export const STAGE_STEP: Record<SkillStage, string> = {
  aprender: 'Aprender a teoria com as aulas do curso',
  fixar: 'Fixar com Exercícios de Fixação (nível 1)',
  consolidar: 'Consolidar com o Embasamento (nível 2)',
  desafiar: 'Resolver desafios olímpicos (nível 3)',
  dominada: 'Disponível: avance sem aulas nem listas obrigatórias',
}

const FROM_DECLARED: Record<DeclaredLevel, SkillStage> = {
  'nao-estudei': 'aprender',
  teoria: 'fixar',
  uso: 'consolidar',
  domino: 'dominada',
}

export const stageIndex = (stage: SkillStage) => STAGES.indexOf(stage)

/** A habilidade libera as seguintes quando a teoria já é conhecida. */
export const isAvailable = (stage: SkillStage) => stageIndex(stage) >= stageIndex('fixar')

export interface KnowledgeState {
  /** autoavaliação por habilidade, com a data */
  declared: Record<string, { level: DeclaredLevel; at: string }>
  /** marcas por habilidade */
  flags: Record<string, { difficulty?: boolean; deepen?: boolean }>
  /** módulos do curso que você disse já ter feito, sem marcar aula por aula */
  watchedModules: Record<string, string>
  /** continuar recebendo exercícios do curso mesmo conhecendo a teoria */
  keepUnPractice: boolean
  /** quando o ponto de partida foi registrado */
  onboardedAt?: string
}

export const emptyKnowledge: KnowledgeState = { declared: {}, flags: {}, watchedModules: {}, keepUnPractice: true }

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
/** data-hora que o Date entende (texto qualquer quebraria a formatação na tela) */
export const isTimestamp = (value: unknown): value is string => typeof value === 'string' && !Number.isNaN(Date.parse(value))

/** Lê o que está salvo, aproveitando só o que é válido (dados quebrados não derrubam a tela). */
export function knowledgeFrom(raw: unknown): KnowledgeState {
  if (!isRecord(raw)) return emptyKnowledge
  const declared: KnowledgeState['declared'] = {}
  for (const [id, entry] of Object.entries(isRecord(raw.declared) ? raw.declared : {})) {
    if (isRecord(entry) && DECLARED_LEVELS.includes(entry.level as DeclaredLevel) && isTimestamp(entry.at)) {
      declared[id] = { level: entry.level as DeclaredLevel, at: entry.at }
    }
  }
  const flags: KnowledgeState['flags'] = {}
  for (const [id, entry] of Object.entries(isRecord(raw.flags) ? raw.flags : {})) {
    if (!isRecord(entry)) continue
    const kept = { ...(entry.difficulty === true && { difficulty: true }), ...(entry.deepen === true && { deepen: true }) }
    if (Object.keys(kept).length) flags[id] = kept
  }
  const watchedModules: KnowledgeState['watchedModules'] = {}
  for (const [id, at] of Object.entries(isRecord(raw.watchedModules) ? raw.watchedModules : {})) {
    if (isTimestamp(at)) watchedModules[id] = at
  }
  return {
    declared,
    flags,
    watchedModules,
    keepUnPractice: raw.keepUnPractice !== false,
    ...(isTimestamp(raw.onboardedAt) && { onboardedAt: raw.onboardedAt }),
  }
}

export interface Progress {
  done: number
  total: number
}

export interface SkillStatus {
  skillId: string
  stage: SkillStage
  /** false quando não há declaração nem evidência: o Atlas não supõe */
  assessed: boolean
  declared?: { level: DeclaredLevel; at: string }
  /** aulas do curso assistidas (concluídas ou de módulo marcado como feito) */
  watched: Progress
  fixacao: Progress
  embasamento: Progress
  difficulty: boolean
  deepen: boolean
  /** por que o estágio é este, na ordem em que aconteceu */
  reasons: string[]
}

const latest = (values: Array<string | undefined>) => values.filter((v): v is string => !!v).sort().at(-1)

const fmt = (iso: string) => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`
}

/** Concluídas e data da última conclusão (só quando todas foram concluídas). */
function completion(items: StudyItem[], doneAt: (item: StudyItem) => string | undefined): Progress & { completeAt?: string } {
  const dates = items.map(doneAt)
  const done = dates.filter(Boolean).length
  return { done, total: items.length, completeAt: items.length && done === items.length ? latest(dates) : undefined }
}

export function skillStatus(
  skill: Skill,
  materials: SkillMaterials,
  records: Record<string, StudyRecord>,
  knowledge: KnowledgeState,
): SkillStatus {
  const declared = knowledge.declared[skill.id]
  const since = declared?.at ?? ''
  let stage: SkillStage = declared ? FROM_DECLARED[declared.level] : 'aprender'
  const reasons: string[] = []
  if (declared) reasons.push(`Você declarou "${DECLARED_LABEL[declared.level]}" em ${fmt(declared.at)}.`)

  const doneAt = (item: StudyItem) => {
    const record = records[item.id]
    return record?.status === 'done' ? (record.completedAt ?? record.updatedAt) : undefined
  }
  const lessons = materials.theory.filter((i) => i.type === 'lesson')
  const watched = completion(lessons, (item) => doneAt(item) ?? knowledge.watchedModules[item.moduleId])
  const fixacao = completion(materials.fixacao, doneAt)
  const embasamento = completion(materials.embasamento, doneAt)

  // evidência posterior à declaração só faz subir: concluir é sinal de avanço
  const raise = (to: SkillStage, at: string | undefined, why: string) => {
    if (!at || at <= since) return
    if (stageIndex(to) > stageIndex(stage)) {
      stage = to
      reasons.push(`${why} (${fmt(at)}).`)
    }
  }
  raise('fixar', watched.completeAt, `Aulas do curso assistidas: ${watched.total} de ${watched.total}`)
  raise('consolidar', fixacao.completeAt, `Exercícios de Fixação concluídos: ${fixacao.total}`)
  raise('desafiar', embasamento.completeAt, `Embasamento concluído`)

  const flags = knowledge.flags[skill.id] ?? {}
  const assessed = !!declared || watched.done > 0 || fixacao.done > 0 || embasamento.done > 0
  if (!assessed) reasons.push('Ainda não avaliada: o Atlas não supõe o que você sabe.')

  return {
    skillId: skill.id,
    stage,
    assessed,
    declared,
    watched: { done: watched.done, total: watched.total },
    fixacao: { done: fixacao.done, total: fixacao.total },
    embasamento: { done: embasamento.done, total: embasamento.total },
    difficulty: !!flags.difficulty,
    deepen: !!flags.deepen,
    reasons,
  }
}

/** Pré-requisitos que ainda não estão disponíveis (teoria não conhecida). */
export function missingPrerequisites(skill: Skill, statusOf: (skillId: string) => SkillStatus | undefined): string[] {
  return skill.prerequisites
    .map((p) => p.skillId)
    .filter((id) => {
      const status = statusOf(id)
      return !status || !isAvailable(status.stage)
    })
}
