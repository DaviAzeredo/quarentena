import { C_CALMO, C_HOLD, C_PANICO, C_SALVO, CAMPO, G_MURO, G_PORTAO, T_CIVIL, VEL } from './constantes.ts'
import { descer, subir } from './campo.ts'
import { PASSA_CIVIL, type Mundo } from './mundo.ts'
import { entrarPredio } from './predios.ts'

const PASSA_SALVO = PASSA_CIVIL

/** civis na rua. Dentro de predio quem cuida e predios.ts */
export function passoCivis(m: Mundo): void {
  const e = m.e, g = m.grade, W = g.W, H = g.H
  const rng = m.rng
  for (let i = 0; i < e.hi; i++) {
    if (e.tipo[i] !== T_CIVIL || e.camada[i] >= 0) continue
    const c = m.celDe[i]
    const est = e.estado[i]
    const decide = ((i + m.passo) & 1) === 0

    if (est === C_CALMO) {
      // calmo olha em volta a cada 4 passos (1,6 s): o campo de perigo cobre 18 m, folga de sobra
      if (((i + m.passo) & 3) === 0) {
        if (m.perigo[c] <= CAMPO.panico) { e.estado[i] = C_PANICO; e.timer[i] = 0 }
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

    if (est === C_SALVO) {
      if (decide) {
        if (m.perigo[c] <= CAMPO.panicoSalvo) { e.estado[i] = C_PANICO; continue }
        if (rng.f() < 0.08) {
          const ax = rng.f() - 0.5, ay = rng.f() - 0.5, l = Math.sqrt(ax * ax + ay * ay) + 1e-6
          e.vx[i] = (ax / l) * 0.7; e.vy[i] = (ay / l) * 0.7
        }
      }
      // fica dentro da zona
      const nx = e.x[i] + e.vx[i] * 0.1, ny = e.y[i] + e.vy[i] * 0.1
      if (g.zona[g.cel(nx, ny)] > 0) m.integrar(i, PASSA_SALVO); else { e.vx[i] = -e.vx[i]; e.vy[i] = -e.vy[i] }
      continue
    }

    if (est === C_HOLD) {
      if (m.perigo[c] <= CAMPO.base + 3) { e.estado[i] = C_PANICO; e.folego[i] = 120; continue }
      const h = m.holds.find((hh) => hh.id === e.alvo[i])
      if (!h) { e.estado[i] = C_CALMO; continue }
      const dx = h.x - e.x[i], dy = h.y - e.y[i]
      if (dx * dx + dy * dy > h.rInt * h.rInt * 0.5) m.mover(i, dx, dy, 0.8, PASSA_CIVIL)
      else { e.vx[i] = 0; e.vy[i] = 0 }
      continue
    }

    // ---- panico ----
    if (g.zona[c] > 0) { e.estado[i] = C_SALVO; e.vx[i] = 0; e.vy[i] = 0; continue }
    const f = e.folego[i]
    e.folego[i] = f > 8 ? f - 8 : 0 // ~13 s de corrida (20 por segundo)
    const vel = VEL.civilPanicoMin + ((VEL.civilPanicoMax - VEL.civilPanicoMin) * e.folego[i]) / 255
    const pc = m.perigo[c]
    // quem tem muro de zona ao alcance continua correndo para ele: so se acalma longe de tudo
    const rumoPortao = m.temSeguranca && m.seguranca[c] < 2 * 90
    if (pc > CAMPO.calma && !rumoPortao) { if (++e.timer[i] > m.emPassos(9)) { e.estado[i] = C_CALMO; e.vx[i] = 0; e.vy[i] = 0; continue } } else e.timer[i] = 0

    // abrigo: porta de predio com zumbi perto
    const pd = g.portaDe[c]
    if (pd >= 0 && pc <= CAMPO.base + 8 && decide && rng.f() < 0.5) { entrarPredio(m, i, pd); continue }

    // no muro (ou portao) da zona: atravessa para dentro
    if (g.tipo[c] === G_PORTAO || g.tipo[c] === G_MURO) {
      let alvo = -1
      const x = c % W, y = (c - x) / W
      for (let dy = -1; dy <= 1 && alvo < 0; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy
        if (nx >= 0 && ny >= 0 && nx < W && ny < H && g.zona[ny * W + nx] > 0) { alvo = ny * W + nx; break }
      }
      if (alvo >= 0) { m.moverParaCelula(i, alvo, vel, PASSA_CIVIL); continue }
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
    if (foiHold) continue

    // perigo encostado: foge primeiro
    if (pc <= CAMPO.base + 4) {
      const n = subir(m.perigo, W, H, g.tipo, PASSA_CIVIL, c)
      if (n >= 0) { m.moverParaCelula(i, n, vel, PASSA_CIVIL); continue }
    }
    // corredor
    if (g.corrX[c] !== 0 || g.corrY[c] !== 0) { m.mover(i, g.corrX[c], g.corrY[c], vel, PASSA_CIVIL); continue }
    // rumo a zona (atravessa o muro)
    if (m.temSeguranca && m.seguranca[c] < 2 * 90) {
      const n = descer(m.seguranca, W, H, g.tipo, PASSA_CIVIL, c)
      if (n >= 0) { m.moverParaCelula(i, n, vel, PASSA_CIVIL); continue }
    }
    // foge
    if (pc <= CAMPO.calma) {
      const n = subir(m.perigo, W, H, g.tipo, PASSA_CIVIL, c)
      if (n >= 0) { m.moverParaCelula(i, n, vel, PASSA_CIVIL); continue }
    }
    m.integrar(i, PASSA_CIVIL)
  }
}
