import { useId } from 'react'
import type { StudyStatus } from '../data/types'

/*
 * Anel segmentado em perspectiva — cada bloco é uma atividade do módulo.
 * Blocos acesos = atividades concluídas (dado real, local). O próximo bloco
 * pulsa de leve. Desenhado em SVG puro: faces superiores, paredes externas
 * (metade da frente) e internas (metade de trás), pintadas de trás para frente.
 */

const W = 340
const HGT = 150
const CX = W / 2
const CY = 60
const R_OUT = 150
const R_IN = 110
const TILT = 0.32
const WALL = 20
const MAX_SEGMENTS = 24
const TAU = Math.PI * 2
const START = Math.PI * 0.82 // frente-esquerda; o progresso varre a frente do anel

type SegmentState = 'idle' | 'lit' | 'active'

interface Segment {
  index: number
  lo: number
  hi: number
  depth: number
  state: SegmentState
}

const pt = (theta: number, r: number, dy = 0) =>
  `${(CX + r * Math.cos(theta)).toFixed(2)},${(CY + r * TILT * Math.sin(theta) + dy).toFixed(2)}`

function arc(a: number, b: number, r: number, dy = 0): string[] {
  const steps = Math.max(2, Math.ceil(Math.abs(b - a) / 0.05))
  return Array.from({ length: steps + 1 }, (_, i) => pt(a + ((b - a) * i) / steps, r, dy))
}

const band = (a: number, b: number) => [...arc(a, b, R_OUT), ...arc(b, a, R_IN)].join(' ')
const wall = (a: number, b: number, r: number) => [...arc(a, b, r), ...arc(b, a, r, WALL)].join(' ')

/** Interseção de [lo, hi] com as janelas onde a face fica visível. */
function visible(lo: number, hi: number, windows: Array<[number, number]>): Array<[number, number]> {
  const shift = Math.floor(lo / TAU) * TAU
  const a = lo - shift
  const b = hi - shift
  const out: Array<[number, number]> = []
  for (const [w0, w1] of windows) {
    const s = Math.max(a, w0)
    const e = Math.min(b, w1)
    if (e - s > 0.001) out.push([s, e])
  }
  return out
}

const FRONT: Array<[number, number]> = [
  [0, Math.PI],
  [TAU, TAU + Math.PI],
]
const BACK: Array<[number, number]> = [
  [Math.PI, TAU],
  [TAU + Math.PI, 2 * TAU],
]

interface OrbitRingProps {
  /** estado de cada atividade, na ordem do módulo */
  statuses: StudyStatus[]
  /** índice (no módulo) da próxima atividade */
  activeIndex?: number
  label?: string
  title?: string
  className?: string
}

