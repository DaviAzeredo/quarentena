/*
 * IA DA HORDA (jogador zumbi da IA): usa as mesmas ferramentas do jogador, pelo mesmo orcamento de
 * biomassa. Roda dentro da simulacao (deterministico, vale igual em todo par do lockstep) e nao
 * depende do comandante: com `comandante: false` a horda da IA tambem funda colonias e usa poderes.
 * A cada 10 s olha a maior aglomeracao da horda na rua e decide:
 *   colonia   uma por minuto, perto da massa e longe da tropa (corredores, depois estaladores, baiacu)
 *   ninho     quando sobra biomassa, no mesmo tipo de predio
 *   frenesi   na massa grande que esta perto de civis ou da tropa
 *   nevoa     na massa sob o fogo da tropa
 *   acido     na massa encostada num muro ou portao
 *   mutante   tropa na rua perto da massa: cuspidor e pustulento, alternados (um a cada `mutanteCada` s)
 *   armadilha casulo e bolsa no caminho da tropa (entre a massa e o soldado mais perto); bile na
 *             massa que tem civis em volta
 *   colonia   tambem tumor (biomassa), cuspidores e escaladores na fila
 * Ritmo e reserva (IA_HORDA) seguram o balanco: a horda da IA juntava biomassa sem gastar.
 */
import { AH_BILE, AH_BOLSA, AH_CASULO, ARMADILHAS_H, CEL, G_MURO, G_PORTAO, M_BAIACU, M_CORREDOR, M_CUSPIDOR, M_ESCALADOR, M_ESTALADOR, M_PUSTULENTO, PASSOS_POR_S, PODERES, T_CIVIL } from './constantes.ts'
import { criarArmadilhaH } from './armadilhasHorda.ts'
import { custoMutacao, mutar } from './horda.ts'
import { COL_TUMOR, criarColonia, custoColonia, predioRecusado } from './colonias.ts'
import { acido, frenesi, ninho, nevoa } from './poderes.ts'
import { tetoColonias } from './arvore.ts'
import { TIME_ZUMBI, type Mundo } from './mundo.ts'

export const IA_HORDA = {
  /** segundos de surto antes da primeira colonia; a partir de quando o baiacu entra na fila */
  coloniaAPartir: 60, baiacuAPartir: 240,
  /** intervalo entre colonias e entre ninhos (s) */
  coloniaCada: 60, ninhoCada: 120,
  /** biomassa que sobra depois de cada gasto */
  reserva: 20,
  /** predio da colonia: ate `raio` m da massa, porta a mais de `tropa` m de qualquer soldado */
  raio: 160, tropa: 70,
  /** massa minima (zumbis num bloco de 12 m) para frenesi e nevoa */
  massa: 12,
  /** mutante na massa com tropa a `mutanteTropa` m; armadilhas: intervalo e distancia da tropa */
  mutanteCada: 20, mutanteTropa: 60, armadilhaCada: 45, armadilhaTropa: 140, bileCivis: 8,
}

