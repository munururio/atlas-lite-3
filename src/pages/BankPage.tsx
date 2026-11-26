import { matchesBankFilters, sourceKey } from '../state/bankFilters'
import { BankStatus } from '../components/BankStatus'
import { useBank } from '../state/bank'
import { OLYMPIC_BANDS, PROBLEM_TYPES, SOLUTION_TECHNIQUES } from '../curriculum/olympic'
import { ArrowLeft, ArrowRight, ChevronDown, Plus, Trophy } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { DifficultyDots, NewProblemSheet, ProblemWarning, skillNames } from '../components/OlympicItems'
import { ProblemStatement } from '../components/ProblemText'
import { MobileSecondaryNav } from '../components/SecondaryNav'
import { toast } from '../components/Toast'
import { Button, ButtonLink, Card, EmptyState, IconButton, Page, ScreenHeader, Section } from '../components/ui'
import { attemptLabel, problemLabel, readyForChallenges, type OlympicProblem } from '../curriculum/olympic'
import { AREAS, SKILLS, skillById } from '../curriculum/skills'
import type { SkillStatus } from '../curriculum/knowledge'
import { useGoBack } from '../lib/nav'
import { problemHref } from '../lib/problemRoute'
import { remember, useRecalled } from '../lib/viewMemory'
import { useOlympic } from '../state/olympic'
import { useSkills } from '../state/skills'
import { dispatch } from '../state/store'

/** pré-requisitos reais que ainda não chegaram aos desafios */
const day = (iso: string) => new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short' }).format(new Date(iso))

const missingFor = (problem: OlympicProblem, status: Map<string, SkillStatus>) =>
  [...problem.skills, ...problem.requires].filter((id) => !readyForChallenges(status.get(id)?.stage))

/**
 * Um problema na lista do Treinar: o que ele é, o enunciado para espiar e "Resolver", que abre o espaço de resolução
 * (PR4a, D2). Conferir, registrar, o histórico e os registros antigos ficam lá, iguais para Hoje, Treinar e Habilidade.
 */
