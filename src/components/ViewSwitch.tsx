import { NavLink } from 'react-router'
import { cn } from '../lib/cn'

/** Alternância Hoje / Semana (PLANEJADOR: "bloco Hoje, alternância Semana"), sem aba nova. */
export function ViewSwitch() {
  const item = ({ isActive }: { isActive: boolean }) =>
    cn(
      'flex h-9 flex-1 items-center justify-center rounded-full px-4 text-[13px] font-medium transition-colors',
      isActive ? 'bg-raised text-ink shadow-card' : 'text-faint hover:text-mute',
    )
  return (
    <nav aria-label="Visualização" className="inline-flex w-full max-w-[240px] rounded-full border border-line bg-surface p-1">
      <NavLink to="/" end className={item}>
        Hoje
      </NavLink>
      <NavLink to="/semana" className={item}>
        Semana
      </NavLink>
    </nav>
  )
}