export function OrbitRing({ statuses, activeIndex, label, title, className }: OrbitRingProps) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const total = statuses.length
  const done = statuses.filter((s) => s === 'done').length
  const count = Math.max(1, Math.min(total, MAX_SEGMENTS))
  // acima de MAX_SEGMENTS, cada bloco agrupa atividades vizinhas e só acende com todas concluídas
  const starts = Array.from({ length: count + 1 }, (_, i) => Math.floor((i * total) / count))
  const stateOf = (index: number): SegmentState => {
    const from = starts[index]
    const to = starts[index + 1]
    if (to > from && statuses.slice(from, to).every((s) => s === 'done')) return 'lit'
    if (activeIndex !== undefined && activeIndex >= from && activeIndex < to) return 'active'
    return 'idle'
  }

  const span = TAU / count
  const gap = Math.min(0.045, span * 0.14)

  const segments: Segment[] = Array.from({ length: count }, (_, index) => {
    const hi = START - index * span - gap / 2
    const lo = START - (index + 1) * span + gap / 2
    return { index, lo, hi, depth: Math.sin((lo + hi) / 2), state: stateOf(index) }
  }).sort((a, b) => a.depth - b.depth)

  const g = (name: string) => `url(#${id}-${name})`

  const renderFaces = (seg: Segment, tone: 'idle' | 'lit') => {
    const shade = (0.3 * (1 - seg.depth)) / 2
    return (
      <>
        {visible(seg.lo, seg.hi, BACK).map(([a, b], i) => (
          <g key={`in-${i}`}>
            <polygon points={wall(a, b, R_IN)} fill={g(`${tone}-inner`)} />
            <polygon points={wall(a, b, R_IN)} fill={g('wall-shade')} />
          </g>
        ))}
        {visible(seg.lo, seg.hi, FRONT).map(([a, b], i) => (
          <g key={`out-${i}`}>
            <polygon points={wall(a, b, R_OUT)} fill={g(`${tone}-wall`)} />
            <polygon points={wall(a, b, R_OUT)} fill={g('wall-shade')} />
          </g>
        ))}
        <polygon points={band(seg.lo, seg.hi)} fill={g(`${tone}-top`)} />
        {shade > 0.01 && <polygon points={band(seg.lo, seg.hi)} fill="#000" opacity={shade} />}
        <polyline
          points={arc(seg.lo, seg.hi, R_OUT).join(' ')}
          fill="none"
          stroke="#fff"
          strokeOpacity={tone === 'lit' ? 0.45 : 0.2}
          strokeWidth={0.8}
          strokeLinecap="round"
        />
        <polyline
          points={arc(seg.lo, seg.hi, R_IN).join(' ')}
          fill="none"
          stroke="#fff"
          strokeOpacity={tone === 'lit' ? 0.2 : 0.06}
          strokeWidth={0.6}
        />
      </>
    )
  }

  return (
    <svg viewBox={`0 0 ${W} ${HGT}`} className={className} role="img" aria-label={title}>
      {title && <title>{title}</title>}
      <defs>
        <linearGradient id={`${id}-lit-top`} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2={W} y2="0">
          <stop offset="0" stopColor="#4a33c4" />
          <stop offset="0.17" stopColor="#8f78ff" />
          <stop offset="0.31" stopColor="#d2c8ff" />
          <stop offset="0.45" stopColor="#7c5cff" />
          <stop offset="0.6" stopColor="#5641e0" />
          <stop offset="0.76" stopColor="#a796ff" />
          <stop offset="0.9" stopColor="#6d8dff" />
          <stop offset="1" stopColor="#3555d6" />
        </linearGradient>
        <linearGradient id={`${id}-lit-wall`} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2={W} y2="0">
          <stop offset="0" stopColor="#21176a" />
          <stop offset="0.24" stopColor="#5a44df" />
          <stop offset="0.4" stopColor="#a08cff" />
          <stop offset="0.55" stopColor="#3b2aa6" />
          <stop offset="0.76" stopColor="#7864f4" />
          <stop offset="1" stopColor="#22307a" />
        </linearGradient>
        <linearGradient id={`${id}-lit-inner`} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2={W} y2="0">
          <stop offset="0" stopColor="#3c2ca0" />
          <stop offset="0.5" stopColor="#16113f" />
          <stop offset="1" stopColor="#2c3a92" />
        </linearGradient>
        <linearGradient id={`${id}-idle-top`} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2={W} y2="0">
          <stop offset="0" stopColor="#1d1c27" />
          <stop offset="0.18" stopColor="#3b3950" />
          <stop offset="0.32" stopColor="#6c6890" />
          <stop offset="0.46" stopColor="#2b2a3a" />
          <stop offset="0.7" stopColor="#4a4766" />
          <stop offset="1" stopColor="#1c1b26" />
        </linearGradient>
        <linearGradient id={`${id}-idle-wall`} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2={W} y2="0">
          <stop offset="0" stopColor="#0f0f15" />
          <stop offset="0.28" stopColor="#262533" />
          <stop offset="0.4" stopColor="#45425c" />
          <stop offset="0.58" stopColor="#1a1a24" />
          <stop offset="0.8" stopColor="#2c2a3c" />
          <stop offset="1" stopColor="#0f0f15" />
        </linearGradient>
        <linearGradient id={`${id}-idle-inner`} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2={W} y2="0">
          <stop offset="0" stopColor="#2a2838" />
          <stop offset="0.5" stopColor="#101016" />
          <stop offset="1" stopColor="#282636" />
        </linearGradient>
        <linearGradient id={`${id}-wall-shade`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#000" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity="0.6" />
        </linearGradient>
        <radialGradient id={`${id}-glow`} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#7c5cff" stopOpacity={0.22 + 0.2 * (total ? done / total : 0)} />
          <stop offset="1" stopColor="#7c5cff" stopOpacity="0" />
        </radialGradient>
        <filter id={`${id}-blur`} x="-20%" y="-50%" width="140%" height="200%">
          <feGaussianBlur stdDeviation="3" />
        </filter>
      </defs>

      <ellipse cx={CX} cy={CY + WALL + 22} rx={R_OUT + 8} ry={30} fill={g('glow')} />

      {segments.map((seg) => (
        <g key={seg.index}>
          {renderFaces(seg, 'idle')}
          {seg.state === 'lit' && (
            <g className="ring-lit" style={{ animationDelay: `${seg.index * 45}ms` }}>
              {renderFaces(seg, 'lit')}
            </g>
          )}
          {seg.state === 'active' && (
            <g className="ring-pulse">
              <polygon
                points={band(seg.lo, seg.hi)}
                fill="#7c5cff"
                fillOpacity={0.35}
                stroke="#a592ff"
                strokeWidth={1.4}
                filter={`url(#${id}-blur)`}
              />
              <polygon points={band(seg.lo, seg.hi)} fill="none" stroke="#c4b8ff" strokeWidth={0.9} />
            </g>
          )}
        </g>
      ))}

      {label && (
        <text
          x={CX}
          y={CY + 16}
          textAnchor="middle"
          fill="#f5f7ff"
          fontSize="17"
          fontFamily="var(--font-mono)"
          letterSpacing="0.5"
          className="tabular"
        >
          {label}
        </text>
      )}
    </svg>
  )
}
