import { ArrowLeft, ChartColumn, ChevronRight, Trophy } from 'lucide-react'
import { Link } from 'react-router'
import { BankBoundary } from '../components/BankBoundary'
import { attemptsLabel, BandLadderStrip, BandTime, DayCalendar, LadderLegend, shortDate, SoloLine, WeekColumns, WeekSpark } from '../components/ProgressCharts'
import { MobileSecondaryNav } from '../components/SecondaryNav'
import { StageBadge } from '../components/SkillMeta'
import { ButtonLink, Card, EmptyState, Eyebrow, IconButton, Page, ScreenHeader } from '../components/ui'
import { BAND_LABEL, evidenceHeadline } from '../curriculum/evidence'
import { durationLabel, durationShort, type Conquest, type Progress, type SkillProgress } from '../curriculum/progress'
import { areaById, skillById } from '../curriculum/skills'
import { cn } from '../lib/cn'
import { useGoBack } from '../lib/nav'
import { useProgress } from '../state/progress'
import { useSkills } from '../state/skills'

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** A semana atual diante da anterior, em palavras (sem cor: subir ou descer não é nota). */
function weekTrend(progress: Progress): string {
  const { week, previousWeek } = progress.totals
  const diff = week.attempts - previousWeek.attempts
  if (!previousWeek.attempts && !week.attempts) return 'nenhuma nesta semana nem na anterior'
  const versus = diff === 0 ? 'igual à semana passada' : `${Math.abs(diff)} a ${diff > 0 ? 'mais' : 'menos'} que na semana passada`
  return `${week.attempts} nesta semana · ${versus}`
}

function Tile({ id, label, value, detail, className }: { id: string; label: string; value: string; detail: string; className?: string }) {
  return (
    <Card className={cn('p-4', className)}>
      <dt className="text-label text-faint">{label}</dt>
      <dd className="mt-3">
        <span data-stat={id} className="block whitespace-nowrap font-display text-[length:calc(var(--text-heading-lg)-2px)] font-bold leading-none tracking-[-0.02em] text-ink">
          {value}
        </span>
        <span className="mt-1.5 block text-label leading-snug text-mute">{detail}</span>
      </dd>
    </Card>
  )
}

function Summary({ progress }: { progress: Progress }) {
  const { totals, conquests } = progress
  const skills = new Set(conquests.map((c) => c.skillId)).size
  return (
    <dl aria-label="Resumo" className="grid grid-cols-2 gap-3 md:grid-cols-4">
      <Card className="col-span-2 flex flex-col justify-between p-5 md:row-span-2">
        <dt>
          <Eyebrow>Tentativas registradas</Eyebrow>
        </dt>
        <dd className="mt-4">
          <span data-stat="attempts" className="block font-display text-stat font-bold leading-none tracking-[-0.03em] text-ink">
            {totals.attempts}
          </span>
          <span className="mt-3 block text-body text-mute">{weekTrend(progress)}</span>
          <span className="mt-1 block text-label text-faint">
            {count(totals.problems, 'problema diferente', 'problemas diferentes')}
            {totals.first && ` · desde ${shortDate(totals.first)}`}
          </span>
        </dd>
      </Card>
      <Tile
        id="solo"
        label="Resolvidos sozinho"
        value={String(totals.solo)}
        detail={`${totals.solo === 1 ? 'problema inédito' : 'problemas inéditos'}, sem ajuda${totals.week.solo ? ` · +${totals.week.solo} nesta semana` : ''}`}
      />
      <Tile
        id="days"
        label="Dias de treino"
        value={String(totals.activeDays)}
        detail={`${count(totals.week.days, 'dia', 'dias')} nesta semana${totals.last ? ` · último em ${shortDate(totals.last)}` : ''}`}
      />
      <Tile id="time" label="Tempo estimado" value={`~${durationShort(totals.minutes)}`} detail={`~${durationLabel(totals.week.minutes)} nesta semana`} />
      <Tile
        id="conquests"
        label="Faixas conquistadas"
        value={String(conquests.length)}
        detail={conquests.length ? `em ${count(skills, 'habilidade', 'habilidades')}` : '3 inéditos sozinho, 2 tipos e 7 dias por faixa'}
      />
    </dl>
  )
}

function Conquests({ conquests }: { conquests: Conquest[] }) {
  return (
    <section aria-labelledby="progress-conquests">
      <Card className="h-full p-5">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="progress-conquests" className="text-body-lg font-medium text-ink">
            Conquistas por faixa
          </h2>
          <span className="shrink-0 text-label text-faint">da mais recente à mais antiga</span>
        </div>
        {conquests.length === 0 ? (
          <p className="mt-3 text-body-sm leading-relaxed text-mute">
            Nenhuma faixa conquistada ainda. Uma faixa é sua com 3 problemas inéditos resolvidos sozinho, de 2 tipos ou fontes, separados por 7 dias ou mais.
          </p>
        ) : (
          <ol className="mt-2 divide-y divide-line/70">
            {[...conquests].reverse().map((c) => (
              <li key={`${c.skillId}-${c.band}`}>
                <Link to={`/habilidade/${c.skillId}`} className="flex min-h-12 items-center gap-3 py-2 hover:text-ink">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-violet/15 text-violet-soft" aria-hidden>
                    <Trophy size={15} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-body text-ink">{skillById.get(c.skillId)?.name ?? c.skillId}</span>
                    <span className="block text-label text-mute">
                      {BAND_LABEL[c.band]} conquistada{c.revalidate && ' · a revalidar'}
                    </span>
                  </span>
                  <span className="shrink-0 font-mono text-label text-faint tabular">{shortDate(c.day)}</span>
                </Link>
              </li>
            ))}
          </ol>
        )}
      </Card>
    </section>
  )
}

