import {
  BAND_LABEL,
  BAND_STATE_LABEL,
  bandCount,
  CONFIDENCE_LABEL,
  LEGACY_SEAL,
  type BandEvidence,
  type BandState,
  type SkillEvidence,
} from '../curriculum/evidence'
import { cn } from '../lib/cn'
import { Card } from './ui'

const STATE_TONE: Record<BandState, string> = {
  'nao-iniciada': 'border-dashed border-line text-faint',
  'em-treino': 'border-violet/40 text-violet-soft',
  conquistada: 'border-violet bg-violet/20 text-ink',
  'a-revalidar': 'border-blue/60 bg-blue/10 text-ink',
  declarada: 'border-line text-mute',
}

/** O que a linha de baixo de cada degrau diz. */
function detail(b: BandEvidence): string | undefined {
  if (b.conqueredAt || b.work || b.attempts > 0) return bandCount(b)
  if (b.state === 'declarada') return 'Ponto de partida declarado, ainda não demonstrado'
  if (b.covered) return 'Coberta pela faixa conquistada acima'
  return undefined
}

function Measure({ label, children }: { label: string; children: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2.5">
      <dt className="shrink-0 text-body-sm text-faint">{label}</dt>
      <dd className="min-w-0 text-right text-body text-ink">{children}</dd>
    </div>
  )
}

/**
 * Evidência por faixa de uma habilidade (plano D1 e D3): as três medidas, os cinco
 * degraus com a conta de cada um e o "por quê".
 */
export function BandLadder({ evidence }: { evidence: SkillEvidence }) {
  const capacity = evidence.bands.find((b) => b.band === evidence.capacity)
  return (
    <Card className="mt-3 px-5">
      <dl className="divide-y divide-line/70">
        <Measure label="Capacidade independente">
          {capacity ? `${BAND_LABEL[capacity.band]}${capacity.revalidate ? ' (a revalidar)' : ''}` : 'Nenhuma faixa conquistada ainda'}
        </Measure>
        <Measure label="Fronteira com apoio">{evidence.frontier ? BAND_LABEL[evidence.frontier] : '—'}</Measure>
        <Measure label="Confiança">{CONFIDENCE_LABEL[evidence.confidence]}</Measure>
      </dl>
      {evidence.legacyMastered && (
        <p className="border-t border-line/70 py-3 text-body-sm text-mute">
          <span className="rounded-full border border-line px-2 py-0.5 text-caption-lg font-medium">{LEGACY_SEAL}</span>
        </p>
      )}
      <ol className="divide-y divide-line/70 border-t border-line/70" aria-label="Faixas, da mais fácil à mais difícil">
        {evidence.bands.map((b) => {
          const text = detail(b)
          return (
            <li key={b.band} className="py-3">
              <div className="flex items-center justify-between gap-3">
                <span className="text-body-lg text-ink">
                  {BAND_LABEL[b.band]}
                  {b.work && <span className="ml-2 text-caption-lg text-violet-soft">faixa de trabalho</span>}
                </span>
                <span className={cn('inline-flex h-6 shrink-0 items-center rounded-full border px-2 text-caption-lg font-medium', STATE_TONE[b.state])}>
                  {BAND_STATE_LABEL[b.state]}
                </span>
              </div>
              {text && <p className="mt-1 text-body-sm leading-relaxed text-faint">{text}</p>}
            </li>
          )
        })}
      </ol>
      {evidence.reasons.length > 0 && (
        <div className="border-t border-line/70 py-3">
          <p className="text-label font-medium text-mute">Por quê</p>
          <ul className="mt-1.5 space-y-1 text-body-sm leading-relaxed text-faint">
            {evidence.reasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  )
}
