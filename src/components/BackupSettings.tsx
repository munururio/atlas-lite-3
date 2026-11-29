import { Check, Download, FileCheck, Upload } from 'lucide-react'
import { useRef, useState, type ChangeEvent } from 'react'
import { clearAllDrafts } from '../lib/answerDraft'
import { cn } from '../lib/cn'
import { plural } from '../lib/text'
import {
  BACKUP_AREAS,
  BackupError,
  backupFileName,
  backupText,
  compareBackup,
  createBackup,
  readBackupFile,
  readUndo,
  restoreBackup,
  summarize,
  undoRestore,
  type BackupArea,
  type BackupData,
  type BackupRead,
  type BackupSummary,
} from '../state/backup'
import { examStore, schoolCalendar, type KeyValueStorage } from '../state/examStore'
import { settingsStore } from '../state/settingsStore'
import { getState, reloadState } from '../state/store'
import { Sheet } from './Sheet'
import { toast } from './Toast'
import { Button, Card, Eyebrow } from './ui'

type Mode = 'check' | 'restore'

const AREA_LABEL: Record<BackupArea, string> = {
  state: 'Progresso de matemática',
  exams: 'Agenda',
  settings: 'Preferências',
}

/** Linhas do resumo: rótulo e contagem, por área. */
const ROWS: Record<BackupArea, Array<[string, (s: BackupSummary) => number]>> = {
  state: [
    ['Atividades concluídas', (s) => s.state.done],
    ['Em andamento', (s) => s.state.inProgress],
    ['Revisões', (s) => s.state.reviews],
    ['Módulos e atividades criados por você', (s) => s.state.created],
    ['Habilidades avaliadas', (s) => s.state.declared],
    ['Tentativas de desafios', (s) => s.state.attempts],
  ],
  exams: [
    ['Provas criadas no app', (s) => s.exams.created],
    ['Provas do calendário com alterações suas', (s) => s.exams.changed],
    ['Preparações feitas', (s) => s.exams.prep],
  ],
  settings: [['Ajustes', (s) => s.settings.adjusted]],
}

const dateTime = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })

function deviceStorage(): KeyValueStorage | undefined {
  try {
    return window.localStorage
  } catch {
    return undefined
  }
}

const current = (): BackupData => ({ state: getState(), exams: examStore.getState(), settings: settingsStore.getState() })

/** As três áreas passam a ler o que foi gravado (as outras abas recebem o evento `storage`). */
function reloadAll() {
  reloadState()
  examStore.reload()
  settingsStore.reload()
}

const NO_STORAGE = 'Este navegador não deixa o Atlas gravar dados (talvez esteja numa janela anônima).'

