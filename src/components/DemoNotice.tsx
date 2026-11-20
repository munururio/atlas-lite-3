import { useState } from 'react'
import { catalogItems, catalogModules } from '../data/courseCatalog'
import { cn } from '../lib/cn'
import { dispatch } from '../state/store'
import { Sheet } from './Sheet'
import { toast } from './Toast'
import { Button } from './ui'

/** Selo discreto que explica de onde vêm os dados e o que ainda é estimativa. */
export function DemoBadge({ className }: { className?: string }) {
  const [open, setOpen] = useState(false)
  const [confirming, setConfirming] = useState(false)

  const close = () => {
    setOpen(false)
    setConfirming(false)
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          'inline-flex h-9 items-center gap-2 rounded-full border border-line px-3 text-label font-medium text-mute transition-colors hover:text-ink',
          className,
        )}
      >
        <span className="size-1.5 rounded-full bg-blue" aria-hidden />
        Dados
      </button>

      <Sheet open={open} onClose={close} title="Sobre os dados">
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
        <div className="mt-5 border-t border-line pt-4">
          {confirming ? (
            <div className="flex gap-2">
              <Button variant="ghost" className="flex-1" onClick={() => setConfirming(false)}>
                Cancelar
              </Button>
              <Button
                variant="secondary"
                className="flex-1 border-danger-border text-danger"
                onClick={() => {
                  dispatch({ type: 'reset' })
                  close()
                  toast('Progresso de matemática apagado')
                }}
              >
                Apagar progresso
              </Button>
            </div>
          ) : (
            <Button variant="ghost" className="w-full" onClick={() => setConfirming(true)}>
              Apagar progresso de matemática
            </Button>
          )}
        </div>
      </Sheet>
    </>
  )
}
