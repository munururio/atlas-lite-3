import type { ReactNode } from 'react'
import { Brand } from './Brand'
import { MobileSecondaryNav } from './SecondaryNav'
import { ScreenHeader } from './ui'
import { ViewSwitch } from './ViewSwitch'

/**
 * Cabeçalho comum de Hoje e Semana. A alternância fica acima do título, numa linha só dela, para ter a mesma
 * caixa nas duas telas (o título de Hoje é a frase do dia e muda de tamanho; o da Semana não).
 */
export function TodayHeader({ date, title, compact, stable }: { date: ReactNode; title: ReactNode; compact?: boolean; stable?: boolean }) {
  return (
    <>
      <header className="flex h-12 items-center justify-between">
        <Brand />
        <MobileSecondaryNav />
      </header>
      <div className="mt-3">
        <ViewSwitch />
      </div>
      <ScreenHeader
        layout="dated"
        className="pt-5!"
        eyebrow={<p className="text-body-sm text-faint">{date}</p>}
        title={title}
        compact={compact}
        // frase do dia: no celular reserva duas linhas, para o botão principal não pular quando a frase muda; do tablet
        // para cima as frases da sessão cabem numa linha e a reserva só abriria um vão
        titleClassName={stable ? 'min-h-[2lh] text-balance md:min-h-0' : undefined}
      />
    </>
  )
}

/** A mesma largura e as mesmas colunas em Hoje e Semana (no desktop: conteúdo à esquerda, coluna lateral à direita). */
export const TODAY_FRAME = 'mx-auto max-w-[560px] lg:max-w-none'
export const TODAY_COLUMNS = 'lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start lg:gap-12'
