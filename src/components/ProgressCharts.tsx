import { useState, type ReactNode } from 'react'
import { BAND_LABEL, BAND_STATE_LABEL, type BandEvidence, type BandState, type SkillEvidence } from '../curriculum/evidence'
import { durationLabel, MEANING_LABEL, MEANING_ORDER, type BandTotals, type PeriodCount, type Progress } from '../curriculum/progress'
import type { AttemptMeaning } from '../curriculum/olympic'
import { cn } from '../lib/cn'
import { addDaysToKey, dateFromKey, daysBetween } from '../lib/dateKey'
import { Card } from './ui'

/*
 * Gráficos da tela Progresso. Só desenham o que `curriculum/progress.ts` calculou.
 *
 * Cores: uma rampa de um matiz só (violeta), conferida contra a superfície escura do
 * app — mais claro é melhor/mais. Os textos ficam nas cores de texto; a cor é só da
 * marca. Cada gráfico tem a leitura do ponto escolhido (toque, mouse ou teclado) e uma
 * tabela com os mesmos números.
 */

/** Do "não soube começar" ao "resolvi sozinho": mais claro, mais independente. */
export const MEANING_COLOR: Record<AttemptMeaning, string> = {
  independente: 'var(--color-chart-progress-highest)',
  estrategia: 'var(--color-chart-progress-high)',
  apoio: 'var(--color-chart-progress-medium)',
  'sem-evidencia': 'var(--color-chart-progress-low)',
}

/** Tentativas no dia → degrau de cor do calendário. */
const HEAT_STEPS = [
  { min: 5, color: 'var(--color-chart-progress-highest)', label: '5 ou mais' },
  { min: 3, color: 'var(--color-chart-progress-high)', label: '3 ou 4' },
  { min: 2, color: 'var(--color-chart-progress-medium)', label: '2' },
  { min: 1, color: 'var(--color-chart-progress-low)', label: '1' },
]
const heatColor = (attempts: number) => HEAT_STEPS.find((step) => attempts >= step.min)?.color

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
export const attemptsLabel = (n: number) => count(n, 'tentativa', 'tentativas')

const pad = (n: number) => String(n).padStart(2, '0')
/** "17/11" */
export const shortDate = (key: string) => `${pad(dateFromKey(key).getDate())}/${pad(dateFromKey(key).getMonth() + 1)}`
const weekRange = (start: string) => `${shortDate(start)} a ${shortDate(addDaysToKey(start, 6))}`
const weekdayFormat = new Intl.DateTimeFormat('pt-BR', { weekday: 'long' })
const monthFormat = new Intl.DateTimeFormat('pt-BR', { month: 'short' })
const monthOf = (key: string) => monthFormat.format(dateFromKey(key)).replace('.', '')

/** O que houve num período, em palavras: "3 tentativas · 1 resolvi sozinho · 1 com apoio". */
function breakdown(period: PeriodCount): string {
  if (!period.attempts) return 'nenhuma tentativa'
  const parts = MEANING_ORDER.filter((m) => period.byMeaning[m] > 0).map((m) => `${period.byMeaning[m]} ${MEANING_LABEL[m].toLocaleLowerCase('pt-BR')}`)
  return [attemptsLabel(period.attempts), ...parts].join(' · ')
}

/** Topo redondo da escala: o menor "número limpo" que cabe o máximo, com meio inteiro. */
export function niceMax(value: number): number {
  for (const step of [4, 6, 8, 10, 20, 30, 40, 60, 80, 100, 200, 400, 600, 800, 1000]) if (value <= step) return step
  return Math.ceil(value / 1000) * 1000
}

export function ChartCard({ id, title, note, children, className }: { id: string; title: string; note?: string; children: ReactNode; className?: string }) {
  return (
    <section aria-labelledby={id} className={className}>
      <Card className="h-full p-5">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id={id} className="text-body-lg font-medium text-ink">
            {title}
          </h2>
          {note && <span className="shrink-0 text-label text-faint">{note}</span>}
        </div>
        {children}
      </Card>
    </section>
  )
}

