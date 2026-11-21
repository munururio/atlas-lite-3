import { BankBoundary } from '../components/BankBoundary'
import { ChevronRight, Plus, Search, SearchX, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { NewModuleSheet } from '../components/ModuleForms'
import { RoadmapView } from '../components/RoadmapView'
import { SkillsOverview } from '../components/SkillsOverview'
import { ORIGIN_META } from '../components/StudyMeta'
import { Button, EmptyState, IconButton, ListRow, Page, ScreenHeader, SegmentedControl } from '../components/ui'
import type { Module, StudyItem } from '../data/types'
import { COURSE_SOURCE } from '../data/courseCatalog'
import { normalize } from '../lib/text'
import { progressOf, useCatalog } from '../state/catalog'
import { useAtlasState } from '../state/store'

interface Match {
  module: Module
  /** atividade que casou com a busca, quando o módulo em si não casou */
  via?: StudyItem
}

const views = [
  { value: 'caminho', label: 'Caminho' },
  { value: 'habilidades', label: 'Habilidades' },
  { value: 'materiais', label: 'Materiais do curso' },
] as const

export default function TrailPage() {
  const state = useAtlasState()
  const catalog = useCatalog()
  const [query, setQuery] = useState('')
  const [creating, setCreating] = useState(false)
  const [params, setParams] = useSearchParams()
  const requested = params.get('ver')
  const view = requested === 'materiais' || requested === 'habilidades' ? requested : 'caminho'

  const groups = useMemo(() => {
    const q = normalize(query)
    const matches: Match[] = []
    for (const module of catalog.modules) {
      if (!q || normalize(`${module.code} ${module.title}`).includes(q)) {
        matches.push({ module })
        continue
      }
      const via = catalog.itemsByModule.get(module.id)?.find((item) => normalize(item.title).includes(q))
      if (via) matches.push({ module, via })
    }
    return catalog.areas
      .map((area) => ({ area, matches: matches.filter((m) => m.module.areaId === area.id) }))
      .filter((group) => group.matches.length > 0)
  }, [catalog, query])

  return (
    <Page width="wide">
      <ScreenHeader
        title="Trilha"
        aside={
          view === 'materiais' && (
            <IconButton label="Novo módulo" onClick={() => setCreating(true)} className="border border-line">
              <Plus size={20} />
            </IconButton>
          )
        }
      />

      <SegmentedControl
        label="Ver a Trilha por"
        options={views}
        value={view}
        onChange={(value) => setParams(value === 'caminho' ? {} : { ver: value }, { replace: true })}
      />

      {view === 'caminho' ? (
        <BankBoundary><RoadmapView /></BankBoundary>
      ) : view === 'habilidades' ? (
        <BankBoundary><SkillsOverview /></BankBoundary>
      ) : (
        <div className="mt-6">
          <label className="relative block md:max-w-[460px]">
            <span className="sr-only">Buscar módulo ou aula</span>
            <Search size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-faint" aria-hidden />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar módulo ou aula"
              autoComplete="off"
              enterKeyHint="search"
              className="h-12 w-full rounded-2xl border border-border-control bg-surface pl-11 pr-11 text-body-lg text-ink placeholder:text-faint focus:border-accent [&::-webkit-search-cancel-button]:hidden"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Limpar busca"
                className="absolute right-1 top-1/2 flex size-10 -translate-y-1/2 items-center justify-center rounded-full text-faint hover:text-ink"
              >
                <X size={18} />
              </button>
            )}
          </label>

          {groups.length === 0 ? (
            <EmptyState
              icon={<SearchX size={22} />}
              title="Nada encontrado"
              text={`Nenhum módulo ou aula com “${query}”.`}
              action={
                <Button variant="secondary" onClick={() => setQuery('')}>
                  Limpar busca
                </Button>
              }
            />
          ) : (
            <div className="mt-8 grid grid-cols-1 items-start gap-x-6 gap-y-8 lg:grid-cols-2">
              {groups.map(({ area, matches }) => (
                <section key={area.id} aria-labelledby={`area-${area.id}`}>
                  <div className="mb-3 flex items-baseline justify-between px-1">
                    <h2 id={`area-${area.id}`} className="text-body-sm font-medium text-mute">
                      {area.name}
                    </h2>
                    <span className="font-mono text-label text-faint tabular">{String(matches.length).padStart(2, '0')}</span>
                  </div>
                  <ul className="overflow-hidden rounded-card border border-line/80 bg-surface shadow-card">
                    {matches.map(({ module, via }, i) => {
                      const items = catalog.itemsByModule.get(module.id) ?? []
                      const progress = progressOf(state, items)
                      return (
                        <ListRow key={module.id} divided={i > 0}>
                          <Link
                            to={`/trilha/${module.id}`}
                            className="flex min-h-[68px] items-center gap-4 px-4 py-3 transition-colors hover:bg-white/[0.025] active:bg-white/[0.04]"
                          >
                            <span className="w-12 shrink-0 font-mono text-label text-faint">{module.code}</span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-body-lg text-ink">{module.title}</span>
                              {via ? (
                                <span className="mt-0.5 block truncate text-body-sm text-violet-soft">{via.title}</span>
                              ) : module.origin !== 'course' ? (
                                <span className="mt-0.5 block text-label text-blue-soft">{ORIGIN_META[module.origin].short}</span>
                              ) : null}
                              {progress.hasData && (
                                <span className="mt-2 block h-[3px] overflow-hidden rounded-full bg-line" aria-hidden>
                                  <span
                                    className="block h-full rounded-full bg-(image:--gradient-progress)"
                                    style={{ width: `${(progress.done / progress.total) * 100}%` }}
                                  />
                                </span>
                              )}
                            </span>
                            <span className="shrink-0 font-mono text-label text-faint tabular">
                              {items.length === 0 ? '—' : progress.hasData ? `${progress.done}/${progress.total}` : items.length}
                              <span className="sr-only">
                                {items.length === 0 ? ' sem atividades' : progress.hasData ? ' concluídas' : ' atividades'}
                              </span>
                            </span>
                            <ChevronRight size={18} className="-mr-1 shrink-0 text-faint" aria-hidden />
                          </Link>
                        </ListRow>
                      )
                    })}
                  </ul>
                </section>
              ))}
            </div>
          )}

          <p className="mt-10 text-center text-label text-faint">
            Títulos e ordem do seu curso ({COURSE_SOURCE.pages} páginas) · o guia não é o catálogo inteiro do curso
          </p>
        </div>
      )}

      <NewModuleSheet open={creating} onClose={() => setCreating(false)} />
    </Page>
  )
}
