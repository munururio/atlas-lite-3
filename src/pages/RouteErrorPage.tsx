import { Button, ButtonLink, Card, Page } from '../components/ui'

export default function RouteErrorPage() {
  return (
    <main className="px-5 pt-12">
      <Page>
        <Card className="p-6">
          <div role="alert">
            <h1 className="font-display text-lg font-medium text-ink">Falha ao carregar a tela</h1>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            {/* Um novo documento permite tentar o mesmo import lazy de novo. */}
            <Button variant="primary" onClick={() => window.location.reload()}>
              Tentar de novo
            </Button>
            <ButtonLink to="/">Voltar a Hoje</ButtonLink>
          </div>
        </Card>
      </Page>
    </main>
  )
}