/** Backup externo: baixar, conferir e restaurar, com uma cópia no aparelho para desfazer. */
export function BackupSettings() {
  const input = useRef<HTMLInputElement>(null)
  const mode = useRef<Mode>('check')
  const [opened, setOpened] = useState<{ mode: Mode; read: BackupRead } | null>(null)
  const [undo, setUndo] = useState(() => {
    const storage = deviceStorage()
    return storage && readUndo(storage)
  })
  const [confirmingUndo, setConfirmingUndo] = useState(false)

  const download = () => {
    const now = new Date()
    const url = URL.createObjectURL(new Blob([backupText(createBackup(current(), now.toISOString()))], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = backupFileName(now)
    document.body.append(link)
    link.click()
    link.remove()
    // o download começa no clique; o endereço só pode sumir depois
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
    toast('Backup baixado')
  }

  const choose = (next: Mode) => {
    mode.current = next
    input.current?.click()
  }

  const onFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    // escolher o mesmo arquivo de novo também precisa avisar
    event.target.value = ''
    if (!file) return
    setOpened({ mode: mode.current, read: await readBackupFile(file, schoolCalendar.exams) })
  }

  /** Troca as três áreas e oferece desfazer. `false` se nada mudou. */
  const replace = (write: (storage: KeyValueStorage) => void): boolean => {
    const storage = deviceStorage()
    try {
      if (!storage) throw new BackupError(NO_STORAGE)
      write(storage)
    } catch (error) {
      toast(error instanceof BackupError ? error.message : 'Não deu para gravar neste aparelho. Nada foi alterado.')
      // se a volta falhou, a cópia com os dados de antes precisa aparecer na seção
      if (storage) setUndo(readUndo(storage))
      return false
    }
    reloadAll()
    // o progresso foi trocado (backup restaurado ou a cópia de antes): nenhuma resposta em andamento é dele (PR5a)
    clearAllDrafts()
    setUndo(readUndo(storage))
    return true
  }

  const backToCopy = () => {
    setConfirmingUndo(false)
    if (replace((storage) => undoRestore(storage))) toast('Dados trocados pela cópia guardada')
  }

  const restore = (data: BackupData) => {
    if (!replace((storage) => restoreBackup(storage, data))) return
    setOpened(null)
    toast('Backup restaurado', { label: 'Desfazer', onAction: backToCopy })
  }

  return (
    <section aria-labelledby="backup-heading">
      <Eyebrow className="mb-3 px-1">
        <span id="backup-heading">Backup</span>
      </Eyebrow>
      <Card className="divide-y divide-line/70">
        <div className="px-4 py-3.5">
          <p className="text-body leading-relaxed text-mute">
            O progresso, a agenda e as preferências ficam só neste navegador. Baixe um backup de vez em quando e guarde o arquivo
            fora do aparelho, no Drive, no e-mail ou no computador.
          </p>
          <Button variant="secondary" className="mt-3 w-full" onClick={download}>
            <Download size={18} aria-hidden />
            Baixar backup
          </Button>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <Button variant="ghost" className="border border-border-control" onClick={() => choose('check')}>
              <FileCheck size={18} aria-hidden />
              Conferir
            </Button>
            <Button variant="ghost" className="border border-border-control" onClick={() => choose('restore')}>
              <Upload size={18} aria-hidden />
              Restaurar
            </Button>
          </div>
          <input ref={input} type="file" className="hidden" onChange={onFile} aria-label="Arquivo de backup" tabIndex={-1} />
        </div>
        {undo && (
          <div className="px-4 py-3.5">
            <p className="text-body text-ink">Cópia para desfazer</p>
            <p className="mt-0.5 text-label text-faint">Guardada em {dateTime.format(new Date(undo.savedAt))}, antes da última troca de dados.</p>
            {confirmingUndo ? (
              <div className="mt-2.5 flex gap-2">
                <Button variant="ghost" className="flex-1" onClick={() => setConfirmingUndo(false)}>
                  Cancelar
                </Button>
                <Button variant="secondary" className="flex-1" onClick={backToCopy}>
                  Voltar à cópia
                </Button>
              </div>
            ) : (
              <Button variant="ghost" className="mt-2 w-full border border-border-control" onClick={() => setConfirmingUndo(true)}>
                Voltar a esta cópia
              </Button>
            )}
            {confirmingUndo && <p className="mt-2 text-label text-faint">O que está no aparelho agora fica guardado no lugar dela.</p>}
          </div>
        )}
        <p className="px-4 py-3 text-label leading-relaxed text-faint">
          Ao restaurar, o Atlas guarda neste navegador uma cópia do que havia antes, só para desfazer. Ela some se os dados do
          navegador forem apagados: contra isso, só o arquivo baixado protege.
        </p>
      </Card>

      <BackupSheet opened={opened} onClose={() => setOpened(null)} onRestore={restore} />
    </section>
  )
}

function BackupSheet({
  opened,
  onClose,
  onRestore,
}: {
  opened: { mode: Mode; read: BackupRead } | null
  onClose: () => void
  onRestore: (data: BackupData) => void
}) {
  const read = opened?.read
  const title = !read ? '' : !read.ok ? 'Arquivo recusado' : opened.mode === 'check' ? 'Conferir backup' : 'Restaurar backup'
  return (
    <Sheet open={!!read} onClose={onClose} title={title}>
      {read && !read.ok && (
        <>
          <p className="pt-1 text-body-lg leading-relaxed text-mute">{read.reason}</p>
          <p className="mt-2 text-body-sm text-faint">Nada foi alterado neste aparelho.</p>
          <Button variant="secondary" className="mt-5 w-full" onClick={onClose}>
            Fechar
          </Button>
        </>
      )}
      {read?.ok && <BackupDetails mode={opened!.mode} read={read} onClose={onClose} onRestore={onRestore} />}
    </Sheet>
  )
}

function BackupDetails({
  mode,
  read,
  onClose,
  onRestore,
}: {
  mode: Mode
  read: Extract<BackupRead, { ok: true }>
  onClose: () => void
  onRestore: (data: BackupData) => void
}) {
  const device = current()
  const same = compareBackup(read.data, device)
  const differ = BACKUP_AREAS.filter((area) => !same[area])
  const file = summarize(read.data)
  const here = summarize(device)

  return (
    <div className="pt-1">
      <p className="text-body text-faint">Backup de {dateTime.format(new Date(read.exportedAt))}</p>
      <p className="mt-2 text-body-lg leading-relaxed text-mute" role="status">
        {differ.length === 0
          ? 'Arquivo válido e igual ao que está neste aparelho.'
          : `Arquivo válido, mas diferente deste aparelho em: ${differ.map((area) => AREA_LABEL[area].toLowerCase()).join(', ')}.`}
      </p>

      <table className="mt-4 w-full text-body-sm tabular">
        <thead>
          <tr className="text-faint">
            <th className="pb-1 text-left font-normal">
              <span className="sr-only">Contagem</span>
            </th>
            <th className="w-[72px] pb-1 text-right font-normal">Arquivo</th>
            <th className="w-[72px] pb-1 text-right font-normal">Aparelho</th>
          </tr>
        </thead>
        {BACKUP_AREAS.map((area) => (
          <tbody key={area} className="border-t border-line/70">
            <tr>
              <th scope="rowgroup" colSpan={3} className="pb-1 pt-3 text-left font-medium text-ink">
                <span className="flex items-center justify-between gap-2">
                  {AREA_LABEL[area]}
                  <span className={cn('flex items-center gap-1 text-label font-normal', same[area] ? 'text-blue-soft' : 'text-violet-soft')}>
                    {same[area] && <Check size={14} aria-hidden />}
                    {same[area] ? 'igual' : 'diferente'}
                  </span>
                </span>
              </th>
            </tr>
            {ROWS[area].map(([label, count]) => (
              <tr key={label} className="text-mute">
                <td className="py-0.5 pr-2">{label}</td>
                <td className="py-0.5 text-right">{count(file)}</td>
                <td className="py-0.5 text-right">{count(here)}</td>
              </tr>
            ))}
          </tbody>
        ))}
      </table>

      {mode === 'check' ? (
        <>
          {differ.length > 0 && (
            <p className="mt-4 text-body-sm leading-relaxed text-faint">
              Se você usou o app depois de baixar este arquivo, a diferença é normal. Baixe um backup novo para levar tudo.
            </p>
          )}
          <Button variant="secondary" className="mt-5 w-full" onClick={onClose}>
            Fechar
          </Button>
        </>
      ) : (
        <>
          <p className="mt-4 text-body-sm leading-relaxed text-faint">
            {differ.length === 0
              ? 'Restaurar não muda nada: o arquivo é igual ao que já está aqui.'
              : `O progresso, a agenda e as preferências deste aparelho serão trocados pelos do arquivo (${plural(differ.length, 'área muda', 'áreas mudam')}). O que está aqui agora fica guardado neste navegador, e dá para desfazer.`}
          </p>
          <div className="mt-5 flex gap-2">
            <Button variant="ghost" className="flex-1" onClick={onClose}>
              Cancelar
            </Button>
            <Button variant="primary" className="flex-1" onClick={() => onRestore(read.data)}>
              Restaurar
            </Button>
          </div>
        </>
      )}
    </div>
  )
}
