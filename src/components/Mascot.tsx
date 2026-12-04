import mascotUrl from '../assets/mascote.svg'
import { cn } from '../lib/cn'

/**
 * Mascote do Atlas: um planetinha laranja com anel e lápis. Só decoração (alt vazio). Chega com um pulo curto (a imagem)
 * e depois flutua devagar, como quem está vivo (o recipiente, para os dois movimentos não brigarem pelo `transform`);
 * nenhum dos dois para quem pediu menos movimento.
 */
export function Mascot({ className }: { className?: string }) {
  return (
    <span aria-hidden className={cn('mascot-float pointer-events-none block select-none', className)}>
      <img src={mascotUrl} alt="" width={220} height={220} decoding="async" draggable={false} className="mascot-hop block h-auto w-full" />
    </span>
  )
}
