import { ChevronRight, Lock } from 'lucide-react'
import { Link } from 'react-router'
import { STAGE_STEP } from '../curriculum/knowledge'
import type { RoadmapSkill, RoadmapStage } from '../curriculum/roadmap'
import { cn } from '../lib/cn'
import { listPt } from '../lib/text'
import { useRoadmap, useSkills } from '../state/skills'
import { StageBadge } from './SkillMeta'
import { StartingPoint } from './SkillsOverview'
import { Card, Eyebrow } from './ui'

const MONTH_WEEKS = 4

const weeks = (stage: RoadmapStage) =>
  stage.sessions === undefined
    ? `semana ${stage.weekFrom} · sem estimativa`
    : stage.weekFrom === stage.weekTo
      ? `semana ${stage.weekFrom}`
      : `semanas ${stage.weekFrom}–${stage.weekTo}`

function stepOf(item: RoadmapSkill) {
  if (!item.material && item.stage !== 'desafiar' && item.stage !== 'dominada') {
    return 'Sem aula no curso: o treino depende do banco olímpico'
  }
  return STAGE_STEP[item.stage]
}

/** Uma habilidade da etapa atual, com o passo, o porquê e os objetivos. */
function NowSkill({ item }: { item: RoadmapSkill }) {
  const status = useSkills().status.get(item.skill.id)!
  return (
    <li className="px-5 py-4">
      <Link to={`/habilidade/${item.skill.id}`} className="group flex items-start gap-3">
        <span className="min-w-0 flex-1">
          <span className="block text-body-xl font-medium leading-snug text-ink group-hover:underline">{item.skill.name}</span>
          <span className="mt-1 block text-body-sm text-violet-soft">{stepOf(item)}</span>
        </span>
        <StageBadge status={status} className="mt-0.5" />
      </Link>
      <p className="mt-2 text-body-sm leading-relaxed text-mute">
        <span className="text-faint">Por quê: </span>
        {item.reasons.join(' · ')}
      </p>
      <ul className="mt-2 space-y-1">
        {item.skill.objectives.slice(0, 2).map((goal) => (
          <li key={goal} className="flex gap-2 text-body-sm leading-snug text-mute">
            <span className="mt-list-marker-offset size-1 shrink-0 rounded-full bg-faint" aria-hidden />
            {goal}
          </li>
        ))}
      </ul>
    </li>
  )
}

function StageRow({ stage }: { stage: RoadmapStage }) {
  return (
    <li className="px-5 py-4">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-body-sm font-medium text-mute">Etapa {stage.index}</p>
        <p className="font-mono text-label text-faint tabular">{weeks(stage)}</p>
      </div>
      <ul className="mt-2 flex flex-wrap gap-1.5">
        {stage.skills.map((item) => (
          <li key={item.skill.id}>
            <Link
              to={`/habilidade/${item.skill.id}`}
              className="inline-flex min-h-9 items-center rounded-full border border-line px-3 text-body-sm text-ink transition-colors hover:border-violet/50"
            >
              {item.skill.name}
            </Link>
          </li>
        ))}
      </ul>
      {stage.unlocks.length > 0 && (
        <p className="mt-2 text-label leading-relaxed text-faint">Libera: {listPt(stage.unlocks.map((s) => s.name))}</p>
      )}
    </li>
  )
}

/** O caminho do Atlas: o que aprender agora, no próximo mês e depois, e por quê. */
export function RoadmapView() {
  const roadmap = useRoadmap()
  const { knowledge } = useSkills()
  const [now, ...later] = roadmap.stages
  const month = later.filter((s) => s.weekFrom <= MONTH_WEEKS)
  const after = later.filter((s) => s.weekFrom > MONTH_WEEKS)

  return (
    <div>
      <StartingPoint onboarded={!!knowledge.onboardedAt} />

      <div className="mt-6 grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div>
          {now ? (
            <section aria-labelledby="now-heading">
              <Card className="overflow-hidden">
                <div className="flex items-baseline justify-between gap-3 px-5 pt-5">
                  <Eyebrow>
                    <span id="now-heading">Agora · etapa 1</span>
                  </Eyebrow>
                  <span className="font-mono text-label text-faint tabular">{weeks(now)}</span>
                </div>
                <ul className="mt-1 divide-y divide-line/70">
                  {now.skills.map((item) => (
                    <NowSkill key={item.skill.id} item={item} />
                  ))}
                </ul>
                {now.unlocks.length > 0 && (
                  <p className="border-t border-line/70 px-5 py-3 text-body-sm leading-relaxed text-mute">
                    <Lock size={13} className="mr-1.5 inline -translate-y-px text-faint" aria-hidden />
                    Ao terminar, libera: {listPt(now.unlocks.map((s) => s.name))}
                  </p>
                )}
              </Card>
            </section>
          ) : (
            <Card className="p-5">
              <p className="text-body-xl text-ink">Nada novo para aprender no caminho olímpico</p>
              <p className="mt-1 text-body text-mute">Todas as habilidades estão prontas para desafios ou dominadas.</p>
            </Card>
          )}

          {roadmap.ready.length > 0 && (
            <section className="mt-8" aria-labelledby="ready-heading">
              <Eyebrow className="px-1">
                <span id="ready-heading">Prontas para desafios</span>
              </Eyebrow>
              <ul className="mt-3 flex flex-wrap gap-1.5">
                {roadmap.ready.map((skill) => (
                  <li key={skill.id}>
                    <Link
                      to={`/habilidade/${skill.id}`}
                      className="inline-flex min-h-9 items-center rounded-full border border-violet/40 px-3 text-body-sm text-ink hover:border-violet"
                    >
                      {skill.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <div className="space-y-8">
          {month.length > 0 && (
            <section aria-labelledby="month-heading">
              <Eyebrow className="px-1">
                <span id="month-heading">No próximo mês</span>
              </Eyebrow>
              <ul className="mt-3 divide-y divide-line/70 rounded-card border border-line/80 bg-surface shadow-card">
                {month.map((stage) => (
                  <StageRow key={stage.index} stage={stage} />
                ))}
              </ul>
            </section>
          )}
          {after.length > 0 && (
            <section aria-labelledby="after-heading">
              <Eyebrow className="px-1">
                <span id="after-heading">Depois</span>
              </Eyebrow>
              <ul className={cn('mt-3 divide-y divide-line/70 rounded-card border border-line/80 bg-surface shadow-card')}>
                {after.map((stage) => (
                  <StageRow key={stage.index} stage={stage} />
                ))}
              </ul>
            </section>
          )}
          {roadmap.notes.length > 0 && (
            <ul className="space-y-1 px-1 text-label leading-relaxed text-faint">
              {roadmap.notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <p className="mt-10 text-center text-label leading-relaxed text-faint">
        Caminho calculado pelo Atlas com o que você sabe, os pré-requisitos e as suas prioridades. Muda conforme você avança.
        Semanas estimadas pelos tempos nominais do material do curso, sem as datas do curso.
      </p>
      <div className="mt-2 flex justify-center gap-4">
        <Link to="/aprender?ver=habilidades" className="flex h-10 items-center gap-1 text-body-sm text-mute hover:text-ink">
          Todas as habilidades
          <ChevronRight size={15} aria-hidden />
        </Link>
        <Link to="/treinar" className="flex h-10 items-center gap-1 text-body-sm text-mute hover:text-ink">
          Banco olímpico
          <ChevronRight size={15} aria-hidden />
        </Link>
      </div>
    </div>
  )
}