function SkillRow({ skill }: { skill: SkillProgress }) {
  const { status } = useSkills()
  const info = skillById.get(skill.skillId)!
  const headline = evidenceHeadline(skill.evidence)
  return (
    <li>
      <Link to={`/habilidade/${skill.skillId}`} className="block px-4 py-3.5 transition-colors hover:bg-white/[0.025]">
        <span className="flex items-start gap-3">
          <span className="min-w-0 flex-1">
            <span className="block text-body-lg leading-snug text-ink">{info.name}</span>
            <span className="mt-0.5 block text-label text-faint">
              {areaById.get(info.area)?.name} · {attemptsLabel(skill.attempts)} · {skill.solo} sozinho · última em {shortDate(skill.last)}
            </span>
          </span>
          <StageBadge status={status.get(skill.skillId)!} />
          <ChevronRight size={16} className="-mr-1 mt-1 shrink-0 text-faint" aria-hidden />
        </span>
        <span className="mt-3 flex items-end gap-4">
          <span className="min-w-0 flex-1 pb-xs">
            <BandLadderStrip evidence={skill.evidence} />
          </span>
          <WeekSpark weeks={skill.weeks} />
        </span>
        {headline && <span className="mt-2 block text-label leading-snug text-mute">{headline}</span>}
        {skill.conquests.length > 0 && (
          <span className="mt-1 block text-label leading-snug text-faint">
            Conquistas: {skill.conquests.map((c) => `${BAND_LABEL[c.band]} em ${shortDate(c.day)}`).join(' · ')}
          </span>
        )}
      </Link>
    </li>
  )
}

function Skills({ progress }: { progress: Progress }) {
  return (
    <section aria-labelledby="progress-skills" className="mt-8">
      <div className="mb-3 px-1">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="progress-skills" className="text-body-lg font-medium text-ink">
            Evolução por habilidade
          </h2>
          <span className="font-mono text-label text-faint tabular">{String(progress.skills.length).padStart(2, '0')}</span>
        </div>
        <p className="mt-1 text-label leading-relaxed text-faint">
          As cinco faixas, de Aquecimento a Extremo, e as tentativas das últimas {progress.weeks.length} semanas (a parte clara foi resolvida sozinho). Conta a habilidade principal de cada problema.
        </p>
        <div className="mt-2.5">
          <LadderLegend />
        </div>
      </div>
      <ul className="overflow-hidden rounded-card border border-line/80 bg-surface shadow-card lg:grid lg:grid-cols-2 [&>li]:border-b [&>li]:border-line/70 lg:[&>li:nth-child(odd)]:border-r">
        {progress.skills.map((skill) => (
          <SkillRow key={skill.skillId} skill={skill} />
        ))}
      </ul>
    </section>
  )
}

function Dashboard() {
  const progress = useProgress()
  if (!progress.totals.attempts) {
    return (
      <EmptyState
        icon={<ChartColumn size={22} />}
        title="Nenhuma tentativa ainda"
        text="Registre um desafio e o seu progresso aparece aqui: tentativas, tempo por faixa e conquistas."
        action={
          <ButtonLink to="/treinar" variant="secondary">
            Abrir os desafios
          </ButtonLink>
        }
      />
    )
  }
  return (
    <>
      <Summary progress={progress} />
      <div className="mt-3 grid grid-cols-1 items-stretch gap-3 lg:grid-cols-2">
        <DayCalendar progress={progress} />
        <WeekColumns progress={progress} />
        <BandTime progress={progress} />
        <div className="flex flex-col gap-3">
          <SoloLine progress={progress} />
          <Conquests conquests={progress.conquests} />
        </div>
      </div>
      <Skills progress={progress} />
      <p className="mt-10 px-1 text-center text-label text-faint">
        Lido das tentativas que você registrou nos desafios e da evidência por faixa · nada aqui muda o seu treino
      </p>
    </>
  )
}

/** Progresso do treino olímpico: tentativas, tempo por faixa e evolução por habilidade. Só leitura. */
export default function ProgressPage() {
  const goBack = useGoBack('/')
  return (
    <Page width="wide">
      <div className="flex h-12 items-center justify-between">
        <IconButton label="Voltar" onClick={goBack} className="-ml-3">
          <ArrowLeft size={22} />
        </IconButton>
        <MobileSecondaryNav />
      </div>
      <ScreenHeader layout="plain" title="Progresso" titleClassName="pb-6 pt-4" />
      <BankBoundary>
        <Dashboard />
      </BankBoundary>
    </Page>
  )
}
