import { ExternalLink } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { ATTEMPT_LABEL, DIFFICULTY_LABEL, problemLabel, validateProblem, type Attempt, type AttemptResult, type OlympicProblem } from '../curriculum/olympic'
import { AREAS, SKILLS, skillById } from '../curriculum/skills'
import { cn } from '../lib/cn'
import { uid } from '../lib/text'
import { dispatch } from '../state/store'
import { ChoiceGroup, Field, inputClass } from './ModuleForms'
import { Sheet } from './Sheet'
import { toast } from './Toast'
import { Button } from './ui'

const KNOWN = new Set(SKILLS.map((s) => s.id))
const RESULTS: AttemptResult[] = ['sozinho', 'com-dica', 'nao-resolvi']

/** Dificuldade dentro do nível olímpico, em pontos. */
export function DifficultyDots({ value }: { value: OlympicProblem['difficulty'] }) {
  return (
    <span className="inline-flex items-center gap-1.5" title={DIFFICULTY_LABEL[value]}>
      <span className="inline-flex gap-0.5" aria-hidden>
        {[1, 2, 3, 4, 5].map((n) => (
          <span key={n} className={cn('size-1.5 rounded-full', n <= value ? 'bg-violet-soft' : 'bg-line')} />
        ))}
      </span>
      <span className="text-[12px] text-faint">{DIFFICULTY_LABEL[value]}</span>
    </span>
  )
}

/** Link para a prova original (o enunciado não é copiado). */
export function ProblemLink({ problem }: { problem: OlympicProblem }) {
  return (
    <a
      href={problem.url}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex h-10 items-center gap-1.5 rounded-full border border-line px-3 text-[13px] text-ink hover:border-violet/50"
    >
      Abrir a prova
      <ExternalLink size={14} aria-hidden />
      <span className="sr-only"> (abre em nova aba)</span>
    </a>
  )
}

/** Solução oficial: só depois de tentar (conferir, não substituir a tentativa). */
export function SolutionLink({ problem }: { problem: OlympicProblem }) {
  if (!problem.solutionUrl) return null
  return (
    <a
      href={problem.solutionUrl}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex h-10 items-center gap-1.5 rounded-full px-3 text-[13px] text-mute underline-offset-2 hover:text-ink hover:underline"
    >
      Conferir a solução oficial
      <ExternalLink size={14} aria-hidden />
      <span className="sr-only"> (abre em nova aba)</span>
    </a>
  )
}

/** Registrar uma tentativa: o resultado vira evidência das habilidades do problema. */
export function AttemptButtons({ problem }: { problem: OlympicProblem }) {
  const record = (result: AttemptResult) => {
    const attempt: Attempt = { id: uid('at'), problemId: problem.id, at: new Date().toISOString(), result }
    dispatch({ type: 'recordAttempt', attempt })
    toast(`${ATTEMPT_LABEL[result]} · registrado`, {
      label: 'Desfazer',
      onAction: () => dispatch({ type: 'removeAttempt', attemptId: attempt.id }),
    })
  }
  return (
    <div role="group" aria-label={`Registrar tentativa: ${problemLabel(problem)}`} className="grid grid-cols-3 gap-1.5">
      {RESULTS.map((result) => (
        <button
          key={result}
          type="button"
          onClick={() => record(result)}
          className="min-h-10 rounded-full border border-line px-2 text-[12px] leading-tight text-mute transition-colors hover:border-violet/50 hover:text-ink"
        >
          {ATTEMPT_LABEL[result]}
        </button>
      ))}
    </div>
  )
}

function SkillChecklist({ label, selected, onToggle, exclude = [] }: { label: string; selected: string[]; onToggle: (id: string) => void; exclude?: string[] }) {
  return (
    <fieldset>
      <legend className="mb-2 block text-[13px] text-mute">{label}</legend>
      <div className="max-h-56 space-y-3 overflow-y-auto rounded-2xl border border-line bg-raised p-3">
        {AREAS.map((area) => (
          <div key={area.id}>
            <p className="mb-1 text-[11px] uppercase tracking-[0.08em] text-faint">{area.name}</p>
            {SKILLS.filter((s) => s.area === area.id && !exclude.includes(s.id)).map((skill) => (
              <label key={skill.id} className="flex min-h-9 cursor-pointer items-center gap-2.5 text-[14px] text-mute">
                <input type="checkbox" checked={selected.includes(skill.id)} onChange={() => onToggle(skill.id)} className="size-4 shrink-0 accent-violet" />
                {skill.name}
              </label>
            ))}
          </div>
        ))}
      </div>
    </fieldset>
  )
}

