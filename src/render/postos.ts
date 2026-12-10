import * as THREE from 'three'
import type { Unidade } from '../nucleo/sim.ts'
import type { Grade } from '../nucleo/grade.ts'
import { PE_DIREITO } from '../nucleo/constantes.ts'
import { pontoNoPoligono } from '../nucleo/geom.ts'
import { CORES_DONO } from './pontos.ts'
import { bloco, disco, juntar, MAT_CHAPADO, pintar, placa, tubo } from './forma.ts'

/*
 * POSTOS FIXOS NA BORDA DO TETO: torreta, sniper e morteiro.
 * O NUCLEO escolhe o ponto (borda da laje, frente para a rua, lados diferentes no mesmo teto) e a
 * tripulacao atira dali (Unidade.bordaX/Y, frenteX/Y). O render so desenha nesse ponto: a frente do
 * modelo (z=0) fica no ponto, o corpo recua para dentro da laje, e o modelo encolhe ate os cantos
 * caberem no footprint (nada de saco flutuando nem posto fora do predio).
 * Estilo chapado militar, legivel de cima: base com a borda na cor do dono, sacos de areia claros,
 * arma escura. 2 draw calls por posto (base + parte que gira), geometria compartilhada por tipo.
 */
const ESCALA = 2.0, MIN = 0.35
const T_SNIPER = 1, T_TORRETA = 3, T_OBUS = 4 // 2 e o morteiro

const AREIA = 0xd2b98a, OLIVA = 0x56623a, OLIVA_ESC = 0x3a4428, METAL = 0x2f3438, ESCURO = 0x1b1f22, CAIXA = 0x7a6440

interface Medida { w: number; d: number; gz: number; boca: [number, number, number] }
/** largura, fundo, onde gira (z) e a boca do cano no giro, por tipo */
const MEDIDA: Record<number, Medida> = {
  [T_TORRETA]: { w: 4.2, d: 3.8, gz: -1.9, boca: [0, 0.65, 3.0] },
  [T_SNIPER]: { w: 3.2, d: 3.4, gz: -1.8, boca: [0.12, 0.3, 2.7] },
  2: { w: 4.0, d: 4.0, gz: -2.0, boca: [0, 1.5, 1.0] },
  [T_OBUS]: { w: 5.2, d: 5.4, gz: -2.7, boca: [0, 3.2, 3.4] },
}

