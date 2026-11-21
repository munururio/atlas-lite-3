import mascotUrl from '../assets/mascote.svg'
import { cn } from '../lib/cn'

/** Mascote do Atlas: um planetinha laranja com anel e lápis. Só decoração (alt vazio); chega com um pulo curto, sem movimento para quem pediu menos. */
export function Mascot({ className }: { className?: string }) {
  return (
    <img
      src={mascotUrl}
      alt=""
      width={220}
      height={220}
      decoding="async"
      draggable={false}
      className={cn('mascot-hop pointer-events-none select-none', className)}
    />
  )
}
