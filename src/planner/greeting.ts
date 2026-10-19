import { listPt } from '../lib/text'
import type { Plans } from './plans'

/*
 * A frase do topo de Hoje — muda com o dia e com a situação.
 *
 * A situação sai do plano (véspera, dia de prova, sessão, só escola, dia livre).
 * A frase é escolhida por uma semente: a mesma enquanto o app está aberto (não
 * pisca ao trocar de aba) e outra quando você volta. Nada aqui inventa prova
 * ou conteúdo: só usa o nome da matéria que está na sua agenda.
 */

export type GreetingSituation =
  | { kind: 'eve'; subjects: string[]; prepDone: boolean }
  | { kind: 'exam-day'; subjects: string[] }
  | { kind: 'study' }
  | { kind: 'session-done' }
  | { kind: 'school-only'; subject: string }
  | { kind: 'free' }

/** Qual é a situação de hoje, pelo plano. */
export function situationFrom(plans: Plans): GreetingSituation {
  const { today, current, todaySession } = plans
  const blocked = current.blockedDays.find((d) => d.date === today)
  if (blocked?.kind === 'eve') {
    // feita só se cada prova de amanhã teve a sua preparação concluída (sem tempo para alguma, não está
    // feita); cada preparação feita vale para uma prova só, mesmo com duas da mesma matéria
    const done = current.schoolBlocks.filter((b) => b.date === today && b.kind === 'eve' && b.done)
    const prepDone = blocked.subjects.every((subject) => {
      const i = done.findIndex((b) => b.subject === subject)
      return i >= 0 && !!done.splice(i, 1).length
    })
    return { kind: 'eve', subjects: blocked.subjects, prepDone }
  }
  if (blocked?.kind === 'exam') return { kind: 'exam-day', subjects: blocked.subjects }
  if (todaySession) {
    return todaySession.tasks.every((t) => t.done) ? { kind: 'session-done' } : { kind: 'study' }
  }
  const school = current.schoolBlocks.find((b) => b.date === today)
  if (school) return { kind: 'school-only', subject: school.subject }
  return { kind: 'free' }
}

/** matéria sem acento e em minúsculas, para achar as frases dela */
const norm = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()

/** frases de véspera por matéria (a reclamação de estimação de cada uma) */
const EVE_BY_SUBJECT: Array<{ match: RegExp; lines: string[] }> = [
  // antes de Física, que está dentro de "Educação Física"
  { match: /educacao fisica/, lines: ['Prova de Educação Física? Alonga e confia.'] },
  {
    match: /portugues|gramatica/,
    lines: [
      'Véspera de Português. Crase, por que você existe?',
      'Português amanhã. Que a vírgula esteja com você.',
      'Prova de Português amanhã. Sujeito oculto, apareça.',
    ],
  },
  {
    match: /redacao/,
    lines: ['Redação amanhã. Introdução, desenvolvimento e coragem.', 'Véspera de Redação. Hoje o rascunho é seu melhor amigo.'],
  },
  {
    match: /literatura/,
    lines: ['Literatura amanhã. Capitu traiu ou não? Estude e descubra.', 'Véspera de Literatura. Machado de Assis, conto com você.'],
  },
  {
    match: /fisica/,
    lines: ['Física amanhã. Que a força resultante esteja com você.', 'Véspera de Física. Até a gravidade pesa mais hoje.'],
  },
  {
    match: /quimica/,
    lines: ['Química amanhã. Tudo reage, menos a vontade de estudar.', 'Véspera de Química: hoje é equilibrar equações e emoções.'],
  },
  {
    match: /biologia/,
    lines: ['Biologia amanhã. Mitocôndria, a usina de força, presente!', 'Véspera de Biologia. Hora de lembrar nome de organela.'],
  },
  {
    match: /historia/,
    lines: ['História amanhã. Quem esquece o passado repete… a prova.', 'Véspera de História. Datas, datas e mais datas.'],
  },
  {
    match: /geografia/,
    lines: ['Geografia amanhã. Bora não se perder no mapa.', 'Véspera de Geografia. Latitude alta de foco, por favor.'],
  },
  {
    match: /ingles|english/,
    lines: ['English test tomorrow. No excuses, let’s go.', 'Inglês amanhã. The book is on the table, e a revisão também.'],
  },
  { match: /espanhol/, lines: ['Espanhol amanhã. ¡Vamos que vamos!'] },
  { match: /filosofia/, lines: ['Filosofia amanhã. Estudar ou não estudar? Estudar.'] },
  { match: /sociologia/, lines: ['Sociologia amanhã. Hoje o fato social é revisar.'] },
  { match: /matematica/, lines: ['Matemática amanhã. Essa a gente tira de letra… ou de número.'] },
  { match: /\bartes?\b/, lines: ['Artes amanhã. Até a revisão precisa de estilo.'] },
]

