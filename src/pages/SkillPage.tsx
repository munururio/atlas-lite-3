import { BankBoundary } from '../components/BankBoundary'
import { BankStatus } from '../components/BankStatus'
import { useBank } from '../state/bank'
import { ArrowLeft, ArrowRight, ChevronRight } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { BandLadder } from '../components/BandEvidence'
import { AttemptFollowUp, DifficultyDots, ProblemSolution, ProblemWarning, skillNames } from '../components/OlympicItems'
import { LevelPicker, StageBadge, TogglePill } from '../components/SkillMeta'
import { TypeTag } from '../components/StudyMeta'
import { ButtonLink, Card, Eyebrow, IconButton, Page, ScreenHeader } from '../components/ui'
import { BAND_LABEL } from '../curriculum/evidence'
import { DECLARED_SHORT, isAvailable, missingPrerequisites, STAGE_STEP, stageIndex } from '../curriculum/knowledge'
import { attemptLabel, attemptMeaning, challengeGap, challengesFor, nextChallenge, problemLabel, readyForChallenges, type AttemptMeaning } from '../curriculum/olympic'
import { areaById, skillById } from '../curriculum/skills'
import { cn } from '../lib/cn'
import { useGoBack } from '../lib/nav'
import { problemHref } from '../lib/problemRoute'
import { useCatalog } from '../state/catalog'
import { useOlympic } from '../state/olympic'
import { useSkills } from '../state/skills'
import { dispatch, useAtlasState } from '../state/store'
import NotFoundPage from './NotFoundPage'
import { NEW_PROBLEM_ENTRY, newProblemHref } from '../lib/treinarFilters'

const PRACTICE_PREVIEW = 6

/** Como cada sentido de tentativa aparece em "Domínio demonstrado" (plano D2). */
const MEANING_COUNT: Array<[AttemptMeaning, string]> = [
  ['independente', 'sozinho'],
  ['estrategia', 'achou o caminho'],
  ['apoio', 'com apoio'],
  ['sem-evidencia', 'sem evidência'],
]

const day = (iso: string) => {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short' }).format(date)
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2.5">
      <span className="shrink-0 text-body-sm text-faint">{label}</span>
      <span className="min-w-0 text-right text-body text-ink">{children}</span>
    </div>
  )
}

export default function SkillPage() {
  // uma habilidade, um estado: abrir outra habilidade a partir desta recomeça a tela
  const { skillId = '' } = useParams()
  return <BankBoundary fullPage><SkillPageContent key={skillId} /></BankBoundary>
}

/** A posição da entrada atual no histórico (a primeira da sessão, sem índice do roteador, conta como 0). */
const historyIndex = () => {
  const idx = (window.history.state as { idx?: unknown } | null)?.idx
  return typeof idx === 'number' ? idx : 0
}

