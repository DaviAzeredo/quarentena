import type { MembroSala } from './sala.ts'

/*
 * PARTIDA ORGANIZADA (ordem do David, 2026-12-10): quem cria a sala manda um link para um ou mais
 * amigos; abrir o link entra direto na sala. Mesmo lado = juntos contra a IA; lados opostos =
 * uns contra os outros. O link leva so o codigo aleatorio da sala (e `tr=local` no teste de abas).
 */

const CODIGO = /^[A-Z0-9]{5}$/

/** link de convite: a pagina atual sem a busca nem o hash, com ?sala=CODIGO */
export function linkDaSala(pagina: string, codigo: string, local = false): string {
  const u = new URL(pagina)
  u.search = ''
  u.hash = ''
  u.searchParams.set('sala', codigo)
  if (local) u.searchParams.set('tr', 'local')
  return u.toString()
}

/** o convite que veio na URL (null se nao ha ou se o codigo nao e de sala) */
export function conviteDaUrl(busca: string): { codigo: string; local: boolean } | null {
  const p = new URLSearchParams(busca)
  const c = (p.get('sala') ?? '').trim().toUpperCase()
  return CODIGO.test(c) ? { codigo: c, local: p.get('tr') === 'local' } : null
}

export type Modo = 'sozinho' | 'juntos' | 'contra'
/** o que a sala vai jogar, pelos lados escolhidos (o lado sem humano fica com a IA) */
export function modoDaSala(membros: readonly MembroSala[]): { modo: Modo; iaTime: number | null } {
  const times = new Set(membros.map((m) => m.time))
  if (times.size > 1) return { modo: 'contra', iaTime: null }
  const t = membros[0]?.time ?? 0
  return { modo: membros.length > 1 ? 'juntos' : 'sozinho', iaTime: 1 - t }
}

/** nome que aparece na sala: limpo, curto, sem tags */
export function nomeLimpo(s: unknown, reserva: string): string {
  const n = String(s ?? '').replace(/[<>&"'`]/g, '').replace(/\s+/g, ' ').trim().slice(0, 16)
  return n || reserva
}