/** A leitura do ponto escolhido: sempre no mesmo lugar, anunciada a quem usa leitor de tela. */
function Readout({ label, children }: { label: string; children: ReactNode }) {
  return (
    <p className="mt-2 min-h-[38px] text-body-sm leading-snug text-mute" aria-live="polite">
      <span className="font-medium text-ink">{label}</span>
      <span className="text-faint"> · </span>
      {children}
    </p>
  )
}

function DataTable({ caption, head, rows }: { caption: string; head: string[]; rows: Array<Array<string | number>> }) {
  return (
    <details className="group mt-4 border-t border-line/70 pt-2">
      <summary className="inline-flex h-9 cursor-pointer list-none items-center text-label text-faint hover:text-mute [&::-webkit-details-marker]:hidden">
        <span className="group-open:hidden">Ver tabela</span>
        <span className="hidden group-open:inline">Ocultar tabela</span>
      </summary>
      <div className="no-scrollbar overflow-x-auto">
        <table className="w-full min-w-max text-left text-label">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>
              {head.map((h, i) => (
                <th key={h} scope="col" className={cn('py-1.5 pr-3 font-medium text-faint last:pr-0', i > 0 && 'text-right')}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="font-mono text-mute tabular">
            {rows.map((row) => (
              <tr key={row[0]} className="border-t border-line/50">
                {row.map((cell, i) =>
                  i === 0 ? (
                    <th key={i} scope="row" className="py-1.5 pr-3 font-normal">
                      {cell}
                    </th>
                  ) : (
                    <td key={i} className="py-1.5 pr-3 text-right last:pr-0">
                      {cell}
                    </td>
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  )
}

const meaningHead = MEANING_ORDER.map((m) => MEANING_LABEL[m])
const meaningCells = (period: PeriodCount) => MEANING_ORDER.map((m) => period.byMeaning[m])

// ── Tentativas por dia: calendário de 12 semanas ──────────────────────────

const WEEKDAYS = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom']

export function DayCalendar({ progress }: { progress: Progress }) {
  const { days, weeks, today } = progress
  const [picked, setPicked] = useState<string>()
  const selected = days.find((d) => d.start === picked) ?? days.at(-1)!
  const month = (index: number) => {
    const key = weeks[index].start
    return index === 0 || monthOf(key) !== monthOf(weeks[index - 1].start) ? monthOf(key) : ''
  }
  const active = days.filter((d) => d.attempts > 0)
  return (
    <ChartCard id="progress-days" title="Tentativas por dia" note={`${weeks.length} semanas`}>
      <Readout label={`${selected.start === today ? 'Hoje' : weekdayFormat.format(dateFromKey(selected.start))}, ${shortDate(selected.start)}`}>{breakdown(selected)}</Readout>
      <div
        role="img"
        aria-label={`Calendário das últimas ${weeks.length} semanas: ${count(active.length, 'dia com tentativa', 'dias com tentativa')}. Os números estão na tabela abaixo.`}
        className="mt-3 grid max-w-[420px] gap-xs"
        style={{ gridTemplateColumns: `24px repeat(${weeks.length}, minmax(0, 1fr))` }}
        onMouseLeave={() => setPicked(undefined)}
      >
        <span />
        {weeks.map((week, index) => (
          <span key={week.start} className="h-4 overflow-visible whitespace-nowrap text-caption leading-4 text-faint">
            {month(index)}
          </span>
        ))}
        {WEEKDAYS.map((name, weekday) => (
          <Row key={name} label={weekday % 2 === 0 ? name : ''}>
            {weeks.map((week) => {
              const key = addDaysToKey(week.start, weekday)
              const day = days[daysBetween(days[0].start, key)]
              if (!day) return <span key={key} className="aspect-square max-h-7" />
              const color = heatColor(day.attempts)
              return (
                <span
                  key={key}
                  data-day={key}
                  data-attempts={day.attempts}
                  title={`${shortDate(key)}: ${attemptsLabel(day.attempts)}`}
                  onMouseEnter={() => setPicked(key)}
                  onClick={() => setPicked(key)}
                  className={cn(
                    'aspect-square max-h-7 rounded-[5px] transition-[outline-color]',
                    !color && 'bg-raised',
                    key === today && 'outline outline-1 outline-offset-1 outline-faint',
                    key === selected.start && 'outline outline-2 outline-offset-1 outline-ink',
                  )}
                  style={color ? { backgroundColor: color } : undefined}
                />
              )
            })}
          </Row>
        ))}
      </div>
      <div className="mt-3 flex items-center justify-end gap-1.5 text-caption-lg text-faint">
        <span>menos</span>
        <span className="size-3 rounded-[3px] bg-raised" title="nenhuma" />
        {[...HEAT_STEPS].reverse().map((step) => (
          <span key={step.min} className="size-3 rounded-[3px]" style={{ backgroundColor: step.color }} title={step.label} />
        ))}
        <span>mais</span>
      </div>
      <DataTable
        caption="Tentativas por dia, só nos dias com tentativa"
        head={['Dia', 'Tentativas', ...meaningHead]}
        rows={active.length ? [...active].reverse().map((d) => [shortDate(d.start), d.attempts, ...meaningCells(d)]) : [['—', 0, 0, 0, 0, 0]]}
      />
    </ChartCard>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <span className="self-center text-caption leading-none text-faint">{label}</span>
      {children}
    </>
  )
}

// ── Tentativas por semana: colunas empilhadas ─────────────────────────────

const PLOT_HEIGHT = 148

function Gridlines({ max }: { max: number }) {
  return (
    <>
      {[0, 0.5, 1].map((fraction) => (
        <div key={fraction} aria-hidden className="pointer-events-none absolute inset-x-0 flex items-center" style={{ bottom: `${fraction * 100}%`, transform: 'translateY(50%)' }}>
          <span className="w-7 shrink-0 pr-1.5 text-right font-mono text-caption text-faint tabular">{max * fraction}</span>
          <span className="h-px flex-1 bg-line/70" />
        </div>
      ))}
    </>
  )
}

/** Rótulo do eixo: o mês quando ele muda; nas pontas, o dia. */
function WeekAxis({ weeks }: { weeks: Array<{ start: string }> }) {
  return (
    <div aria-hidden className="ml-7 flex">
      {weeks.map((week, index) => (
        <span key={week.start} className="h-4 min-w-0 flex-1 overflow-visible whitespace-nowrap text-center text-caption leading-4 text-faint">
          {index % 3 === 0 ? shortDate(week.start) : ''}
        </span>
      ))}
    </div>
  )
}

export function WeekColumns({ progress }: { progress: Progress }) {
  const { weeks } = progress
  const [picked, setPicked] = useState<number>()
  const index = picked ?? weeks.length - 1
  const selected = weeks[index]
  const max = niceMax(Math.max(...weeks.map((w) => w.attempts)))
  return (
    <ChartCard id="progress-weeks" title="Tentativas por semana" note="segunda a domingo">
      <Readout label={`${index === weeks.length - 1 ? 'Esta semana' : 'Semana'} (${weekRange(selected.start)})`}>{breakdown(selected)}</Readout>
      <div className="relative mt-4" style={{ height: PLOT_HEIGHT }} onMouseLeave={() => setPicked(undefined)}>
        <Gridlines max={max} />
        <div className="absolute inset-y-0 left-7 right-0 flex">
          {weeks.map((week, i) => {
            const segments = MEANING_ORDER.filter((m) => week.byMeaning[m] > 0)
            return (
              <button
                key={week.start}
                type="button"
                aria-label={`Semana de ${weekRange(week.start)}: ${breakdown(week)}`}
                aria-pressed={i === index}
                data-week={week.start}
                onMouseEnter={() => setPicked(i)}
                onFocus={() => setPicked(i)}
                onClick={() => setPicked(i)}
                className={cn('group relative flex min-w-0 flex-1 flex-col items-center justify-end rounded-md outline-offset-0', i === index && 'bg-white/[0.04]')}
              >
                <span className="relative flex w-full max-w-[24px] flex-col-reverse gap-2xs px-2xs" style={{ height: `${(week.attempts / max) * 100}%` }}>
                  {i === index && week.attempts > 0 && (
                    <span className="absolute bottom-full left-1/2 mb-1 -translate-x-1/2 font-mono text-caption-lg leading-none text-ink tabular">{week.attempts}</span>
                  )}
                  {segments.map((meaning, s) => (
                    <span
                      key={meaning}
                      className={cn('w-full min-h-[2px]', s === segments.length - 1 && 'rounded-t-[4px]')}
                      style={{ flexGrow: week.byMeaning[meaning], flexBasis: 0, backgroundColor: MEANING_COLOR[meaning] }}
                    />
                  ))}
                </span>
              </button>
            )
          })}
        </div>
      </div>
      <WeekAxis weeks={weeks} />
      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-label text-mute" aria-label="Legenda">
        {MEANING_ORDER.map((meaning) => (
          <li key={meaning} className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-[3px]" style={{ backgroundColor: MEANING_COLOR[meaning] }} aria-hidden />
            {MEANING_LABEL[meaning]}
          </li>
        ))}
      </ul>
      <DataTable
        caption="Tentativas por semana"
        head={['Semana de', 'Tentativas', ...meaningHead]}
        rows={[...weeks].reverse().map((w) => [shortDate(w.start), w.attempts, ...meaningCells(w)])}
      />
    </ChartCard>
  )
}

// ── Tempo por faixa: barras horizontais ───────────────────────────────────

export function BandTime({ progress }: { progress: Progress }) {
  const { bands, unclassified, totals } = progress
  const rows: Array<Omit<BandTotals, 'band'> & { key: string; label: string }> = [
    ...bands.map((b) => ({ ...b, key: b.band, label: BAND_LABEL[b.band] })),
    ...(unclassified.attempts ? [{ ...unclassified, key: 'sem-faixa', label: 'Sem faixa' }] : []),
  ]
  const max = Math.max(1, ...rows.map((r) => r.minutes))
  const estimated = totals.attempts - totals.measuredAttempts
  return (
    <ChartCard id="progress-bands" title="Tempo por faixa" note="estimado">
      <ul className="mt-4 space-y-3.5" aria-label="Tempo por faixa, da mais fácil à mais difícil">
        {rows.map((row) => (
          <li key={row.key} data-band={row.key}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-body text-ink">{row.label}</span>
              <span className="font-mono text-body-sm text-ink tabular">{row.attempts ? `~${durationLabel(row.minutes)}` : '—'}</span>
            </div>
            <div className="mt-1.5 h-2 border-l border-line" aria-hidden>
              {row.minutes > 0 && <div className="h-full min-w-[3px] rounded-r-[4px] bg-chart-progress-high" style={{ width: `${(row.minutes / max) * 100}%` }} />}
            </div>
            <p className="mt-1 text-label text-faint">
              {row.attempts ? `${attemptsLabel(row.attempts)} · ${count(row.problems, 'problema', 'problemas')} · ${row.solo} sozinho` : 'nenhuma tentativa ainda'}
            </p>
          </li>
        ))}
      </ul>
      <p className="mt-4 border-t border-line/70 pt-3 text-label leading-relaxed text-faint">
        O Atlas ainda não cronometra: {estimated === totals.attempts ? 'cada tentativa' : `${estimated} de ${attemptsLabel(totals.attempts)}`} conta o tempo previsto na classificação do problema
        {totals.measuredAttempts > 0 && `; ${totals.measuredAttempts === 1 ? 'a outra usa' : 'as outras usam'} os minutos registrados`}.
        {unclassified.attempts > 0 && ' Problema sem faixa (a reclassificar) só tem tempo quando ele foi registrado.'}
      </p>
    </ChartCard>
  )
}

// ── Resolvidos sozinho, acumulado: linha ──────────────────────────────────

export function SoloLine({ progress }: { progress: Progress }) {
  const { soloByWeek, weeks } = progress
  const [picked, setPicked] = useState<number>()
  const last = soloByWeek.length - 1
  const index = picked ?? last
  const max = niceMax(soloByWeek[last].total)
  const x = (i: number) => (last ? (i / last) * 100 : 50)
  const y = (total: number) => 100 - (total / max) * 100
  const line = soloByWeek.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(2)},${y(p.total).toFixed(2)}`).join(' ')
  const selected = soloByWeek[index]
  return (
    <ChartCard id="progress-solo" title="Resolvidos sozinho, acumulado" note="problemas inéditos">
      <Readout label={index === last ? 'Até hoje' : `Até ${shortDate(addDaysToKey(selected.start, 6))}`}>
        {count(selected.total, 'problema inédito resolvido', 'problemas inéditos resolvidos')} sozinho
        {weeks[index].solo > 0 && ` · +${weeks[index].solo} na semana`}
      </Readout>
      <div className="relative mt-4" style={{ height: PLOT_HEIGHT }} onMouseLeave={() => setPicked(undefined)}>
        <Gridlines max={max} />
        {/* a linha vai do meio da 1ª coluna ao meio da última, alinhada com as colunas de toque */}
        <div className="absolute inset-y-0 left-7 right-0">
          <div className="absolute inset-y-0" style={{ left: `${50 / soloByWeek.length}%`, right: `${50 / soloByWeek.length}%` }}>
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible" aria-hidden>
              <path d={`${line} L100,100 L0,100 Z`} fill="var(--color-chart-progress-high)" fillOpacity={0.1} />
              <path d={line} fill="none" stroke="var(--color-chart-progress-high)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
            </svg>
            {index !== last && <span aria-hidden className="absolute inset-y-0 w-px bg-line" style={{ left: `${x(index)}%` }} />}
            <span
              aria-hidden
              className="absolute size-[10px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-chart-progress-high ring-2 ring-surface"
              style={{ left: `${x(index)}%`, top: `${y(selected.total)}%` }}
            />
          </div>
          <div className="absolute inset-0 flex">
            {soloByWeek.map((point, i) => (
              <button
                key={point.start}
                type="button"
                aria-label={`Até ${shortDate(addDaysToKey(point.start, 6))}: ${point.total} resolvidos sozinho`}
                aria-pressed={i === index}
                onMouseEnter={() => setPicked(i)}
                onFocus={() => setPicked(i)}
                onClick={() => setPicked(i)}
                className="min-w-0 flex-1 rounded-md outline-offset-0"
              />
            ))}
          </div>
        </div>
      </div>
      <WeekAxis weeks={soloByWeek} />
      <DataTable
        caption="Problemas inéditos resolvidos sozinho, acumulado ao fim de cada semana"
        head={['Semana de', 'Na semana', 'Acumulado']}
        rows={[...soloByWeek].reverse().map((p, i) => [shortDate(p.start), weeks[last - i].solo, p.total])}
      />
    </ChartCard>
  )
}

// ── Evolução por habilidade ───────────────────────────────────────────────

const LADDER_TONE: Record<BandState, string> = {
  'nao-iniciada': 'bg-line',
  'em-treino': 'bg-line',
  declarada: 'border border-faint bg-transparent',
  conquistada: 'bg-chart-progress-highest',
  'a-revalidar': 'bg-blue',
}

const COVERED_TONE = 'bg-chart-progress-covered'

/** Quanto da faixa em treino já está feito: resolvidos sozinho de 3, com um mínimo visível. */
const trainingFill = (b: BandEvidence) => Math.max(0.18, Math.min(b.solved, 3) / 3)

/** A faixa abaixo da maior conquistada já está coberta por ela (D6), mesmo sem conquista própria. */
const isCovered = (b: BandEvidence) => b.covered && !b.conqueredAt

const ladderText = (b: BandEvidence) =>
  `${BAND_LABEL[b.band]}: ${isCovered(b) ? 'coberta pela faixa conquistada acima' : BAND_STATE_LABEL[b.state]}${b.work ? ' (faixa de trabalho)' : ''}`

/** As cinco faixas da habilidade, da mais fácil à mais difícil, cada uma no seu estado. */
export function BandLadderStrip({ evidence }: { evidence: SkillEvidence }) {
  return (
    <span role="img" aria-label={evidence.bands.map(ladderText).join('; ')} className="flex gap-xs">
      {evidence.bands.map((b) => (
        <span
          key={b.band}
          data-band={b.band}
          data-state={isCovered(b) ? 'coberta' : b.state}
          title={ladderText(b)}
          className={cn('relative h-2 flex-1 overflow-hidden rounded-full', isCovered(b) ? COVERED_TONE : LADDER_TONE[b.state])}
        >
          {b.state === 'em-treino' && !isCovered(b) && <span className="absolute inset-y-0 left-0 rounded-full bg-chart-progress-medium" style={{ width: `${trainingFill(b) * 100}%` }} />}
        </span>
      ))}
    </span>
  )
}

export function LadderLegend() {
  const items: Array<[BandState | 'coberta', ReactNode]> = [
    ['conquistada', <span className={cn('h-2 w-5 rounded-full', LADDER_TONE.conquistada)} />],
    ['coberta', <span className={cn('h-2 w-5 rounded-full', COVERED_TONE)} />],
    ['em-treino', <span className="relative h-2 w-5 overflow-hidden rounded-full bg-line"><span className="absolute inset-y-0 left-0 w-1/2 rounded-full bg-chart-progress-medium" /></span>],
    ['declarada', <span className={cn('h-2 w-5 rounded-full', LADDER_TONE.declarada)} />],
    ['a-revalidar', <span className={cn('h-2 w-5 rounded-full', LADDER_TONE['a-revalidar'])} />],
    ['nao-iniciada', <span className={cn('h-2 w-5 rounded-full', LADDER_TONE['nao-iniciada'])} />],
  ]
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-label text-mute" aria-label="Legenda das faixas">
      {items.map(([state, swatch]) => (
        <li key={state} className="inline-flex items-center gap-1.5">
          <span aria-hidden className="inline-flex">
            {swatch}
          </span>
          {state === 'coberta' ? 'coberta pela de cima' : BAND_STATE_LABEL[state]}
        </li>
      ))}
    </ul>
  )
}

/** Tentativas da habilidade em cada semana: a parte clara é o que foi resolvido sozinho. */
export function WeekSpark({ weeks }: { weeks: Array<{ start: string; attempts: number; solo: number }> }) {
  const max = Math.max(3, ...weeks.map((w) => w.attempts))
  return (
    <span aria-hidden className="flex h-7 w-[92px] shrink-0 items-end gap-2xs border-b border-line">
      {weeks.map((week) => (
        <span key={week.start} className="flex min-w-0 flex-1 flex-col-reverse gap-px" style={{ height: `${(week.attempts / max) * 100}%` }}>
          {week.solo > 0 && <span className="w-full bg-chart-progress-highest" style={{ flexGrow: week.solo, flexBasis: 0 }} />}
          {week.attempts - week.solo > 0 && <span className="w-full bg-chart-progress-assisted" style={{ flexGrow: week.attempts - week.solo, flexBasis: 0 }} />}
        </span>
      ))}
    </span>
  )
}