/** por passo do combate (decide a cada 10 s) */
export function iaHordaPasso(m: Mundo): void {
  if (m.passo % 25 !== 11) return
  const t = (m.passo - m.passoSurto) / PASSOS_POR_S
  for (const jog of m.jogadores) {
    if (jog.time !== TIME_ZUMBI || jog.humano) continue
    const massa = maiorMassa(m)
    if (!massa) continue
    const [x, y, n] = massa
    const [tropa, tx, ty] = tropaMaisPerto(m, x, y)
    const civis = civisPerto(m, x, y, 40)
    const sobra = (c: number) => jog.biomassa >= c + IA_HORDA.reserva
    const livre = (k: string) => (jog.recargas[k] ?? 0) <= m.passo
    // colonia
    if (t >= IA_HORDA.coloniaAPartir && livre('iaColonia')) {
      const tipo = tipoDaVez(m, jog.id, t)
      if (tipo >= 0 && sobra(custoColonia(m, jog.id, tipo))) {
        const p = predioPerto(m, x, y)
        if (p >= 0 && criarColonia(m, jog.id, p, tipo)) jog.recargas.iaColonia = m.passo + m.emPassos(IA_HORDA.coloniaCada)
      }
    }
    // ninho (so com sobra larga: a colonia vem antes)
    if (t >= IA_HORDA.coloniaAPartir && livre('iaNinho') && sobra(PODERES.ninho.custo * 2) && m.ninhos.filter((k) => k.dono === jog.id).length < PODERES.ninho.max) {
      const p = predioPerto(m, x, y)
      if (p >= 0 && ninho(m, jog.id, p)) jog.recargas.iaNinho = m.passo + m.emPassos(IA_HORDA.ninhoCada)
    }
    // poderes na massa
    if (n >= IA_HORDA.massa && livre('frenesi') && sobra(PODERES.frenesi.custo) && (civis > 0 || tropa < 90)) frenesi(m, jog.id, x, y)
    if (n >= IA_HORDA.massa && tropa < 80 && livre('nevoa') && sobra(PODERES.nevoa.custo)) nevoa(m, jog.id, x, y)
    if (livre('acido') && sobra(PODERES.acido.custo)) {
      const c = muroPerto(m, x, y, 6)
      if (c >= 0) acido(m, jog.id, m.grade.centroX(c), m.grade.centroY(c))
    }
    // mutante contra a tropa: cuspidor e pustulento alternados
    if (tropa < IA_HORDA.mutanteTropa && livre('iaMutante')) {
      const tipo = (jog.mutacoes & 1) === 0 ? M_CUSPIDOR : M_PUSTULENTO
      if (sobra(custoMutacao(m, jog.id, tipo)) && mutar(m, jog.id, x, y, tipo)) jog.recargas.iaMutante = m.passo + m.emPassos(IA_HORDA.mutanteCada)
    }
    // armadilhas: casulo e bolsa no caminho da tropa, a 30 m dela na direcao da massa (fora do raio que recusa)
    if (tropa < IA_HORDA.armadilhaTropa && tropa > 35 && livre('iaArmadilha')) {
      const tipo = m.armadilhasH.filter((a) => a.dono === jog.id && a.tipo === AH_CASULO).length <= m.armadilhasH.filter((a) => a.dono === jog.id && a.tipo === AH_BOLSA).length ? AH_CASULO : AH_BOLSA
      const ax = tx + ((x - tx) * 30) / tropa, ay = ty + ((y - ty) * 30) / tropa
      if (sobra(ARMADILHAS_H[tipo].custo) && criarArmadilhaH(m, jog.id, tipo, ax, ay)) jog.recargas.iaArmadilha = m.passo + m.emPassos(IA_HORDA.armadilhaCada)
    }
    // bile: segura os civis em volta da massa
    if (civis >= IA_HORDA.bileCivis && livre('iaBile') && sobra(ARMADILHAS_H[AH_BILE].custo) && criarArmadilhaH(m, jog.id, AH_BILE, x, y)) jog.recargas.iaBile = m.passo + m.emPassos(ARMADILHAS_H[AH_BILE].dur as number)
  }
}

/** bloco de 12 m com mais zumbis na rua: [x, y, quantos] */
function maiorMassa(m: Mundo): [number, number, number] | null {
  const d = m.densidadeZumbis(), bw = Math.ceil(m.W / 4), B = 4 * CEL
  let melhor = -1, n = 0
  for (let k = 0; k < d.length; k++) if (d[k] > n) { n = d[k]; melhor = k }
  if (melhor < 0) return null
  return [((melhor % bw) + 0.5) * B, (Math.floor(melhor / bw) + 0.5) * B, n]
}

/** distancia ate a tropa mais perto (posto, esquadrao ou blindado) e onde ela esta */
function tropaMaisPerto(m: Mundo, x: number, y: number): [number, number, number] {
  let dm = Infinity, bx = x, by = y
  for (const gu of m.guarnicoes) {
    if (!gu.ativa) continue
    let gx: number, gy: number
    if (gu.predio >= 0 && !gu.movel) { const p = m.grade.predios[gu.predio]; gx = p.cx; gy = p.cy }
    else if (gu.soldados.length) { const i = gu.soldados[0]; gx = m.e.x[i]; gy = m.e.y[i] }
    else continue
    const d = (gx - x) * (gx - x) + (gy - y) * (gy - y)
    if (d < dm) { dm = d; bx = gx; by = gy }
  }
  return [Math.sqrt(dm), bx, by]
}