function SkillPageContent() {
  const navigate = useNavigate()
  /**
   * O cadastro a partir da Habilidade: o Treinar entra no histórico e o painel abre na própria entrada, por cima dele
   * (13ª rodada): o 1º Voltar fecha o painel e fica no Treinar; o 2º volta à Habilidade.
   */
  const opening = useRef(false)
  const cancelWatch = useRef<(() => void) | null>(null)
  useEffect(() => () => cancelWatch.current?.(), [])
  const openNewProblem = async (skillId: string) => {
    // uma vez só: o 2º disparo (toque ou clique duplo, aparelho lento, o Treinar ainda carregando) não cria entradas. A
    // marca não sai quando o roteador conclui as navegações, mas só com esta tela (que sai quando o Treinar, com o
    // painel, a substitui): enquanto o link estiver aqui, ele não abre de novo. Ela sai também se a abertura for
    // desfeita antes de o Treinar chegar: um Voltar (ou um salto no histórico) que traga de volta a entrada desta tela
    // (16ª rodada). E com um erro na navegação
    if (opening.current) return
    opening.current = true
    const origin = historyIndex()
    const release = () => {
      opening.current = false
      cancelWatch.current?.()
    }
    const onPop = () => {
      if (historyIndex() <= origin) release()
    }
    window.addEventListener('popstate', onPop)
    cancelWatch.current = () => {
      window.removeEventListener('popstate', onPop)
      cancelWatch.current = null
    }
    try {
      await navigate('/treinar')
      await navigate(newProblemHref(skillId), { state: NEW_PROBLEM_ENTRY, preventScrollReset: true })
    } catch (error) {
      release()
      throw error
    }
  }
  const { skillId = '' } = useParams()
  const goBack = useGoBack('/aprender')
  const catalog = useCatalog()
  const state = useAtlasState()
  const view = useSkills()
  const olympicView = useOlympic()
  const bank = useBank()
  const skill = skillById.get(skillId)
  if (!skill) return <NotFoundPage />

  const status = view.status.get(skill.id)!
  const materials = view.materials.get(skill.id)!
  const statusOf = (id: string) => view.status.get(id)
  const missing = missingPrerequisites(skill, statusOf)
  const unlocks = (view.dependents.get(skill.id) ?? []).map((id) => skillById.get(id)!)
  const results = {
    bem: status.fixacao.bem + status.embasamento.bem,
    parcial: status.fixacao.parcial + status.embasamento.parcial,
    dificil: status.fixacao.dificil + status.embasamento.dificil,
  }
  const resultsLine = [
    results.bem && `${results.bem} bem`,
    results.parcial && `${results.parcial} em parte`,
    results.dificil && `${results.dificil} difícil`,
  ]
    .filter(Boolean)
    .join(' · ')
  // prática do curso que ainda não foi feita: Embasamento primeiro quando a teoria já é conhecida
  const pendingPractice = (list: typeof materials.fixacao) => list.filter((i) => state.records[i.id]?.status !== 'done')
  const knowsTheory = isAvailable(status.stage)
  const workBand = view.evidence.get(skill.id)?.workBand
  // nos desafios (ou dominada) a prática do curso é opcional: só aparece se você quis continuar com ela
  const optionalPractice = stageIndex(status.stage) >= stageIndex('desafiar')
  const practiceOff = optionalPractice && !view.knowledge.keepUnPractice
  const practice = practiceOff
    ? []
    : knowsTheory
      ? [...pendingPractice(materials.embasamento), ...pendingPractice(materials.fixacao)]
      : [...pendingPractice(materials.fixacao), ...pendingPractice(materials.embasamento)]

  const challenges = challengesFor(skill.id, olympicView.problems, olympicView.attempts, (id) => view.status.get(id)?.stage)
  const next = readyForChallenges(status.stage) ? nextChallenge(challenges) : undefined
  const gap = challengeGap(challenges)
  // as mensagens de "quantos desafios" falam do que o Atlas pode recomendar; o histórico e a contagem abaixo, de todos
  const offered = challenges.filter((c) => c.recommendable)
  // os já tentados ficam à vista (o último primeiro), com a solução oficial para conferir —
  // inclusive o que você acabou de resolver, que sai da frente como próximo desafio
  const lastAt = (c: (typeof challenges)[number]) => c.attempts.at(-1)?.at ?? ''
  const attempted = challenges
    .filter((c) => c.attempts.length && c.problem.id !== next?.problem.id)
    .sort((a, b) => lastAt(b).localeCompare(lastAt(a)))
    .slice(0, 3)
  // tentativas desde a declaração (como o estágio), contadas pelo sentido novo
  const since = status.declared?.at ?? ''
  const counted = challenges.flatMap((c) => c.attempts).filter((a) => a.at >= since)
  const meaningLine = MEANING_COUNT.map(([meaning, label]) => [counted.filter((a) => attemptMeaning(a) === meaning).length, label] as const)
    .filter(([n]) => n > 0)
    .map(([n, label]) => `${n} ${label}`)
    .join(' · ')

  const byModule = materials.moduleIds.map((moduleId) => ({
    module: catalog.moduleById.get(moduleId)!,
    lessons: materials.theory.filter((i) => i.moduleId === moduleId && i.type === 'lesson').length,
    fixacao: materials.fixacao.filter((i) => i.moduleId === moduleId).length,
    embasamento: materials.embasamento.filter((i) => i.moduleId === moduleId).length,
  }))

  return (
    <Page>
      <div className="flex h-12 items-center">
        <IconButton label="Voltar" onClick={goBack} className="-ml-3">
          <ArrowLeft size={22} />
        </IconButton>
      </div>

      <ScreenHeader
        variant="detail"
        compact
        eyebrow={<p className="pt-4 text-body-sm text-faint">{areaById.get(skill.area)?.name}</p>}
        title={skill.name}
        titleClassName="mt-1"
      >
        <p className="mt-2 text-body-lg leading-relaxed text-mute">{skill.summary}</p>
      </ScreenHeader>

      <Card className="mt-6 p-5">
        <div className="flex items-center justify-between gap-3">
          <Eyebrow>Agora</Eyebrow>
          <StageBadge status={status} />
        </div>
        <p className="mt-2 text-[length:calc(var(--text-body-xl)+1px)] leading-snug text-ink">
          {missing.length && !isAvailable(status.stage)
            ? `Antes: ${missing.map((id) => skillById.get(id)!.name).join(', ')}`
            : STAGE_STEP[status.stage]}
        </p>
        {status.reasons.length > 0 && (
          <ul className="mt-3 space-y-1 text-body-sm leading-relaxed text-faint">
            {status.reasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        )}
      </Card>

      {practice.length > 0 && (
        <section className="mt-8" aria-labelledby="practice-heading">
          <Eyebrow className="px-1">
            <span id="practice-heading">{optionalPractice ? 'Prática opcional no curso' : 'Praticar no curso'}</span>
          </Eyebrow>
          <p className="mt-2 px-1 text-body-sm leading-relaxed text-faint">
            {knowsTheory
              ? 'Direto nos exercícios, sem rever a teoria. Diga como foi ao terminar: isso ajusta o seu caminho.'
              : 'Depois da teoria. Diga como foi ao terminar: isso ajusta o seu caminho.'}
          </p>
          <ul className="mt-3 overflow-hidden rounded-card border border-line/80 bg-surface shadow-card [&>li+li]:border-t [&>li+li]:border-line/70">
            {practice.slice(0, PRACTICE_PREVIEW).map((item) => (
              <li key={item.id}>
                <Link to={`/estudar/${item.id}`} className="flex min-h-14 items-center gap-3 px-4 py-2.5 transition-colors hover:bg-white/[0.025]">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-body text-ink">{item.title}</span>
                    <span className="mt-0.5 flex items-center gap-2 text-label text-faint">
                      <TypeTag type={item.type} custom={item.custom} />
                      <span className="font-mono">{catalog.moduleById.get(item.moduleId)?.code}</span>
                    </span>
                  </span>
                  <ChevronRight size={16} className="shrink-0 text-faint" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
          {practice.length > PRACTICE_PREVIEW && (
            <p className="mt-2 px-1 text-label text-faint">E mais {practice.length - PRACTICE_PREVIEW} no material abaixo.</p>
          )}
        </section>
      )}

      {practiceOff && materials.fixacao.length + materials.embasamento.length > 0 && (
        <p className="mt-8 px-1 text-body-sm leading-relaxed text-faint">
          Exercícios do curso desligados para o que você já sabe.{' '}
          <Link to="/ponto-de-partida" className="text-mute underline underline-offset-2 hover:text-ink">
            Mudar no ponto de partida
          </Link>
        </p>
      )}

      <section className="mt-8" aria-labelledby="challenge-heading">
        <div className="flex items-center justify-between gap-3 px-1">
          <Eyebrow>
            <span id="challenge-heading">Desafios olímpicos · nível 3</span>
          </Eyebrow>
          <Link to="/treinar" className="-mr-2 inline-flex h-10 items-center gap-0.5 rounded-full px-2 text-body-sm text-mute hover:text-ink">
            Banco
            <ChevronRight size={15} aria-hidden />
          </Link>
        </div>
        {bank.status !== 'ready' ? <BankStatus /> : next ? (
          <Card className="mt-3 p-4" morphSource>
            <p data-testid="next-challenge-title" className="text-body-lg font-medium text-ink">{problemLabel(next.problem)}</p>
            <div className="mt-1.5">
              <DifficultyDots value={next.problem.difficulty} />
            </div>
            {next.attempts.length > 0 && <p className="mt-1 text-label text-faint">{next.attempts.length} tentativa(s) antes</p>}
            {next.problem.warning && <div className="mt-3"><ProblemWarning problem={next.problem} /></div>}
            {/* PR4a (D2): o desafio abre no espaço de resolução, com conferência, um só controle de solução e "Voltar à habilidade" */}
            <ButtonLink
              to={problemHref(next.problem.id, { from: 'habilidade', skillId: skill.id })}
              variant="secondary"
              className="mt-4 w-full"
              aria-label={`Resolver: ${problemLabel(next.problem)}`}
            >
              Resolver
              <ArrowRight size={16} aria-hidden />
            </ButtonLink>
          </Card>
        ) : (
          <p className="mt-3 rounded-2xl border border-dashed border-line px-4 py-4 text-body leading-relaxed text-faint">
            {!readyForChallenges(status.stage)
              ? knowsTheory
                ? // com a teoria conhecida, os problemas já entram na sessão, pela faixa de trabalho (plano D8 e D10)
                  `Os problemas desta habilidade entram na sessão de Hoje, pela faixa de trabalho${workBand ? ` (${BAND_LABEL[workBand]})` : ''}. Concluir o curso não é requisito para nenhum problema.`
                : `Os desafios entram no nível 3: depois do Embasamento indo bem${offered.length ? ` (${offered.length} cadastrados para esta habilidade)` : ''}.`
              : gap === 'blocked'
                ? `Há ${offered.length} desafio(s), mas eles pedem também: ${skillNames([...new Set(offered.flatMap((c) => c.missing))].filter((id) => id !== skill.id))}.`
                : gap === 'all-solved'
                  ? 'Você resolveu sozinho todos os desafios cadastrados desta habilidade.'
                  : 'Nenhum desafio cadastrado para esta habilidade. O Atlas não inventa problemas: cadastre um com fonte e link.'}
            {!readyForChallenges(status.stage) && knowsTheory && (
              <Link to="/" className="mt-2 block text-body-sm text-mute underline underline-offset-2 hover:text-ink">
                Ver a sessão de hoje
              </Link>
            )}
            {readyForChallenges(status.stage) && gap !== undefined && (
              <Link
                to={newProblemHref(skill.id)}
                onClick={(event) => {
                  // aqui no app: o Treinar entra no histórico e o painel de cadastro ganha a entrada própria por cima dele
                  // (o Voltar fecha o painel e fica no Treinar). Numa aba nova (ou com uma tecla), o endereço de sempre
                  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
                  event.preventDefault()
                  // o 2º clique de um clique (ou toque) duplo é o mesmo gesto
                  if (event.detail > 1) return
                  void openNewProblem(skill.id)
                }}
                className="mt-2 block text-body-sm text-mute underline underline-offset-2 hover:text-ink"
              >
                Cadastrar um desafio
              </Link>
            )}
          </p>
        )}
        <AttemptFollowUp />
        {attempted.length > 0 && (
          <ul className="mt-3 space-y-1 px-1" aria-label="Desafios já tentados">
            {attempted.map((c) => (
              <li key={c.problem.id} className="flex flex-wrap items-center justify-between gap-x-3">
                <span className="min-w-0 text-body-sm text-mute">
                  {problemLabel(c.problem)} <span className="text-faint">· {attemptLabel(c.attempts.at(-1)!)}</span>
                </span>
                <ProblemSolution problem={c.problem} />
                {/* o aviso de curadoria (erro conhecido da fonte) acompanha o registro e o link da solução, como no Banco */}
                {c.problem.warning && <div className="mt-1 w-full"><ProblemWarning problem={c.problem} /></div>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-8" aria-labelledby="bands-heading">
        <Eyebrow className="px-1">
          <span id="bands-heading">Evidência por faixa</span>
        </Eyebrow>
        <p className="mt-2 px-1 text-body-sm leading-relaxed text-faint">
          Uma faixa é conquistada com 3 problemas diferentes resolvidos sozinho, de 2 tipos ou fontes, em dias separados por uma semana. Com dica não conta.
        </p>
        <BandLadder evidence={view.evidence.get(skill.id)!} />
      </section>

      <section className="mt-8" aria-labelledby="evidence-heading">
        <Eyebrow className="px-1">
          <span id="evidence-heading">Como o Atlas sabe</span>
        </Eyebrow>
        <Card className="mt-3 divide-y divide-line/70 px-5">
          <Row label="Conhecimento declarado">
            {status.declared ? [DECLARED_SHORT[status.declared.level], day(status.declared.at)].filter(Boolean).join(' · ') : <span className="text-faint">Não declarado</span>}
          </Row>
          <Row label="Aulas do curso assistidas">
            {status.watched.total ? `${status.watched.done} de ${status.watched.total}` : <span className="text-faint">sem aula no curso</span>}
          </Row>
          <Row label="Prática feita">
            {status.fixacao.total || status.embasamento.total ? (
              <>
                {`Fixação ${status.fixacao.done}/${status.fixacao.total} · Embasamento ${status.embasamento.done}/${status.embasamento.total}`}
                {resultsLine && <span className="mt-0.5 block text-label text-faint">{resultsLine}</span>}
              </>
            ) : (
              <span className="text-faint">sem exercícios no curso</span>
            )}
          </Row>
          <Row label="Domínio demonstrado">
            {meaningLine || (
              <span className="text-faint">nenhum problema olímpico registrado</span>
            )}
          </Row>
          <div className="py-4">
            <p id="declare-heading" className="mb-2 text-body-sm text-faint">
              Como você se avalia hoje
            </p>
            <LevelPicker
              value={status.declared?.level}
              labelledBy="declare-heading"
              onChange={(level) => dispatch({ type: 'declareSkills', skillIds: [skill.id], level })}
            />
            <div className="mt-3 flex flex-wrap gap-2">
              <TogglePill
                pressed={status.difficulty}
                onClick={() => dispatch({ type: 'setSkillFlag', skillIds: [skill.id], flag: 'difficulty', value: !status.difficulty })}
              >
                Tenho dificuldade
              </TogglePill>
              <TogglePill
                pressed={status.deepen}
                onClick={() => dispatch({ type: 'setSkillFlag', skillIds: [skill.id], flag: 'deepen', value: !status.deepen })}
              >
                Quero aprofundar
              </TogglePill>
            </div>
          </div>
        </Card>
      </section>

      <section className="mt-8" aria-labelledby="goals-heading">
        <Eyebrow className="px-1">
          <span id="goals-heading">Objetivos</span>
        </Eyebrow>
        <ul className="mt-3 space-y-2 px-1">
          {skill.objectives.map((goal) => (
            <li key={goal} className="flex gap-3 text-body-lg leading-snug text-ink">
              <span className="mt-2 size-1.5 shrink-0 rounded-full bg-violet" aria-hidden />
              {goal}
            </li>
          ))}
        </ul>
        <p className="mt-4 px-1 text-body leading-relaxed text-mute">
          <span className="text-faint">Por que importa: </span>
          {skill.olympic}
        </p>
      </section>

      {(skill.prerequisites.length > 0 || unlocks.length > 0) && (
        <section className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2" aria-label="Pré-requisitos e desbloqueios">
          {skill.prerequisites.length > 0 && (
            <div>
              <Eyebrow className="px-1">Antes</Eyebrow>
              <ul className="mt-2">
                {skill.prerequisites.map((p) => {
                  const pre = skillById.get(p.skillId)!
                  const ok = isAvailable(view.status.get(p.skillId)!.stage)
                  return (
                    <li key={p.skillId}>
                      <Link to={`/habilidade/${pre.id}`} className="flex min-h-12 items-center gap-3 px-1 py-1.5">
                        <span className={cn('size-2 shrink-0 rounded-full', ok ? 'bg-violet' : 'border border-line')} aria-hidden />
                        <span className="min-w-0 flex-1">
                          <span className="block text-body text-ink">{pre.name}</span>
                          <span className="block text-label text-faint">{p.reason}</span>
                        </span>
                        <span className="sr-only">{ok ? 'disponível' : 'ainda não'}</span>
                        <ChevronRight size={16} className="shrink-0 text-faint" aria-hidden />
                      </Link>
                    </li>
                  )
                })}
              </ul>
            </div>
          )}
          {unlocks.length > 0 && (
            <div>
              <Eyebrow className="px-1">Libera</Eyebrow>
              <ul className="mt-2">
                {unlocks.map((next) => (
                  <li key={next.id}>
                    <Link to={`/habilidade/${next.id}`} className="flex min-h-11 items-center gap-3 px-1 py-1.5 text-body text-mute hover:text-ink">
                      <span className="min-w-0 flex-1">{next.name}</span>
                      <ChevronRight size={16} className="shrink-0 text-faint" aria-hidden />
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      <section className="mt-8" aria-labelledby="material-heading">
        <Eyebrow className="px-1">
          <span id="material-heading">Material do curso</span>
        </Eyebrow>
        {byModule.length > 0 ? (
          <ul className="mt-3 overflow-hidden rounded-card border border-line/80 bg-surface shadow-card">
            {byModule.map(({ module, lessons, fixacao, embasamento }, i) => (
              <li key={module.id} className={cn(i > 0 && 'border-t border-line/70')}>
                <Link to={`/trilha/${module.id}`} className="flex min-h-16 items-center gap-4 px-4 py-3 transition-colors hover:bg-white/[0.025]">
                  <span className="w-12 shrink-0 font-mono text-label text-faint">{module.code}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-body-lg text-ink">{module.title}</span>
                    <span className="mt-0.5 block text-label text-faint">
                      {[lessons && `${lessons} aulas`, fixacao && `Fixação ${fixacao}`, embasamento && `Embasamento ${embasamento}`].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  <ChevronRight size={18} className="shrink-0 text-faint" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 rounded-2xl border border-dashed border-line px-4 py-4 text-body text-faint">Sem material do curso no curso.</p>
        )}
        <p className="mt-3 px-1 text-label leading-relaxed text-faint">
          {skill.note ? `${skill.note} ` : ''}Vínculo com as aulas inferido pelo Atlas a partir dos títulos do curso.
        </p>
      </section>
    </Page>
  )
}
