/*
 * Currículo do Atlas: habilidades, não módulos.
 *
 * Uma habilidade é o que você consegue fazer (objetivos), por que importa
 * para problemas olímpicos, o que precisa antes (com o motivo) e onde o
 * Curso ensina e pratica aquilo. O curso entra só como material:
 * a ordem dele não define o seu caminho.
 */

export type SkillArea = 'fundamentos' | 'logica' | 'contagem' | 'numeros' | 'algebra' | 'geometria'

export interface SkillPrerequisite {
  skillId: string
  /** por que vem antes, em uma frase */
  reason: string
}

/**
 * Material do curso para a habilidade. Sem `lessons`, vale o módulo inteiro;
 * com `lessons`, vale o trecho de cada aula (a aula e os exemplos e
 * exercícios que vêm logo depois dela). O vínculo é inferência do Atlas a
 * partir dos títulos do curso.
 */
export interface SkillResource {
  moduleId: string
  lessons?: string[]
}

export interface Skill {
  /** estável: guardado no seu progresso */
  id: string
  name: string
  area: SkillArea
  /** o que é, em uma linha */
  summary: string
  /** objetivos de aprendizagem: "consigo …" */
  objectives: string[]
  prerequisites: SkillPrerequisite[]
  /** por que importa para resolver problemas olímpicos */
  olympic: string
  /** relevância olímpica: 3 central, 2 útil, 1 complementar (escola/vestibular) */
  weight: 1 | 2 | 3
  resources: SkillResource[]
  /** observação sobre o material (ex.: o curso não tem aula própria) */
  note?: string
}

export interface AreaInfo {
  id: SkillArea
  name: string
  /** prioridade pessoal (combinatória) */
  priority?: boolean
}
