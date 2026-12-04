import * as THREE from 'three'
import type { Unidade } from '../nucleo/sim.ts'
import type { Grade } from '../nucleo/grade.ts'
import { PE_DIREITO } from '../nucleo/constantes.ts'
import { dist2Segmento, pontoNoPoligono } from '../nucleo/geom.ts'
import { CORES_DONO } from './pontos.ts'

/*
 * POSTOS FIXOS NO TETO: torreta, sniper e morteiro sao construcoes, nao so um simbolo.
 * Cada posto e um grupo pequeno (pecas compartilhadas) num ponto FIXO dentro do teto, com margem
 * da borda para caber inteiro (a media da tripulacao ficava na rua enquanto ela subia a escada, e
 * fora da laje em predio irregular). Varios postos no mesmo teto ficam separados; teto pequeno
 * encolhe o modelo. A parte que aponta (cabeca da torreta, fuzil do sniper, tubo do morteiro) gira
 * devagar para onde o posto mira. Escala 1,6x: de cima, o real some entre as lajes.
 */
const ESCALA = 2.2
const T_SNIPER = 1, T_TORRETA = 3 // 2 e o morteiro (o resto)

const mat = (c: number) => new THREE.MeshLambertMaterial({ color: c })
const SACO = mat(0xb9a57a), METAL = mat(0x3a3f44), OLIVA = mat(0x4b5536), ESCURO = mat(0x1f2326), CAIXA = mat(0x6b5a3a)
const MAT_DONO = CORES_DONO.map((c) => mat(c))
const G = {
  saco: new THREE.BoxGeometry(0.9, 0.45, 0.45),
  base: new THREE.CylinderGeometry(1.0, 1.15, 0.5, 12),
  mastro: new THREE.CylinderGeometry(0.03, 0.03, 2.2, 4).translate(0, 1.1, 0),
  bandeira: new THREE.BoxGeometry(0.6, 0.35, 0.03).translate(0.3, 1.95, 0),
  cabeca: new THREE.BoxGeometry(0.9, 0.55, 1.0),
  cano: new THREE.CylinderGeometry(0.07, 0.07, 1.9, 6).rotateX(Math.PI / 2).translate(0, 0, 0.95),
  escudo: new THREE.BoxGeometry(1.25, 0.65, 0.08),
  corpo: new THREE.BoxGeometry(0.5, 0.28, 1.5),
  cabecaGente: new THREE.SphereGeometry(0.15, 8, 6),
  fuzil: new THREE.CylinderGeometry(0.035, 0.035, 1.5, 5).rotateX(Math.PI / 2).translate(0, 0, 0.75),
  luneta: new THREE.CylinderGeometry(0.06, 0.06, 0.35, 6).rotateX(Math.PI / 2),
  placa: new THREE.CylinderGeometry(0.5, 0.5, 0.07, 10),
  tubo: new THREE.CylinderGeometry(0.1, 0.12, 1.4, 8).translate(0, 0.7, 0),
  perna: new THREE.CylinderGeometry(0.025, 0.025, 0.8, 4).translate(0, 0.4, 0),
  caixote: new THREE.BoxGeometry(0.55, 0.35, 0.4),
}

function peca(g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const p = new THREE.Mesh(g, m)
  p.position.set(x, y, z)
  p.matrixAutoUpdate = false
  p.updateMatrix()
  return p
}

/** anel de sacos de areia: n sacos num raio, deixando a frente (+z) aberta se `boca` */
function sacos(g: THREE.Group, raio: number, n: number, boca: boolean): void {
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2
    if (boca && Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < 0.5) continue
    const s = peca(G.saco, SACO, Math.sin(a) * raio, 0.22, Math.cos(a) * raio)
    s.rotation.y = a; s.updateMatrix()
    g.add(s)
  }
}

interface Posto { raiz: THREE.Group; giro: THREE.Object3D; ang: number; alvoAng: number; tipo: number; predio: number }
/** raio do posto em escala 1 (anel de sacos da torreta) */
const RAIO = 2.0

