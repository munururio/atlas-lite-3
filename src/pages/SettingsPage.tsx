import { ArrowLeft, ChevronRight } from 'lucide-react'
import { useEffect } from 'react'
import { useLocation } from 'react-router'
import { BackupSettings } from '../components/BackupSettings'
import { DataSettings } from '../components/DataSettings'
import { PrepSettings, StudyTimeSettings } from '../components/PrepSettings'
import { MobileSecondaryNav } from '../components/SecondaryNav'
import { ButtonLink, IconButton, Page, ScreenHeader } from '../components/ui'
import { useGoBack } from '../lib/nav'

export default function SettingsPage() {
  const goBack = useGoBack('/')
  const { hash } = useLocation()

  useEffect(() => {
    if (hash === '#preparacao') document.getElementById('preparacao')?.focus()
  }, [hash])

  return (
    <Page>
      <header className="flex h-12 items-center justify-between">
        <IconButton label="Voltar" onClick={goBack} className="-ml-3">
          <ArrowLeft size={22} aria-hidden />
        </IconButton>
        <MobileSecondaryNav />
      </header>
      <ScreenHeader title="Configurações" />
      <div className="space-y-8">
        <PrepSettings />
        <StudyTimeSettings />
        <section aria-labelledby="data-heading" className="space-y-4">
          <h2 id="data-heading" className="px-1 font-display text-heading-sm font-bold text-ink">Seus dados</h2>
          <BackupSettings />
          <DataSettings />
        </section>
        <ButtonLink to="/ponto-de-partida" variant="secondary">
          Ponto de partida
          <ChevronRight size={16} aria-hidden />
        </ButtonLink>
      </div>
    </Page>
  )
}
