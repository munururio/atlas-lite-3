/**
 * Configuração local do Atlas.
 *
 * Link geral de material de estudo: opcional. Usado só quando a atividade e o
 * módulo não têm link próprio. Não há valor padrão; para ativar, crie `.env.local` com
 *   VITE_COURSE_HOME_URL=https://...
 * e reinicie `npm run dev` (ou rode `npm run build`). Só endereços https valem.
 */
export const COURSE_HOME_URL = httpsUrl(import.meta.env.VITE_COURSE_HOME_URL)

export function httpsUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined
  try {
    const url = new URL(value.trim())
    return url.protocol === 'https:' ? url.toString() : undefined
  } catch {
    return undefined
  }
}
