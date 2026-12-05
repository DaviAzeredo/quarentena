import { CEL_INT, G_PREDIO } from './constantes.ts'
import { dist2Segmento } from './geom.ts'
import type { Guarnicao, Mundo } from './mundo.ts'
import { interiorDe, type Interior } from './predios.ts'

/**
 * POSTO FIXO NA BORDA DO TETO (torreta, sniper, morteiro).
 * Candidatos: celulas de janela da laje (borda da mascara: o soldado chega andando, moverLaje so
 * anda dentro da mascara). A normal (nx, ny) e a da fachada real mais perto, para fora, para a rua,
 * e o ponto encosta nela (RECUO), sempre dentro da mascara.
 * Escolha deterministica, feita uma vez na criacao, e o posto nao muda de lugar depois:
 *  0. a tripulacao chega em linha reta do topo da escada; a frente nao da para a parede de um vizinho
 *     colado igual ou mais alto (atira por cima do mais baixo)
 *  1. cabe o modelo atras da borda (laje segue ~5 m para dentro e ~3 m para cada lado)
 *  2. lado diferente dos outros postos fixos do mesmo predio, e longe deles
 *  3. de frente para rua aberta (nao para a parede do vizinho colado)
 *  4. desempate: maior distancia aos outros postos, depois o menor indice
 * Ponto de tiro = ponto da borda: a tripulacao fica nele (combate.ts atira de e.x/e.y).
 */
export interface Borda { x: number; y: number; nx: number; ny: number }

/** fundo da laje que o modelo do posto ocupa atras da borda (m) e meia largura (m) */
export const FUNDO_POSTO = 5
const LADO = 3
/** o ponto fica a isto da fachada (dentro da laje): a frente do modelo encosta no parapeito */
const RECUO = 0.9
/** distancia minima entre postos no mesmo teto (m) */
const SEPARA = 8

function naMascara(it: Interior, x: number, y: number): boolean {
  const cx = Math.floor((x - it.ox) / CEL_INT), cy = Math.floor((y - it.oy) / CEL_INT)
  return cx >= 0 && cy >= 0 && cx < it.w && cy < it.h && it.mask[cy * it.w + cx] === 1
}

/** normal para fora da celula c: soma das direcoes dos vizinhos fora da mascara (so sqrt) */
function normal(it: Interior, c: number, cxP: number, cyP: number): [number, number] {
  const x = c % it.w, y = (c - x) / it.w
  let nx = 0, ny = 0
  if (x === 0 || !it.mask[c - 1]) nx -= 1
  if (x === it.w - 1 || !it.mask[c + 1]) nx += 1
  if (y === 0 || !it.mask[c - it.w]) ny -= 1
  if (y === it.h - 1 || !it.mask[c + it.w]) ny += 1
  if (nx === 0 && ny === 0) { nx = it.cx(c) - cxP; ny = it.cy(c) - cyP }
  const l = Math.sqrt(nx * nx + ny * ny)
  return l > 1e-6 ? [nx / l, ny / l] : [0, -1]
}

/** vizinho colado igual ou mais alto a 3 ou 6 m da frente: o posto encararia uma parede */
function parede(m: Mundo, b: number, x: number, y: number, nx: number, ny: number): boolean {
  const g = m.grade, F = g.predios[b].andares
  for (const d of [3, 6]) {
    const c = g.cel(x + nx * d, y + ny * d), o = g.predio[c]
    if (g.tipo[c] === G_PREDIO && o >= 0 && o !== b && g.predios[o].andares >= F) return true
  }
  return false
}

/** a tripulacao chega andando em linha reta do topo da escada (moverLaje nao contorna): amostras a cada 0,5 m */
function alcanca(it: Interior, x: number, y: number): boolean {
  const dx = x - it.ex, dy = y - it.ey, l = Math.sqrt(dx * dx + dy * dy), n = Math.ceil(l / 0.5)
  for (let k = 1; k < n; k++) if (!naMascara(it, it.ex + (dx * k) / n, it.ey + (dy * k) / n)) return false
  return true
}

/** quanto da rua se ve de frente: amostras a 3, 6, 10 e 15 m fora da borda que nao sao predio */
function abertura(m: Mundo, x: number, y: number, nx: number, ny: number): number {
  const g = m.grade
  let n = 0
  for (const d of [3, 6, 10, 15]) if (g.tipo[g.cel(x + nx * d, y + ny * d)] !== G_PREDIO) n++
  return n
}

