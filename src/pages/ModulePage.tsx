import { ArrowLeft, ArrowRight, Check, ChevronRight, ExternalLink, Inbox, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { AddItemSheet } from '../components/ModuleForms'
import { Sheet } from '../components/Sheet'
import { ORIGIN_META, ProgressStrip, STATUS_LABEL, StatusIcon, TYPE_META, TypeTag, typeMeta } from '../components/StudyMeta'
import { toast } from '../components/Toast'
import { Button, ButtonLink, EmptyState, IconButton, ListRow, Page, ScreenHeader } from '../components/ui'
import type { Module, ModuleOrigin, StudyItem, StudyItemType } from '../data/types'
import { cn } from '../lib/cn'
import { courseLinkFor } from '../lib/courseLink'
import { useGoBack } from '../lib/nav'
import { plural } from '../lib/text'
import { remember, useRecalled } from '../lib/viewMemory'
import { nextPendingIn, progressOf, statusOf, useCatalog } from '../state/catalog'
import { dispatch, getState, useAtlasState } from '../state/store'
import NotFoundPage from './NotFoundPage'

type Filter = StudyItemType | 'all'

/** Pré-requisitos com a origem: indicados no curso ou deduzidos pelo Atlas. */
function Prerequisites({ module, codeOf }: { module: Module; codeOf: (id: string) => string | undefined }) {
  const info = module.prerequisiteInfo ?? module.prerequisites.map((moduleId) => ({ moduleId, source: 'course' as const, reason: '' }))
  if (!info.length) return null
  const list = (source: 'course' | 'inferred') => {
    const codes = info.filter((p) => p.source === source).map((p) => codeOf(p.moduleId)).filter(Boolean) as string[]
    // os 4 módulos básicos aparecem como intervalo
    return codes.length === 4 && codes.join() === 'MOD-1,MOD-8,MOD-9,MOD-10' ? ['MOD-1–MOD-10'] : codes
  }
  const fromCourse = list('course')
  const inferred = list('inferred')
  const reasons = info.filter((p) => p.source === 'inferred').map((p) => `${codeOf(p.moduleId)}: ${p.reason}`)
  return (
    <p className="mt-2 text-body-sm leading-relaxed text-faint" title={reasons.join('\n') || undefined}>
      Antes:{' '}
      {fromCourse.length > 0 && <span className="text-mute">{fromCourse.join(', ')}</span>}
      {fromCourse.length > 0 && ' (no curso)'}
      {fromCourse.length > 0 && inferred.length > 0 && ' · '}
      {inferred.length > 0 && <span className="text-mute">{inferred.join(', ')}</span>}
      {inferred.length > 0 && ' (dedução do Atlas)'}
    </p>
  )
}

export default function ModulePage() {
  // um módulo, um estado: abrir outro módulo (um pré-requisito, por exemplo) recomeça a tela
  const { moduleId = '' } = useParams()
  return <ModuleContent key={moduleId} moduleId={moduleId} />
}

function ModuleContent({ moduleId }: { moduleId: string }) {
  const state = useAtlasState()
  const catalog = useCatalog()
  const goBack = useGoBack('/aprender/biblioteca')
  // o filtro volta como estava quando você volta de uma atividade deste módulo; aberto de novo, começa em "Tudo"
  const memoryKey = `aprender.modulo.${moduleId}.filtro`
  const [filter, setFilter] = useState<Filter>(useRecalled<Filter>(memoryKey, 'all'))
  useEffect(() => remember(memoryKey, filter), [memoryKey, filter])
  const [originOpen, setOriginOpen] = useState(false)
  const [adding, setAdding] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const module = catalog.moduleById.get(moduleId)
  if (!module) return <NotFoundPage />

  const items = catalog.itemsByModule.get(module.id) ?? []
  const link = courseLinkFor(undefined, module)
  const progress = progressOf(state, items)
  const next = nextPendingIn(state, items)
  const area = catalog.areas.find((a) => a.id === module.areaId)
  const types = (Object.keys(TYPE_META) as StudyItemType[]).filter((t) => items.some((i) => i.type === t))
  // um filtro guardado cujo tipo não existe mais no módulo vale como "Tudo"
  const shown: Filter = filter !== 'all' && types.includes(filter) ? filter : 'all'
  const visible = shown === 'all' ? items : items.filter((i) => i.type === shown)

  const toggle = (item: StudyItem) => {
    const previous = getState().records[item.id]
    const done = statusOf(state, item.id) === 'done'
    dispatch({ type: 'setStatus', itemId: item.id, moduleId: module.id, status: done ? 'pending' : 'done' })
    toast(done ? 'Desmarcada' : 'Concluída', {
      label: 'Desfazer',
      onAction: () => dispatch({ type: 'revertStatus', itemId: item.id, previous }),
    })
  }

  return (
    <Page>
      <div className="flex h-12 items-center justify-between">
        <IconButton label="Voltar" onClick={goBack} className="-ml-3">
          <ArrowLeft size={22} />
        </IconButton>
        <div className="flex items-center gap-2">
          {link && (
            <a
              href={link.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line px-3.5 text-label font-medium text-mute transition-colors hover:text-ink"
              aria-label={`${link.label} (abre em nova aba)`}
            >
              {link.scope === 'module' ? 'Materiais' : 'Curso'}
              <ExternalLink size={13} aria-hidden />
            </a>
          )}
          <button
            type="button"
            onClick={() => setOriginOpen(true)}
            className={cn(
              'inline-flex h-9 items-center gap-2 rounded-full border px-3.5 text-label font-medium transition-colors',
              module.origin === 'course' ? 'border-border-control text-mute hover:text-ink' : 'border-blue/40 text-blue-soft',
            )}
            aria-label={`Origem: ${ORIGIN_META[module.origin].label}. Alterar`}
          >
            {ORIGIN_META[module.origin].short}
          </button>
        </div>
      </div>

      <ScreenHeader
        variant="detail"
        className="pt-5"
        eyebrow={
          <p className="font-mono text-body-sm text-violet-soft">
            {module.code}
            {area && <span className="font-sans text-faint"> · {area.name}</span>}
          </p>
        }
        title={module.title}
        titleClassName="mt-2"
      >
        {items.length > 0 && (
          <p className="mt-2 text-body text-mute">
            {plural(items.length, 'atividade', 'atividades')}
            {progress.hasData && (
              <span className="text-faint"> · {plural(progress.done, 'concluída', 'concluídas')}</span>
            )}
          </p>
        )}
        <Prerequisites module={module} codeOf={(id) => catalog.moduleById.get(id)?.code} />
      </ScreenHeader>

      {items.length > 0 && (
        <>
          <ProgressStrip statuses={items.map((i) => statusOf(state, i.id))} className="mt-6" />
          {next ? (
            <ButtonLink
              to={`/estudar/${next.id}`}
              variant="primary"
              size="lg"
              className="mt-6 w-full"
              aria-label={`${progress.hasData ? 'Continuar' : 'Começar'}: ${next.title}`}
            >
              {progress.hasData ? 'Continuar' : 'Começar'}
              <ArrowRight size={18} aria-hidden />
            </ButtonLink>
          ) : (
            <div className="mt-6 flex h-[52px] items-center justify-center gap-2 rounded-full border border-violet/30 bg-violet/10 text-body-lg text-violet-soft">
              <Check size={18} aria-hidden />
              Tudo concluído
            </div>
          )}

          {types.length > 1 && (
            <div className="no-scrollbar -mx-5 mt-8 flex gap-2 overflow-x-auto px-5 md:mx-0 md:px-0" role="group" aria-label="Filtrar">
              {(['all', ...types] as Filter[]).map((t) => {
                const count = t === 'all' ? items.length : items.filter((i) => i.type === t).length
                return (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={shown === t}
                    onClick={() => setFilter(t)}
                    className={cn(
                      'inline-flex h-9 shrink-0 items-center gap-2 rounded-full border px-3.5 text-body-sm transition-colors',
                      shown === t ? 'border-transparent bg-raised text-ink' : 'border-line text-faint hover:text-mute',
                    )}
                  >
                    {t === 'all' ? 'Tudo' : typeMeta(t, module.custom).plural}
                    <span className="font-mono text-caption-lg text-faint tabular">{count}</span>
                  </button>
                )
              })}
            </div>
          )}

          <ul className={cn('overflow-hidden rounded-card border border-line/80 bg-surface shadow-card', types.length > 1 ? 'mt-4' : 'mt-8')}>
            {visible.map((item, i) => {
              const status = statusOf(state, item.id)
              const isNext = item === next
              return (
                <ListRow key={item.id} divided={i > 0} className="flex items-center">
                  <button
                    type="button"
                    onClick={() => toggle(item)}
                    aria-pressed={status === 'done'}
                    aria-label={`${item.title}: ${STATUS_LABEL[status]}. ${status === 'done' ? 'Desmarcar' : 'Marcar como concluída'}`}
                    className="flex size-[60px] shrink-0 items-center justify-center transition-transform active:scale-90"
                  >
                    <StatusIcon status={status} />
                  </button>
                  <Link
                    to={`/estudar/${item.id}`}
                    className="flex min-h-[60px] min-w-0 flex-1 items-center gap-3 py-2.5 pr-3 transition-colors hover:bg-white/[0.02]"
                  >
                    <span className="min-w-0 flex-1">
                      <span className={cn('block text-body-lg leading-snug', status === 'done' ? 'text-mute' : 'text-ink')}>
                        {item.title}
                      </span>
                      <span className="mt-0.5 flex items-center gap-2">
                        <TypeTag type={item.type} custom={item.custom} />
                        {item.questions && item.questions.length > 1 && (
                          <span className="text-label text-faint">{item.questions.length} questões</span>
                        )}
                        {isNext && <span className="text-label font-medium text-violet-soft">próxima</span>}
                      </span>
                    </span>
                    <ChevronRight size={18} className="shrink-0 text-faint" aria-hidden />
                  </Link>
                </ListRow>
              )
            })}
          </ul>
        </>
      )}

      {items.length === 0 ? (
        <EmptyState
          icon={<Inbox size={22} />}
          title="Sem atividades ainda"
          text={module.custom ? 'Adicione as aulas deste módulo.' : 'As aulas deste módulo ainda serão importadas do curso.'}
          action={
            <Button variant="secondary" onClick={() => setAdding(true)}>
              <Plus size={18} aria-hidden />
              Adicionar atividade
            </Button>
          }
        />
      ) : (
        <Button variant="ghost" className="mt-3 w-full" onClick={() => setAdding(true)}>
          <Plus size={18} aria-hidden />
          Adicionar atividade
        </Button>
      )}

      {!module.custom && module.coursePage && (
        <p className="mt-8 text-center text-label text-faint">
          Do curso, a partir da p. {module.coursePage} · tempos são estimativas do cronograma
        </p>
      )}

      {module.custom && (
        <div className="mt-10 flex justify-center">
          {confirmDelete ? (
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
                Cancelar
              </Button>
              <Button
                variant="secondary"
                className="border-danger-border text-danger"
                onClick={() => {
                  dispatch({ type: 'removeModule', moduleId: module.id })
                  goBack()
                  toast('Módulo excluído')
                }}
              >
                Excluir módulo
              </Button>
            </div>
          ) : (
            <Button variant="ghost" className="text-faint" onClick={() => setConfirmDelete(true)}>
              Excluir módulo
            </Button>
          )}
        </div>
      )}

      <AddItemSheet open={adding} onClose={() => setAdding(false)} moduleId={module.id} />

      <Sheet open={originOpen} onClose={() => setOriginOpen(false)} title="Origem do módulo">
        <div className="space-y-2 pt-1" role="radiogroup" aria-label="Origem do módulo">
          {(Object.keys(ORIGIN_META) as ModuleOrigin[]).map((origin, i) => {
            const selected = module.origin === origin
            return (
              <button
                key={origin}
                type="button"
                role="radio"
                aria-checked={selected}
                data-autofocus={i === 0 ? true : undefined}
                onClick={() => {
                  dispatch({ type: 'setModuleOrigin', moduleId: module.id, origin })
                  setOriginOpen(false)
                }}
                className={cn(
                  'flex w-full items-center gap-4 rounded-2xl border px-4 py-3.5 text-left transition-colors',
                  selected ? 'border-violet/60 bg-violet/10' : 'border-line hover:bg-white/[0.03]',
                )}
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-body-lg text-ink">{ORIGIN_META[origin].label}</span>
                  <span className="mt-0.5 block text-body-sm text-faint">{ORIGIN_META[origin].hint}</span>
                </span>
                {selected && <Check size={18} className="shrink-0 text-violet-soft" aria-hidden />}
              </button>
            )
          })}
        </div>
      </Sheet>
    </Page>
  )
}
