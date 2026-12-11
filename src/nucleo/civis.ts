import { C_CALMO, C_HOLD, C_PANICO, C_SALVO, CAMPO, CEL, G_MURO, G_PORTAO, T_CIVIL, T_SOLDADO, VEL } from './constantes.ts'
import { descer } from './campo.ts'
import { PASSA_CIVIL, type Mundo } from './mundo.ts'
import { entrarPredio } from './predios.ts'
import { perigoEm, subirPerigo } from './campos.ts'
import { lentoEm } from './armadilhasHorda.ts'

const PASSA_SALVO = PASSA_CIVIL

/** civis na rua. Dentro de predio quem cuida e predios.ts */
export function passoCivis(m: Mundo): void {
  const e = m.e, g = m.grade, W = g.W
  const rng = m.rng
  // blocos de 8x8 celulas (24 m) com soldado na rua (dilatados 1): o civil so procura soldado ali
  const algum = marcarBlocosSoldado(m), bw = Math.ceil(W / 8)
  // laco quente so com o civil calmo; salvo, contencao e panico em funcoes proprias (ramo raro que roda
  // pela primeira vez desotimiza so a funcao dele, nao o laco das 50 mil entidades)
  for (let i = 0; i < e.hi; i++) {
    if (e.tipo[i] !== T_CIVIL || e.camada[i] >= 0) continue
    const c = m.celDe[i]
    const est = e.estado[i]
    const decide = ((i + m.passo) & 1) === 0

    if (est === C_CALMO) {
      // calmo olha em volta a cada 4 passos (1,6 s): o campo de perigo cobre 18 m, folga de sobra
      if (((i + m.passo) & 3) === 0) {
        if (perigoEm(m, c) <= CAMPO.panico) { e.estado[i] = C_PANICO; e.timer[i] = 0 }
        // Operacao Extracao: a chamada no radio poe quem esta no alcance de um ponto para correr
        else if (m.extrCampo !== null && m.extrCampo[c] < m.extrAlcance && g.zona[c] === 0) { e.estado[i] = C_PANICO; e.timer[i] = 0; e.folego[i] = 200 }
        else if (e.folego[i] < 247) e.folego[i] += 8
        else if (g.zona[c] > 0) { e.estado[i] = C_SALVO }
        else if (rng.f() < 0.12) {
          const ax = rng.f() - 0.5, ay = rng.f() - 0.5, l = Math.sqrt(ax * ax + ay * ay) + 1e-6
          if (rng.f() < 0.55) { e.vx[i] = 0; e.vy[i] = 0 } else { e.vx[i] = (ax / l) * VEL.civilCalmo; e.vy[i] = (ay / l) * VEL.civilCalmo }
        }
      }
      if (e.vx[i] !== 0 || e.vy[i] !== 0) m.integrar(i, PASSA_CIVIL)
      continue
    }
    if (est === C_SALVO) civilSalvo(m, i, c, decide)
    else if (est === C_HOLD) civilHold(m, i, c)
    else civilPanico(m, i, c, decide, algum, bw)
  }
}

function marcarBlocosSoldado(m: Mundo): boolean {
  const e = m.e, g = m.grade, W = g.W, H = g.H
  const bw = Math.ceil(W / 8), bh = Math.ceil(H / 8)
  if (blocos.length < bw * bh) blocos = new Uint8Array(bw * bh); else blocos.fill(0)
  let algum = false
for (let i = 0; i < e.hi; i++) {
  if (e.tipo[i] !== T_SOLDADO || e.camada[i] >= 0) continue
  const c = m.celDe[i]
  if (c < 0) continue
  const x = (c % W) >> 3, y = ((c / W) | 0) >> 3
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const qx = x + dx, qy = y + dy; if (qx >= 0 && qy >= 0 && qx < bw && qy < bh) blocos[qy * bw + qx] = 1 }
  algum = true
}
  return algum
}

