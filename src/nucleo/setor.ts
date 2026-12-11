/*
 * SURTO CURTO (Etapa 2, ordem do dono 2026-12-10): 12 min de combate num SETOR do mapa (3 a 15 mil
 * civis). O setor e um circulo de raio fixo (o modo decide) num dos trechos mais densos da cidade:
 * so ele recebe civis e focos, e o resto do mapa fica vazio. Escolha deterministica: blocos de 100 m
 * com o peso dos predios (area x andares, como a populacao), a soma de cada circulo e, entre os que
 * chegam a 85% do melhor, um sorteado pela semente (sem tocar o rng do mundo).
 */
import type { PredioInfo } from './grade.ts'

export interface Setor { x: number; y: number; r: number }

const BLOCO = 100

export function acharSetor(predios: readonly PredioInfo[], W: number, H: number, cel: number, r: number, semente: number): Setor {
  const larg = W * cel, alt = H * cel
  const bw = Math.max(1, Math.ceil(larg / BLOCO)), bh = Math.max(1, Math.ceil(alt / BLOCO))
  const peso = new Float64Array(bw * bh)
  for (const p of predios) {
    if (!p.portas.length) continue
    const bx = Math.min(bw - 1, Math.max(0, Math.floor(p.cx / BLOCO))), by = Math.min(bh - 1, Math.max(0, Math.floor(p.cy / BLOCO)))
    peso[by * bw + bx] += p.area * (p.andares + 1)
  }
  const rb = Math.ceil(r / BLOCO), r2 = (r / BLOCO) * (r / BLOCO)
  const soma = new Float64Array(bw * bh)
  let max = 0
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
    let s = 0
    for (let dy = -rb; dy <= rb; dy++) {
      const yy = y + dy
      if (yy < 0 || yy >= bh) continue
      for (let dx = -rb; dx <= rb; dx++) {
        const xx = x + dx
        if (xx < 0 || xx >= bw || dx * dx + dy * dy > r2) continue
        s += peso[yy * bw + xx]
      }
    }
    soma[y * bw + x] = s
    if (s > max) max = s
  }
  if (max <= 0) return { x: larg / 2, y: alt / 2, r }
  const bons: number[] = []
  for (let k = 0; k < soma.length; k++) if (soma[k] >= max * 0.85) bons.push(k)
  const k = bons[(Math.imul(semente | 0, 2654435761) >>> 0) % bons.length]
  return { x: ((k % bw) + 0.5) * BLOCO, y: (Math.floor(k / bw) + 0.5) * BLOCO, r }
}

export function noSetor(s: Setor | null, x: number, y: number, folga = 0): boolean {
  if (!s) return true
  const dx = x - s.x, dy = y - s.y, r = s.r + folga
  return dx * dx + dy * dy <= r * r
}
