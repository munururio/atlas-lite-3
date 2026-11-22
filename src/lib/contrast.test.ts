import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { lerp, over, parseHex, ratio, toHex, type RGB } from './contrast'

// Lê os tokens de verdade (src/index.css) e mede cada par de cores que a interface usa.
// Texto normal ≥ 4,5:1; bordas que identificam controles, anel de foco e marcas ≥ 3:1.
// `PRINT_CONTRAST=1 npx vitest run src/lib/contrast.test.ts` imprime a tabela (a mesma da descrição do PR1b).
const css = readFileSync(new URL('../index.css', import.meta.url), 'utf8')

function block(start: string) {
  const at = css.indexOf(start)
  if (at < 0) throw new Error(`bloco não encontrado: ${start}`)
  const open = css.indexOf('{', at)
  return css.slice(open + 1, css.indexOf('}', open))
}

const declarations = (body: string) =>
  Object.fromEntries([...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]))

const root = declarations(block('@theme static {'))
const aliases = declarations(block('@theme {'))
const hero = declarations(block('.surface-hero {'))

type Scope = 'escuro' | 'cartão claro'
function resolve(name: string, scope: Scope, seen = new Set<string>()): string {
  if (seen.has(name)) throw new Error(`ciclo em --${name}`)
  seen.add(name)
  const value = (scope === 'cartão claro' && hero[name]) || root[name] || aliases[name]
  if (!value) throw new Error(`token --${name} não existe`)
  const ref = value.match(/^var\(--([\w-]+)\)$/)
  return ref ? resolve(ref[1], scope, seen) : value
}

/** `name` sem o prefixo: "fg" lê --color-fg. */
const color = (name: string, scope: Scope): RGB => {
  const { rgb, alpha } = parseHex(resolve(`color-${name}`, scope))
  if (alpha < 1) throw new Error(`--${name} é translúcido; use "over"`)
  return rgb
}

interface Pair {
  fg: string
  bg: string
  /** camada translúcida entre o fundo e a frente: [token, opacidade] */
  over?: [string, number]
  kind: 'texto' | 'controle'
  where: string
  scope?: Scope
}

