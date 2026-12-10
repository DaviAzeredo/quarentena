/*
 * NAVIO DE APOIO (arvore R2-B2): posto so na agua, com agua em volta (nao encalha no canal estreito).
 * A cada NAVIO.cada segundos dispara uma salva de NAVIO.salva granadas no bloco de 12 m mais cheio de
 * zumbis visiveis no alcance, sem civil nem soldado no raio. Espalhamento pelo rng do mundo.
 */
import { CEL, G_AGUA, NAVIO, T_ZUMBI } from './constantes.ts'
import { TIME_EXERCITO, type Mundo } from './mundo.ts'
import { R2B2, liberado } from './arvore.ts'
import { cobrar } from './estruturas.ts'
import { escondido, eventoTiro, gentePerto } from './combate.ts'
import { iluminado, luzDoDia } from './armadilhas.ts'

export function criarNavio(m: Mundo, j: number, x: number, y: number): boolean {
  const jog = m.jogadores[j], g = m.grade
  if (!jog || jog.time !== TIME_EXERCITO) return false
  if (!liberado(m, j, R2B2)) { m.msg(j, 'Navio: libere na árvore'); return false }
  if (m.navios.filter((n) => n.dono === j).length >= NAVIO.max) { m.msg(j, 'Limite de ' + NAVIO.max + ' navios'); return false }
  const c = g.cel(x, y), cx = c % g.W, cy = (c - cx) / g.W, f = NAVIO.folga
  for (let dy = -f; dy <= f; dy++) for (let dx = -f; dx <= f; dx++) {
    const nx = cx + dx, ny = cy + dy
    if (nx < 0 || ny < 0 || nx >= g.W || ny >= g.H || g.tipo[ny * g.W + nx] !== G_AGUA) { m.msg(j, 'Navio só na água aberta'); return false }
  }
  if (!cobrar(m, j, NAVIO.custo)) return false
  m.navios.push({ id: m.novoId(), dono: j, x: g.centroX(c), y: g.centroY(c), prox: m.passo + m.emPassos(NAVIO.cada), tiros: 0 })
  m.versaoEstruturas++
  return true
}

/** salvas dos navios (so no combate) */
export function passoNavios(m: Mundo): void {
  if (!m.navios.length) return
  const g = m.grade, W = g.W, e = m.e, cab = m.hash.cabeca, prox = m.hash.prox
  const noite = luzDoDia(m) < 0.5
  for (const nv of m.navios) {
    if (m.passo < nv.prox) continue
    nv.prox = m.passo + m.emPassos(NAVIO.cada)
    const dens = m.densidadeZumbis(), bw = Math.ceil(W / 4), rb = Math.ceil(NAVIO.alcance / (4 * CEL))
    const b0x = Math.floor(nv.x / (4 * CEL)), b0y = Math.floor(nv.y / (4 * CEL)), r2 = NAVIO.alcance * NAVIO.alcance
    let alvo = -1, nota = 2
    for (let by = Math.max(0, b0y - rb); by <= b0y + rb && by < Math.ceil(g.H / 4); by++) for (let bx = Math.max(0, b0x - rb); bx <= b0x + rb && bx < bw; bx++) {
      const d = dens[by * bw + bx]
      if (d < nota) continue
      const px = (bx * 4 + 2) * CEL - nv.x, py = (by * 4 + 2) * CEL - nv.y
      if (px * px + py * py > r2) continue
      let z = -1
      for (let cy = by * 4; cy < by * 4 + 4 && z < 0; cy++) for (let cx = bx * 4; cx < bx * 4 + 4 && z < 0; cx++) {
        if (cx >= W || cy >= g.H) continue
        for (let i = cab[cy * W + cx]; i >= 0; i = prox[i]) if (e.tipo[i] === T_ZUMBI && !escondido(m, i)) { z = i; break }
      }
      if (z < 0 || (noite && !iluminado(m, e.x[z], e.y[z])) || gentePerto(m, e.x[z], e.y[z], NAVIO.raio + 3)) continue
      nota = d + 1; alvo = z
    }
    if (alvo < 0) continue
    for (let k = 0; k < NAVIO.salva; k++) {
      const x = e.x[alvo] + (m.rng.f() - 0.5) * 14, y = e.y[alvo] + (m.rng.f() - 0.5) * 14
      eventoTiro(m, nv.x, nv.y, 4, x, y, 0)
      m.granadas.push({ x, y, t: m.passo + m.emPassos(3) + k, dano: NAVIO.dano, raio: NAVIO.raio, dono: nv.dono, estrutura: 0 })
      nv.tiros++
    }
  }
}
