import { useBank } from '../state/bank'

export function BankStatus() {
  const bank = useBank()
  if (bank.status === 'ready') return null
  return <div role="status" className="mt-3 rounded-2xl border border-line p-4 text-sm text-mute">
    {bank.status === 'error' ? <>
      Não foi possível carregar o banco. <button type="button" className="underline" onClick={() => window.location.reload()}>Tentar novamente</button>
    </> : 'Carregando banco de problemas…'}
  </div>
}