/** base: chapa na cor do dono (borda), chapa oliva por cima, sacos e o que nao gira */
const cacheBase = new Map<string, THREE.BufferGeometry>()
function base(tipo: number, dono: number): THREE.BufferGeometry {
  const chave = tipo + ':' + dono
  const pronta = cacheBase.get(chave)
  if (pronta) return pronta
  const { w, d, gz } = MEDIDA[tipo] ?? MEDIDA[2], x = w / 2, p: THREE.BufferGeometry[] = []
  p.push(pintar(placa([-x, 0.25, x, 0.25, x, -d, -x, -d], 0.1, 0), CORES_DONO[dono] ?? 0xffffff))
  p.push(pintar(placa([-x + 0.3, -0.05, x - 0.3, -0.05, x - 0.3, -d + 0.3, -x + 0.3, -d + 0.3], 0.12, 0.02), OLIVA_ESC))
  if (tipo === T_TORRETA) {
    // U de sacos fechado na frente, aberto atras
    p.push(pintar(placa([-1.9, -0.1, 1.9, -0.1, 1.9, -2.7, 1.3, -2.7, 1.3, -0.8, -1.3, -0.8, -1.3, -2.7, -1.9, -2.7], 0.75, 0.1), AREIA))
    p.push(pintar(disco(0, gz, 0.85, 0.45, 0.1, 12), METAL))
    p.push(pintar(bloco(0.7, 0.4, 0.5, -1.4, 0.3, -3.3), CAIXA), pintar(bloco(0.7, 0.4, 0.5, 1.4, 0.3, -3.3), CAIXA))
  } else if (tipo === T_SNIPER) {
    // parapeito baixo de sacos na frente
    p.push(pintar(placa([-1.4, -0.1, 1.4, -0.1, 1.4, -1.3, 1.0, -1.3, 1.0, -0.7, -1.0, -0.7, -1.0, -1.3, -1.4, -1.3], 0.5, 0.1), AREIA))
    p.push(pintar(bloco(0.5, 0.3, 0.4, 1.05, 0.25, -2.8), CAIXA))
  } else if (tipo === T_OBUS) {
    // plataforma larga, muro de sacos em U aberto atras, pilha de granadas
    p.push(pintar(placa([-2.5, -0.1, 2.5, -0.1, 2.5, -3.6, 1.9, -3.6, 1.9, -0.7, -1.9, -0.7, -1.9, -3.6, -2.5, -3.6], 0.8, 0.1), AREIA))
    p.push(pintar(disco(0, gz, 1.3, 0.3, 0.1, 14), METAL))
    for (const x of [-1.8, -1.1, 1.1, 1.8]) p.push(pintar(bloco(0.55, 0.5, 0.6, x, 0.35, -4.7), CAIXA))
  } else {
    // poco redondo de sacos e caixotes de granada atras
    p.push(pintar(disco(0, gz, 1.75, 0.6, 0.1, 16, 1.15), AREIA))
    p.push(pintar(bloco(0.7, 0.45, 0.5, -1.55, 0.32, -3.55), CAIXA), pintar(bloco(0.7, 0.45, 0.5, 1.55, 0.32, -3.55), CAIXA))
  }
  const g = juntar(p)
  cacheBase.set(chave, g)
  return g
}

/** parte que gira para o alvo (origem no pivo; frente +z) */
const cacheGiro = new Map<number, THREE.BufferGeometry>()
function giro(tipo: number): THREE.BufferGeometry {
  const pronta = cacheGiro.get(tipo)
  if (pronta) return pronta
  const p: THREE.BufferGeometry[] = []
  if (tipo === T_TORRETA) {
    p.push(pintar(bloco(1.1, 0.55, 1.2, 0, 0.82, 0), OLIVA))
    p.push(pintar(bloco(1.7, 0.75, 0.14, 0, 0.9, 0.7), METAL)) // escudo
    for (const s of [-1, 1]) p.push(pintar(tubo(0.1, 2.6, s * 0.24, 0.65, 0.4), ESCURO)) // cano duplo
  } else if (tipo === T_SNIPER) {
    p.push(pintar(bloco(0.62, 0.3, 1.6, 0, 0.27, -0.25), OLIVA)) // atirador deitado
    p.push(pintar(disco(0, 0.72, 0.22, 0.28, 0.18, 10), OLIVA_ESC)) // capacete
    p.push(pintar(tubo(0.055, 2.3, 0.12, 0.3, 0.4), ESCURO)) // fuzil longo
    p.push(pintar(bloco(0.12, 0.12, 0.45, 0.12, 0.44, 1.0), ESCURO)) // luneta
  } else if (tipo === T_OBUS) {
    p.push(pintar(bloco(1.9, 0.5, 2.2, 0, 0.45, -0.3), OLIVA)) // reparo
    for (const s of [-1, 1]) p.push(pintar(bloco(0.18, 1.0, 1.4, s * 0.85, 1.0, 0.1), OLIVA_ESC)) // munhoes
    p.push(pintar(new THREE.CylinderGeometry(0.2, 0.26, 4.0, 10, 1).translate(0, 2.0, 0).rotateX(1.05).translate(0, 1.25, 0), ESCURO)) // cano longo elevado
    p.push(pintar(bloco(1.5, 0.12, 1.6, 0, 1.25, -0.9), METAL)) // escudo baixo
  } else {
    p.push(pintar(disco(0, 0, 0.5, 0.08, 0.12, 10), METAL)) // placa-base
    p.push(pintar(new THREE.CylinderGeometry(0.14, 0.17, 1.7, 8, 1).translate(0, 0.85, 0).rotateX(0.7).translate(0, 0.2, 0), ESCURO)) // tubo a ~45 graus
    for (const s of [-1, 1]) p.push(pintar(bloco(0.08, 0.9, 0.08, s * 0.3, 0.55, 0.75).rotateZ(s * 0.25), METAL)) // bipe
  }
  const g = juntar(p)
  cacheGiro.set(tipo, g)
  return g
}

