import { useState, type FormEvent } from 'react'
import {
  DIFFICULTY_LABEL,
  EXAM_DIFFICULTIES,
  EXAM_TYPE_LABEL,
  EXAM_TYPES,
  type CreatedExam,
  type ExamDifficulty,
  type ExamType,
  type ExamView,
} from '../data/exams'
import { cn } from '../lib/cn'
import { isDateKey } from '../lib/dateKey'
import { applyFormChanges, newExamId } from '../state/agenda'
import { currentExam, dispatchExam, examStore } from '../state/examStore'
import { ChoiceGroup, Field, inputClass } from './ModuleForms'
import { Sheet } from './Sheet'
import { toast } from './Toast'
import { Button, Toggle } from './ui'

interface ExamSheetProps {
  open: boolean
  onClose: () => void
  /** prova em edição; ausente = nova prova */
  exam?: ExamView
  defaultDate: string
  /** matérias já usadas, para sugerir a mesma grafia */
  subjects: string[]
}

export function ExamSheet({ open, onClose, exam, defaultDate, subjects }: ExamSheetProps) {
  return (
    <Sheet open={open} onClose={onClose} title={exam ? 'Editar prova' : 'Nova prova'}>
      <ExamForm exam={exam} defaultDate={defaultDate} subjects={subjects} onClose={onClose} />
    </Sheet>
  )
}

/** Exclui com "Desfazer" que reverte só esta exclusão. */
export function removeExam(exam: ExamView) {
  if (exam.source === 'created') {
    const index = examStore.getState().created.findIndex((e) => e.id === exam.id)
    const saved = examStore.getState().created[index] as CreatedExam
    dispatchExam({ type: 'remove', id: exam.id })
    toast('Prova excluída', { label: 'Desfazer', onAction: () => dispatchExam({ type: 'restoreCreated', exam: saved, index }) })
  } else {
    dispatchExam({ type: 'remove', id: exam.id })
    toast('Prova excluída', { label: 'Desfazer', onAction: () => dispatchExam({ type: 'undelete', id: exam.id }) })
  }
}

function ExamForm({ exam, defaultDate, subjects, onClose }: Omit<ExamSheetProps, 'open'>) {
  const [subject, setSubject] = useState(exam?.subject ?? '')
  const [date, setDate] = useState(exam?.date ?? defaultDate)
  const [type, setType] = useState<ExamType>(exam?.type ?? 'trimestral')
  const [difficulty, setDifficulty] = useState<ExamDifficulty>(exam?.difficulty ?? 'normal')
  const [notes, setNotes] = useState(exam?.notes ?? '')
  // valores na abertura: ao salvar, só o que mudou desde então é aplicado
  const [opened] = useState(() => (exam ? { ...exam, notes: exam.notes ?? '' } : undefined))
  const [confirming, setConfirming] = useState(false)
  const valid = subject.trim().length > 0 && isDateKey(date)

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!valid) return
    const fields = { subject, date, type, difficulty, notes }
    if (exam && opened) {
      const latest = currentExam(exam.id)
      if (!latest) {
        toast('Esta prova foi excluída em outra aba')
      } else {
        dispatchExam({ type: 'update', id: exam.id, fields: applyFormChanges(latest, opened, fields) })
        toast('Alterações salvas')
      }
    } else {
      dispatchExam({ type: 'create', exam: { id: newExamId(), ...fields, done: false } })
      toast('Prova adicionada')
    }
    onClose()
  }

  return (
    <form onSubmit={submit} className="space-y-5 pt-2">
      {exam?.source === 'imported' && (
        <p className="text-[13px] text-faint">
          {exam.orphan
            ? 'Saiu do calendário importado. Continua aqui porque você a alterou.'
            : 'Do calendário da escola. O que você mudar aqui vale sobre o arquivo.'}
        </p>
      )}

      <Field label="Matéria">
        <input
          data-autofocus={exam ? undefined : true}
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          list="exam-subjects"
          placeholder="Ex.: Física"
          maxLength={60}
          required
          autoComplete="off"
          className={cn(inputClass, '[&::-webkit-calendar-picker-indicator]:hidden')}
        />
        <datalist id="exam-subjects">
          {subjects.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      </Field>

      <Field label="Data">
        <input
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          required
          className={cn(inputClass, 'appearance-none')}
        />
      </Field>

      <ChoiceGroup
        label="Tipo"
        value={type}
        onChange={setType}
        options={EXAM_TYPES.map((t) => ({ value: t, label: EXAM_TYPE_LABEL[t] }))}
      />

      <ChoiceGroup
        label="Dificuldade estimada"
        value={difficulty}
        onChange={setDifficulty}
        options={EXAM_DIFFICULTIES.map((d) => ({ value: d, label: DIFFICULTY_LABEL[d] }))}
      />

      <Field label="Observação (opcional)">
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={2}
          maxLength={280}
          placeholder="Conteúdo, capítulos, o que levar…"
          className={cn(inputClass, 'h-auto min-h-[76px] resize-none py-3 leading-relaxed')}
        />
      </Field>

      {exam && (
        <div className="border-t border-line pt-1">
          <Toggle
            label="Realizada"
            checked={exam.done}
            onChange={(done) => dispatchExam({ type: 'setDone', id: exam.id, done })}
          />
        </div>
      )}

      <Button type="submit" variant="primary" size="lg" className="w-full" disabled={!valid}>
        {exam ? 'Salvar' : 'Adicionar prova'}
      </Button>

      {exam &&
        (confirming ? (
          <div className="flex gap-2">
            <Button variant="ghost" className="flex-1" onClick={() => setConfirming(false)}>
              Cancelar
            </Button>
            <Button
              variant="secondary"
              className="flex-1 border-[#5a2a36] text-[#ff9aa8]"
              onClick={() => {
                removeExam(exam)
                onClose()
              }}
            >
              Excluir prova
            </Button>
          </div>
        ) : (
          <Button variant="ghost" className="w-full text-faint" onClick={() => setConfirming(true)}>
            Excluir
          </Button>
        ))}
    </form>
  )
}
