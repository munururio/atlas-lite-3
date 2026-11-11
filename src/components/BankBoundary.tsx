import type { ReactNode } from 'react'
import { useBank } from '../state/bank'
import { Page } from './ui'
import { BankStatus } from './BankStatus'

/** Não apresenta progresso/plano parcial como se as tentativas não existissem. */
export function BankBoundary({ children, fullPage = false }: { children: ReactNode; fullPage?: boolean }) {
  const bank = useBank()
  if (bank.status === 'ready') return children
  return fullPage ? <Page><BankStatus /></Page> : <BankStatus />
}