interface Posto { raiz: THREE.Group; giro: THREE.Object3D; boca: THREE.Object3D; ang: number; alvoAng: number; frente: number; tipo: number; predio: number; chave: string }

function montar(tipo: number, dono: number): Posto {
  const m = MEDIDA[tipo] ?? MEDIDA[2]
  const raiz = new THREE.Group(), gi = new THREE.Group(), boca = new THREE.Object3D()
  raiz.add(new THREE.Mesh(base(tipo, dono), MAT_CHAPADO))
  gi.position.z = m.gz
  gi.add(new THREE.Mesh(giro(tipo), MAT_CHAPADO))
  boca.position.set(m.boca[0], m.boca[1], m.boca[2])
  gi.add(boca)
  raiz.add(gi)
  return { raiz, giro: gi, boca, ang: 0, alvoAng: 0, frente: 0, tipo, predio: -1, chave: '' }
}

const V = new THREE.Vector3()

/** blindado do Ramo 3: casco oliva de 6 rodas, torre com a metralhadora; frente +z */
const cacheApc = new Map<number, THREE.BufferGeometry>()
function geoApc(dono: number): THREE.BufferGeometry {
  const pronta = cacheApc.get(dono)
  if (pronta) return pronta
  const p: THREE.BufferGeometry[] = []
  p.push(pintar(placa([-1.3, -3, 1.3, -3, 1.3, 2.2, 0.8, 3.1, -0.8, 3.1, -1.3, 2.2], 1.3, 0.55), OLIVA))
  p.push(pintar(placa([-1.1, -2.6, 1.1, -2.6, 1.1, 1.8, -1.1, 1.8], 0.12, 1.85), CORES_DONO[dono] ?? 0xffffff))
  for (const z of [-2, 0, 2]) for (const x of [-1.35, 1.35]) p.push(pintar(new THREE.CylinderGeometry(0.55, 0.55, 0.4, 10).rotateZ(Math.PI / 2).translate(x, 0.55, z), ESCURO))
  p.push(pintar(disco(0, -0.3, 0.75, 0.5, 1.97, 10), OLIVA_ESC))
  p.push(pintar(tubo(0.09, 1.9, 0, 2.25, 0.2), ESCURO))
  const g = juntar(p)
  cacheApc.set(dono, g)
  return g
}
interface Apc { malha: THREE.Mesh; x: number; y: number; ang: number }

export class Postos {
  readonly raiz = new THREE.Group()
  private postos = new Map<number, Posto>()
  private apcs = new Map<number, Apc>()
  private grade: Grade
  constructor(grade: Grade) { this.grade = grade }

  /** poe o posto no ponto da borda do nucleo, frente para fora, na maior escala que cabe na laje */
  private assentar(q: Posto, u: Unidade): void {
    const p = this.grade.predios[u.predio], m = MEDIDA[q.tipo] ?? MEDIDA[2]
    let bx = u.bordaX, by = u.bordaY, nx = u.frenteX, ny = u.frenteY
    if (!Number.isFinite(bx)) { bx = p.cx; by = p.cy; nx = 0; ny = 1 }
    // local x -> mundo (-ny, nx); local z (frente) -> mundo (nx, ny)
    const cabe = (s: number) => {
      for (const [lx, lz] of [[-m.w / 2, 0.25], [m.w / 2, 0.25], [-m.w / 2, -m.d], [m.w / 2, -m.d], [0, -m.d]]) {
        const X = bx + (lx * -ny + lz * nx) * s, Y = by + (lx * nx + lz * ny) * s
        if (!pontoNoPoligono(X, Y, p.pts)) return false
      }
      return true
    }
    // encolhe ate caber; laje minuscula (<1% dos postos em Copacabana) fica no piso
    let s = ESCALA
    while (s > MIN && !cabe(s)) s *= 0.88
    q.frente = Math.atan2(nx, -ny) // norte do mundo e -z no three
    q.raiz.position.set(bx, p.andares * PE_DIREITO + 0.02, -by)
    q.raiz.rotation.y = q.frente
    q.raiz.scale.setScalar(Math.max(MIN, s))
    q.ang = q.alvoAng = q.frente
  }

