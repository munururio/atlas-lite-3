import { useState } from 'react'
import { catalogItems, catalogModules } from '../data/demo'
import { cn } from '../lib/cn'
import { dispatch } from '../state/store'
import { Sheet } from './Sheet'
import { toast } from './Toast'
import { Button } from './ui'

/** Selo discreto que deixa claro que os dados são de demonstração. */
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
          'inline-flex h-9 items-center gap-2 rounded-full border border-line px-3 text-[12px] font-medium text-mute transition-colors hover:text-ink',
          className,
        )}
      >
        <span className="size-1.5 rounded-full bg-blue" aria-hidden />
        Demo
      </button>

      <Sheet open={open} onClose={close} title="Dados de demonstração">
        <div className="space-y-3 pb-2 text-[15px] leading-relaxed text-mute">
          <p>
            A trilha mostra {catalogModules.length} módulos do seu curso — uma lista parcial — e uma amostra de{' '}
            {catalogItems.length} atividades transcritas do material, ainda não conferidas.
          </p>
          <p>Nenhum progresso vem pronto. O que você marcar fica só neste navegador.</p>
          <p>Recomeçar apaga só o progresso de matemática. As provas da agenda continuam.</p>
        </div>
        <div className="mt-5 border-t border-line pt-4">
          {confirming ? (
            <div className="flex gap-2">
              <Button variant="ghost" className="flex-1" onClick={() => setConfirming(false)}>
                Cancelar
              </Button>
              <Button
                variant="secondary"
                className="flex-1 border-[#5a2a36] text-[#ff9aa8]"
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
              Recomeçar demonstração
            </Button>
          )}
        </div>
      </Sheet>
    </>
  )
}
