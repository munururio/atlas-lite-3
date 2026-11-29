import { getBankSnapshot, loadBank, useBank } from '../state/bank'

export function BankStatus() {
  const bank = useBank()
  if (bank.status === 'ready') return null
  // carregando: o aviso só aparece se demorar (o banco costuma chegar logo e o aviso piscaria); a falha aparece na hora
  return <div role="status" className={`mt-3 rounded-2xl border border-line p-4 text-sm text-mute ${bank.status === 'loading' ? 'animate-appear-late' : ''}`}>
    {bank.status === 'error' ? <>
      Não foi possível carregar o banco. <button type="button" className="underline" onClick={async () => {
        await loadBank()
        // Alguns navegadores mantêm o import rejeitado em cache; recarga é o último recurso.
        if (getBankSnapshot().status === 'error') window.location.reload()
      }}>Tentar novamente</button>
    </> : 'Carregando banco de problemas…'}
  </div>
}
