import { ArrowLeft } from 'lucide-react'
import { useRef, useState } from 'react'
import { Collapse, ExpandChevron } from '../components/Collapse'
import { LevelPicker, SkillMarkers } from '../components/SkillMeta'
import { toast } from '../components/Toast'
import { Button, Card, Eyebrow, IconButton, Page, ScreenHeader } from '../components/ui'
import type { DeclaredLevel } from '../curriculum/knowledge'
import { ONBOARDING_GROUPS, unansweredGroups, type OnboardingGroup } from '../curriculum/onboarding'
import { cn } from '../lib/cn'
import { scrollBehavior } from '../lib/motion'
import { useGoBack } from '../lib/nav'
import { useCatalog } from '../state/catalog'
import { useSkills } from '../state/skills'
import { dispatch } from '../state/store'

function GroupCard({ group, missing }: { group: OnboardingGroup; missing: boolean }) {
  const { knowledge } = useSkills()
  const [open, setOpen] = useState(false)
  const [touched, setTouched] = useState(false)
  const ids = group.skills.map((s) => s.id)
  const levels = new Set(ids.map((id) => knowledge.declared[id]?.level))
  const common = levels.size === 1 ? [...levels][0] : undefined
  const mixed = levels.size > 1
  const all = (flag: 'difficulty' | 'deepen') => ids.every((id) => knowledge.flags[id]?.[flag])

  return (
    <Card className="p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id={`group-${group.id}`} className="text-body-xl font-medium text-ink">
            {group.name}
          </h2>
          <p className="mt-0.5 text-label leading-relaxed text-faint">{group.skills.map((s) => s.name).join(' · ')}</p>
        </div>
        {group.priority && <span className="shrink-0 rounded-full border border-violet/40 px-2 py-0.5 text-caption-lg text-violet-soft">prioridade</span>}
      </div>
      {missing && <p className="mt-2 text-label text-violet-soft">{mixed ? 'Falta responder alguma habilidade desta área.' : 'Falta responder esta área.'}</p>}

      <div className="mt-4">
        <LevelPicker
          value={common}
          labelledBy={`group-${group.id}`}
          onChange={(level) => dispatch({ type: 'declareSkills', skillIds: ids, level })}
        />
        {mixed && <p className="mt-2 text-label text-faint">Respostas diferentes por habilidade (veja abaixo).</p>}
      </div>

      <div className="mt-3">
        <SkillMarkers
          difficulty={all('difficulty')}
          deepen={all('deepen')}
          onToggle={(flag, value) => dispatch({ type: 'setSkillFlag', skillIds: ids, flag, value })}
        />
      </div>

      <button
        type="button"
        onClick={() => {
          setTouched(true)
          setOpen((v) => !v)
        }}
        aria-expanded={open}
        className="mt-3 flex h-10 items-center gap-1 text-body-sm text-mute hover:text-ink"
      >
        <ExpandChevron open={open} size={16} />
        Refinar por habilidade ({group.skills.length})
      </button>
      <Collapse open={open} animate={touched} className="pt-1">
        <ul className="space-y-4 border-t border-line/70 pt-4">
          {group.skills.map((skill) => (
            <li key={skill.id}>
              <p id={`skill-${skill.id}`} className="mb-2 text-body text-ink">
                {skill.name}
              </p>
              <LevelPicker
                compact
                value={knowledge.declared[skill.id]?.level}
                labelledBy={`skill-${skill.id}`}
                onChange={(level: DeclaredLevel) => dispatch({ type: 'declareSkills', skillIds: [skill.id], level })}
              />
            </li>
          ))}
        </ul>
      </Collapse>
    </Card>
  )
}

