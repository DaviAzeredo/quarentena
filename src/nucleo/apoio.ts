import { CEL, DRONE, DT, PE_DIREITO, RECARGA, T_CIVIL, T_SOLDADO, T_VAZIO } from './constantes.ts'
import { explosao } from './combate.ts'
import { TIME_EXERCITO, type Aeronave, type Mundo } from './mundo.ts'
import { cosseno, seno } from './trig.ts'

const BOMBA_COMP_MAX = 260
const IMPACTOS = 8
const HELI_VEL = 35 * DT // m por passo (35 m/s)
const HELI_ORBITA = 55
const HELI_MUNICAO = 16
const HELI_CARGAS = 2
const RESGATE_VEL = 40 * DT
const RESGATE_LUGARES = 12
const RESGATE_ESPERA_S = 6

function recarga(m: Mundo, j: number, k: string, s: number): boolean {
  const jog = m.jogadores[j]
  if (!jog) return false
  const livre = jog.recargas[k] ?? 0
  if (m.passo < livre) { m.msg(j, 'Recarregando: ' + Math.ceil((livre - m.passo) / 10) + ' s'); return false }
  jog.recargas[k] = m.passo + m.emPassos(s)
  return true
}

function exercito(m: Mundo, j: number): boolean { return m.timeDe(j) === TIME_EXERCITO }

/** ponto da borda do mapa mais perto (de onde a aeronave entra e para onde volta) */
function borda(m: Mundo, x: number, y: number): [number, number] {
  const L = m.W * CEL, A = m.H * CEL
  const op = [[x, -30, y], [x, A + 30, A - y], [-30, y, x], [L + 30, y, L - x]] as const
  let melhor = 0
  for (let k = 1; k < 4; k++) if (op[k][2] < op[melhor][2]) melhor = k
  return [op[melhor][0], op[melhor][1]]
}

export function pedirBombardeio(m: Mundo, j: number, ax: number, ay: number, bx: number, by: number): boolean {
  if (!exercito(m, j)) return false
  const dx = bx - ax, dy = by - ay, l = Math.sqrt(dx * dx + dy * dy)
  if (l < 10) return false
  if (l > BOMBA_COMP_MAX) { bx = ax + (dx / l) * BOMBA_COMP_MAX; by = ay + (dy / l) * BOMBA_COMP_MAX }
  if (!recarga(m, j, 'bombardeio', RECARGA.bombardeio)) return false
  m.bombardeios.push({ ax, ay, bx, by, t: m.passo + m.emPassos(3), dono: j, impactos: 0 })
  return true
}

export function pedirHelicoptero(m: Mundo, j: number, x: number, y: number): boolean {
  if (!exercito(m, j)) return false
  if (!recarga(m, j, 'helicoptero', RECARGA.helicoptero)) return false
  const [sx, sy] = borda(m, x, y)
  m.aeronaves.push({ id: m.novoId(), tipo: 'heli', dono: j, x: sx, y: sy, z: 60, ang: 0, alvoX: x, alvoY: y, predio: -1, fase: 0, t: 0, municao: HELI_MUNICAO, cargas: HELI_CARGAS, embarcados: 0 })
  return true
}

/** drone: primeiro toque lanca (sai da zona do jogador ou da borda); os proximos so mudam o destino */
export function pedirDrone(m: Mundo, j: number, x: number, y: number): boolean {
  if (!exercito(m, j)) return false
  const meu = m.aeronaves.find((a) => a.tipo === 'drone' && a.dono === j)
  if (meu) { meu.alvoX = x; meu.alvoY = y; return true }
  const jog = m.jogadores[j]
  if (jog.dinheiro < DRONE.custo) { m.msg(j, 'Orcamento insuficiente (' + DRONE.custo + ')'); return false }
  if (!recarga(m, j, 'drone', RECARGA.drone)) return false
  jog.dinheiro -= DRONE.custo
  const z = m.zonas.find((zz) => zz.dono === j)
  let sx: number, sy: number
  if (z) { sx = 0; sy = 0; for (let k = 0; k < z.pts.length; k += 2) { sx += z.pts[k]; sy += z.pts[k + 1] } sx /= z.pts.length / 2; sy /= z.pts.length / 2 }
  else [sx, sy] = borda(m, x, y)
  m.aeronaves.push({ id: m.novoId(), tipo: 'drone', dono: j, x: sx, y: sy, z: DRONE.altura, ang: 0, alvoX: x, alvoY: y, predio: -1, fase: 0, t: 0, municao: 0, cargas: 0, embarcados: 0 })
  return true
}

export function pedirResgate(m: Mundo, j: number, p: number): boolean {
  if (!exercito(m, j)) return false
  const pr = m.grade.predios[p]
  if (!pr) return false
  if (m.aeronaves.some((a) => a.tipo === 'resgate' && a.predio === p)) { m.msg(j, 'Resgate ja a caminho'); return false }
  if (!recarga(m, j, 'resgate', RECARGA.resgate)) return false
  const [sx, sy] = borda(m, pr.cx, pr.cy)
  m.aeronaves.push({ id: m.novoId(), tipo: 'resgate', dono: j, x: sx, y: sy, z: 70, ang: 0, alvoX: pr.cx, alvoY: pr.cy, predio: p, fase: 0, t: 0, municao: 0, cargas: 0, embarcados: 0 })
  return true
}

