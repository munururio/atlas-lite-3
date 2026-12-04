import { useSyncExternalStore } from 'react'
import { cn } from '../lib/cn'

interface ToastItem {
  id: number
  message: string
  actionLabel?: string
  onAction?: () => void
}

let toasts: ToastItem[] = []
let counter = 0
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

function dismiss(id: number) {
  toasts = toasts.filter((t) => t.id !== id)
  emit()
}

/** Feedback curto, sem bloquear a tela. Só um por vez. `duration` (ms) troca o tempo padrão na tela. */
export function toast(message: string, action?: { label: string; onAction: () => void }, duration?: number) {
  const id = ++counter
  toasts = [{ id, message, actionLabel: action?.label, onAction: action?.onAction }]
  emit()
  window.setTimeout(() => dismiss(id), duration ?? (action ? 5000 : 2800))
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

/** `aboveBar`: a tela tem uma barra de ação fixa embaixo (o espaço de resolução); o aviso fica acima dela. */
export function ToastViewport({ raised, aboveBar = false }: { raised: boolean; aboveBar?: boolean }) {
  const items = useSyncExternalStore(subscribe, () => toasts)
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'pointer-events-none fixed inset-x-0 z-40 flex justify-center px-4',
        aboveBar
          ? 'bottom-[calc(env(safe-area-inset-bottom)+var(--spacing-nav-clearance))]'
          : raised ? 'bottom-[calc(env(safe-area-inset-bottom)+var(--spacing-nav-clearance))] md:bottom-8' : 'bottom-[calc(env(safe-area-inset-bottom)+var(--spacing-page-inset))]',
      )}
    >
      {items.map((t) => (
        <div
          key={t.id}
          className="pointer-events-auto flex min-h-12 max-w-[420px] animate-rise items-center gap-4 rounded-full border border-line bg-raised/95 py-1.5 pl-5 pr-1.5 text-body text-ink shadow-card backdrop-blur"
        >
          <span className="py-1.5">{t.message}</span>
          {t.actionLabel && (
            <button
              type="button"
              onClick={() => {
                t.onAction?.()
                dismiss(t.id)
              }}
              className="h-9 shrink-0 rounded-full px-3.5 font-medium text-violet-soft hover:bg-white/5"
            >
              {t.actionLabel}
            </button>
          )}
        </div>
      ))}
    </div>
  )
}
