import { useSearchParams } from 'react-router'
import { BankBoundary } from '../components/BankBoundary'
import { RoadmapView } from '../components/RoadmapView'
import { MobileSecondaryNav } from '../components/SecondaryNav'
import { SkillsOverview } from '../components/SkillsOverview'
import { ButtonLink, Page, ScreenHeader, SegmentedControl } from '../components/ui'
import { splitReviews, useCatalog } from '../state/catalog'
import { useAtlasState } from '../state/store'

const views = [
  { value: 'caminho', label: 'Caminho' },
  { value: 'habilidades', label: 'Habilidades' },
] as const

export default function TrailPage() {
  const state = useAtlasState()
  const catalog = useCatalog()
  const due = splitReviews(state, catalog).due.length
  const [params, setParams] = useSearchParams()
  const view = params.get('ver') === 'habilidades' ? 'habilidades' : 'caminho'

  const changeView = (value: (typeof views)[number]['value']) => {
    const next = new URLSearchParams(params)
    if (value === 'caminho') next.delete('ver')
    else next.set('ver', value)
    setParams(next, { replace: true })
  }

  return (
    <Page width="wide">
      {/* o lugar do acesso secundário na mesma altura das outras abas (rodada 4): lá ele fica numa linha de 48 px no topo
          (centrado: 2 px abaixo dela); aqui, na linha do título, com 8 px de respiro acima — 6 px mais baixo. Sobe os
          6 px pelo layout (`top`, que entra no offsetTop que o acesso persistente lê), sem mexer no título */}
      <ScreenHeader title="Aprender" aside={<MobileSecondaryNav className="relative -top-1.5" />} />

      <SegmentedControl label="Ver Aprender por" options={views} value={view} onChange={changeView} />

      <div className="mt-3 flex flex-wrap gap-2">
        <ButtonLink to="/aprender/biblioteca">Biblioteca</ButtonLink>
        <ButtonLink to="/revisao">
          Revisões
          {due > 0 && (
            <>
              <span className="size-2 rounded-full bg-accent-soft" aria-hidden />
              <span className="sr-only">, {due} {due === 1 ? 'pendente' : 'pendentes'}</span>
            </>
          )}
        </ButtonLink>
      </div>

      <BankBoundary>
        {view === 'caminho' ? <RoadmapView /> : <SkillsOverview />}
      </BankBoundary>
    </Page>
  )
}
