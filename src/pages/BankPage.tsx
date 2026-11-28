import { matchesBankFilters, sourceKey } from '../state/bankFilters'
import { BankStatus } from '../components/BankStatus'
import { useBank } from '../state/bank'
import { OLYMPIC_BANDS, PROBLEM_TYPES, SOLUTION_TECHNIQUES } from '../curriculum/olympic'
import { ArrowLeft, ArrowRight, ChevronDown, Plus, Search, SearchX, Trophy, X } from 'lucide-react'
import { useDeferredValue, useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigationType, useSearchParams } from 'react-router'
import { DifficultyDots, NewProblemSheet, ProblemWarning, skillNames } from '../components/OlympicItems'
import { ProblemStatement } from '../components/ProblemText'
import { MobileSecondaryNav } from '../components/SecondaryNav'
import { toast } from '../components/Toast'
import { Button, ButtonLink, Card, chipClass, EmptyState, IconButton, Page, ScreenHeader, Section } from '../components/ui'
import { cn } from '../lib/cn'
import { attemptLabel, problemLabel, readyForChallenges, type OlympicProblem } from '../curriculum/olympic'
import { AREAS, SKILLS, skillById } from '../curriculum/skills'
import { BAND_LABEL } from '../curriculum/evidence'
import type { SkillStatus } from '../curriculum/knowledge'
import { useGoBack } from '../lib/nav'
import { problemHref } from '../lib/problemRoute'
import { EMPTY_FILTERS, hasFilters, isNewProblemLink, matchesSkill, readFilters, searchMatcher, searchText, writeFilters, type TreinarFilters } from '../lib/treinarFilters'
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

type Option = [value: string, label: string]

/**
 * Um filtro da lista, em forma de pílula: o nome do filtro sempre à vista e, quando escolhido, o valor ao lado. Por
 * baixo é o `select` nativo (o seletor do próprio celular), cobrindo a pílula inteira. Um valor da URL fora das
 * opções (um link antigo, por exemplo) continua à vista em vez de sumir.
 */
