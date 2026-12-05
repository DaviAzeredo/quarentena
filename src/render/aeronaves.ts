import * as THREE from 'three'
import { bloco, disco, juntar, MAT_CHAPADO, pintar, placa, tom, tubo } from './forma.ts'

/*
 * AERONAVES: silhueta militar chapada lida de cima (referencia: aviao de carga laranja visto do alto).
 * Cada tipo tem uma silhueta propria, nao so outra cor:
 *  0 helicoptero de ataque: fuselagem fina, asinhas com casulos, um rotor (disco) e rotor de cauda
 *  1 helicoptero de resgate: corpo largo e comprido, DOIS rotores em tandem, cruz vermelha no teto
 *  2 aviao do bombardeio: asa reta comprida, quatro motores, empenagem em T
 *  3 drone: X de quatro bracos com quatro aneis de helice
 * Contorno escuro em volta de tudo (destaca do mapa). Nariz em +z. Escala acima do real para ler de longe.
 * Custo: corpo = 1 geometria com cor por vertice, compartilhada por tipo e cor; rotores a parte (giram).
 */

const ESCURO = 0x1b1f22, METAL = 0x2c3236, VIDRO = 0x22343f, CONTORNO = 0x111416
const BRANCO = 0xeef0f2, VERMELHO = 0xd8282c
/** cor do aviao do bombardeio (laranja da referencia) */
export const COR_BOMBARDEIO = 0xf0a030

/** espelha a metade direita (do nariz x=0 ate a cauda x=0) numa silhueta fechada */
function espelho(meia: number[]): number[] {
  const out = meia.slice()
  for (let k = meia.length - 4; k >= 2; k -= 2) out.push(-meia[k], meia[k + 1])
  return out
}

/** contorno deslocado d para fora (miter), para a borda escura */
function inchar(pts: number[], d: number): number[] {
  const n = pts.length >> 1
  let a = 0
  for (let i = 0, j = n - 1; i < n; j = i++) a += pts[j * 2] * pts[i * 2 + 1] - pts[i * 2] * pts[j * 2 + 1]
  const s = a > 0 ? 1 : -1, out: number[] = []
  for (let i = 0; i < n; i++) {
    const p = (i + n - 1) % n, q = (i + 1) % n
    const e1x = pts[i * 2] - pts[p * 2], e1z = pts[i * 2 + 1] - pts[p * 2 + 1], l1 = Math.hypot(e1x, e1z) || 1
    const e2x = pts[q * 2] - pts[i * 2], e2z = pts[q * 2 + 1] - pts[i * 2 + 1], l2 = Math.hypot(e2x, e2z) || 1
    const n1x = (s * e1z) / l1, n1z = (-s * e1x) / l1, n2x = (s * e2z) / l2, n2z = (-s * e2x) / l2
    const k = d / Math.max(0.35, 1 + n1x * n2x + n1z * n2z)
    out.push(pts[i * 2] - (n1x + n2x) * k, pts[i * 2 + 1] - (n1z + n2z) * k)
  }
  return out
}

/** silhueta: placa colorida + contorno escuro um pouco maior por baixo */
function silhueta(pts: number[], alt: number, y0: number, hex: number, borda = 0.28): THREE.BufferGeometry[] {
  return [pintar(placa(pts, alt, y0), hex), pintar(placa(inchar(pts, borda), alt * 0.6, y0 - 0.15), CONTORNO)]
}

interface Rotor { geo: THREE.BufferGeometry; x: number; y: number; z: number; deitado: boolean; disco: number }
interface Modelo { corpo: THREE.BufferGeometry; rotores: Rotor[]; escala: number }
const cache = new Map<string, Modelo>()
const discos = new Map<string, THREE.Mesh>()
const MAT_DISCO = new Map<number, THREE.MeshBasicMaterial>()