function ProblemCard({ problem }: { problem: OlympicProblem }) {
  const { attempts, inProgress } = useOlympic()
  const bank = useBank()
  const { status } = useSkills()
  const [statementOpen, setStatementOpen] = useState(false)
  const mine = attempts.filter((a) => a.problemId === problem.id).sort((a, b) => a.at.localeCompare(b.at))
  const last = mine.at(-1)
  const missing = bank.status === 'ready' ? missingFor(problem, status) : []
  const label = problemLabel(problem)
  return (
    <li>
      <Card className="p-4">
        <div className="flex items-start justify-between gap-3">
          <p className="text-body-lg font-medium leading-snug text-ink">{label}</p>
          <span className="shrink-0 text-caption-lg text-faint">{problem.origin === 'atlas' ? 'Atlas' : 'seu'}</span>
        </div>
        <p className="mt-1 text-body-sm text-mute">{skillNames(problem.skills)}</p>
        {problem.requires.length > 0 && <p className="mt-0.5 text-label text-faint">Exige: {skillNames(problem.requires)}</p>}
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
          <DifficultyDots value={problem.difficulty} />
          {/* a última tentativa, no formato do histórico; o histórico inteiro fica no espaço de resolução */}
          {last && <span className="text-label text-faint"><span className="sr-only">Última tentativa: </span>{day(last.at)} · {attemptLabel(last)}</span>}
          {!last && inProgress[problem.id] && <span className="text-label text-violet-soft">Em andamento</span>}
        </div>
        {missing.length > 0 && (
          <p className="mt-2 text-label leading-relaxed text-faint">Ainda não recomendado: falta chegar aos desafios em {skillNames(missing)}.</p>
        )}
        {problem.warning && <div className="mt-3"><ProblemWarning problem={problem} /></div>}
        {problem.content && (
          <details className="mt-3 rounded-2xl border border-line px-3" onToggle={event => setStatementOpen(event.currentTarget.open)}>
            <summary className="cursor-pointer py-2 text-body font-medium text-ink">Enunciado</summary>
            {statementOpen && <div className="-mx-2 pb-3"><ProblemStatement content={problem.content} /></div>}
          </details>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <ButtonLink to={problemHref(problem.id, { from: 'treinar' })} variant="secondary" aria-label={`Resolver: ${label}`}>
            Resolver
            <ArrowRight size={16} aria-hidden />
          </ButtonLink>
          {problem.origin === 'pessoal' && (
            <button
              type="button"
              onClick={() => {
                dispatch({ type: 'removeProblem', problemId: problem.id })
                // desfazer devolve o problema e as tentativas (a evidência delas)
                toast('Desafio removido', { label: 'Desfazer', onAction: () => dispatch({ type: 'addProblem', problem, attempts: mine, inProgress: inProgress[problem.id] }) })
              }}
              className="h-10 rounded-full px-3 text-body-sm text-faint hover:text-mute"
            >
              Remover
            </button>
          )}
        </div>
      </Card>
    </li>
  )
}

/** Seleção do Atlas por habilidade: as que têm desafio acessível agora vêm abertas. */
function SkillGroup({ skillId, problems, open, onToggle }: { skillId: string; problems: OlympicProblem[]; open: boolean; onToggle: (open: boolean) => void }) {
  const { status } = useSkills()
  const ready = problems.filter((p) => !missingFor(p, status).length).length
  return (
    <li>
      <details open={open} onToggle={(event) => onToggle(event.currentTarget.open)} className="group rounded-card border border-line/80 bg-surface shadow-card">
        <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
          <span className="min-w-0 flex-1">
            <span className="block text-body-lg text-ink">{skillById.get(skillId)?.name ?? skillId}</span>
            <span className="mt-0.5 block text-label text-faint">
              {problems.length} {problems.length === 1 ? 'desafio' : 'desafios'}
              {ready > 0 ? ` · ${ready} ${ready === 1 ? 'acessível' : 'acessíveis'} agora` : ''}
            </span>
          </span>
          <ChevronDown size={18} className="shrink-0 text-faint transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <ul className="space-y-3 border-t border-line/70 p-3">
          {problems.map((p) => (
            <ProblemCard key={p.id} problem={p} />
          ))}
        </ul>
      </details>
    </li>
  )
}

/** Banco olímpico: a seleção verificada do Atlas e os problemas que você cadastra. */
export default function BankPage() {
  const goBack = useGoBack('/')
  const { problems } = useOlympic()
  const bank = useBank()
  // voltando de um problema (PR4a), filtros e grupos abertos ficam como estavam; aberto pela barra, começa limpo
  const recalled = useRecalled('treinar.filtros', { source: '', band: '', technique: '', type: '' })
  const [source, setSource] = useState(recalled.source)
  const [band, setBand] = useState(recalled.band)
  const [technique, setTechnique] = useState(recalled.technique)
  const [type, setType] = useState(recalled.type)
  useEffect(() => remember('treinar.filtros', { source, band, technique, type }), [source, band, technique, type])
  const recalledGroups = useRecalled<Record<string, boolean>>('treinar.grupos', {})
  const [groupsOpen] = useState(() => ({ ...recalledGroups }))
  // a memória passa a ser a desta visita já ao abrir (sem isso, voltar sem tocar em grupo nenhum traria a de antes)
  useEffect(() => remember('treinar.grupos', { ...groupsOpen }), [groupsOpen])
  const toggleGroup = (id: string, open: boolean) => {
    groupsOpen[id] = open
    remember('treinar.grupos', { ...groupsOpen })
  }
  const classifications = new Map(bank.classifications.map(p => [p.id, p]))
  const filters = { source, band, technique, type }
  const hasFilters = Object.values(filters).some(Boolean)
  const filtered = problems.filter(p => matchesBankFilters(p, classifications.get(p.id), filters))
  const sourceOptions = new Map<string, string>()
  for (const p of problems) {
    const key = sourceKey(p.source.competition)
    if (!sourceOptions.has(key)) sourceOptions.set(key, p.source.competition.trim())
  }
  const [params, setParams] = useSearchParams()
  const [creating, setCreating] = useState(params.get('nova') === '1')
  const skillId = params.get('habilidade') ?? undefined
  const { status } = useSkills()
  const atlas = filtered.filter((p) => p.origin === 'atlas')
  const personal = filtered.filter((p) => p.origin === 'pessoal')
  // agrupado pela habilidade principal: a área prioritária (combinatória) primeiro, depois as outras na ordem
  // das áreas; dentro, do mais acessível ao mais difícil
  const areaOrder = [...AREAS].sort((a, b) => Number(!!b.priority) - Number(!!a.priority)).map((a) => a.id)
  const ordered = [...SKILLS].sort((a, b) => areaOrder.indexOf(a.area) - areaOrder.indexOf(b.area))
  const groups = ordered.map((skill) => ({
    skillId: skill.id,
    problems: atlas
      .filter((p) => p.skills[0] === skill.id)
      .sort((a, b) => a.difficulty - b.difficulty || a.source.year - b.source.year || a.id.localeCompare(b.id)),
  })).filter((g) => g.problems.length)

  return (
    <Page>
      <div className="flex h-12 items-center justify-between">
        <IconButton label="Voltar" onClick={goBack} className="-ml-3">
          <ArrowLeft size={22} />
        </IconButton>
        <div className="flex items-center gap-2">
          <IconButton label="Cadastrar desafio" onClick={() => setCreating(true)} className="border border-line">
            <Plus size={20} />
          </IconButton>
          <MobileSecondaryNav />
        </div>
      </div>
      <ScreenHeader layout="plain" title="Banco olímpico" titleClassName="pt-4">
        <p className="mt-2 text-body-lg leading-relaxed text-mute">
          Desafios de olimpíada (nível 3), independentes do curso. Consulte o enunciado no Atlas quando disponível e registre sua tentativa.
        </p>
      </ScreenHeader>

      <BankStatus />
      <div className="mt-6 grid grid-cols-2 gap-3">
        {[
          { label: 'Fonte', value: source, set: setSource, options: [...sourceOptions].sort((a, b) => a[1].localeCompare(b[1])) },
          { label: 'Faixa', value: band, set: setBand, options: OLYMPIC_BANDS.map(v => [v, ({ aquecimento: 'Aquecimento', solido: 'Sólido', forte: 'Forte', profundo: 'Profundo', extremo: 'Extremo' })[v]]) },
          { label: 'Técnica', value: technique, set: setTechnique, options: Object.entries(SOLUTION_TECHNIQUES) },
          { label: 'Tipo', value: type, set: setType, options: Object.entries(PROBLEM_TYPES) },
        ].map(filter => <div key={filter.label} className="text-sm text-mute">
          <label htmlFor={`bank-filter-${filter.label}`}>{filter.label}</label>
          <select id={`bank-filter-${filter.label}`} className="mt-1 block w-full rounded-xl border border-border-control bg-surface p-2 text-ink" value={filter.value} onChange={e => filter.set(e.target.value)}>
            <option value="">Todos</option>
            {filter.options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>)}
      </div>
      <p className="mt-2 text-label text-faint">Faixa e tipo filtram apenas a seleção do Atlas. Os seus problemas continuam visíveis; fonte e técnica valem para todos.</p>
      <Section className="mt-8" heading={{ id: 'atlas-heading', title: `Seleção do Atlas · ${atlas.length}`, className: 'px-1' }}>
        {atlas.length ? (
          <ul className="mt-3 space-y-3">
            {groups.map((g) => (
              <SkillGroup
                key={g.skillId}
                skillId={g.skillId}
                problems={g.problems}
                open={groupsOpen[g.skillId] ?? (g.skillId === skillId || g.problems.some((p) => !missingFor(p, status).length))}
                onToggle={(open) => toggleGroup(g.skillId, open)}
              />
            ))}
          </ul>
        ) : bank.status === 'ready' ? (
          <p className="mt-3 rounded-2xl border border-dashed border-line px-4 py-4 text-body leading-relaxed text-faint">
            {hasFilters ? 'Nenhum problema encontrado para os filtros selecionados.' : 'Ainda sem problemas verificados na seleção do Atlas.'}
            {bank.issues.length > 0 && ` ${bank.issues.length} itens do arquivo foram recusados.`}
          </p>
        ) : null}
      </Section>

      <Section className="mt-8" heading={{ id: 'mine-heading', title: `Os seus · ${personal.length}`, className: 'px-1' }}>
        {personal.length ? (
          <ul className="mt-3 space-y-3">
            {personal.map((p) => (
              <ProblemCard key={p.id} problem={p} />
            ))}
          </ul>
        ) : (
          <EmptyState
            icon={<Trophy size={22} />}
            title={source || band || technique || type ? 'Nenhum desafio seu para estes filtros' : 'Nenhum desafio seu'}
            text="Encontrou um bom problema numa prova? Cadastre a fonte, o link e as habilidades que ele treina."
            action={
              <Button variant="secondary" onClick={() => setCreating(true)}>
                <Plus size={18} aria-hidden />
                Cadastrar desafio
              </Button>
            }
          />
        )}
      </Section>

      <NewProblemSheet
        open={creating}
        skillId={skillId}
        onClose={() => {
          setCreating(false)
          if (params.has('nova')) setParams({}, { replace: true })
        }}
      />
    </Page>
  )
}