/** Cadastrar um desafio: fonte, link e habilidades. Nada é inventado: sem link https, não entra. */
export function NewProblemSheet({ open, onClose, skillId }: { open: boolean; onClose: () => void; skillId?: string }) {
  const empty = { competition: 'Olimpíada', year: '', level: '', phase: '', number: '', url: '', techniques: '' }
  const [fields, setFields] = useState(empty)
  const [skills, setSkills] = useState<string[]>(skillId ? [skillId] : [])
  const [requires, setRequires] = useState<string[]>([])
  const [difficulty, setDifficulty] = useState<'1' | '2' | '3' | '4' | '5'>('1')
  const [error, setError] = useState('')
  const set = (key: keyof typeof empty) => (e: { target: { value: string } }) => setFields((f) => ({ ...f, [key]: e.target.value }))
  const toggle = (list: string[], setList: (v: string[]) => void) => (id: string) =>
    setList(list.includes(id) ? list.filter((x) => x !== id) : [...list, id])

  const close = () => {
    setFields(empty)
    setSkills(skillId ? [skillId] : [])
    setRequires([])
    setDifficulty('1')
    setError('')
    onClose()
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const result = validateProblem(
      {
        id: uid('ob'),
        source: { competition: fields.competition, year: Number(fields.year), level: fields.level, phase: fields.phase, number: fields.number },
        url: fields.url.trim(),
        skills,
        requires,
        difficulty: Number(difficulty),
        techniques: fields.techniques.split(',').map((t) => t.trim()),
      },
      'pessoal',
      KNOWN,
    )
    if (typeof result === 'string') {
      setError(result.replace(/^ob-[a-z0-9]+: /, ''))
      return
    }
    dispatch({ type: 'addProblem', problem: result })
    toast('Desafio cadastrado')
    close()
  }

  return (
    <Sheet open={open} onClose={close} title="Cadastrar desafio">
      <form onSubmit={submit} className="space-y-5">
        <p className="text-[13px] leading-relaxed text-faint">
          Guarde só a referência e o link da prova oficial. O enunciado fica na prova; o Atlas não o copia.
        </p>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Competição">
            <input value={fields.competition} onChange={set('competition')} className={inputClass} required />
          </Field>
          <Field label="Ano">
            <input value={fields.year} onChange={set('year')} inputMode="numeric" placeholder="2019" className={inputClass} required />
          </Field>
          <Field label="Nível (opcional)">
            <input value={fields.level} onChange={set('level')} placeholder="Nível 2" className={inputClass} />
          </Field>
          <Field label="Fase (opcional)">
            <input value={fields.phase} onChange={set('phase')} placeholder="1ª fase" className={inputClass} />
          </Field>
        </div>
        <Field label="Questão">
          <input value={fields.number} onChange={set('number')} placeholder="12" className={inputClass} required />
        </Field>
        <Field label="Link da prova (https)">
          <input value={fields.url} onChange={set('url')} type="url" inputMode="url" placeholder="https://" className={inputClass} required />
        </Field>
        <SkillChecklist label="Habilidades que treina" selected={skills} onToggle={toggle(skills, setSkills)} />
        <SkillChecklist label="Exige também (opcional)" selected={requires} onToggle={toggle(requires, setRequires)} exclude={skills} />
        <ChoiceGroup
          label="Dificuldade dentro do nível olímpico"
          value={difficulty}
          options={(['1', '2', '3', '4', '5'] as const).map((v) => ({ value: v, label: `${v} · ${DIFFICULTY_LABEL[Number(v) as OlympicProblem['difficulty']]}` }))}
          onChange={setDifficulty}
        />
        <Field label="Técnicas (opcional, separadas por vírgula)">
          <input value={fields.techniques} onChange={set('techniques')} placeholder="paridade, casos" className={inputClass} />
        </Field>
        {error && (
          <p role="alert" className="text-[13px] text-violet-soft">
            {error}
          </p>
        )}
        <Button type="submit" variant="primary" size="lg" className="w-full">
          Cadastrar
        </Button>
      </form>
    </Sheet>
  )
}

/** Habilidades de um problema, em texto curto. */
export const skillNames = (ids: string[]) => ids.map((id) => skillById.get(id)?.name ?? id).join(', ')
