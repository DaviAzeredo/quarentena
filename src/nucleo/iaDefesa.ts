import { A_HOLOFOTE, CEL, NIVEL, G_INFANTARIA, G_ATIRADOR, G_METRALHADORA, G_MORTEIRO, G_MURO, G_PORTAO, GUARNICOES, T_CIVIL, T_ZUMBI } from './constantes.ts'
import { pontoNoPoligono } from './geom.ts'
import { TIME_EXERCITO, type Guarnicao, type Mundo } from './mundo.ts'
import { criarBarricada, criarGuarnicao, criarZona, subirNivel } from './estruturas.ts'
import { criarEsquadrao } from './esquadroes.ts'
import { pedirBombardeio, pedirHelicoptero, pedirResgate } from './apoio.ts'
import { criarArmadilha, iluminado, luzDoDia, sinalizador } from './armadilhas.ts'

/**
 * Defesa da IA: script deterministico. Roda dentro da simulacao, entao vale igual
 * em todo par do lockstep. Usa as mesmas funcoes (e o mesmo orcamento) do jogador.
 */
function jogadoresIA(m: Mundo): number[] {
  return m.jogadores.filter((j) => j.time === TIME_EXERCITO && !j.humano).map((j) => j.id)
}

/** centro de massa de civis em janelas de ~60 m */
function aglomerados(m: Mundo, n: number): [number, number][] {
  const e = m.e, B = 20 * CEL
  const bw = Math.ceil((m.W * CEL) / B), bh = Math.ceil((m.H * CEL) / B)
  const cont = new Int32Array(bw * bh)
  for (let i = 0; i < e.hi; i++) if (e.tipo[i] === T_CIVIL) cont[Math.floor(e.y[i] / B) * bw + Math.floor(e.x[i] / B)]++
  const ordem = Array.from(cont.keys()).sort((a, b) => cont[b] - cont[a] || a - b)
  const out: [number, number][] = []
  for (const k of ordem) {
    const x = ((k % bw) + 0.5) * B, y = (Math.floor(k / bw) + 0.5) * B
    // longe da borda e dos escolhidos
    if (x < 90 || y < 90 || x > m.W * CEL - 90 || y > m.H * CEL - 90) continue
    if (out.some(([ox, oy]) => (ox - x) * (ox - x) + (oy - y) * (oy - y) < 260 * 260)) continue
    out.push([x, y])
    if (out.length >= n) break
  }
  return out
}

function predioMaisAlto(m: Mundo, filtro: (p: number) => boolean, excluir: Set<number>): number {
  let melhor = -1, h = -1
  for (const p of m.grade.predios) {
    if (excluir.has(p.id) || !filtro(p.id) || !p.portas.length) continue
    if (p.andares > h || (p.andares === h && p.id < melhor)) { h = p.andares; melhor = p.id }
  }
  return melhor
}

export function iaDefesaPreparar(m: Mundo): void {
  for (const j of jogadoresIA(m)) {
    const centros = aglomerados(m, 1 + (j % 2))
    const c = centros[j % 2] ?? centros[0]
    if (!c) continue
    const [cx, cy] = c, r = 52
    const pts = [cx - r, cy - r, cx + r, cy - r, cx + r, cy + r, cx - r, cy + r]
    if (!criarZona(m, j, pts)) continue
    // holofotes nos portoes: a noite a fila de civis e a horda que chega ficam a vista
    criarArmadilha(m, j, A_HOLOFOTE, cx, cy - r + 6)
    criarArmadilha(m, j, A_HOLOFOTE, cx, cy + r - 6)
    const usados = new Set<number>()
    const dentro = (p: number) => { const pr = m.grade.predios[p]; return pontoNoPoligono(pr.cx, pr.cy, pts) }
    const perto = (p: number) => { const pr = m.grade.predios[p]; const dx = pr.cx - cx, dy = pr.cy - cy; return dx * dx + dy * dy < 110 * 110 }
    const plano: [number, number][] = [[G_ATIRADOR, -1], [G_METRALHADORA, 1], [G_INFANTARIA, 4], [G_MORTEIRO, -1]]
    for (const [tipo, nivel] of plano) {
      let p = predioMaisAlto(m, dentro, usados)
      if (p < 0) p = predioMaisAlto(m, perto, usados)
      if (p < 0) break
      usados.add(p)
      const F = m.grade.predios[p].andares
      criarGuarnicao(m, j, p, tipo, nivel < 0 ? F : Math.min(nivel, F))
      if (!dentro(p)) criarBarricada(m, j, p, -1)
    }
  }
}

