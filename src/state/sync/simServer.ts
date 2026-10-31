import type { Cursor } from './history'
import { SyncServerError, type EditFields, type ServerEdit, type SyncServer } from './engine'

/*
 * Servidor simulado, só para os testes. Segue as mesmas regras de `firestore.rules`
 * (escritas de novo aqui, sem usar o código do motor, para o teste não ser circular):
 * só criar, nunca alterar nem apagar; campos e id conferidos; `serverAt` dado pelo servidor.
 *
 * Falhas que dá para provocar: sem conexão, confirmação perdida (grava e responde erro),
 * recebimento interrompido depois de algumas páginas, horário do servidor congelado
 * (várias edições com o mesmo horário) e documento gravado com horário antigo, que
 * aparece depois de outros mais novos (o que a releitura de 10 min e a contagem cobrem).
 */

const KINDS = [
  'record', 'review', 'attempt', 'problem', 'declared', 'flag', 'watched',
  'unavailable', 'postponed', 'moduleOrigin', 'customModule', 'customItem',
  'exam', 'examChange', 'prep', 'prefs', 'inProgress',
]
const FIELDS = ['kind', 'id', 'rev', 'device', 'base', 'merges', 'deleted', 'schema', 'data']

const isMap = (value: unknown) => typeof value === 'object' && value !== null && !Array.isArray(value)

/** A mesma conferência de `validEdit` em `firestore.rules`. */
export function rulesAccept(docId: string, d: Record<string, unknown>): boolean {
  const keys = Object.keys(d)
  return (
    keys.length === FIELDS.length && FIELDS.every((f) => keys.includes(f)) &&
    KINDS.includes(d.kind as string) &&
    typeof d.id === 'string' && d.id.length > 0 && d.id.length <= 400 &&
    Number.isSafeInteger(d.rev) && (d.rev as number) > 0 &&
    typeof d.device === 'string' && /^[a-z0-9]{8,40}$/.test(d.device) &&
    docId === `${d.kind}:${d.id}:${d.rev}:${d.device}` &&
    (d.base === null || typeof d.base === 'string') &&
    Array.isArray(d.merges) && d.merges.length <= 20 &&
    typeof d.deleted === 'boolean' && Number.isSafeInteger(d.schema) && isMap(d.data)
  )
}

const after = (doc: ServerEdit, cursor: Cursor | null) =>
  !cursor || doc.serverAt > cursor.at || (doc.serverAt === cursor.at && doc.docId > cursor.id)

const order = (a: ServerEdit, b: ServerEdit) => a.serverAt - b.serverAt || (a.docId < b.docId ? -1 : a.docId > b.docId ? 1 : 0)

export class SimServer implements SyncServer {
  /** documentos gravados, como no Firestore (cópias: ninguém de fora os altera) */
  readonly docs = new Map<string, ServerEdit>()
  /** horário do servidor, em ms */
  time = Date.UTC(2026, 9, 31, 12)
  /** `false`: o horário não anda (todas as gravações com o mesmo `serverAt`) */
  ticking = true
  online = true
  /** quantas criações vão gravar e responder erro de conexão (confirmação perdida) */
  loseConfirmations = 0
  private dropAfter: number | undefined
  /** chamado antes de cada operação (para intercalar aparelhos nos testes) */
  onCall?: (op: 'create' | 'get' | 'list' | 'count') => void | Promise<void>
  /** contadores de criação tentada e recusada */
  creates = 0
  denied = 0
  private pagesServed = 0

  private async enter(op: 'create' | 'get' | 'list' | 'count') {
    await this.onCall?.(op)
    // devolve o controle antes de responder, como numa rede de verdade
    await Promise.resolve()
    if (!this.online) throw new SyncServerError('unavailable', 'sem conexão')
  }

  private stamp(): number {
    if (this.ticking) this.time += 1
    return this.time
  }

  async create(docId: string, fields: EditFields): Promise<void> {
    await this.enter('create')
    this.creates++
    const copy = JSON.parse(JSON.stringify(fields)) as Record<string, unknown>
    // regra: documento existente não é recriado (seria alteração); campos conferidos
    if (this.docs.has(docId) || !rulesAccept(docId, copy)) {
      this.denied++
      throw new SyncServerError('denied', 'permission-denied')
    }
    this.docs.set(docId, { ...(copy as unknown as EditFields), docId, serverAt: this.stamp() })
    if (this.loseConfirmations > 0) {
      this.loseConfirmations--
      throw new SyncServerError('unavailable', 'a conexão caiu antes da resposta')
    }
  }

  async get(docId: string): Promise<ServerEdit | undefined> {
    await this.enter('get')
    const doc = this.docs.get(docId)
    return doc && JSON.parse(JSON.stringify(doc))
  }

  async list(cursor: Cursor | null, limit: number): Promise<ServerEdit[]> {
    await this.enter('list')
    if (this.dropAfter !== undefined && this.pagesServed >= this.dropAfter) {
      this.dropAfter = undefined
      this.pagesServed = 0
      throw new SyncServerError('unavailable', 'a conexão caiu no meio do recebimento')
    }
    this.pagesServed++
    return [...this.docs.values()].filter((doc) => after(doc, cursor)).sort(order).slice(0, limit).map((doc) => JSON.parse(JSON.stringify(doc)))
  }

  /** O recebimento cai depois de servir mais `pages` páginas (uma vez). */
  dropListAfter(pages: number) {
    this.dropAfter = pages
    this.pagesServed = 0
  }

  async count(): Promise<number> {
    await this.enter('count')
    return this.docs.size
  }

  /**
   * Grava um documento com o horário dado, por fora do fluxo normal: simula uma gravação
   * que o servidor carimbou antes mas que só aparece depois (ou uma que o aparelho pulou).
   */
  plant(docId: string, fields: EditFields, serverAt: number) {
    if (!rulesAccept(docId, fields as unknown as Record<string, unknown>)) throw new Error(`documento inválido: ${docId}`)
    this.docs.set(docId, { ...JSON.parse(JSON.stringify(fields)), docId, serverAt })
  }
}
