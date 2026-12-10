/*
 * PREDIO COM VIDA E DESABAMENTO
 *   vida       cada predio tem vida pela area e pelos andares (predioHpMax). Explosao com dano de
 *              estrutura (C4, ordem de fogo, bombardeio; nunca o tiro automatico) tira vida; zumbi dentro de predio
 *              especial tambem (ver especiais.ts).
 *   desaba     com vida 0, se quem explodiu tem Demolicao (arvore R1-B2), no Ataque Aereo Pesado,
 *              num predio especial ou numa colonia da horda: quem esta dentro morre, os moradores tambem, e as ruas coladas
 *              (ate 2 celulas) viram escombro (G_ESCOMBRO), que ninguem atravessa.
 */
import { CEL, G_ESCOMBRO, G_LIVRE, T_VAZIO } from './constantes.ts'
import { TIME_EXERCITO, type Mundo } from './mundo.ts'
import { R1B2, temNo } from './arvore.ts'

export const PREDIO_HP = { base: 600, porM2Andar: 0.15 }

export function predioHpMax(m: Mundo, b: number): number {
  const p = m.grade.predios[b]
  return Math.round(PREDIO_HP.base + PREDIO_HP.porM2Andar * p.area * (p.andares + 1))
}

/** vida do predio (a tabela nasce cheia na primeira consulta) */
export function vidaPredio(m: Mundo, b: number): number {
  if (m.predioHp[b] < 0) m.predioHp[b] = predioHpMax(m, b)
  return m.predioHp[b]
}

/**
 * Dano de estrutura no predio. `desaba`: forca o desabamento com vida 0 (ataque pesado, especial);
 * senao so desaba se o dono do dano for do exercito com Demolicao. Devolve true se desabou.
 */
export function ferirPredio(m: Mundo, b: number, dano: number, dono: number, desaba = false): boolean {
  if (m.desabado[b] || dano <= 0) return false
  const v = Math.max(0, vidaPredio(m, b) - dano)
  m.predioHp[b] = v
  if (v > 0) return false
  const jog = m.jogadores[dono]
  // colonia da horda e como predio especial: com vida 0 vem abaixo (e a colonia acaba)
  const colonia = m.coloniasH.length > 0 && m.coloniasH.some((c) => c.predio === b)
  if (desaba || colonia || (jog && jog.time === TIME_EXERCITO && temNo(m, dono, R1B2))) { desabar(m, b, dono); return true }
  return false
}

/** o predio vem abaixo: mata quem esta dentro, os moradores, e fecha as ruas coladas com escombro */
export function desabar(m: Mundo, b: number, dono: number): void {
  if (m.desabado[b]) return
  const g = m.grade, e = m.e, W = g.W, H = g.H, p = g.predios[b]
  m.desabado[b] = 1; m.predioHp[b] = 0
  for (let i = 0; i < e.hi; i++) if (e.tipo[i] !== T_VAZIO && e.camada[i] === b) m.matar(i, dono)
  m.mortosColateral += m.moradores[b]
  m.moradores[b] = 0; m.fugindo[b] = 0; m.evacuando[b] = 0
  for (const gu of m.guarnicoes) if (gu.predio === b && !gu.movel) { gu.ativa = false; gu.soldados = [] }
  m.guarnicaoDe[b] = 0
  // escombro: rua livre a ate 2 celulas do predio
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (let k = 0; k < p.pts.length; k += 2) { x0 = Math.min(x0, p.pts[k]); x1 = Math.max(x1, p.pts[k]); y0 = Math.min(y0, p.pts[k + 1]); y1 = Math.max(y1, p.pts[k + 1]) }
  const cx0 = Math.max(0, Math.floor(x0 / CEL) - 2), cx1 = Math.min(W - 1, Math.floor(x1 / CEL) + 2)
  const cy0 = Math.max(0, Math.floor(y0 / CEL) - 2), cy1 = Math.min(H - 1, Math.floor(y1 / CEL) + 2)
  const novos: number[] = []
  for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) {
    const c = cy * W + cx
    if (g.tipo[c] !== G_LIVRE) continue
    let perto = false
    for (let dy = -2; dy <= 2 && !perto; dy++) for (let dx = -2; dx <= 2; dx++) {
      const nx = cx + dx, ny = cy + dy
      if (nx >= 0 && ny >= 0 && nx < W && ny < H && g.predio[ny * W + nx] === b) { perto = true; break }
    }
    if (perto) novos.push(c)
  }
  for (const c of novos) { g.tipo[c] = G_ESCOMBRO; g.mudou(c); m.escombros.push(c) }
  // quem estava na rua soterrada: morre (o predio caiu em cima)
  for (let i = 0; i < e.hi; i++) {
    if (e.tipo[i] === T_VAZIO || e.camada[i] >= 0) continue
    if (g.tipo[g.cel(e.x[i], e.y[i])] === G_ESCOMBRO) m.matar(i, dono)
  }
  if (m.eventos.length < 6000) m.eventos.push(2, p.cx, p.cy, Math.min(60, Math.sqrt(p.area)))
  g.versao++; m.versaoEstruturas++
}
