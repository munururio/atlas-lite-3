import { cn } from '../lib/cn'
import { DEFAULT_PREFERENCES } from '../planner/types'
import { dispatchSettings, usePlannerPreferences, type AdjustablePreference } from '../state/settingsStore'
import { Card } from './ui'

interface Setting {
  key: AdjustablePreference
  label: string
  hint: string
  options: number[]
  format: (value: number) => string
}

const PREPARATION: Setting[] = [
  {
    key: 'schoolDailyMinutes',
    label: 'Preparação por dia',
    hint: 'Para a próxima prova, separada da matemática.',
    options: [0, 15, 30, 45, 60],
    format: (v) => (v === 0 ? 'Não' : `${v} min`),
  },
  {
    key: 'schoolWindowDays',
    label: 'Começa',
    hint: 'Quantos dias antes de cada prova.',
    options: [3, 5, 7, 10, 14],
    format: (v) => `${v} dias`,
  },
]

const STUDY_TIME: Setting = {
  key: 'dailyMinutes',
  label: 'Tempo de estudo por dia',
  hint: 'Escola e matemática cabem aqui dentro.',
  options: [90, 120, 150, 180, 240],
  format: (v) => (v % 60 === 0 ? `${v / 60} h` : `${Math.floor(v / 60)}h${v % 60}`),
}

function PreferenceControl({ setting, saved }: { setting: Setting; saved?: number }) {
  const defaultValue = DEFAULT_PREFERENCES[setting.key]
  const value = saved ?? defaultValue
  const labelId = `pref-${setting.key}`

  return (
    <div className="px-4 py-3.5">
      <p className="text-body text-ink" id={labelId}>{setting.label}</p>
      <p className="mt-0.5 text-label text-faint">{setting.hint}</p>
      <div role="radiogroup" aria-labelledby={labelId} className="mt-2.5 flex flex-wrap gap-1.5">
        {setting.options.map((option) => (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={value === option}
            onClick={() => dispatchSettings(
              option === defaultValue
                ? { type: 'resetPreference', key: setting.key }
                : { type: 'setPreference', key: setting.key, value: option },
            )}
            className={cn(
              'h-9 min-w-[52px] rounded-full border px-3 text-body-sm tabular transition-colors',
              value === option ? 'border-violet bg-violet/15 text-ink' : 'border-border-control text-mute hover:text-ink',
            )}
          >
            {setting.format(option)}
            {option === defaultValue && <span className="sr-only"> (padrão)</span>}
          </button>
        ))}
      </div>
    </div>
  )
}

/** Ajustes da preparação escolar. Valem para todo o plano e não somem ao apagar o progresso. */
export function PrepSettings() {
  const prefs = usePlannerPreferences()
  return (
    <section aria-labelledby="preparacao">
      <h2 id="preparacao" tabIndex={-1} className="mb-3 scroll-mt-safe-inset px-1 text-label font-semibold uppercase tracking-[0.08em] text-faint">
        Preparação para provas
      </h2>
      <Card className="divide-y divide-line/70">
        {PREPARATION.map((setting) => (
          <PreferenceControl key={setting.key} setting={setting} saved={prefs[setting.key]} />
        ))}
      </Card>
    </section>
  )
}

export function StudyTimeSettings() {
  const prefs = usePlannerPreferences()
  return (
    <section aria-labelledby="study-heading">
      <h2 id="study-heading" className="mb-3 px-1 text-label font-semibold uppercase tracking-[0.08em] text-faint">Estudo</h2>
      <Card className="divide-y divide-line/70">
        <PreferenceControl setting={STUDY_TIME} saved={prefs.dailyMinutes} />
        <p className="px-4 py-3 text-label leading-relaxed text-faint">
          Na véspera de qualquer prova não entra matemática nova: o dia vai para a preparação de todas as provas do dia seguinte.
        </p>
      </Card>
    </section>
  )
}
