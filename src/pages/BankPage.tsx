import { AccordionDetails, ExpandChevron } from '../components/Collapse'
import { matchesBankFilters, sourceKey } from '../state/bankFilters'
import { BankStatus } from '../components/BankStatus'
import { useBank } from '../state/bank'
import { OLYMPIC_BANDS, PROBLEM_TYPES, SOLUTION_TECHNIQUES } from '../curriculum/olympic'
import { ArrowLeft, ArrowRight, ChevronDown, Plus, Search, SearchX, Trophy, X } from 'lucide-react'
import { createContext, useContext, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useNavigationType, useSearchParams } from 'react-router'
import { DifficultyDots, NewProblemSheet, ProblemWarning, skillNames } from '../components/OlympicItems'
import { ProblemStatement } from '../components/ProblemText'
import { MobileSecondaryNav } from '../components/SecondaryNav'
import { toast } from '../components/Toast'
import { Button, ButtonLink, Card, chipClass, EmptyState, IconButton, Page, ScreenHeader, Section } from '../components/ui'
import { cn } from '../lib/cn'
import { attemptLabel, problemLabel, readyForChallenges, type Attempt, type InProgress, type OlympicProblem } from '../curriculum/olympic'
import { AREAS, SKILLS, skillById } from '../curriculum/skills'
import { BAND_LABEL } from '../curriculum/evidence'
import type { SkillStatus } from '../curriculum/knowledge'
import { useGoBack } from '../lib/nav'
import { problemHref } from '../lib/problemRoute'
import { recallList, rememberList } from '../lib/listMemory'
import { restoreListScroll } from '../lib/listRestore'
import { EMPTY_FILTERS, hasFilters, isNewProblemEntry, isNewProblemLink, matchesSkill, NEW_PROBLEM_ENTRY, readFilters, searchIndex, searchMatcher, writeFilters, type TreinarFilters } from '../lib/treinarFilters'
import { useOlympic } from '../state/olympic'
import { useSkills } from '../state/skills'
import { dispatch } from '../state/store'

/** pré-requisitos reais que ainda não chegaram aos desafios */
const day = (iso: string) => new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short' }).format(new Date(iso))

const missingFor = (problem: OlympicProblem, status: Map<string, SkillStatus>) =>
  [...problem.skills, ...problem.requires].filter((id) => !readyForChallenges(status.get(id)?.stage))

/** O primeiro cartão com algo à vista no alto da tela (os de grupos fechados não têm caixa) e a distância dele ao topo. */
function visibleCard(): { id: string; top: number } | undefined {
  for (const card of document.querySelectorAll<HTMLElement>('[data-problem-id]')) {
    const box = card.getBoundingClientRect()
    if (box.height > 0 && box.bottom > 0) return { id: card.dataset.problemId!, top: box.top }
  }
  return undefined
}

/** As prévias de enunciado abertas nesta lista: voltam abertas quando você volta a ela. */
const PreviewMemory = createContext<{ open: Set<string>; toggle: (problemId: string, open: boolean) => void }>({
  open: new Set(),
  toggle: () => {},
})

/**
 * O que a lista do Treinar deriva do estado uma vez só e entrega a cada cartão e grupo (PR5a): antes, cada um dos
 * cartões montados (também os de grupos fechados) recalculava as habilidades e o banco e filtrava e ordenava todas as
 * tentativas por conta própria.
 */
interface ListData {
  /** tentativas de cada problema, da mais antiga para a mais recente (indexadas uma vez) */
  attemptsOf: (problemId: string) => Attempt[]
  inProgress: Record<string, InProgress>
  /** pré-requisitos que ainda não chegaram aos desafios, por problema */
  missingOf: (problem: OlympicProblem) => string[]
  bankReady: boolean
}

const NO_ATTEMPTS: Attempt[] = []

/**
 * Um problema na lista do Treinar: o que ele é, o enunciado para espiar e "Resolver", que abre o espaço de resolução
 * (PR4a, D2). Conferir, registrar, o histórico e os registros antigos ficam lá, iguais para Hoje, Treinar e Habilidade.
 */
