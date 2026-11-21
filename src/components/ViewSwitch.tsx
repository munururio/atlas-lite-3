import { SegmentedControl } from './ui'

const views = [
  { to: '/', label: 'Hoje', end: true },
  { to: '/semana', label: 'Semana' },
]

/** Alternância Hoje / Semana (PLANEJADOR: "bloco Hoje, alternância Semana"), sem aba nova. */
export function ViewSwitch() {
  return <SegmentedControl label="Visualização" links={views} />
}