const PAIRS: Pair[] = [
  // texto no fundo escuro
  { fg: 'fg', bg: 'bg', kind: 'texto', where: 'texto principal no fundo' },
  { fg: 'fg', bg: 'surface', kind: 'texto', where: 'texto em cartão, folha, barra de navegação' },
  { fg: 'fg', bg: 'raised', kind: 'texto', where: 'botão secundário, campo, aviso (toast)' },
  { fg: 'fg', bg: 'raised-hover', kind: 'texto', where: 'botão secundário sob o ponteiro' },
  { fg: 'fg-muted', bg: 'bg', kind: 'texto', where: 'texto secundário no fundo' },
  { fg: 'fg-muted', bg: 'surface', kind: 'texto', where: 'texto secundário em cartão; abas inativas' },
  { fg: 'fg-muted', bg: 'raised', kind: 'texto', where: 'rótulo em campo e botão' },
  { fg: 'fg-subtle', bg: 'bg', kind: 'texto', where: 'data, legendas, títulos de seção' },
  { fg: 'fg-subtle', bg: 'surface', kind: 'texto', where: 'metadados em cartão' },
  { fg: 'fg-subtle', bg: 'raised', kind: 'texto', where: 'placeholder de campo' },
  { fg: 'accent-soft', bg: 'bg', kind: 'texto', where: 'links e destaques (âmbar)' },
  { fg: 'accent-soft', bg: 'surface', kind: 'texto', where: 'estágio, ação do aviso, ícones' },
  { fg: 'accent-soft', bg: 'raised', kind: 'texto', where: '"Desfazer" no aviso' },
  { fg: 'accent-soft', bg: 'surface', over: ['accent', 0.1], kind: 'texto', where: '"Concluído" no módulo, selo "Aprender"' },
  { fg: 'info-soft', bg: 'bg', kind: 'texto', where: 'origem do módulo' },
  { fg: 'info-soft', bg: 'surface', kind: 'texto', where: 'origem do módulo em cartão' },
  { fg: 'warning', bg: 'surface', kind: 'texto', where: 'aviso oficial da questão' },
  { fg: 'danger', bg: 'bg', kind: 'texto', where: 'erro, "Apagar"' },
  { fg: 'danger', bg: 'surface', kind: 'texto', where: 'erro em cartão' },
  { fg: 'danger', bg: 'raised', kind: 'texto', where: 'Configurações: ação de apagar progresso' },
  { fg: 'danger', bg: 'raised-hover', kind: 'texto', where: 'Configurações: ação de apagar sob o ponteiro' },
  { fg: 'success', bg: 'surface', kind: 'texto', where: 'concluído' },
  { fg: 'fg', bg: 'surface', over: ['accent', 0.2], kind: 'texto', where: 'selo de faixa, opção marcada' },
  { fg: 'fg', bg: 'surface', over: ['accent', 0.15], kind: 'texto', where: 'opção marcada (escolha, autoavaliação)' },
  { fg: 'fg', bg: 'surface', over: ['accent', 0.1], kind: 'texto', where: 'dica aberta' },
  { fg: 'fg', bg: 'surface', over: ['warning', 0.1], kind: 'texto', where: 'aviso (Notice warning)' },
  { fg: 'fg', bg: 'surface', over: ['info', 0.15], kind: 'texto', where: '"Só problemas hoje" ligado' },
  { fg: 'on-accent', bg: 'accent', kind: 'texto', where: 'aba ativa, Hoje/Semana ativo, interruptor ligado' },
  { fg: 'on-cta', bg: 'accent', kind: 'texto', where: 'botão principal (parada central)' },
  { fg: 'on-hero', bg: 'hero', kind: 'texto', where: 'cartão claro: título' },
  { fg: 'on-hero-muted', bg: 'hero', kind: 'texto', where: 'cartão claro: texto secundário' },
  { fg: 'hero', bg: 'on-hero', kind: 'texto', where: 'Hoje: botão principal no cartão "Agora" (pílula de tinta) e selo do cartão' },
  { fg: 'on-hero', bg: 'hero', kind: 'controle', where: 'Hoje: contorno do botão principal contra o cartão claro' },
  { fg: 'on-highlight', bg: 'highlight', kind: 'texto', where: 'destaque amarelo' },
  // bordas de controle, foco e marcas no fundo escuro
  { fg: 'border-control', bg: 'bg', kind: 'controle', where: 'borda de campo/botão no fundo' },
  { fg: 'border-control', bg: 'surface', kind: 'controle', where: 'borda de campo/botão em cartão' },
  { fg: 'border-control', bg: 'raised', kind: 'controle', where: 'borda de campo (fundo do próprio campo)' },
  { fg: 'border-control', bg: 'raised-hover', kind: 'controle', where: 'Configurações e Aprender: borda de botão sob o ponteiro' },
  { fg: 'accent', bg: 'surface', over: ['accent', 0.15], kind: 'controle', where: 'Configurações: borda contra o fundo da opção selecionada' },
  { fg: 'accent-soft', bg: 'raised', kind: 'controle', where: 'Aprender: ponto de revisões pendentes' },
  { fg: 'accent-soft', bg: 'raised-hover', kind: 'controle', where: 'Aprender: ponto de revisões pendentes sob o ponteiro' },
  { fg: 'focus', bg: 'bg', kind: 'controle', where: 'anel de foco no fundo' },
  { fg: 'focus', bg: 'surface', kind: 'controle', where: 'anel de foco em cartão e na barra' },
  { fg: 'focus', bg: 'raised', kind: 'controle', where: 'anel de foco em campo/botão' },
  { fg: 'focus', bg: 'raised-hover', kind: 'controle', where: 'anel de foco sob o ponteiro' },
  { fg: 'accent', bg: 'surface', kind: 'controle', where: 'aba ativa, borda de opção marcada' },
  { fg: 'accent', bg: 'bg', kind: 'controle', where: 'botão principal no fundo' },
  { fg: 'info', bg: 'surface', kind: 'controle', where: 'borda de "Só problemas hoje" ligado' },
  { fg: 'switch-thumb-muted', bg: 'raised', kind: 'controle', where: 'interruptor desligado' },
  // Semana: o dia indisponível fica vazado (fundo da página, sem opacidade); o interruptor continua operável
  { fg: 'fg-subtle', bg: 'bg', kind: 'texto', where: 'Semana: rótulo "Indisponível" do interruptor (cartão vazado)' },
  { fg: 'fg-subtle', bg: 'surface', kind: 'texto', where: 'Semana: rótulo "Livre" do interruptor' },
  { fg: 'border-control', bg: 'bg', kind: 'controle', where: 'Semana: borda do trilho desligado (cartão vazado)' },
  { fg: 'border-control', bg: 'raised', kind: 'controle', where: 'Semana: borda do trilho desligado contra o próprio trilho' },
  { fg: 'accent', bg: 'surface', kind: 'controle', where: 'Semana: trilho ligado ("Livre")' },
  { fg: 'on-accent', bg: 'accent', kind: 'controle', where: 'interruptor ligado (bolinha)' },
  { fg: 'chart-progress-low', bg: 'surface', kind: 'controle', where: 'gráfico: menor intensidade' },
  { fg: 'chart-progress-medium', bg: 'surface', kind: 'controle', where: 'gráfico: intensidade média' },
  { fg: 'chart-progress-high', bg: 'surface', kind: 'controle', where: 'gráfico: linha e barras' },
  { fg: 'chart-progress-highest', bg: 'surface', kind: 'controle', where: 'gráfico: maior intensidade' },
  { fg: 'chart-progress-assisted', bg: 'surface', kind: 'controle', where: 'gráfico: com ajuda' },
  // dentro do cartão claro (.surface-hero)
  ...([
    { fg: 'fg', bg: 'surface', kind: 'texto', where: 'título e texto' },
    { fg: 'fg-muted', bg: 'surface', kind: 'texto', where: 'texto secundário' },
    { fg: 'fg-subtle', bg: 'surface', kind: 'texto', where: 'rótulo, minutos, contagem' },
    { fg: 'accent-soft', bg: 'surface', kind: 'texto', where: 'destaque em texto' },
    { fg: 'fg', bg: 'raised', kind: 'texto', where: 'botão secundário ("Ajustar a semana")' },
    { fg: 'fg', bg: 'surface', over: ['info', 0.15], kind: 'texto', where: '"Só problemas hoje" ligado' },
    { fg: 'border-control', bg: 'surface', kind: 'controle', where: 'borda de botão' },
    { fg: 'border-control', bg: 'raised', kind: 'controle', where: 'borda de botão secundário' },
    { fg: 'info', bg: 'surface', kind: 'controle', where: 'borda de "Só problemas hoje" ligado' },
    { fg: 'focus', bg: 'surface', kind: 'controle', where: 'anel de foco' },
    { fg: 'focus', bg: 'raised', kind: 'controle', where: 'anel de foco em botão' },
  ] satisfies Pair[]).map((p) => ({ ...p, scope: 'cartão claro' as Scope })),
]