function civilSalvo(m: Mundo, i: number, c: number, decide: boolean): void {
  const e = m.e, g = m.grade, rng = m.rng
  if (decide) {
    if (perigoEm(m, c) <= CAMPO.panicoSalvo) { e.estado[i] = C_PANICO; return }
    if (rng.f() < 0.08) {
      const ax = rng.f() - 0.5, ay = rng.f() - 0.5, l = Math.sqrt(ax * ax + ay * ay) + 1e-6
      e.vx[i] = (ax / l) * 0.7; e.vy[i] = (ay / l) * 0.7
    }
  }
  // fica dentro da zona
  const nx = e.x[i] + e.vx[i] * 0.1, ny = e.y[i] + e.vy[i] * 0.1
  if (g.zona[g.cel(nx, ny)] > 0) m.integrar(i, PASSA_SALVO); else { e.vx[i] = -e.vx[i]; e.vy[i] = -e.vy[i] }
}

function civilHold(m: Mundo, i: number, c: number): void {
  const e = m.e
  if (perigoEm(m, c) <= CAMPO.base + 3) { e.estado[i] = C_PANICO; e.folego[i] = 120; return }
  const h = m.holds.find((hh) => hh.id === e.alvo[i])
  if (!h) { e.estado[i] = C_CALMO; return }
  const dx = h.x - e.x[i], dy = h.y - e.y[i]
  if (dx * dx + dy * dy > h.rInt * h.rInt * 0.5) m.mover(i, dx, dy, 0.8, PASSA_CIVIL)
  else { e.vx[i] = 0; e.vy[i] = 0 }
}

function civilPanico(m: Mundo, i: number, c: number, decide: boolean, algum: boolean, bw: number): void {
  const e = m.e, g = m.grade, W = g.W, H = g.H, rng = m.rng
  if (g.zona[c] > 0) { e.estado[i] = C_SALVO; e.vx[i] = 0; e.vy[i] = 0; return }
  const f = e.folego[i]
  e.folego[i] = f > 8 ? f - 8 : 0 // ~13 s de corrida (20 por segundo)
  const vel = (VEL.civilPanicoMin + ((VEL.civilPanicoMax - VEL.civilPanicoMin) * e.folego[i]) / 255) * (m.nBile ? lentoEm(m, c) : 1)
  const pc = perigoEm(m, c)
  // quem tem muro de zona ao alcance continua correndo para ele: so se acalma longe de tudo
  const rumoPortao = m.temSeguranca && m.seguranca[c] < 2 * 90
  // sem muro de zona por perto: segue o soldado mais perto (a tropa escolta ate a zona)
  let segue = -1
  if (!rumoPortao && algum && blocos[(((c / W) | 0) >> 3) * bw + ((c % W) >> 3)]) {
    const s = e.alvo[i]
    if (s >= 0 && s < e.hi && e.tipo[s] === T_SOLDADO && e.camada[s] < 0 && dist2(e, i, s) < SEGUE_R * SEGUE_R) segue = s
    if (decide) segue = soldadoPerto(m, i, c)
    e.alvo[i] = segue
  }
  const rumoExtr = m.extrCampo !== null && m.extrCampo[c] < m.extrAlcance
  if (pc > CAMPO.calma && !rumoPortao && !rumoExtr && segue < 0) { if (++e.timer[i] > m.emPassos(9)) { e.estado[i] = C_CALMO; e.vx[i] = 0; e.vy[i] = 0; return } } else e.timer[i] = 0

  // abrigo: porta de predio com zumbi perto
  const pd = g.portaDe[c]
  if (pd >= 0 && pc <= CAMPO.base + 8 && decide && rng.f() < 0.5) { entrarPredio(m, i, pd); return }

  // no muro (ou portao) da zona: atravessa para dentro
  if (g.tipo[c] === G_PORTAO || g.tipo[c] === G_MURO) {
    let alvo = -1
    const x = c % W, y = (c - x) / W
    for (let dy = -1; dy <= 1 && alvo < 0; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx, ny = y + dy
      if (nx >= 0 && ny >= 0 && nx < W && ny < H && g.zona[ny * W + nx] > 0) { alvo = ny * W + nx; break }
    }
    if (alvo >= 0) { m.moverParaCelula(i, alvo, vel, PASSA_CIVIL); return }
  }

  // ponto de contencao
  let foiHold = false
  for (const h of m.holds) {
    const dx = h.x - e.x[i], dy = h.y - e.y[i], d2 = dx * dx + dy * dy
    if (d2 > h.rExt * h.rExt) continue
    if (d2 < h.rInt * h.rInt) { e.estado[i] = C_HOLD; e.alvo[i] = h.id; e.vx[i] = 0; e.vy[i] = 0 }
    else m.mover(i, dx, dy, vel, PASSA_CIVIL)
    foiHold = true
    break
  }
  if (foiHold) return

  // perigo encostado: foge primeiro
  if (pc <= CAMPO.base + 4) {
    const n = subirPerigo(m, c)
    if (n >= 0) { m.moverParaCelula(i, n, vel, PASSA_CIVIL); return }
  }
  // corredor (sem entrar na horda: se o corredor leva para perto do zumbi, foge)
  if (g.corrX[c] !== 0 || g.corrY[c] !== 0) {
    const n = g.cel(e.x[i] + g.corrX[c] * CEL, e.y[i] + g.corrY[c] * CEL)
    if (!rumoHorda(m, n, pc)) { m.mover(i, g.corrX[c], g.corrY[c], vel, PASSA_CIVIL); return }
  }
  // rumo ao ponto de extracao aberto (nivel 5), mas nao por dentro da horda
  if (rumoExtr && !(rumoPortao && m.seguranca[c] < m.extrCampo![c])) {
    const n = descer(m.extrCampo!, W, H, g.tipo, PASSA_CIVIL, c)
    if (n >= 0 && !rumoHorda(m, n, pc)) { m.moverParaCelula(i, n, vel, PASSA_CIVIL); return }
  }
  // rumo a zona (atravessa o muro), mas nao por dentro da horda
  if (m.temSeguranca && m.seguranca[c] < 2 * 90) {
    const n = descer(m.seguranca, W, H, g.tipo, PASSA_CIVIL, c)
    if (n >= 0 && !rumoHorda(m, n, pc)) { m.moverParaCelula(i, n, vel, PASSA_CIVIL); return }
    if (n >= 0) { const f = subirPerigo(m, c); if (f >= 0) { m.moverParaCelula(i, f, vel, PASSA_CIVIL); return } }
  }
  // atras do soldado: chega a 4 m e fica
  if (segue >= 0) {
    // seguindo a tropa o civil nao cansa (a escolta vai no passo dele) e anda pelo menos 1,9 m/s
    e.folego[i] = f
    const dx = e.x[segue] - e.x[i], dy = e.y[segue] - e.y[i]
    if (dx * dx + dy * dy > 16) m.mover(i, dx, dy, Math.max(vel, 1.9), PASSA_CIVIL); else { e.vx[i] = 0; e.vy[i] = 0 }
    return
  }
  // foge
  if (pc <= CAMPO.calma) {
    const n = subirPerigo(m, c)
    if (n >= 0) { m.moverParaCelula(i, n, vel, PASSA_CIVIL); return }
  }
  m.integrar(i, PASSA_CIVIL)
}