/** helice de n pas de raio r (pecas finas, escuras) */
function pas(n: number, r: number, larg: number): THREE.BufferGeometry {
  const ps: THREE.BufferGeometry[] = []
  for (let k = 0; k < n; k++) ps.push(pintar(bloco(larg, 0.08, r * 2 - 0.2).rotateY((k * Math.PI) / n), ESCURO))
  ps.push(pintar(disco(0, 0, 0.35, 0.2, -0.05, 8), METAL))
  return juntar(ps)
}

function modelo(t: number, cor: number): Modelo {
  const chave = t + ':' + cor
  const pronto = cache.get(chave)
  if (pronto) return pronto
  const p: THREE.BufferGeometry[] = [], rotores: Rotor[] = []
  let escala = 1
  if (t === 0) {
    // helicoptero de ataque: fino, comprido, asinhas com casulo de foguete
    const fus = espelho([0, 4.4, 0.55, 4.1, 0.8, 3.1, 0.85, 0.6, 0.75, -1.6, 0.36, -2.7, 0.26, -8.2, 0, -8.4])
    p.push(...silhueta(fus, 1.1, 0, cor))
    p.push(...silhueta([-2.5, 0.3, 2.5, 0.3, 2.5, -0.5, -2.5, -0.5], 0.25, 0.45, tom(cor, 0.8), 0.22))
    p.push(...silhueta([-1.5, -7.0, 1.5, -7.0, 1.5, -7.6, -1.5, -7.6], 0.2, 0.5, tom(cor, 0.8), 0.2))
    for (const s of [-1, 1]) p.push(pintar(tubo(0.3, 1.8, s * 2.5, 0.35, -1.0, 8), ESCURO))
    p.push(pintar(placa(espelho([0, 4.0, 0.45, 3.5, 0.52, 1.5, 0, 1.0]), 0.15, 1.1), VIDRO)) // cabine em tandem
    p.push(pintar(tubo(0.08, 1.3, 0, 0.3, 4.2), ESCURO)) // canhao do nariz
    rotores.push({ geo: pas(4, 6.2, 0.42), x: 0, y: 1.9, z: 0.2, deitado: true, disco: 6.2 })
    rotores.push({ geo: pas(2, 1.1, 0.2), x: 0.4, y: 1.0, z: -8.0, deitado: false, disco: 0 })
    p.push(pintar(bloco(0.4, 0.8, 0.4, 0, 1.4, 0.2), METAL)) // mastro
  } else if (t === 1) {
    // helicoptero de resgate: corpo largo, dois rotores em tandem, cruz vermelha
    const fus = espelho([0, 5.9, 0.95, 5.6, 1.4, 4.6, 1.45, -6.2, 1.15, -7.4, 0, -7.6])
    p.push(...silhueta(fus, 1.8, 0, BRANCO))
    p.push(pintar(placa(espelho([0, 5.6, 0.85, 5.3, 1.1, 4.4, 0, 4.2]), 0.12, 1.8), VIDRO))
    p.push(pintar(bloco(2.3, 0.12, 0.7, 0, 1.86, -0.9), VERMELHO), pintar(bloco(0.7, 0.12, 2.3, 0, 1.86, -0.9), VERMELHO))
    p.push(pintar(bloco(2.92, 0.5, 0.6, 0, 0.6, 4.1), VERMELHO)) // faixa do nariz
    p.push(pintar(bloco(1.0, 1.1, 2.4, 0, 2.2, -5.4), BRANCO)) // torre do rotor traseiro
    for (const s of [-1, 1]) p.push(...silhueta([s * 1.45, -3.0, s * 2.0, -3.2, s * 2.0, -5.6, s * 1.45, -5.8], 0.9, 0.9, METAL, 0.15))
    rotores.push({ geo: pas(3, 5.8, 0.42), x: 0, y: 2.25, z: 4.0, deitado: true, disco: 5.8 })
    rotores.push({ geo: pas(3, 5.8, 0.42), x: 0, y: 2.95, z: -5.4, deitado: true, disco: 5.8 })
    escala = 1.05
  } else if (t === 2) {
    // aviao do bombardeio: asa reta, quatro motores, cauda em T (silhueta de carga militar)
    const fus = espelho([0, 14.2, 0.9, 13.6, 1.6, 11.6, 1.75, -6, 1.25, -11.2, 0.5, -14.6, 0, -14.9])
    p.push(...silhueta(fus, 2.2, 0, cor, 0.35))
    p.push(...silhueta([-16.5, 1.3, -1.7, 2.9, 1.7, 2.9, 16.5, 1.3, 16.5, -0.3, 1.7, -1.5, -1.7, -1.5, -16.5, -0.3], 0.5, 1.6, cor, 0.35))
    p.push(...silhueta([-6.2, -11.4, 6.2, -11.4, 6.2, -12.6, 1.5, -13.4, -1.5, -13.4, -6.2, -12.6], 0.35, 1.9, cor, 0.3))
    p.push(pintar(placa(espelho([0, 13.4, 0.9, 12.6, 1.05, 11.6, 0, 11.4]), 0.12, 2.2), VIDRO))
    for (const x of [-9.6, -5.0, 5.0, 9.6]) {
      p.push(...silhueta([x - 0.6, 4.6, x + 0.6, 4.6, x + 0.6, -0.6, x - 0.6, -0.6], 1.0, 1.1, tom(cor, 0.82), 0.2))
      rotores.push({ geo: pas(2, 1.5, 0.28), x, y: 1.6, z: 4.8, deitado: false, disco: 0 })
    }
    escala = 1
  } else {
    // drone: X de quatro bracos e quatro aneis de helice
    p.push(...silhueta([0, 1.0, 0.75, 0, 0, -1.0, -0.75, 0], 0.45, 0, cor, 0.18))
    for (const a of [Math.PI / 4, -Math.PI / 4]) p.push(pintar(bloco(0.24, 0.16, 3.6, 0, 0.25, 0).rotateY(a), ESCURO))
    for (const [x, z] of [[1.27, 1.27], [1.27, -1.27], [-1.27, 1.27], [-1.27, -1.27]]) {
      p.push(pintar(disco(x, z, 0.95, 0.1, 0.25, 14, 0.8), ESCURO))
      rotores.push({ geo: pas(2, 0.8, 0.16), x, y: 0.4, z, deitado: true, disco: 0 })
    }
    escala = 2.4
  }
  const m = { corpo: juntar(p), rotores, escala }
  cache.set(chave, m)
  return m
}

