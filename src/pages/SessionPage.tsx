import { ArrowLeft, ArrowRight, Check, ExternalLink, MonitorPlay, SearchX } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { StatusIcon, TypeTag } from '../components/StudyMeta'
import { toast } from '../components/Toast'
import { Button, ButtonLink, EmptyState, IconButton, Page, ScreenHeader, Toggle } from '../components/ui'
import { activityOf, LEVEL_LABEL } from '../curriculum/activities'
import { skillById } from '../curriculum/skills'
import { COURSE_REFERENCE } from '../data/courseCatalog'
import type { PracticeResult } from '../data/types'
import { cn } from '../lib/cn'
import { relativeDay } from '../lib/date'
import { courseLinkFor, type CourseLink } from '../lib/courseLink'
import { useEditing } from '../lib/keyboard'
import { hintNextPage } from '../lib/motion'
import { useGoBack } from '../lib/nav'
import { nextPendingIn, useCatalog } from '../state/catalog'
import { useSkills } from '../state/skills'
import { dispatch, getState, useAtlasState } from '../state/store'

const REVIEW_AFTER_DAYS = 3

const RESULTS: Array<[PracticeResult, string]> = [
  ['bem', 'Fui bem'],
  ['parcial', 'Em parte'],
  ['dificil', 'Difícil'],
]

/** Onde a aula acontece. Vira link só quando há um endereço confiável (Curso ou configuração). */
function CourseLinkCard({ link, detail }: { link?: CourseLink; detail: string }) {
  const content = (
    <>
      <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-raised text-violet-soft">
        <MonitorPlay size={20} aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-body-lg text-ink">{link ? link.label : 'Assista no curso'}</span>
        <span className="mt-0.5 block truncate text-body-sm text-faint">{link ? detail : `${detail} · sem link cadastrado`}</span>
      </span>
      {link && <ExternalLink size={18} className="shrink-0 text-mute" aria-hidden />}
    </>
  )
  const className = 'mt-8 flex items-center gap-4 rounded-2xl border border-line bg-surface p-4'
  return link ? (
    <a
      href={link.url}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(className, 'transition-colors hover:border-border-hover hover:bg-raised')}
    >
      {content}
      <span className="sr-only"> (abre em nova aba)</span>
    </a>
  ) : (
    <div className={className}>{content}</div>
  )
}

export default function SessionPage() {
  const { itemId = '' } = useParams()
  // a nota é estado local de uma atividade: trocar de atividade monta uma sessão nova
  return <StudySession key={itemId} itemId={itemId} />
}