/** civis na rua perto do ponto (hash da rua, so as celulas em volta) */
function civisPerto(m: Mundo, x: number, y: number, r: number): number {
  const g = m.grade, e = m.e, cab = m.hashAlvo.cabeca, prox = m.hashAlvo.prox
  const cx0 = Math.floor(x / CEL), cy0 = Math.floor(y / CEL), rc = Math.ceil(r / CEL)
  let n = 0
  for (let cy = Math.max(0, cy0 - rc); cy <= Math.min(g.H - 1, cy0 + rc); cy++) for (let cx = Math.max(0, cx0 - rc); cx <= Math.min(g.W - 1, cx0 + rc); cx++)
    for (let i = cab[cy * g.W + cx]; i >= 0; i = prox[i]) if (e.tipo[i] === T_CIVIL) n++
  return n
}

/** tipo da proxima colonia: o primeiro abaixo do teto (corredor, estalador, baiacu depois de baiacuAPartir) */
function tipoDaVez(m: Mundo, j: number, t: number): number {
  const teto = tetoColonias(m, j)
  for (const tipo of [M_CORREDOR, COL_TUMOR, M_ESTALADOR, M_CUSPIDOR, M_ESCALADOR, M_BAIACU]) {
    if (tipo === M_BAIACU && t < IA_HORDA.baiacuAPartir) continue
    if (m.coloniasH.filter((c) => c.dono === j && c.tipo === tipo && !c.filha).length < teto) return tipo
  }
  return -1
}

/** predio com porta perto da massa, que pode virar colonia, com a porta longe da tropa; o mais perto (empate: id) */
function predioPerto(m: Mundo, x: number, y: number): number {
  const g = m.grade, r2 = IA_HORDA.raio * IA_HORDA.raio, t2 = IA_HORDA.tropa * IA_HORDA.tropa
  const tropa: number[] = []
  for (const gu of m.guarnicoes) {
    if (!gu.ativa) continue
    if (gu.predio >= 0 && !gu.movel) { const p = g.predios[gu.predio]; tropa.push(p.cx, p.cy) }
    else for (const i of gu.soldados) tropa.push(m.e.x[i], m.e.y[i])
  }
  let melhor = -1, dm = Infinity
  for (const p of g.predios) {
    if (!p.portas.length) continue
    const dx = p.cx - x, dy = p.cy - y, d = dx * dx + dy * dy
    if (d > r2 || d > dm || (d === dm && p.id > melhor)) continue
    const c = p.portas[0], px = g.centroX(c), py = g.centroY(c)
    let perto = false
    for (let k = 0; k < tropa.length && !perto; k += 2) { const ex = tropa[k] - px, ey = tropa[k + 1] - py; if (ex * ex + ey * ey < t2) perto = true }
    if (perto || predioRecusado(m, p.id)) continue
    dm = d; melhor = p.id
  }
  return melhor
}

/** celula de muro ou portao a ate `rc` celulas do ponto (a mais perto) */
function muroPerto(m: Mundo, x: number, y: number, rc: number): number {
  const g = m.grade, cx0 = Math.floor(x / CEL), cy0 = Math.floor(y / CEL)
  let melhor = -1, dm = Infinity
  for (let cy = Math.max(0, cy0 - rc); cy <= Math.min(g.H - 1, cy0 + rc); cy++) for (let cx = Math.max(0, cx0 - rc); cx <= Math.min(g.W - 1, cx0 + rc); cx++) {
    const c = cy * g.W + cx, tp = g.tipo[c]
    if (tp !== G_MURO && tp !== G_PORTAO) continue
    const d = (cx - cx0) * (cx - cx0) + (cy - cy0) * (cy - cy0)
    if (d < dm) { dm = d; melhor = c }
  }
  return melhor
}

