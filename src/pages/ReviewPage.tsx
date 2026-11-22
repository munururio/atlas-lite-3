import { ArrowLeft, Check, Eye, LifeBuoy, RotateCcw } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { TypeTag } from '../components/StudyMeta'
import { toast } from '../components/Toast'
import { Button, Card, EmptyState, IconButton, ListRow, Page, ScreenHeader, Section } from '../components/ui'
import { demoReviewItemIds } from '../data/courseCatalog'
import type { Review, ReviewResult } from '../data/types'
import { relativeDay } from '../lib/date'
import { useGoBack } from '../lib/nav'
import { splitReviews, useCatalog } from '../state/catalog'
import { REVIEW_INTERVAL_DAYS, dispatch, useAtlasState } from '../state/store'

const QUEUE_PREVIEW = 5

export default function ReviewPage() {
  const state = useAtlasState()
  const catalog = useCatalog()
  const goBack = useGoBack('/aprender')
  const { due, upcoming } = splitReviews(state, catalog)
  const [selectedId, setSelectedId] = useState<string>()
  // vindo do plano (?item=…): abre aquela revisão, mesmo antes do vencimento
  const [params, setParams] = useSearchParams()
  const requestedItem = params.get('item')
  const all = [...due, ...upcoming]

  const current =
    all.find((r) => r.id === selectedId) ?? (requestedItem ? all.find((r) => r.itemId === requestedItem) : undefined) ?? due[0]
  const queue = due.filter((r) => r !== current)
  const later = upcoming.filter((r) => r !== current)
  const hasDemo = state.reviews.some((r) => r.demo)

  const answer = (review: Review, result: ReviewResult) => {
    dispatch({ type: 'answerReview', reviewId: review.id, result })
    setSelectedId(undefined)
    if (requestedItem) setParams({}, { replace: true })
    const days = REVIEW_INTERVAL_DAYS[result]
    toast(`Volta em ${days} dias`, { label: 'Desfazer', onAction: () => dispatch({ type: 'revertReview', previous: review }) })
  }

  const loadDemo = () => {
    dispatch({ type: 'loadDemoReviews', itemIds: demoReviewItemIds })
    toast('Exemplos de demonstração adicionados')
  }

  const titleOf = (review: Review) => {
    const item = catalog.itemById.get(review.itemId)
    const module = item && catalog.moduleById.get(item.moduleId)
    return { item, module }
  }

  return (
    <Page>
      <div className="flex h-12 items-center">
        <IconButton label="Voltar" onClick={goBack} className="-ml-3">
          <ArrowLeft size={22} aria-hidden />
        </IconButton>
      </div>

      <ScreenHeader
        title="Revisão"
        aside={
          due.length > 0 && (
            <span className="font-mono text-body-sm text-faint tabular" aria-label={`${due.length} para hoje`}>
              {String(due.length).padStart(2, '0')}
            </span>
          )
        }
      />

      {current ? (
        <ReviewCard key={current.id} review={current} onAnswer={answer} early={!due.includes(current)} />
      ) : (
        <EmptyState
          icon={upcoming.length ? <Check size={22} /> : <RotateCcw size={22} />}
          title={upcoming.length ? 'Em dia por hoje' : 'Nada para revisar'}
          text={
            upcoming.length
              ? `Próxima revisão ${relativeDay(upcoming[0].dueAt)}.`
              : 'Ao concluir uma atividade, marque para revisar depois.'
          }
          action={
            !hasDemo && (
              <Button variant="secondary" onClick={loadDemo}>
                Carregar exemplos
              </Button>
            )
          }
        />
      )}

      {queue.length > 0 && (
        <Section className="mt-10" heading={{ id: 'queue-heading', title: 'Na fila', className: 'mb-3 px-1' }}>
          <ul className="overflow-hidden rounded-card border border-line/80 bg-surface">
            {queue.slice(0, QUEUE_PREVIEW).map((review, i) => {
              const { item, module } = titleOf(review)
              if (!item || !module) return null
              return (
                <ListRow key={review.id} divided={i > 0}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(review.id)}
                    className="flex min-h-14 w-full items-center gap-4 px-4 py-2.5 text-left transition-colors hover:bg-white/[0.025]"
                  >
                    <span className="w-12 shrink-0 font-mono text-label text-faint">{module.code}</span>
                    <span className="min-w-0 flex-1 truncate text-body-lg text-ink">{item.title}</span>
                  </button>
                </ListRow>
              )
            })}
          </ul>
          {queue.length > QUEUE_PREVIEW && (
            <p className="mt-3 px-1 text-body-sm text-faint">+{queue.length - QUEUE_PREVIEW} depois destas</p>
          )}
        </Section>
      )}

      {later.length > 0 && (
        <Section className="mt-10" heading={{ id: 'upcoming-heading', title: 'Próximas', className: 'mb-3 px-1' }}>
          <ul className="space-y-1">
            {later.slice(0, QUEUE_PREVIEW).map((review) => {
              const { item, module } = titleOf(review)
              if (!item || !module) return null
              return (
                <li key={review.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(review.id)}
                    aria-label={`Revisar antes: ${item.title}, vence ${relativeDay(review.dueAt)}`}
                    className="flex min-h-11 w-full items-center gap-4 rounded-xl px-1 text-left text-body transition-colors hover:bg-white/[0.025]"
                  >
                    <span className="w-12 shrink-0 font-mono text-label text-faint">{module.code}</span>
                    <span className="min-w-0 flex-1 truncate text-mute">{item.title}</span>
                    <span className="shrink-0 text-body-sm text-faint">{relativeDay(review.dueAt)}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </Section>
      )}

      {hasDemo && <p className="mt-10 text-center text-label text-faint">Demonstração · intervalos fixos de 2 e 7 dias</p>}
    </Page>
  )
}

function ReviewCard({
  review,
  onAnswer,
  early,
}: {
  review: Review
  onAnswer: (review: Review, result: ReviewResult) => void
  /** aberta antes do vencimento (pelo plano ou pela lista) */
  early: boolean
}) {
  const state = useAtlasState()
  const catalog = useCatalog()
  const item = catalog.itemById.get(review.itemId)
  const module = item && catalog.moduleById.get(item.moduleId)
  if (!item || !module) return null
  const notes = state.records[item.id]?.notes

  return (
    <Card className="animate-rise p-5">
      <div className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-2">
          <span className="font-mono text-label text-violet-soft">{module.code}</span>
          <TypeTag type={item.type} custom={item.custom} />
        </span>
        {review.demo && <span className="rounded-full border border-blue/30 px-2 py-0.5 text-caption-lg text-blue-soft">demo</span>}
        {early && !review.demo && <span className="text-label text-faint">adiantada · vence {relativeDay(review.dueAt)}</span>}
      </div>

      <Link to={`/estudar/${item.id}`} className="mt-4 block">
        <p className="font-display text-[length:calc(var(--text-heading-sm)+2px)] font-bold leading-snug tracking-[-0.01em] text-ink">{item.title}</p>
        <p className="mt-1 text-body text-faint">{module.title}</p>
      </Link>

      <p className="mt-5 text-body text-mute">Refaça sem olhar. Depois, diga como foi.</p>

      {notes && (
        <p className="mt-4 border-l-2 border-violet/40 pl-3 text-body leading-relaxed text-mute">{notes}</p>
      )}

      {review.solutionViewed && (
        <div className="mt-4 animate-rise rounded-2xl border border-line bg-raised p-4">
          <p className="text-body text-ink">A resolução está na aula</p>
          <p className="mt-1 text-body-sm text-faint">
            Curso · {module.code} · {item.title}
          </p>
        </div>
      )}

      <div className="mt-6 grid grid-cols-1 gap-2 min-[380px]:grid-cols-2">
        <Button variant="secondary" onClick={() => onAnswer(review, 'solo')}>
          <Check size={17} className="text-violet-soft" aria-hidden />
          Refiz sozinho
        </Button>
        <Button variant="secondary" onClick={() => onAnswer(review, 'helped')}>
          <LifeBuoy size={17} className="text-blue-soft" aria-hidden />
          Precisei de ajuda
        </Button>
      </div>
      {!review.solutionViewed && (
        <Button
          variant="ghost"
          className="mt-2 w-full"
          onClick={() => dispatch({ type: 'revealSolution', reviewId: review.id })}
        >
          <Eye size={17} aria-hidden />
          Ver solução
        </Button>
      )}
    </Card>
  )
}