function StudySession({ itemId }: { itemId: string }) {
  const state = useAtlasState()
  const catalog = useCatalog()
  const skills = useSkills()
  const navigate = useNavigate()

  const item = catalog.itemById.get(itemId)
  const activity = useMemo(() => (item ? activityOf(item, skills.skillsByItem) : undefined), [item, skills.skillsByItem])
  const module = item ? catalog.moduleById.get(item.moduleId) : undefined
  const goBack = useGoBack(module ? `/trilha/${module.id}` : '/aprender/biblioteca')

  const record = state.records[itemId]
  const status = record?.status ?? 'pending'
  const review = state.reviews.find((r) => r.itemId === itemId)
  const storedNotes = record?.notes ?? ''
  const [notes, setNotes] = useState(storedNotes)
  // escrevendo a nota num aparelho de toque, o rodapé fixo sai da frente do campo (volta ao terminar)
  const editing = useEditing()
  const doneHeading = useRef<HTMLParagraphElement>(null)
  const justCompleted = useRef(false)

  useEffect(() => {
    if (module) dispatch({ type: 'focusModule', moduleId: module.id })
  }, [module])

  // nota salva automaticamente, sem botão extra
  const latestNotes = useRef(notes)
  latestNotes.current = notes
  // só grava o que foi digitado nesta aba: sem edição local, nunca sobrescreve a nota salva
  const editedHere = useRef(false)

  // a nota mudou em outra aba e aqui não há nada pendente: mostra a versão salva
  useEffect(() => {
    if (!editedHere.current) setNotes(storedNotes)
  }, [storedNotes])

  const saveNotes = useCallback(() => {
    if (!item || !editedHere.current) return
    editedHere.current = false
    if (latestNotes.current !== (getState().records[item.id]?.notes ?? '')) {
      dispatch({ type: 'setNotes', itemId: item.id, notes: latestNotes.current })
    }
  }, [item])

  useEffect(() => {
    const timer = window.setTimeout(saveNotes, 400)
    return () => window.clearTimeout(timer)
  }, [notes, saveNotes])

  useEffect(() => saveNotes, [saveNotes])

  useEffect(() => {
    if (status === 'done' && justCompleted.current) {
      justCompleted.current = false
      doneHeading.current?.focus()
    }
  }, [status])

  if (!item || !module) {
    return (
      <Page>
        <EmptyState
          icon={<SearchX size={22} />}
          title="Atividade não encontrada"
          action={
            <ButtonLink to="/aprender/biblioteca" variant="secondary">
              Ir para a Biblioteca
            </ButtonLink>
          }
        />
      </Page>
    )
  }

  const items = catalog.itemsByModule.get(module.id) ?? []
  const index = items.indexOf(item)
  const done = status === 'done'
  const following = done ? nextPendingIn(state, items, index) : undefined

  const complete = () => {
    justCompleted.current = true
    dispatch({ type: 'setStatus', itemId: item.id, moduleId: module.id, status: 'done' })
  }

  const notYet = () => {
    const previous = getState().records[item.id]
    dispatch({ type: 'setStatus', itemId: item.id, moduleId: module.id, status: 'in_progress' })
    toast('Fica para depois', {
      label: 'Desfazer',
      onAction: () => dispatch({ type: 'revertStatus', itemId: item.id, previous }),
    })
    goBack()
  }

  return (
    <Page>
      {/* a tela inteira, sem sobra para rolar: o topo do AppShell (inset + respiro) fica de fora da altura mínima, e a
          coluna ocupa a reserva do fim da página (margem negativa na própria coluna: uma margem no rodapé, dentro dela,
          não reduziria a altura mínima). O rodapé fixo encosta no fim da tela (PR5b) */}
      <div className="-mb-[calc(env(safe-area-inset-bottom)+var(--spacing-page-end))] flex min-h-[calc(100dvh-env(safe-area-inset-top)-var(--spacing-safe-inset))] flex-col md:mb-0 md:min-h-0">
        <div className="flex h-12 items-center justify-between">
          <IconButton label="Voltar" onClick={goBack} className="-ml-3">
            <ArrowLeft size={22} />
          </IconButton>
          <Link
            to={`/trilha/${module.id}`}
            className="flex h-11 items-center rounded-full px-3 font-mono text-label text-faint transition-colors hover:text-mute"
          >
            {module.code}
            <span className="mx-1.5 text-line">·</span>
            <span className="tabular">
              {index + 1}/{items.length}
            </span>
          </Link>
          <span className="size-11" aria-hidden />
        </div>

        <ScreenHeader
          variant="detail"
          className="pt-8"
          eyebrow={
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <TypeTag type={item.type} custom={item.custom} />
              {activity?.practiceLevel && <span className="text-label text-violet-soft">{LEVEL_LABEL[activity.practiceLevel]}</span>}
            </span>
          }
          title={item.title}
          titleClassName="mt-3"
        >
          <p className="mt-2 text-body text-mute">
            {module.title}
            {item.questions && item.questions.length > 1 && <span className="text-faint"> · {item.questions.length} questões</span>}
          </p>
          {activity && activity.skillIds.length > 0 && (
            <p className="mt-2 text-body-sm text-faint">
              Treina:{' '}
              {activity.skillIds.map((id, i) => (
                <span key={id}>
                  {i > 0 && ', '}
                  <Link to={`/habilidade/${id}`} className="text-mute underline decoration-line underline-offset-2 hover:text-ink">
                    {skillById.get(id)?.name}
                  </Link>
                </span>
              ))}
            </p>
          )}
        </ScreenHeader>

        {done && (
          <section className="mt-8 rounded-card border border-violet/25 bg-violet/[0.07] p-4 pb-2" aria-labelledby="done-heading">
            <div className="flex items-center gap-3 px-1">
              <span className="animate-pop">
                <StatusIcon status="done" size={26} />
              </span>
              <p id="done-heading" ref={doneHeading} tabIndex={-1} className="text-body-lg font-medium text-ink outline-none">
                Concluída
              </p>
            </div>
            {activity?.practiceLevel && (
              <div className="mt-3 border-t border-violet/15 px-1 pb-1 pt-3">
                <p id="result-heading" className="text-body-sm text-mute">
                  Como foi? <span className="text-faint">Ajusta o seu caminho.</span>
                </p>
                <div role="radiogroup" aria-labelledby="result-heading" className="mt-2 grid grid-cols-3 gap-1.5">
                  {RESULTS.map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={record?.result === value}
                      onClick={() => dispatch({ type: 'setResult', itemId: item.id, result: record?.result === value ? null : value })}
                      className={cn(
                        'h-10 rounded-full border text-body-sm transition-colors',
                        record?.result === value ? 'border-violet bg-violet/20 text-ink' : 'border-border-control text-mute hover:text-ink',
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="mt-2 border-t border-violet/15 pt-1">
              <Toggle
                label="Comparei minha solução com a do professor"
                checked={!!record?.comparedWithTeacher}
                onChange={(value) => dispatch({ type: 'setCompared', itemId: item.id, value })}
              />
              <Toggle
                label="Revisar daqui a alguns dias"
                description={review ? `Na fila · ${relativeDay(review.dueAt)}` : `Volta na Revisão em ${REVIEW_AFTER_DAYS} dias`}
                checked={!!review}
                onChange={(value) =>
                  dispatch(
                    value
                      ? { type: 'scheduleReview', itemId: item.id, inDays: REVIEW_AFTER_DAYS }
                      : { type: 'cancelReview', itemId: item.id },
                  )
                }
              />
            </div>
          </section>
        )}

        <CourseLinkCard
          link={courseLinkFor(item, module)}
          detail={`${(item.reference ?? COURSE_REFERENCE).replace('Curso · ', '')} · ${module.code}`}
        />

        <label className="mt-6 block">
          <span className="mb-2 block text-body-sm text-mute">
            Nota <span className="text-faint">(opcional)</span>
          </span>
          <textarea
            value={notes}
            onChange={(e) => {
              editedHere.current = true
              setNotes(e.target.value)
            }}
            onBlur={saveNotes}
            rows={3}
            placeholder="Uma ideia, uma dúvida, onde travou…"
            className="block min-h-[96px] w-full resize-none rounded-2xl border border-border-control bg-surface p-4 text-body-lg leading-relaxed text-ink placeholder:text-faint focus:border-accent"
          />
        </label>

        {item.custom && (
          <button
            type="button"
            onClick={() => {
              dispatch({ type: 'removeItem', itemId: item.id })
              toast('Atividade removida')
              // de volta ao módulo, com a transição de voltar (lib/motion)
              hintNextPage('back')
              navigate(`/trilha/${module.id}`, { replace: true })
            }}
            className="mt-4 h-11 self-start rounded-full px-1 text-body-sm text-faint hover:text-mute"
          >
            Remover atividade
          </button>
        )}

        <div className="min-h-8 flex-1" />

        <div
          inert={editing}
          data-editing={editing || undefined}
          className={cn(
            'transition-[transform,translate,scale,opacity] duration-200 ease-out',
            editing && 'pointer-events-none translate-y-full opacity-0',
            'sticky bottom-0 -mx-5 bg-[linear-gradient(to_top,var(--color-bg)_72%,transparent)] px-5 pb-[calc(env(safe-area-inset-bottom)+var(--spacing-safe-inset))] pt-6',
            'md:static md:mx-0 md:bg-none md:px-0 md:pb-0',
          )}
        >
          {done ? (
            following ? (
              <Button
                variant="primary"
                size="lg"
                className="w-full"
                onClick={() => navigate(`/estudar/${following.id}`, { replace: true })}
                aria-label={`Próxima: ${following.title}`}
              >
                Próxima
                <ArrowRight size={18} aria-hidden />
              </Button>
            ) : (
              <ButtonLink to={`/trilha/${module.id}`} replace variant="primary" size="lg" className="w-full">
                <Check size={18} aria-hidden />
                Módulo em dia
              </ButtonLink>
            )
          ) : (
            <Button variant="primary" size="lg" className="w-full" onClick={complete}>
              <Check size={18} aria-hidden />
              Concluí
            </Button>
          )}
          <div className="mt-2 grid grid-cols-2 gap-2">
            <Button variant="secondary" onClick={notYet}>
              Ainda não
            </Button>
            <Button variant="ghost" onClick={goBack}>
              Voltar
            </Button>
          </div>
        </div>
      </div>
    </Page>
  )
}