let blocos = new Uint8Array(0)

/** raio (m) em que o civil em panico enxerga e segue um soldado */
export const SEGUE_R = 18

function dist2(e: Mundo['e'], i: number, j: number): number { const dx = e.x[j] - e.x[i], dy = e.y[j] - e.y[i]; return dx * dx + dy * dy }

/** soldado na rua mais perto do civil, ate SEGUE_R (hash de alvos: civis e soldados) */
function soldadoPerto(m: Mundo, i: number, c: number): number {
  const g = m.grade, W = g.W, H = g.H, e = m.e, cab = m.hashAlvo.cabeca, prox = m.hashAlvo.prox
  const x0 = c % W, y0 = (c - x0) / W, r = Math.ceil(SEGUE_R / CEL)
  let melhor = -1, dm = SEGUE_R * SEGUE_R
  for (let y = Math.max(0, y0 - r); y <= Math.min(H - 1, y0 + r); y++)
    for (let x = Math.max(0, x0 - r); x <= Math.min(W - 1, x0 + r); x++)
      for (let j = cab[y * W + x]; j >= 0; j = prox[j]) {
        if (e.tipo[j] !== T_SOLDADO) continue
        const d = dist2(e, i, j)
        if (d < dm) { dm = d; melhor = j }
      }
  return melhor
}

/** o passo para a celula n leva para junto da horda (zumbi a ~18 m e mais perto que agora)? */
function rumoHorda(m: Mundo, n: number, pc: number): boolean {
  const pn = perigoEm(m, n)
  return pn <= CAMPO.panico && pn < pc
}