const measure = (p: Pair) => {
  const scope = p.scope ?? 'escuro'
  let bg = color(p.bg, scope)
  if (p.over) bg = over(color(p.over[0], scope), p.over[1], bg)
  return { scope, fg: color(p.fg, scope), bg, value: ratio(color(p.fg, scope), bg) }
}
const minimum = (p: Pair) => (p.kind === 'texto' ? 4.5 : 3)

describe('contraste dos tokens da identidade (src/index.css)', () => {
  it.each(PAIRS.map((p) => [`${p.scope ?? 'escuro'}: ${p.fg} sobre ${p.over ? `${p.over[0]}/${p.over[1] * 100}% em ` : ''}${p.bg} (${p.where})`, p] as const))(
    '%s',
    (_, p) => {
      expect(measure(p).value).toBeGreaterThanOrEqual(minimum(p))
    },
  )

  it('mantém o contraste de texto, pílula e foco da barra móvel sobre o fundo mais claro possível', () => {
    const scope = 'escuro'
    const surface = parseHex(resolve('color-nav-surface-translucent', scope))
    const background = over(surface.rgb, surface.alpha, [255, 255, 255])
    expect(ratio(color('fg', scope), background)).toBeGreaterThanOrEqual(4.5)
    expect(ratio(color('fg-muted', scope), background)).toBeGreaterThanOrEqual(4.5)
    expect(ratio(color('accent', scope), background)).toBeGreaterThanOrEqual(3)
    expect(ratio(color('focus', scope), background)).toBeGreaterThanOrEqual(3)
  })

  it('o texto do botão principal tem ≥ 4,5:1 em todo o gradiente, não só nas paradas', () => {
    const stops = [...resolve('gradient-cta', 'escuro').matchAll(/#[0-9a-f]{6}/gi)].map((m) => parseHex(m[0]).rgb)
    expect(stops.length).toBeGreaterThanOrEqual(2)
    const text = color('on-cta', 'escuro')
    let worst = Infinity
    for (let i = 0; i < stops.length - 1; i++) {
      for (let t = 0; t <= 1; t += 0.01) worst = Math.min(worst, ratio(text, lerp(stops[i], stops[i + 1], t)))
    }
    expect(worst).toBeGreaterThanOrEqual(4.5)
  })

  it('o foco do cartão claro não é o mesmo âmbar do fundo escuro (âmbar sobre o cartão claro fica abaixo de 3:1)', () => {
    expect(ratio(color('focus', 'escuro'), color('hero', 'escuro'))).toBeLessThan(3)
    expect(ratio(color('focus', 'cartão claro'), color('surface', 'cartão claro'))).toBeGreaterThanOrEqual(3)
  })

  if (process.env.PRINT_CONTRAST) {
    it('imprime a tabela', () => {
      const rows = PAIRS.map((p) => {
        const m = measure(p)
        const bg = p.over ? `${p.over[0]} ${p.over[1] * 100}% sobre ${p.bg}` : p.bg
        return `| ${m.scope} | \`${p.fg}\` ${toHex(m.fg)} | \`${bg}\` ${toHex(m.bg)} | ${p.where} | ${m.value.toFixed(2)}:1 | ${minimum(p)}:1 |`
      })
      console.log(['| Escopo | Frente | Fundo | Onde | Razão | Mínimo |', '| --- | --- | --- | --- | ---: | ---: |', ...rows].join('\n'))
    })
  }
})
