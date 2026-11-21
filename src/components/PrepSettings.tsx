import { cn } from '../lib/cn'
import { DEFAULT_PREFERENCES } from '../planner/types'
import { dispatchSettings, usePlannerPreferences, type AdjustablePreference } from '../state/settingsStore'
import { Card, Eyebrow } from './ui'

interface Setting {
  key: AdjustablePreference
  label: string
  hint: string
  options: number[]
  format: (value: number) => string
}

const SETTINGS: Setting[] = [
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
  {
    key: 'dailyMinutes',
    label: 'Tempo de estudo por dia',
    hint: 'Escola e matemática cabem aqui dentro.',
    options: [90, 120, 150, 180, 240],
    format: (v) => (v % 60 === 0 ? `${v / 60} h` : `${Math.floor(v / 60)}h${v % 60}`),
  },
]

/** Ajustes da preparação escolar. Valem para todo o plano e não somem ao apagar o progresso. */
export function PrepSettings() {
  const prefs = usePlannerPreferences()
  return (
    <section aria-labelledby="prep-heading">
      <Eyebrow className="mb-3 px-1">
        <span id="prep-heading">Preparação para provas</span>
      </Eyebrow>
      <Card className="divide-y divide-line/70">
        {SETTINGS.map((setting) => {
          const value = prefs[setting.key] ?? DEFAULT_PREFERENCES[setting.key]
          return (
            <div key={setting.key} className="px-4 py-3.5">
              <p className="text-body text-ink" id={`pref-${setting.key}`}>
                {setting.label}
              </p>
              <p className="mt-0.5 text-label text-faint">{setting.hint}</p>
              <div role="radiogroup" aria-labelledby={`pref-${setting.key}`} className="mt-2.5 flex flex-wrap gap-1.5">
                {setting.options.map((option) => (
                  <button
                    key={option}
                    type="button"
                    role="radio"
                    aria-checked={value === option}
                    onClick={() =>
                      dispatchSettings(
                        option === DEFAULT_PREFERENCES[setting.key]
                          ? { type: 'resetPreference', key: setting.key }
                          : { type: 'setPreference', key: setting.key, value: option },
                      )
                    }
                    className={cn(
                      'h-9 min-w-[52px] rounded-full border px-3 text-body-sm tabular transition-colors',
                      value === option ? 'border-violet bg-violet/15 text-ink' : 'border-border-control text-mute hover:text-ink',
                    )}
                  >
                    {setting.format(option)}
                    {option === DEFAULT_PREFERENCES[setting.key] && <span className="sr-only"> (padrão)</span>}
                  </button>
                ))}
              </div>
            </div>
          )
        })}
        <p className="px-4 py-3 text-label leading-relaxed text-faint">
          Na véspera de qualquer prova não entra matemática nova: o dia vai para a preparação de todas as provas do dia seguinte.
        </p>
      </Card>
    </section>
  )
}
