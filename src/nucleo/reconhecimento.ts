import { DRONE, T_ZUMBI } from './constantes.ts'
import type { Mundo } from './mundo.ts'
import type { PredioInfo } from './grade.ts'

/*
 * O QUE O EXERCITO SABE DE CADA ANDAR (regra do David, 2026-12-05)
 *
 *   Os soldados so descobrem quantos zumbis ha num andar quando pelo menos um soldado esta nele (ao vivo)
 *   ou quando um drone passa por cima e cataloga o predio todo. Nao ha outra fonte: nada de ler a
 *   ocupacao verdadeira (m.ocZumb) nas decisoes do exercito.
 *   Desconhecido nao e "zero": `andar` devolve -1 para andar nunca visto (ou visto antes de `desde`).
 *   Contagem envelhece: quem consulta passa `desde` (o passo mais antigo que ainda vale).
 *   Andares 0..andares (o teto e o indice `andares`).
 */
/** o que o exercito sabe de um predio vale por 2 min (zumbi sai, entra, troca de andar) */
export const VALIDADE_INFO_S = 120

export class Reconhecimento {
  /** inicio dos andares de cada predio (nP + 1) */
  readonly base: Int32Array
  /** ultima contagem vista no andar */
  readonly cont: Int16Array
  /** passo da ultima vista (-1 nunca) */
  readonly visto: Int32Array
  private marca: Int32Array
  private marcaP: Int32Array
  private lista: number[] = []

  constructor(predios: PredioInfo[]) {
    const nP = predios.length
    this.base = new Int32Array(nP + 1)
    for (let p = 0; p < nP; p++) this.base[p + 1] = this.base[p] + predios[p].andares + 1
    const n = this.base[nP]
    this.cont = new Int16Array(n)
    this.visto = new Int32Array(n).fill(-1)
    this.marca = new Int32Array(n).fill(-1)
    this.marcaP = new Int32Array(nP).fill(-1)
  }

  /** depois de contarOcupacao: andares com soldado (ao vivo) e predios sob drone (todos os andares) */
  atualizar(m: Mundo): void {
    const e = m.e, passo = m.passo, lista = this.lista
    lista.length = 0
    for (const gu of m.guarnicoes) {
      if (!gu.ativa) continue
      for (const i of gu.soldados) {
        const b = e.camada[i]
        if (b < 0 || e.tipo[i] === 0) continue
        this.olhar(b, Math.min(e.andar[i], this.base[b + 1] - this.base[b] - 1), passo)
      }
    }
    if (m.aeronaves.length) {
      const g = m.grade, r2 = DRONE.raio * DRONE.raio
      for (const a of m.aeronaves) {
        if (a.tipo !== 'drone') continue
        for (const p of g.predios) {
          const dx = p.cx - a.x, dy = p.cy - a.y
          if (dx * dx + dy * dy <= r2) this.catalogar(p.id, passo)
        }
      }
    }
    // conta os zumbis so nos andares olhados neste passo
    const itens = m.ocItens, ini = m.ocInicio
    for (const b of lista) {
      if (b >= m.interiores.length) continue
      const o = this.base[b], top = this.base[b + 1] - o - 1
      for (let k = ini[b]; k < ini[b + 1]; k++) {
        const j = itens[k]
        if (e.tipo[j] !== T_ZUMBI) continue
        const off = o + Math.min(e.andar[j], top)
        if (this.marca[off] === passo && this.cont[off] < 32767) this.cont[off]++
      }
    }
  }

  /** o drone cataloga todos os andares do predio (a contagem sai no fim de atualizar) */
  private catalogar(b: number, passo: number): void {
    const n = this.base[b + 1] - this.base[b]
    for (let f = 0; f < n; f++) this.olhar(b, f, passo)
  }

  private olhar(b: number, f: number, passo: number): void {
    const off = this.base[b] + f
    if (this.marca[off] === passo) return
    this.marca[off] = passo; this.cont[off] = 0; this.visto[off] = passo
    if (this.marcaP[b] !== passo) { this.marcaP[b] = passo; this.lista.push(b) }
  }

  /** zumbis vistos no andar, ou -1 se nunca visto (ou visto antes de `desde`) */
  andar(b: number, f: number, desde: number): number {
    const off = this.base[b] + f
    return this.visto[off] >= 0 && this.visto[off] >= desde ? this.cont[off] : -1
  }

  /** soma do que se viu nos andares vistos desde `desde` (0 se nada se sabe) */
  conhecidos(b: number, desde: number): number {
    let s = 0
    for (let off = this.base[b]; off < this.base[b + 1]; off++) if (this.visto[off] >= 0 && this.visto[off] >= desde) s += this.cont[off]
    return s
  }

  /** andar mais alto com zumbi visto desde `desde` (-1: nenhum) */
  andarMaisAlto(b: number, desde: number): number {
    const o = this.base[b]
    for (let off = this.base[b + 1] - 1; off >= o; off--) if (this.visto[off] >= 0 && this.visto[off] >= desde && this.cont[off] > 0) return off - o
    return -1
  }

  /** algum andar visto desde `desde` */
  sabeAlgo(b: number, desde: number): boolean {
    for (let off = this.base[b]; off < this.base[b + 1]; off++) if (this.visto[off] >= 0 && this.visto[off] >= desde) return true
    return false
  }

  /** varredura: o andar mais baixo ainda nao visto vazio desde `desde` (-1: todos vistos e vazios) */
  proximoAndar(b: number, desde: number): number {
    const o = this.base[b]
    for (let off = o; off < this.base[b + 1]; off++) if (this.visto[off] < 0 || this.visto[off] < desde || this.cont[off] > 0) return off - o
    return -1
  }
}
