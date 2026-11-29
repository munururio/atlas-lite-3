import { ChevronRight, Compass } from 'lucide-react'
import { Link } from 'react-router'
import { evidenceHeadline } from '../curriculum/evidence'
import { isAvailable, missingPrerequisites, STAGE_STEP } from '../curriculum/knowledge'
import { AREAS, skillById } from '../curriculum/skills'
import type { Skill } from '../curriculum/types'
import { cn } from '../lib/cn'
import { useSkills, type SkillsView } from '../state/skills'
import { StageBadge } from './SkillMeta'
import { ButtonLink, Card, Eyebrow } from './ui'

// a visão das habilidades é calculada uma vez pela lista (SkillsOverview) e chega a cada linha por props (PR5a)
function SkillRow({ skill, view }: { skill: Skill; view: SkillsView }) {
  const status = view.status.get(skill.id)!
  const missing = missingPrerequisites(skill, (id) => view.status.get(id))
  const hint = !status.assessed
    ? 'O Atlas ainda não sabe'
    : missing.length && !isAvailable(status.stage)
      ? `Antes: ${missing.map((id) => skillById.get(id)!.name).join(', ')}`
      : STAGE_STEP[status.stage]
  // a conta da faixa de trabalho (ou da que está a revalidar), quando há o que contar
  const bands = evidenceHeadline(view.evidence.get(skill.id)!)
  return (
    <li>
      <Link to={`/habilidade/${skill.id}`} className="flex min-h-[64px] items-center gap-3 px-4 py-3 transition-colors hover:bg-white/[0.025]">
        <span className="min-w-0 flex-1">
          <span className="block text-body-lg leading-snug text-ink">{skill.name}</span>
          <span className="mt-0.5 block truncate text-label text-faint">{hint}</span>
          {bands && <span className="mt-0.5 block text-label leading-snug text-mute">{bands}</span>}
        </span>
        <StageBadge status={status} />
        <ChevronRight size={16} className="-mr-1 shrink-0 text-faint" aria-hidden />
      </Link>
    </li>
  )
}

function Group({ id, title, skills, view, priority }: { id: string; title: string; skills: Skill[]; view: SkillsView; priority?: boolean }) {
  return (
    <section aria-labelledby={`skills-${id}`}>
      <div className="mb-3 flex items-baseline justify-between px-1">
        <h2 id={`skills-${id}`} className="text-body-sm font-medium text-mute">
          {title}
          {priority && <span className="ml-2 text-caption-lg text-violet-soft">prioridade</span>}
        </h2>
        <span className="font-mono text-label text-faint tabular">{String(skills.length).padStart(2, '0')}</span>
      </div>
      <ul className="overflow-hidden rounded-card border border-line/80 bg-surface shadow-card [&>li+li]:border-t [&>li+li]:border-line/70">
        {skills.map((skill) => (
          <SkillRow key={skill.id} skill={skill} view={view} />
        ))}
      </ul>
    </section>
  )
}

/** Convite para o ponto de partida; depois dele, só um atalho para revisar. */
export function StartingPoint({ onboarded }: { onboarded: boolean }) {
  if (onboarded) {
    return (
      <Link to="/ponto-de-partida" className="mt-4 inline-flex h-10 items-center gap-1 px-1 text-body-sm text-mute hover:text-ink">
        Ponto de partida
        <ChevronRight size={15} aria-hidden />
      </Link>
    )
  }
  return (
    <Card className="mt-6 p-5">
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-violet/15 text-violet-soft" aria-hidden>
          <Compass size={20} />
        </span>
        <div>
          <p className="text-body-xl font-medium text-ink">Defina seu ponto de partida</p>
          <p className="mt-1 text-body leading-relaxed text-mute">
            O Atlas ainda não sabe o que você conhece. Leva poucos minutos, por área, sem classificar aula por aula.
          </p>
        </div>
      </div>
      <ButtonLink to="/ponto-de-partida" variant="primary" size="lg" className="mt-5 w-full">
        Começar
      </ButtonLink>
    </Card>
  )
}

/** Habilidades por área, com o estágio de cada uma. As complementares (escolares) ficam no fim. */
export function SkillsOverview() {
  const view = useSkills()
  const { skills, knowledge } = view
  const complementary = skills.filter((s) => s.weight === 1)
  return (
    <div>
      <StartingPoint onboarded={!!knowledge.onboardedAt} />

      <div className={cn('grid grid-cols-1 items-start gap-x-6 gap-y-8 lg:grid-cols-2', knowledge.onboardedAt ? 'mt-4' : 'mt-8')}>
        {AREAS.map((area) => (
          <Group
            key={area.id}
            id={area.id}
            title={area.name}
            priority={area.priority}
            skills={skills.filter((s) => s.area === area.id && s.weight >= 2)}
            view={view}
          />
        ))}
        <Group id="complementares" title="Complementares (escola)" skills={complementary} view={view} />
      </div>

      <Eyebrow className="mt-10 px-1 text-center normal-case tracking-normal">
        Habilidades e pré-requisitos organizados pelo Atlas · o curso é material, não a ordem obrigatória
      </Eyebrow>
    </div>
  )
}