/** Módulos do curso já feitos, marcados de uma vez (sem classificar aula por aula). */
function WatchedModules() {
  const catalog = useCatalog()
  const { knowledge } = useSkills()
  const [open, setOpen] = useState(false)
  const [touched, setTouched] = useState(false)
  const modules = catalog.modules.filter((m) => !m.custom)
  const count = Object.keys(knowledge.watchedModules).length
  return (
    <Card className="p-4 sm:p-5">
      <button
        type="button"
        onClick={() => {
          setTouched(true)
          setOpen((v) => !v)
        }}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 text-left"
      >
        <span>
          <span className="block text-body-xl font-medium text-ink">Já fiz no curso</span>
          <span className="mt-0.5 block text-label text-faint">
            Opcional. Marque módulos inteiros{count ? ` · ${count} marcados` : ''}.
          </span>
        </span>
        <ExpandChevron open={open} className="text-faint" />
      </button>
      <Collapse open={open} animate={touched} className="pt-3">
        <ul className="border-t border-line/70 pt-2">
          {modules.map((module) => {
            const checked = !!knowledge.watchedModules[module.id]
            return (
              <li key={module.id}>
                <label className="flex min-h-11 cursor-pointer items-center gap-3 py-1">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => dispatch({ type: 'setModuleWatched', moduleId: module.id, watched: !checked })}
                    className="size-5 shrink-0 accent-violet"
                  />
                  <span className="w-12 shrink-0 font-mono text-label text-faint">{module.code}</span>
                  <span className="min-w-0 flex-1 truncate text-body text-mute">{module.title}</span>
                </label>
              </li>
            )
          })}
        </ul>
      </Collapse>
    </Card>
  )
}

export default function OnboardingPage() {
  const goBack = useGoBack('/aprender')
  const { knowledge } = useSkills()
  const [tried, setTried] = useState(false)
  const cards = useRef(new Map<string, HTMLDivElement | null>())
  const missing = unansweredGroups(knowledge)

  const finish = () => {
    if (missing.length) {
      // sem resposta não é "não sei": o Atlas não conclui supondo
      setTried(true)
      cards.current.get(missing[0].id)?.scrollIntoView({ behavior: scrollBehavior(), block: 'center' }) // suave só sem `reduce`
      return
    }
    dispatch({ type: 'completeOnboarding' })
    toast('Ponto de partida salvo')
    goBack()
  }

  return (
    <Page>
      <div className="flex h-12 items-center">
        <IconButton label="Voltar" onClick={goBack} className="-ml-3">
          <ArrowLeft size={22} />
        </IconButton>
      </div>
      <ScreenHeader layout="plain" title="Ponto de partida" titleClassName="pt-4">
        <p className="mt-2 text-body-lg leading-relaxed text-mute">
          O Atlas ainda não sabe o que você conhece. Responda por área e refine só onde quiser. Ele assume a sua avaliação por enquanto e
          ajusta com o que você fizer depois.
        </p>
      </ScreenHeader>

      <div className="mt-8 space-y-4">
        {ONBOARDING_GROUPS.map((group) => (
          <div key={group.id} ref={(el) => void cards.current.set(group.id, el)}>
            <GroupCard group={group} missing={tried && missing.includes(group)} />
          </div>
        ))}
        <WatchedModules />
        <Card className="p-4 sm:p-5">
          <label className="flex cursor-pointer items-start justify-between gap-4">
            <span>
              <span className="block text-body-xl font-medium text-ink">Exercícios do curso mesmo sabendo a teoria</span>
              <span className="mt-0.5 block text-label leading-relaxed text-faint">
                Fixação e Embasamento continuam disponíveis como prática opcional nas habilidades que você já domina.
              </span>
            </span>
            <input
              type="checkbox"
              role="switch"
              checked={knowledge.keepUnPractice}
              onChange={() => dispatch({ type: 'setKeepUnPractice', value: !knowledge.keepUnPractice })}
              className="mt-1 size-5 shrink-0 accent-violet"
            />
          </label>
        </Card>
      </div>

      <Eyebrow className="mt-8 px-1">Depois</Eyebrow>
      <p className="mt-2 px-1 text-body-sm leading-relaxed text-faint">
        Aulas assistidas, exercícios feitos e problemas resolvidos ajustam esta avaliação. Você pode voltar aqui quando quiser.
      </p>
      <Button variant="primary" size="lg" className="mt-6 w-full" onClick={finish}>
        {knowledge.onboardedAt ? 'Salvar' : 'Concluir'}
      </Button>
      {missing.length > 0 && (
        <p role={tried ? 'alert' : undefined} className={cn('mt-3 px-1 text-body-sm leading-relaxed', tried ? 'text-violet-soft' : 'text-faint')}>
          {missing.length === 1 ? 'Falta responder 1 área' : `Faltam ${missing.length} áreas`}: {missing.map((g) => g.name).join(', ')}. "Não estudei" também é resposta.
        </p>
      )}
    </Page>
  )
}