function ProblemCard({ problem, data }: { problem: OlympicProblem; data: ListData }) {
  const { inProgress } = data
  const previews = useContext(PreviewMemory)
  const [statementOpen, setStatementOpen] = useState(() => previews.open.has(problem.id))
  const mine = data.attemptsOf(problem.id)
  const last = mine.at(-1)
  const missing = data.bankReady ? data.missingOf(problem) : []
  const label = problemLabel(problem)
  return (
    <li data-problem-id={problem.id}>
      <Card className="p-4" morphSource>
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
          <AccordionDetails
            open={statementOpen}
            className="mt-3 rounded-2xl border border-line px-3"
            onToggle={(open) => {
              setStatementOpen(open)
              previews.toggle(problem.id, open)
            }}
            summaryClassName="flex cursor-pointer list-none items-center gap-1.5 py-2 text-body font-medium text-ink [&::-webkit-details-marker]:hidden"
            summary={(expanded) => (
              <>
                {/* a seta no lugar do triângulo do navegador: gira junto com o accordion */}
                <ExpandChevron open={expanded} size={16} from="right" className="text-faint" />
                Enunciado
              </>
            )}
          >
            {statementOpen && <div className="-mx-2 pb-3"><ProblemStatement content={problem.content} /></div>}
          </AccordionDetails>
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
                toast('Desafio removido', { label: 'Desfazer', onAction: () => dispatch({ type: 'addProblem', problem, attempts: [...mine], inProgress: inProgress[problem.id] }) })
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
function SkillGroup({ skillId, problems, data, open, onToggle }: {
  skillId: string
  problems: OlympicProblem[]
  data: ListData
  open: boolean
  onToggle: (open: boolean) => void
}) {
  const ready = problems.filter((p) => !data.missingOf(p).length).length
  return (
    <li>
      {/* aberto ou recolhido por um toque, como accordion; aberto por código (a memória da lista, PR5a), na hora */}
      <AccordionDetails
        open={open}
        onToggle={onToggle}
        className="rounded-card border border-line/80 bg-surface shadow-card"
        summaryClassName="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden"
        summary={(expanded) => (
          <>
            <span className="min-w-0 flex-1">
              <span className="block text-body-lg text-ink">{skillById.get(skillId)?.name ?? skillId}</span>
              <span className="mt-0.5 block text-label text-faint">
                {problems.length} {problems.length === 1 ? 'desafio' : 'desafios'}
                {ready > 0 ? ` · ${ready} ${ready === 1 ? 'acessível' : 'acessíveis'} agora` : ''}
              </span>
            </span>
            <ExpandChevron open={expanded} className="text-faint" />
          </>
        )}
      >
        <ul className="space-y-3 border-t border-line/70 p-3">
          {problems.map((p) => (
            <ProblemCard key={p.id} problem={p} data={data} />
          ))}
        </ul>
      </AccordionDetails>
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
        {/* um termo longo, sem espaços, quebra em qualquer ponto em vez de alargar a página */}
        <span className="min-w-0 [overflow-wrap:anywhere]">{text}</span>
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
  // entrar na entrada própria do painel de cadastro, e sair dela de volta à entrada sobre a qual ele abriu, é o painel
  // abrindo e fechando por cima da mesma visita (13ª rodada): a tela de baixo continua como estava, sem recomeçar. A
  // entrada de baixo vale só nesta montagem: aberta já na entrada do painel (uma recarga com o painel aberto), a tela não
  // a conhece, e o Voltar até ela recomeça a tela, que lê a memória da lista dessa entrada (15ª rodada)
  const [last, setLast] = useState({ key: location.key, panel: isNewProblemEntry(location.state), under: null as string | null })
  if (last.key !== location.key) {
    const panel = isNewProblemEntry(location.state)
    const opening = panel && !last.panel
    const closingToUnder = !panel && last.panel && last.under === location.key
    setLast({ key: location.key, panel, under: opening ? last.key : panel ? last.under : null })
    if (navigationType !== 'REPLACE' && !opening && !closingToUnder) setVisit(location.key)
  }
  return <BankContent key={visit} />
}

function BankContent() {
  const goBack = useGoBack('/')
  const { problems, attempts, inProgress } = useOlympic()
  const bank = useBank()
  const { status } = useSkills()
  // derivado uma vez por lista e passado para baixo (ver ListData)
  const attemptsById = useMemo(() => {
    const index = new Map<string, Attempt[]>()
    for (const attempt of attempts) {
      const list = index.get(attempt.problemId)
      if (list) list.push(attempt)
      else index.set(attempt.problemId, [attempt])
    }
    for (const list of index.values()) list.sort((a, b) => a.at.localeCompare(b.at))
    return index
  }, [attempts])
  const missingById = useMemo(() => new Map(problems.map((p) => [p.id, missingFor(p, status)])), [problems, status])
  const data: ListData = {
    attemptsOf: (problemId) => attemptsById.get(problemId) ?? NO_ATTEMPTS,
    inProgress,
    missingOf: (problem) => missingById.get(problem.id) ?? missingFor(problem, status),
    bankReady: bank.status === 'ready',
  }
  const location = useLocation()
  const navigationType = useNavigationType()
  const [params, setParams] = useSearchParams()
  // a URL é a fonte da busca e dos filtros (PR4b): recarregar, colar ou abrir um link e voltar de um problema mostram
  // o que está nela. Só os controles escrevem, trocando a URL no lugar (sem entrada nova no histórico, sem ir ao topo)
  const filters = readFilters(params)
  const update = (patch: Partial<TreinarFilters>) =>
    setParams(writeFilters(params, { ...filters, ...patch }), { replace: true, preventScrollReset: true, flushSync: true })
  const active = hasFilters(filters)
  const clear = () => update(EMPTY_FILTERS)

  // a lista como você a deixou nesta entrada do histórico (rolagem, grupos, prévias), só na volta e só para a mesma busca
  const [saved] = useState(() => {
    const memory = navigationType === 'POP' ? recallList(location.key) : undefined
    return memory && memory.search === location.search ? memory : undefined
  })
  const [groupsOpen] = useState<Record<string, boolean>>(() => ({ ...saved?.groups }))
  const toggleGroup = (id: string, open: boolean) => {
    groupsOpen[id] = open
  }
  const [previewsOpen] = useState(() => new Set(saved?.previews))
  const previews = useMemo(
    () => ({ open: previewsOpen, toggle: (id: string, open: boolean) => void (open ? previewsOpen.add(id) : previewsOpen.delete(id)) }),
    [previewsOpen],
  )
  // guarda ao sair (antes de a próxima tela levar a página ao topo) e ao recarregar ou fechar a aba
  // a entrada da lista: a do Treinar de baixo, também com o painel de cadastro aberto por cima (na entrada própria dele).
  // Saindo da tela pela entrada do painel (um salto de duas entradas no histórico), a lista fica guardada sob a entrada
  // do Treinar, que é a que a volta consulta
  const entry = useRef({ key: location.key, search: location.search })
  if (!isNewProblemEntry(location.state)) entry.current = { key: location.key, search: location.search }
  useLayoutEffect(() => {
    const save = () =>
      rememberList(entry.current.key, {
        search: entry.current.search,
        y: window.scrollY,
        anchor: visibleCard(),
        groups: { ...groupsOpen },
        previews: [...previewsOpen],
      })
    window.addEventListener('pagehide', save)
    return () => {
      window.removeEventListener('pagehide', save)
      save()
    }
  }, [groupsOpen, previewsOpen])
  // devolve a rolagem quando a lista está pronta (lib/listRestore: sem disputar com o roteador, com o foco nem com o
  // StrictMode). A memória só sai quando a devolução termina de verdade: a limpeza do efeito (a montagem dupla do
  // StrictMode em desenvolvimento) só cancela, e a montagem seguinte recomeça
  const restore = useRef(saved)
  useLayoutEffect(() => {
    const memory = restore.current
    if (!memory || bank.status !== 'ready') return
    const target = () => {
      const card = memory.anchor && document.querySelector(`[data-problem-id="${CSS.escape(memory.anchor.id)}"]`)
      const box = card?.getBoundingClientRect()
      return box && box.height > 0 ? window.scrollY + box.top - memory.anchor!.top : memory.y
    }
    return restoreListScroll({ target, onDone: () => { restore.current = undefined } })
  }, [bank.status])

  const classifications = useMemo(() => new Map(bank.classifications.map((p) => [p.id, p])), [bank.classifications])
  const indexes = useMemo(() => new Map(problems.map((p) => [p.id, searchIndex(p)])), [problems])
  // a busca filtra um passo atrás da digitação: o campo responde na hora, mesmo no celular
  const query = useDeferredValue(filters.busca)
  const searching = query.trim() !== ''
  const matchesQuery = useMemo(() => searchMatcher(query), [query])
  const bankFilters = { source: filters.fonte, band: filters.faixa, technique: filters.tecnica, type: filters.tipo }
  const filtered = problems.filter(
    (p) => matchesBankFilters(p, classifications.get(p.id), bankFilters) && matchesSkill(p, filters.habilidade) && matchesQuery(indexes.get(p.id) ?? { words: [], numbers: new Set() }),
  )
  const sourceOptions = new Map<string, string>()
  for (const p of problems) {
    const key = sourceKey(p.source.competition)
    if (!sourceOptions.has(key)) sourceOptions.set(key, p.source.competition.trim())
  }
  // o formulário de cadastro tem a própria entrada no histórico (13ª rodada, decisão de produto): aberto pelo
  // botão do topo (a mesma URL, com a marca no estado da entrada) ou pelo link da Habilidade (`nova=1`, com a marca); o
  // Voltar consome a entrada e fecha o painel, na mesma tela. Um `nova=1` sem a marca (colado, um atalho antigo) abre
  // o formulário na entrada da própria tela, como antes
  const navigate = useNavigate()
  const ownEntry = isNewProblemEntry(location.state)
  const creating = ownEntry || isNewProblemLink(params)
  // abrir e fechar, uma vez por gesto: um 2º pedido antes de a navegação chegar (um toque ou clique duplo, um aparelho
  // lento) não cria outra entrada nem recua outra. A marca vale para a entrada em que o pedido foi feito e sai quando a
  // entrada muda: o painel reaberto pelo Avançar (na mesma chave de antes) fecha de novo
  const opening = useRef<string | null>(null)
  const closing = useRef<string | null>(null)
  useEffect(() => {
    opening.current = null
    closing.current = null
  }, [location.key])
  const openForm = (event?: { detail?: number }) => {
    // o 2º clique de um clique (ou toque) duplo é o mesmo gesto
    if (creating || (event?.detail ?? 1) > 1 || opening.current === location.key) return
    opening.current = location.key
    navigate({ search: location.search }, { state: NEW_PROBLEM_ENTRY, preventScrollReset: true })
  }
  // fechar sem o Voltar (o botão, Escape, o fundo, o envio) consome a entrada do painel, uma vez só: um 2º pedido
  // antes de o retorno chegar não recua outra entrada
  const closeForm = () => {
    if (ownEntry) {
      if (closing.current === location.key) return
      closing.current = location.key
      navigate(-1)
      return
    }
    // sem entrada própria: o formulário fecha sem levar a busca e os filtros junto, trocando a URL no lugar
    if (!params.has('nova')) return
    const next = new URLSearchParams(params)
    next.delete('nova')
    if (isNewProblemLink(params)) next.delete('habilidade')
    setParams(next, { replace: true, preventScrollReset: true })
  }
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
  // nada em lugar nenhum: um aviso só, o geral; com resultado em alguma das listas, "Limpar filtros" fica junto dos filtros
  const nothing = active && !atlas.length && !personal.length

  return (
    <PreviewMemory.Provider value={previews}>
    <Page>
      <div className="flex h-12 items-center justify-between">
        <IconButton label="Voltar" onClick={goBack} className="-ml-3">
          <ArrowLeft size={22} />
        </IconButton>
        <div className="flex items-center gap-2">
          <IconButton label="Cadastrar desafio" onClick={openForm} className="border border-line">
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
          {active && !nothing && (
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
                <ProblemCard key={p.id} problem={p} data={data} />
              ))}
            </ul>
          ) : (
            <ul className="mt-3 space-y-3">
              {groups.map((g) => (
                <SkillGroup
                  key={g.skillId}
                  skillId={g.skillId}
                  problems={g.problems}
                  data={data}
                  // aberto de saída: com desafio acessível agora, a habilidade do link de cadastro, ou tudo com o filtro de habilidade
                  open={groupsOpen[g.skillId] ?? (g.skillId === linkSkill || !!filters.habilidade || g.problems.some((p) => !data.missingOf(p).length))}
                  onToggle={(open) => toggleGroup(g.skillId, open)}
                />
              ))}
            </ul>
          )
        ) : bank.status === 'ready' ? (
          nothing ? (
            <NoResults
              text={`${onlySearch ? `Nenhum problema encontrado para “${query.trim()}”.` : 'Nenhum problema encontrado para os filtros selecionados.'}${bank.issues.length > 0 ? ` ${bank.issues.length} itens do arquivo foram recusados.` : ''}`}
              onClear={clear}
            />
          ) : active ? (
            <p className="mt-3 px-1 text-body leading-relaxed text-faint">Nenhum da seleção do Atlas para estes filtros; os seus estão abaixo.</p>
          ) : (
            <p className="mt-3 rounded-2xl border border-dashed border-line px-4 py-4 text-body leading-relaxed text-faint">
              Ainda sem problemas verificados na seleção do Atlas.
              {bank.issues.length > 0 && ` ${bank.issues.length} itens do arquivo foram recusados.`}
            </p>
          )
        ) : null}
      </Section>

      {/* com filtros e nada em lugar nenhum, o aviso acima é o único; o cadastro continua no botão do topo */}
      {!nothing && (
        <Section className="mt-8" heading={{ id: 'mine-heading', title: `Os seus · ${personal.length}`, className: 'px-1' }}>
          {personal.length ? (
            <ul className="mt-3 space-y-3">
              {personal.map((p) => (
                <ProblemCard key={p.id} problem={p} data={data} />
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
                <Button variant="secondary" onClick={openForm}>
                  <Plus size={18} aria-hidden />
                  Cadastrar desafio
                </Button>
              }
            />
          )}
        </Section>
      )}

      <NewProblemSheet key={formSkill} open={creating} skillId={formSkill} ownEntry={ownEntry} onClose={closeForm} />
    </Page>
    </PreviewMemory.Provider>
  )
}
