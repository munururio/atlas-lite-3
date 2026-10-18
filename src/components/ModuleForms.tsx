import { useState, type FormEvent, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import type { StudyItemType } from '../data/types'
import { cn } from '../lib/cn'
import { uid } from '../lib/text'
import { useCatalog } from '../state/catalog'
import { dispatch } from '../state/store'
import { Sheet } from './Sheet'
import { TYPE_META } from './StudyMeta'
import { toast } from './Toast'
import { Button } from './ui'

export const inputClass =
  'h-12 w-full rounded-2xl border border-line bg-raised px-4 text-[15px] text-ink placeholder:text-faint focus:border-violet/60 focus:outline-none'

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-2 block text-[13px] text-mute">{label}</span>
      {children}
    </label>
  )
}

export function ChoiceGroup<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: Array<{ value: T; label: string }>
  onChange: (value: T) => void
}) {
  return (
    <fieldset>
      <legend className="mb-2 block text-[13px] text-mute">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={value === option.value}
            onClick={() => onChange(option.value)}
            className={cn(
              'h-10 rounded-full border px-4 text-[14px] transition-colors',
              value === option.value
                ? 'border-violet/70 bg-violet/15 text-ink'
                : 'border-line text-mute hover:text-ink',
            )}
          >
            {option.label}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

export function NewModuleSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const catalog = useCatalog()
  const navigate = useNavigate()
  const [code, setCode] = useState('')
  const [title, setTitle] = useState('')
  const [areaId, setAreaId] = useState('cp')

  const close = () => {
    setCode('')
    setTitle('')
    setAreaId('cp')
    onClose()
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!title.trim()) return
    const id = uid('m')
    dispatch({
      type: 'addModule',
      module: {
        id,
        code: code.trim().toUpperCase() || 'NOVO',
        title: title.trim(),
        areaId,
        origin: 'complement',
        prerequisites: [],
        custom: true,
      },
    })
    close()
    navigate(`/trilha/${id}`)
    toast('Módulo criado')
  }

  return (
    <Sheet open={open} onClose={close} title="Novo módulo">
      <form onSubmit={submit} className="space-y-5 pt-2">
        <div className="grid grid-cols-[96px_1fr] gap-3">
          <Field label="Código">
            <input
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="C01"
              maxLength={8}
              autoCapitalize="characters"
              className={cn(inputClass, 'font-mono uppercase')}
            />
          </Field>
          <Field label="Título">
            <input
              data-autofocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex.: Logaritmos"
              maxLength={80}
              required
              className={inputClass}
            />
          </Field>
        </div>
        <ChoiceGroup
          label="Grupo"
          value={areaId}
          onChange={setAreaId}
          options={catalog.areas.map((a) => ({ value: a.id, label: a.name }))}
        />
        <p className="text-[13px] text-faint">Fica marcado como complemento, fora do curso.</p>
        <Button type="submit" variant="primary" size="lg" className="w-full" disabled={!title.trim()}>
          Criar módulo
        </Button>
      </form>
    </Sheet>
  )
}

export function AddItemSheet({ open, onClose, moduleId }: { open: boolean; onClose: () => void; moduleId: string }) {
  const [title, setTitle] = useState('')
  const [type, setType] = useState<StudyItemType>('lesson')

  const close = () => {
    setTitle('')
    setType('lesson')
    onClose()
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!title.trim()) return
    dispatch({
      type: 'addItem',
      item: { id: uid('i'), moduleId, title: title.trim(), type, custom: true },
    })
    close()
    toast('Atividade adicionada')
  }

  return (
    <Sheet open={open} onClose={close} title="Nova atividade">
      <form onSubmit={submit} className="space-y-5 pt-2">
        <Field label="Título">
          <input
            data-autofocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Nome como aparece no curso"
            maxLength={120}
            required
            className={inputClass}
          />
        </Field>
        <ChoiceGroup
          label="Tipo"
          value={type}
          onChange={setType}
          options={(Object.keys(TYPE_META) as StudyItemType[]).map((t) => ({ value: t, label: TYPE_META[t].label }))}
        />
        <Button type="submit" variant="primary" size="lg" className="w-full" disabled={!title.trim()}>
          Adicionar
        </Button>
      </form>
    </Sheet>
  )
}