function voar(a: Aeronave, tx: number, ty: number, vel: number): boolean {
  const dx = tx - a.x, dy = ty - a.y, l = Math.sqrt(dx * dx + dy * dy)
  if (l <= vel) { a.x = tx; a.y = ty; return true }
  a.x += (dx / l) * vel; a.y += (dy / l) * vel
  return false
}

/** bloco de 12 m com mais zumbis num raio */
function blocoMaisDenso(m: Mundo, x: number, y: number, raio: number): [number, number, number] {
  const d = m.densidadeZumbis(), bw = Math.ceil(m.W / 4), bh = Math.ceil(m.H / 4), B = 4 * CEL
  const b0x = Math.floor(x / B), b0y = Math.floor(y / B), rb = Math.ceil(raio / B)
  let melhor = -1, n = 0
  for (let by = Math.max(0, b0y - rb); by <= Math.min(bh - 1, b0y + rb); by++)
    for (let bx = Math.max(0, b0x - rb); bx <= Math.min(bw - 1, b0x + rb); bx++) {
      const v = d[by * bw + bx]
      if (v > n) { n = v; melhor = by * bw + bx }
    }
  if (melhor < 0) return [0, 0, 0]
  return [((melhor % bw) + 0.5) * B, (Math.floor(melhor / bw) + 0.5) * B, n]
}

export function passoApoio(m: Mundo): void {
  // bombardeios
  if (m.bombardeios.length) {
    const resto = []
    for (const b of m.bombardeios) {
      if (m.passo >= b.t && b.impactos < IMPACTOS) {
        const f = b.impactos / (IMPACTOS - 1)
        explosao(m, b.ax + (b.bx - b.ax) * f, b.ay + (b.by - b.ay) * f, 11, 2000, b.dono, 320)
        b.impactos++
      }
      if (b.impactos < IMPACTOS) resto.push(b)
    }
    m.bombardeios = resto
  }
  if (!m.aeronaves.length) return
  const fica: Aeronave[] = []
  for (const a of m.aeronaves) {
    if (a.tipo === 'drone') {
      // voa ate o destino e paira girando; bateria acaba e ele some
      if (voar(a, a.alvoX, a.alvoY, DRONE.vel * DT)) a.ang += 0.6
      if (++a.t < m.emPassos(DRONE.duracao)) fica.push(a)
      else m.msg(a.dono, 'Bateria do drone acabou')
      continue
    }
    if (a.tipo === 'heli') {
      if (a.fase === 0 || a.fase === 4) {
        const ox = a.alvoX + HELI_ORBITA * cosseno(a.ang), oy = a.alvoY + HELI_ORBITA * seno(a.ang)
        if (voar(a, ox, oy, HELI_VEL)) { a.fase = 1; a.t = 0 }
      } else if (a.fase === 1) {
        a.ang += HELI_VEL / HELI_ORBITA
        a.x = a.alvoX + HELI_ORBITA * cosseno(a.ang); a.y = a.alvoY + HELI_ORBITA * seno(a.ang)
        if (++a.t % m.emPassos(1.2) === 0) {
          const [tx, ty, n] = blocoMaisDenso(m, a.x, a.y, 90)
          if (n >= 2) {
            a.municao--
            if (m.eventos.length < 6000) m.eventos.push(1, a.x, a.y, a.z, tx, ty, 0)
            explosao(m, tx, ty, 6, 400, a.dono, 0)
          }
        }
        if (a.municao <= 0 || a.t > m.emPassos(90)) { a.fase = 2; a.cargas-- }
      } else if (a.fase === 2) {
        const [bx, by] = borda(m, a.x, a.y)
        if (voar(a, bx, by, HELI_VEL * 1.3)) { a.fase = 3; a.t = 0 }
      } else if (a.fase === 3) {
        if (++a.t > m.emPassos(12)) { if (a.cargas > 0) { a.fase = 4; a.municao = HELI_MUNICAO } else continue }
      }
      fica.push(a)
    } else {
      const pr = m.grade.predios[a.predio], F = pr.andares
      if (a.fase === 0) {
        a.z = F * PE_DIREITO + 2
        if (voar(a, pr.cx, pr.cy, RESGATE_VEL)) { a.fase = 1; a.t = 0 }
      } else if (a.fase === 1) {
        // embarca quem esta no teto
        const ini = m.ocInicio[a.predio], fim = m.ocInicio[a.predio + 1], e = m.e
        for (let k = ini; k < fim && a.embarcados < RESGATE_LUGARES; k++) {
          const i = m.ocItens[k]
          if (e.tipo[i] === T_VAZIO || e.camada[i] !== a.predio || e.andar[i] !== F || e.degrau[i] !== 0) continue
          if (e.tipo[i] === T_CIVIL) { m.resgatados++; m.nCivis--; e.remover(i); a.embarcados++ }
          else if (e.tipo[i] === T_SOLDADO) { m.tirarDaGuarnicao(i); m.nSoldados--; e.remover(i); a.embarcados++ }
        }
        if (++a.t > m.emPassos(RESGATE_ESPERA_S) || a.embarcados >= RESGATE_LUGARES) a.fase = 2
      } else {
        const [bx, by] = borda(m, a.x, a.y)
        if (voar(a, bx, by, RESGATE_VEL)) continue
      }
      fica.push(a)
    }
  }
  m.aeronaves = fica
}