  /** a cada quadro do nucleo: cria, assenta, mira e tira postos */
  atualizar(us: Unidade[]): void {
    const vivos = new Set<number>()
    const apcVivos = new Set<number>()
    for (const u of us) {
      if (u.apc && u.soldados) {
        apcVivos.add(u.id)
        let a = this.apcs.get(u.id)
        if (!a) { a = { malha: new THREE.Mesh(geoApc(u.dono), MAT_CHAPADO), x: u.x, y: u.y, ang: 0 }; this.apcs.set(u.id, a); this.raiz.add(a.malha) }
        const dx = u.x - a.x, dy = u.y - a.y
        // rumo pelo movimento (parado: mantem); norte do mundo e -z no three
        if (dx * dx + dy * dy > 0.01) a.ang = Math.atan2(dx, -dy)
        a.x = u.x; a.y = u.y
        a.malha.position.set(u.x, 0, -u.y)
        a.malha.rotation.y = a.ang
        continue
      }
      if (u.movel || u.tipo === 0 || u.predio < 0 || !u.soldados) continue
      vivos.add(u.id)
      let p = this.postos.get(u.id)
      if (!p) { p = montar(u.tipo, u.dono); p.predio = u.predio; this.postos.set(u.id, p); this.raiz.add(p.raiz) }
      const chave = u.bordaX + ',' + u.bordaY
      if (p.chave !== chave) { this.assentar(p, u); p.chave = chave }
      // sem alvo, olha para a rua (frente)
      p.alvoAng = Number.isFinite(u.alvoX) ? Math.atan2(u.alvoX - u.bordaX, -(u.alvoY - u.bordaY)) : p.frente
    }
    for (const [id, p] of this.postos) if (!vivos.has(id)) { this.raiz.remove(p.raiz); this.postos.delete(id) }
    for (const [id, a] of this.apcs) if (!apcVivos.has(id)) { this.raiz.remove(a.malha); this.apcs.delete(id) }
  }

  /** tiro que nasce no ponto do posto sai da boca do cano do modelo (mesmo ponto do nucleo, na altura da arma) */
  origemDosTiros(ev: ArrayLike<number> & { [k: number]: number }): void {
    if (!this.postos.size) return
    for (let k = 0; k < ev.length;) {
      if (ev[k] !== 1) { k += ev[k] === 2 || ev[k] === 5 || ev[k] === 3 || ev[k] === 4 || ev[k] === 6 ? 4 : ev.length; continue }
      const x = ev[k + 1], y = ev[k + 2], z = ev[k + 3]
      for (const p of this.postos.values()) {
        const pos = p.raiz.position, dx = x - pos.x, dy = y + pos.z
        if (dx * dx + dy * dy < 4 && Math.abs(z - pos.y) < 4) {
          p.boca.getWorldPosition(V)
          ev[k + 1] = V.x; ev[k + 2] = -V.z; ev[k + 3] = V.y
          break
        }
      }
      k += 7
    }
  }

  /** giro suave da parte que mira (relativo a frente do posto) */
  animar(dt: number): void {
    for (const p of this.postos.values()) {
      let d = p.alvoAng - p.ang
      d = Math.atan2(Math.sin(d), Math.cos(d))
      p.ang += d * Math.min(1, dt * (p.tipo === T_TORRETA ? 6 : 2.5))
      p.giro.rotation.y = p.ang - p.frente
    }
  }
}