/**
 * frente pela fachada real: aresta do footprint mais perto do ponto, normal para fora (so sqrt).
 * O ponto vai para RECUO da fachada, se isso ainda cai na mascara; senao fica no centro da celula.
 */
function naFachada(it: Interior, pts: ArrayLike<number>, sinal: number, x: number, y: number): Borda | null {
  const n = pts.length >> 1
  let dm = Infinity, a = -1
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const d = dist2Segmento(x, y, pts[j * 2], pts[j * 2 + 1], pts[i * 2], pts[i * 2 + 1])
    if (d < dm) { dm = d; a = j }
  }
  if (a < 0) return null
  const b = (a + 1) % n
  const ax = pts[a * 2], ay = pts[a * 2 + 1], ex = pts[b * 2] - ax, ey = pts[b * 2 + 1] - ay
  const l2 = ex * ex + ey * ey
  if (l2 < 1e-6) return null
  const l = Math.sqrt(l2)
  // poligono anti-horario (area > 0): a normal para fora de (ex, ey) e (ey, -ex)
  const nx = (sinal * ey) / l, ny = (-sinal * ex) / l
  let t = ((x - ax) * ex + (y - ay) * ey) / l2
  t = t < 0 ? 0 : t > 1 ? 1 : t
  const px = ax + ex * t - nx * RECUO, py = ay + ey * t - ny * RECUO
  return naMascara(it, px, py) ? { x: px, y: py, nx, ny } : { x, y, nx, ny }
}

export function escolherBorda(m: Mundo, b: number, gu: Guarnicao): Borda {
  const it = interiorDe(m, b), p = m.grade.predios[b], pts = p.pts
  let area = 0
  for (let i = 0, j = (pts.length >> 1) - 1; i < pts.length >> 1; j = i++) area += pts[j * 2] * pts[i * 2 + 1] - pts[i * 2] * pts[j * 2 + 1]
  const sinal = area > 0 ? 1 : -1
  const outros: Borda[] = []
  for (const o of m.guarnicoes) if (o !== gu && o.ativa && !o.movel && o.predio === b && o.borda) outros.push(o.borda)
  let melhor: Borda | null = null, nota = -Infinity, dMelhor = -1
  for (const c of it.janelas) {
    let bo = naFachada(it, pts, sinal, it.cx(c), it.cy(c))
    if (!bo) { const [nx, ny] = normal(it, c, p.cx, p.cy); bo = { x: it.cx(c), y: it.cy(c), nx, ny } }
    const { x, y, nx, ny } = bo
    // cabe o modelo: laje nos cantos de tras, atras do meio e dos dois lados (0..5)
    let cabe = 0
    for (const [lt, lf] of [[0, FUNDO_POSTO], [LADO, 0.3], [-LADO, 0.3], [LADO, FUNDO_POSTO], [-LADO, FUNDO_POSTO]]) {
      if (naMascara(it, x - ny * lt - nx * lf, y + nx * lt - ny * lf)) cabe++
    }
    let dmin = Infinity, outroLado = 1
    for (const o of outros) {
      const dx = o.x - x, dy = o.y - y, d = Math.sqrt(dx * dx + dy * dy)
      if (d < dmin) dmin = d
      if (o.nx * nx + o.ny * ny > 0.7) outroLado = 0
    }
    const longe = dmin >= SEPARA ? 1 : 0
    const v = (alcanca(it, x, y) ? 4000 : 0) + (parede(m, b, x, y, nx, ny) ? 0 : 1500) + cabe * 200 + outroLado * 300 + longe * 100 + abertura(m, x, y, nx, ny) * 10
    const d = dmin === Infinity ? 0 : dmin
    if (v > nota || (v === nota && d > dMelhor)) { nota = v; dMelhor = d; melhor = bo }
  }
  return melhor ?? { x: it.ex, y: it.ey, nx: 0, ny: -1 }
}

/** onde o soldado k da guarnicao fica no posto: no ponto, ou um passo ao lado ao longo da borda */
export function lugarNoPosto(m: Mundo, gu: Guarnicao, k: number): [number, number] {
  const bo = gu.borda!
  if (k === 0) return [bo.x, bo.y]
  const it = interiorDe(m, gu.predio)
  const lado = k & 1 ? 1 : -1, passo = 0.8 * ((k + 1) >> 1)
  const x = bo.x - bo.ny * passo * lado, y = bo.y + bo.nx * passo * lado
  return naMascara(it, x, y) ? [x, y] : [bo.x, bo.y]
}
