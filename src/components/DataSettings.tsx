import { useState } from 'react'
import { catalogItems, catalogModules } from '../data/courseCatalog'
import { clearAllDrafts } from '../lib/answerDraft'
import { dispatch } from '../state/store'
import { Sheet } from './Sheet'
import { toast } from './Toast'
import { Button, Card } from './ui'

export function DataSettings() {
  const [dialog, setDialog] = useState<'about' | 'reset' | null>(null)
  const close = () => setDialog(null)

  return (
    <>
      <Card className="grid gap-2 px-4 py-3.5 sm:grid-cols-2">
        <Button variant="secondary" onClick={() => setDialog('about')}>
          Sobre os dados
        </Button>
        <Button variant="secondary" className="text-danger!" onClick={() => setDialog('reset')}>
          Apagar progresso de matemática
        </Button>
      </Card>

      <Sheet open={dialog === 'about'} onClose={close} title="Sobre os dados">
        <div className="space-y-3 pb-2 text-body-lg leading-relaxed text-mute">
          <p>
            A trilha vem do seu curso: {catalogModules.length} módulos e {catalogItems.length} atividades, com os títulos e
            a ordem do material. O curso não é o catálogo inteiro do curso.
          </p>
          <p>
            Tempos são estimativas: o tempo de cada dia do cronograma original divididas pelas atividades daquele dia.
            Não são a duração real das aulas.
          </p>
          <p>Nenhum progresso vem pronto. O que você marcar fica só neste navegador.</p>
          <p>Apagar o progresso de matemática não mexe na agenda de provas.</p>
        </div>
      </Sheet>

      <Sheet open={dialog === 'reset'} onClose={close} title="Apagar progresso">
        <div className="space-y-3 pb-2 text-body-lg leading-relaxed text-mute">
          <p>
            Serão apagados os registros e as notas das atividades, as revisões, o ponto de partida e a autoavaliação, as tentativas e
            os desafios em andamento, os módulos, atividades e desafios que você criou, o módulo em foco, as marcações de origem dos
            módulos e os ajustes da Semana (dias indisponíveis e atividades adiadas).
          </p>
          <p>A agenda de provas e as preferências de estudo e preparação serão preservadas. Essa ação não pode ser desfeita.</p>
        </div>
        <div className="mt-5 flex gap-2 border-t border-line pt-4">
          <Button variant="ghost" className="flex-1" onClick={close}>
            Cancelar
          </Button>
          <Button
            variant="secondary"
            className="flex-1 text-danger!"
            onClick={() => {
              dispatch({ type: 'reset' })
              // a resposta em andamento de qualquer questão era do progresso apagado (PR5a)
              clearAllDrafts()
              close()
              toast('Progresso de matemática apagado')
            }}
          >
            Apagar progresso
          </Button>
        </div>
      </Sheet>
    </>
  )
}