function discoRotor(r: number, cor: number): THREE.Mesh {
  const chave = r + ':' + cor
  let d = discos.get(chave)
  if (!d) {
    let mat = MAT_DISCO.get(cor)
    if (!mat) { mat = new THREE.MeshBasicMaterial({ color: tom(cor, 0.35), transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide }); MAT_DISCO.set(cor, mat) }
    d = new THREE.Mesh(new THREE.CircleGeometry(r, 28).rotateX(-Math.PI / 2), mat)
    discos.set(chave, d)
  }
  return d.clone() // malha nova, geometria e material compartilhados
}

/** monta uma aeronave do tipo t com a cor do dono; rotor: objetos que giram (em y local) */
export function montarAeronave(t: number, cor: number): { g: THREE.Group; rotor: THREE.Object3D[] } {
  const m = modelo(t, cor), g = new THREE.Group(), rotor: THREE.Object3D[] = []
  g.add(new THREE.Mesh(m.corpo, MAT_CHAPADO))
  for (const r of m.rotores) {
    const h = new THREE.Group()
    h.position.set(r.x, r.y, r.z)
    if (!r.deitado) h.rotation.set(0, 0, Math.PI / 2) // rotor de cauda / helice de motor: plano vertical
    if (!r.deitado && t === 2) h.rotation.set(Math.PI / 2, 0, 0) // helice do aviao: de frente
    h.add(new THREE.Mesh(r.geo, MAT_CHAPADO))
    rotor.push(h); g.add(h)
    if (r.disco > 0) { const d = discoRotor(r.disco, t === 1 ? 0x222222 : cor); d.position.set(r.x, r.y - 0.05, r.z); g.add(d) }
  }
  g.scale.setScalar(m.escala)
  return { g, rotor }
}