const EVE_GENERIC = [
  'Véspera de {materia}. A olimpíada tira folga hoje.',
  'Amanhã tem {materia}. Hoje o foco é ela.',
  '{materia} amanhã. Revisão com calma, sem pânico.',
]

const EVE_MANY = [
  '{n} provas amanhã. Quem montou esse calendário?',
  'Combo de provas amanhã: {lista}. Uma de cada vez.',
  '{n} provas amanhã. Respira e vai por partes.',
]

const EVE_DONE = [
  'Revisão de {lista} feita. Agora é dormir cedo.',
  'Preparação feita. Amanhã você arrasa em {lista}.',
]

const EXAM_DAY = ['Dia de prova de {lista}. Você estudou: confia.', 'Hoje tem {lista}. Boa prova!', 'Prova de {lista} hoje. Depois, descanso merecido.']

const STUDY = [
  'Vamos estudar?',
  'Bora treinar umas ideias?',
  'Hoje tem matemática no cardápio.',
  'Bora contar umas possibilidades?',
  'Um problema de cada vez. Vamos?',
  'Lápis, papel e combinatória.',
  'Partiu sessão de hoje?',
]

const SESSION_DONE = ['Sessão feita! Pode se gabar um pouco.', 'Missão de hoje cumprida.', 'Feito por hoje. Descansa, que você mereceu.']

const SCHOOL_ONLY = ['Hoje é dia de {materia}. A matemática espera.', 'Bora de {materia} hoje.', '{materia} hoje, olimpíada amanhã.']

const FREE = [
  'Dia livre. Nem o Atlas vai te cobrar nada.',
  'Hoje é folga. Aproveita!',
  'Nada no plano hoje. Descansar também é treino.',
  'Dia livre! Se bater vontade, o banco olímpico está aí.',
]

const COUNT = ['', 'Uma', 'Duas', 'Três', 'Quatro', 'Cinco', 'Seis']

const pick = (lines: string[], seed: number) => lines[Math.abs(Math.trunc(seed)) % lines.length]

const fill = (line: string, subjects: string[]) =>
  line
    .replaceAll('{materia}', subjects[0] ?? '')
    .replaceAll('{lista}', listPt(subjects))
    .replaceAll('{n}', COUNT[subjects.length] ?? String(subjects.length))

/** A frase de hoje para a situação, escolhida pela semente. */
export function greetingFor(situation: GreetingSituation, seed: number): string {
  switch (situation.kind) {
    case 'eve': {
      const { subjects } = situation
      if (situation.prepDone) return fill(pick(EVE_DONE, seed), subjects)
      if (subjects.length > 1) return fill(pick(EVE_MANY, seed), subjects)
      const own = EVE_BY_SUBJECT.find((s) => s.match.test(norm(subjects[0])))
      return fill(pick(own?.lines ?? EVE_GENERIC, seed), subjects)
    }
    case 'exam-day':
      return fill(pick(EXAM_DAY, seed), situation.subjects)
    case 'study':
      return pick(STUDY, seed)
    case 'session-done':
      return pick(SESSION_DONE, seed)
    case 'school-only':
      return fill(pick(SCHOOL_ONLY, seed), [situation.subject])
    case 'free':
      return pick(FREE, seed)
  }
}

/** Todas as frases (para os testes conferirem tamanho e placeholders). */
export const ALL_GREETING_LINES = [
  ...EVE_BY_SUBJECT.flatMap((s) => s.lines),
  ...EVE_GENERIC,
  ...EVE_MANY,
  ...EVE_DONE,
  ...EXAM_DAY,
  ...STUDY,
  ...SESSION_DONE,
  ...SCHOOL_ONLY,
  ...FREE,
]
