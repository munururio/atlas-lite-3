import { Compass } from 'lucide-react'
import { ButtonLink, EmptyState, Page } from '../components/ui'

export default function NotFoundPage() {
  return (
    <Page>
      <EmptyState
        icon={<Compass size={22} />}
        title="Página não encontrada"
        action={
          <ButtonLink to="/" variant="secondary">
            Voltar para Hoje
          </ButtonLink>
        }
      />
    </Page>
  )
}