export function iaDefesaPasso(m: Mundo): void {
  if (m.passo % 8 !== 3) return
  const ias = jogadoresIA(m)
  if (!ias.length) return
  const e = m.e, g = m.grade
  for (const j of ias) {
    const jog = m.jogadores[j]
    // 1) resgate: teto com gente e zumbi no predio
    if ((jog.recargas.resgate ?? 0) <= m.passo) {
      for (let p = 0; p < m.interiores.length; p++) {
        if (!m.interiores[p] || m.ocZumb[p] === 0 || m.ocCiv[p] + m.ocSold[p] < 4) continue
        if (pedirResgate(m, j, p)) break
      }
    }
    // 2) maior horda
    const d = m.densidadeZumbis(), bw = Math.ceil(m.W / 4), B = 4 * CEL
    let melhor = -1, n = 0
    for (let k = 0; k < d.length; k++) if (d[k] > n) { n = d[k]; melhor = k }
    if (melhor < 0) continue
    const x = ((melhor % bw) + 0.5) * B, y = (Math.floor(melhor / bw) + 0.5) * B
    // noite: sinalizador sobre a maior horda perto da zona, se ali estiver escuro (um no ceu por vez)
    if (luzDoDia(m) < 0.3 && n >= 6 && jog.dinheiro >= 400 && !m.luzes.some((l) => l.dono === j && l.ate >= 0) && !iluminado(m, x, y)) {
      const z = m.zonas.find((zz) => zz.dono === j && !zz.caida)
      if (z) {
        let zx = 0, zy = 0
        for (let k = 0; k < z.pts.length; k += 2) { zx += z.pts[k]; zy += z.pts[k + 1] }
        zx /= z.pts.length / 2; zy /= z.pts.length / 2
        if ((zx - x) * (zx - x) + (zy - y) * (zy - y) < 160 * 160) sinalizador(m, j, x, y)
      }
    }
    // helicoptero se a horda pressiona uma zona
    if (n >= 8 && (jog.recargas.helicoptero ?? 0) <= m.passo) pedirHelicoptero(m, j, x, y)
    // bombardeio so sem civil nem muro perto
    if (n >= 20 && (jog.recargas.bombardeio ?? 0) <= m.passo) {
      let seguro = true
      for (let i = 0; i < e.hi && seguro; i++) {
        if (e.tipo[i] !== T_CIVIL || e.camada[i] >= 0) continue
        const dx = e.x[i] - x, dy = e.y[i] - y
        if (dx * dx + dy * dy < 45 * 45) seguro = false
      }
      const c0 = g.cel(x, y), cx0 = c0 % g.W, cy0 = (c0 - cx0) / g.W
      for (let dy = -8; dy <= 8 && seguro; dy++) for (let dx = -16; dx <= 16; dx++) {
        const cx = cx0 + dx, cy = cy0 + dy
        if (cx < 0 || cy < 0 || cx >= g.W || cy >= g.H) continue
        const t = g.tipo[cy * g.W + cx]
        if (t === G_MURO || t === G_PORTAO) { seguro = false; break }
      }
      if (seguro) pedirBombardeio(m, j, x - 40, y, x + 40, y)
    }
    // 3) reforco com o dinheiro dos abates. Antes empilhava esquadrao no mesmo predio (o esquadrao
    //    e movel, nao contava em guarnicaoDe): 31 esquadroes parados num predio em 6 min, 0 tiros.
    //    Agora: ate 4 esquadroes de rua (patrulham, cacam, escoltam), 2 postos em predio da zona e
    //    o resto sobe nivel.
    const z = m.zonas.find((zz) => zz.dono === j && !zz.caida)
    if (z) reforcar(m, j, z.pts)
  }
  void T_ZUMBI
}

/** esquadroes de rua e predios da zona que a IA mantem */
export const IA_RUA = 4
export const IA_PREDIO = 2
function reforcar(m: Mundo, j: number, pts: number[]): void {
  const jog = m.jogadores[j], g = m.grade, custo = GUARNICOES[G_INFANTARIA].custo
  if (jog.dinheiro < custo + 200) return
  const minhas = m.guarnicoes.filter((gg) => gg.ativa && gg.dono === j)
  const rua = minhas.filter((gg) => gg.movel && gg.origem === 0).length
  let zx = 0, zy = 0
  for (let k = 0; k < pts.length; k += 2) { zx += pts[k]; zy += pts[k + 1] }
  zx /= pts.length / 2; zy /= pts.length / 2
  if (rua < IA_RUA) {
    // desembarca na borda da zona, de um lado diferente a cada vez
    const r = 52 + 14, lado = (m.passo >> 3) & 3
    const x = zx + (lado === 0 ? r : lado === 1 ? -r : 0), y = zy + (lado === 2 ? r : lado === 3 ? -r : 0)
    if (criarEsquadrao(m, j, x, y) || criarEsquadrao(m, j, zx, zy)) return
  }
  const ocupados = new Set(minhas.filter((gg) => gg.predio >= 0).map((gg) => gg.predio))
  const nPredio = minhas.filter((gg) => gg.movel && gg.origem === 1).length
  if (nPredio < IA_PREDIO) {
    const p = predioMaisAlto(m, (pp) => { const pr = g.predios[pp]; return pontoNoPoligono(pr.cx, pr.cy, pts) }, ocupados)
    if (p >= 0 && criarGuarnicao(m, j, p, G_INFANTARIA, Math.min(3, g.predios[p].andares))) return
  }
  // o resto vira nivel: a unidade de nivel mais baixo (postos primeiro)
  let alvo: Guarnicao | null = null
  for (const gg of minhas) if (gg.nivel < NIVEL.max && (!alvo || gg.nivel < alvo.nivel || (gg.nivel === alvo.nivel && alvo.movel && !gg.movel))) alvo = gg
  if (alvo) { subirNivel(m, j, alvo.id); return }
  // tudo no nivel maximo: mais tropa de rua (ate o dobro)
  if (rua < 2 * IA_RUA) criarEsquadrao(m, j, zx, zy)
  void T_ZUMBI
}