function montar(tipo: number, dono: number): Posto {
  const raiz = new THREE.Group(), giro = new THREE.Group()
  if (tipo === T_TORRETA) {
    sacos(raiz, 1.9, 12, false)
    raiz.add(peca(G.base, METAL, 0, 0.25, 0))
    giro.position.y = 0.85
    giro.add(peca(G.cabeca, OLIVA), peca(G.escudo, METAL, 0, 0.05, 0.55), peca(G.cano, ESCURO, -0.18, 0.08, 0.3), peca(G.cano, ESCURO, 0.18, 0.08, 0.3))
  } else if (tipo === T_SNIPER) {
    sacos(raiz, 1.3, 9, true)
    giro.position.y = 0.16
    giro.add(peca(G.corpo, OLIVA, 0, 0, -0.3), peca(G.cabecaGente, mat(0x6a5040), 0, 0.12, 0.5), peca(G.fuzil, ESCURO, 0.12, 0.12, 0.45), peca(G.luneta, ESCURO, 0.12, 0.24, 0.7))
  } else {
    sacos(raiz, 1.7, 11, true)
    raiz.add(peca(G.caixote, CAIXA, -1.0, 0.18, -0.9), peca(G.caixote, CAIXA, -0.4, 0.18, -1.2))
    giro.add(peca(G.placa, METAL, 0, 0.04, 0))
    const tubo = new THREE.Group()
    tubo.add(peca(G.tubo, ESCURO))
    tubo.rotation.x = 0.75 // ~45 graus para a frente
    tubo.position.y = 0.08
    giro.add(tubo)
    const p1 = peca(G.perna, METAL, -0.25, 0, 0.55), p2 = peca(G.perna, METAL, 0.25, 0, 0.55)
    p1.rotation.x = -0.5; p2.rotation.x = -0.5; p1.updateMatrix(); p2.updateMatrix()
    giro.add(p1, p2)
  }
  // bandeirinha do dono atras do posto (de quem e, sem tampar a peca)
  raiz.add(peca(G.mastro, METAL, -1.2, 0, -1.2), peca(G.bandeira, MAT_DONO[dono] ?? METAL, -1.2, 0, -1.2))
  raiz.add(giro)
  raiz.scale.setScalar(ESCALA)
  return { raiz, giro, ang: 0, alvoAng: 0, tipo, predio: -1 }
}

export class Postos {
  readonly raiz = new THREE.Group()
  private postos = new Map<number, Posto>()
  private grade: Grade
  /** ids dos postos de cada predio na ultima arrumacao (refaz so quando muda) */
  private arrumado = new Map<number, string>()
  constructor(grade: Grade) { this.grade = grade }

  /** pontos do teto para os postos do predio: longe da borda, perto do centro, separados entre si */
  private arrumar(b: number, ids: number[]): void {
    const p = this.grade.predios[b], pts = p.pts, n = pts.length >> 1
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (let k = 0; k < n; k++) { x0 = Math.min(x0, pts[k * 2]); x1 = Math.max(x1, pts[k * 2]); y0 = Math.min(y0, pts[k * 2 + 1]); y1 = Math.max(y1, pts[k * 2 + 1]) }
    const cand: [number, number, number][] = [] // x, y, margem ate a borda
    const passo = Math.max(1, Math.min(x1 - x0, y1 - y0) / 24)
    for (let y = y0 + passo / 2; y < y1; y += passo) for (let x = x0 + passo / 2; x < x1; x += passo) {
      if (!pontoNoPoligono(x, y, pts)) continue
      let d = Infinity
      for (let i = 0, j = n - 1; i < n; j = i++) d = Math.min(d, dist2Segmento(x, y, pts[j * 2], pts[j * 2 + 1], pts[i * 2], pts[i * 2 + 1]))
      cand.push([x, y, Math.sqrt(d)])
    }
    if (!cand.length) cand.push([p.cx, p.cy, 1])
    const precisa = RAIO * ESCALA + 0.6
    // preferencia: cabe inteiro, depois mais perto do centro
    cand.sort((a, b) => (Math.min(b[2], precisa) - Math.min(a[2], precisa)) || ((a[0] - p.cx) ** 2 + (a[1] - p.cy) ** 2) - ((b[0] - p.cx) ** 2 + (b[1] - p.cy) ** 2))
    const usados: [number, number, number][] = []
    for (const id of ids) {
      let esc = cand[0]
      for (const c of cand) if (usados.every((u) => (u[0] - c[0]) ** 2 + (u[1] - c[1]) ** 2 >= (u[2] + Math.min(c[2], precisa)) ** 2)) { esc = c; break }
      usados.push([esc[0], esc[1], Math.min(esc[2], precisa)])
      const q = this.postos.get(id)!
      q.raiz.position.set(esc[0], p.andares * PE_DIREITO + 0.02, -esc[1])
      q.raiz.scale.setScalar(Math.max(0.7, Math.min(ESCALA, (esc[2] - 0.3) / RAIO)))
    }
  }