function FilterSelect({ label, value, onChange, options, groups }: {
  label: string
  value: string
  onChange: (value: string) => void
  options?: Option[]
  groups?: { label: string; options: Option[] }[]
}) {
  const id = `bank-filter-${label}`
  const all = [...(options ?? []), ...(groups ?? []).flatMap((g) => g.options)]
  const chosen = value ? (all.find(([v]) => v === value)?.[1] ?? value) : ''
  return (
    <div
      className={cn(
        chipClass,
        'relative min-w-0 max-w-full has-[select:focus-visible]:[outline-offset:2px] has-[select:focus-visible]:[outline:3px_solid_var(--color-focus)]',
        value && 'border-mute bg-raised text-ink',
      )}
    >
      <label htmlFor={id} className="shrink-0">{label}</label>
      {chosen && <span className="min-w-0 truncate font-semibold text-ink">{chosen}</span>}
      <ChevronDown size={16} className="-mr-1 shrink-0 text-faint" aria-hidden />
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 size-full cursor-pointer appearance-none rounded-full opacity-0">
        <option value="">Todos</option>
        {value && !all.some(([v]) => v === value) && <option value={value}>{value}</option>}
        {options?.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        {groups?.map((g) => (
          <optgroup key={g.label} label={g.label}>
            {g.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </optgroup>
        ))}
      </select>
    </div>
  )
}

/** Sem resultado para a busca ou os filtros: o mesmo aviso, sempre com a saída "Limpar filtros". */
function NoResults({ text, onClear }: { text: string; onClear: () => void }) {
  return (
    <div className="mt-3 flex flex-col items-start gap-3 rounded-2xl border border-dashed border-line px-4 py-4">
      <p className="flex items-start gap-2 text-body leading-relaxed text-faint">
        <SearchX size={18} className="mt-0.5 shrink-0" aria-hidden />
        <span>{text}</span>
      </p>
      <Button variant="secondary" onClick={onClear}>Limpar filtros</Button>
    </div>
  )
}

/**
 * Banco olímpico: a seleção verificada do Atlas e os problemas que você cadastra.
 *
 * Uma visita, um estado: abrir o Treinar de novo pela barra (ou por um link) recomeça a tela com o que está na URL;
 * as mudanças de filtro desta visita trocam a URL no lugar (sem criar entradas no histórico) e não recomeçam nada.
 */
export default function BankPage() {
  const location = useLocation()
  const navigationType = useNavigationType()
  const [visit, setVisit] = useState(location.key)
  if (navigationType !== 'REPLACE' && visit !== location.key) setVisit(location.key)
  return <BankContent key={visit} />
}

function BankContent() {
  const goBack = useGoBack('/')
  const { problems } = useOlympic()
  const bank = useBank()
  const { status } = useSkills()
  const [params, setParams] = useSearchParams()
  // a URL é a memória da lista (PR4b): voltar de um problema, recarregar a página ou abrir um link compartilhado traz
  // a busca e os filtros como estavam; aberto pela barra, sem parâmetros, começa limpo, como sempre
  const [filters, setFilters] = useState<TreinarFilters>(() => readFilters(params))
  const update = (patch: Partial<TreinarFilters>) => setFilters((current) => ({ ...current, ...patch }))
  useEffect(() => {
    const next = writeFilters(params, filters)
    // trocar a URL sem nova entrada no histórico e sem levar a página ao topo a cada letra
    if (next.toString() !== params.toString()) setParams(next, { replace: true, preventScrollReset: true })
  }, [filters, params, setParams])
  const active = hasFilters(filters)
  const clear = () => setFilters(EMPTY_FILTERS)

  const recalledGroups = useRecalled<Record<string, boolean>>('treinar.grupos', {})
  const [groupsOpen] = useState(() => ({ ...recalledGroups }))
  // a memória passa a ser a desta visita já ao abrir (sem isso, voltar sem tocar em grupo nenhum traria a de antes)
  useEffect(() => remember('treinar.grupos', { ...groupsOpen }), [groupsOpen])
  const toggleGroup = (id: string, open: boolean) => {
    groupsOpen[id] = open
    remember('treinar.grupos', { ...groupsOpen })
  }

  const classifications = useMemo(() => new Map(bank.classifications.map((p) => [p.id, p])), [bank.classifications])
  const texts = useMemo(() => new Map(problems.map((p) => [p.id, searchText(p)])), [problems])
  // a busca filtra um passo atrás da digitação: o campo responde na hora, mesmo no celular
  const query = useDeferredValue(filters.busca)
  const searching = query.trim() !== ''
  const matchesQuery = useMemo(() => searchMatcher(query), [query])
  const bankFilters = { source: filters.fonte, band: filters.faixa, technique: filters.tecnica, type: filters.tipo }
  const filtered = problems.filter(
    (p) => matchesBankFilters(p, classifications.get(p.id), bankFilters) && matchesSkill(p, filters.habilidade) && matchesQuery(texts.get(p.id) ?? ''),
  )
  const sourceOptions = new Map<string, string>()
  for (const p of problems) {
    const key = sourceKey(p.source.competition)
    if (!sourceOptions.has(key)) sourceOptions.set(key, p.source.competition.trim())
  }
  const [creating, setCreating] = useState(isNewProblemLink(params))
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
  // o filtro de habilidade lista as que têm problema no banco, por área, na mesma ordem dos grupos
  const trained = new Set(problems.flatMap((p) => p.skills))
  const skillGroups = areaOrder
    .map((area) => ({
      label: AREAS.find((a) => a.id === area)!.name,
      options: ordered.filter((s) => s.area === area && trained.has(s.id)).map((s): Option => [s.id, s.name]),
    }))
    .filter((g) => g.options.length)
  // no formulário: a habilidade do link de cadastro ou, aberto pelo botão, a do filtro
  const linkSkill = isNewProblemLink(params) ? (params.get('habilidade') ?? undefined) : undefined
  const formSkill = linkSkill ?? (filters.habilidade || undefined)
  const onlySearch = searching && !hasFilters({ ...filters, busca: '' })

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
      <div className="mt-6">
        <label className="relative block">
          <span className="sr-only">Buscar problema</span>
          <Search size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-faint" aria-hidden />
          <input
            type="search"
            value={filters.busca}
            onChange={(e) => update({ busca: e.target.value })}
            placeholder="Buscar fonte, ano ou trecho"
            autoComplete="off"
            enterKeyHint="search"
            className="h-11 w-full rounded-2xl border border-border-control bg-surface pl-11 pr-11 text-body text-ink placeholder:text-faint focus:border-accent [&::-webkit-search-cancel-button]:hidden"
          />
          {filters.busca && (
            <button
              type="button"
              onClick={() => update({ busca: '' })}
              aria-label="Limpar busca"
              className="absolute right-0.5 top-1/2 flex size-10 -translate-y-1/2 items-center justify-center rounded-full text-faint hover:text-ink"
            >
              <X size={18} />
            </button>
          )}
        </label>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <FilterSelect label="Fonte" value={filters.fonte} onChange={(fonte) => update({ fonte })} options={[...sourceOptions].sort((a, b) => a[1].localeCompare(b[1]))} />
          <FilterSelect label="Faixa" value={filters.faixa} onChange={(faixa) => update({ faixa })} options={OLYMPIC_BANDS.map((v): Option => [v, BAND_LABEL[v]])} />
          <FilterSelect label="Habilidade" value={filters.habilidade} onChange={(habilidade) => update({ habilidade })} groups={skillGroups} />
          <FilterSelect label="Técnica" value={filters.tecnica} onChange={(tecnica) => update({ tecnica })} options={Object.entries(SOLUTION_TECHNIQUES)} />
          <FilterSelect label="Tipo" value={filters.tipo} onChange={(tipo) => update({ tipo })} options={Object.entries(PROBLEM_TYPES)} />
          {active && atlas.length > 0 && (
            <button type="button" onClick={clear} className="h-10 shrink-0 rounded-full px-2 text-body-sm font-medium text-mute underline underline-offset-2 hover:text-ink">
              Limpar filtros
            </button>
          )}
        </div>
        <p className="mt-2 px-1 text-label leading-relaxed text-faint">Faixa e tipo filtram só a seleção do Atlas; a busca e os outros filtros valem também para os seus.</p>
      </div>
      <Section className="mt-8" heading={{ id: 'atlas-heading', title: `Seleção do Atlas · ${atlas.length}`, className: 'px-1' }}>
        {atlas.length ? (
          searching ? (
            // com busca, a resposta é uma lista direta, na ordem dos grupos
            <ul className="mt-3 space-y-3">
              {groups.flatMap((g) => g.problems).map((p) => (
                <ProblemCard key={p.id} problem={p} />
              ))}
            </ul>
          ) : (
            <ul className="mt-3 space-y-3">
              {groups.map((g) => (
                <SkillGroup
                  key={g.skillId}
                  skillId={g.skillId}
                  problems={g.problems}
                  // aberto de saída: com desafio acessível agora, a habilidade do link de cadastro, ou tudo com o filtro de habilidade
                  open={groupsOpen[g.skillId] ?? (g.skillId === linkSkill || !!filters.habilidade || g.problems.some((p) => !missingFor(p, status).length))}
                  onToggle={(open) => toggleGroup(g.skillId, open)}
                />
              ))}
            </ul>
          )
        ) : bank.status === 'ready' ? (
          active ? (
            <NoResults
              text={`${onlySearch ? `Nenhum problema encontrado para “${query.trim()}”.` : 'Nenhum problema encontrado para os filtros selecionados.'}${bank.issues.length > 0 ? ` ${bank.issues.length} itens do arquivo foram recusados.` : ''}`}
              onClear={clear}
            />
          ) : (
            <p className="mt-3 rounded-2xl border border-dashed border-line px-4 py-4 text-body leading-relaxed text-faint">
              Ainda sem problemas verificados na seleção do Atlas.
              {bank.issues.length > 0 && ` ${bank.issues.length} itens do arquivo foram recusados.`}
            </p>
          )
        ) : null}
      </Section>

      {/* com filtros e nada em lugar nenhum, o aviso acima é o único; o cadastro continua no botão do topo */}
      {(personal.length > 0 || !active || atlas.length > 0) && (
        <Section className="mt-8" heading={{ id: 'mine-heading', title: `Os seus · ${personal.length}`, className: 'px-1' }}>
          {personal.length ? (
            <ul className="mt-3 space-y-3">
              {personal.map((p) => (
                <ProblemCard key={p.id} problem={p} />
              ))}
            </ul>
          ) : active ? (
            <p className="mt-3 px-1 text-body leading-relaxed text-faint">Nenhum desafio seu para estes filtros.</p>
          ) : (
            <EmptyState
              icon={<Trophy size={22} />}
              title="Nenhum desafio seu"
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
      )}

      <NewProblemSheet
        key={formSkill}
        open={creating}
        skillId={formSkill}
        onClose={() => {
          setCreating(false)
          // o formulário aberto pelo link (`nova=1`, com a habilidade dele) fecha sem levar a busca e os filtros junto
          if (params.has('nova')) {
            const next = new URLSearchParams(params)
            next.delete('nova')
            if (isNewProblemLink(params)) next.delete('habilidade')
            setParams(next, { replace: true, preventScrollReset: true })
          }
        }}
      />
    </Page>
  )
}