  /** a cada quadro do nucleo: cria, move, mira e tira postos */
  atualizar(us: Unidade[]): void {
    const vivos = new Set<number>()
    for (const u of us) {
      if (u.movel || u.tipo === 0 || u.predio < 0 || !u.soldados) continue
      vivos.add(u.id)
      let p = this.postos.get(u.id)
      if (!p) { p = montar(u.tipo, u.dono); p.predio = u.predio; this.postos.set(u.id, p); this.raiz.add(p.raiz) }
      if (Number.isFinite(u.alvoX)) p.alvoAng = Math.atan2(u.alvoX - u.x, -(u.alvoY - u.y)) // norte do mundo e -z no three
    }
    for (const [id, p] of this.postos) if (!vivos.has(id)) { this.raiz.remove(p.raiz); this.postos.delete(id) }
    // arruma de novo so o predio cujo conjunto de postos mudou
    const porPredio = new Map<number, number[]>()
    for (const [id, p] of this.postos) { const l = porPredio.get(p.predio); if (l) l.push(id); else porPredio.set(p.predio, [id]) }
    for (const [b, ids] of porPredio) {
      ids.sort((a, c) => a - c)
      const chave = ids.join(',')
      if (this.arrumado.get(b) !== chave) { this.arrumar(b, ids); this.arrumado.set(b, chave) }
    }
    for (const b of [...this.arrumado.keys()]) if (!porPredio.has(b)) this.arrumado.delete(b)
  }

  /** tiro que sai da tripulacao de um posto passa a sair do cano do modelo (o rastro nasce no teto certo) */
  origemDosTiros(ev: ArrayLike<number> & { [k: number]: number }): void {
    if (!this.postos.size) return
    for (let k = 0; k < ev.length;) {
      if (ev[k] !== 1) { k += ev[k] === 2 || ev[k] === 5 || ev[k] === 3 || ev[k] === 4 || ev[k] === 6 ? 4 : ev.length; continue }
      const x = ev[k + 1], y = ev[k + 2], z = ev[k + 3]
      for (const p of this.postos.values()) {
        const pos = p.raiz.position, dx = x - pos.x, dy = y + pos.z
        if (dx * dx + dy * dy < 225 && Math.abs(z - pos.y) < 4) {
          ev[k + 1] = pos.x; ev[k + 2] = -pos.z; ev[k + 3] = pos.y + 1.0 * p.raiz.scale.y
          break
        }
      }
      k += 7
    }
  }

  /** giro suave da parte que mira */
  animar(dt: number): void {
    for (const p of this.postos.values()) {
      let d = p.alvoAng - p.ang
      d = Math.atan2(Math.sin(d), Math.cos(d))
      p.ang += d * Math.min(1, dt * (p.tipo === T_TORRETA ? 6 : 2.5))
      p.giro.rotation.y = p.ang
    }
  }
}
