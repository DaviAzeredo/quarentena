import { CEL, G_AGUA, G_LIVRE, G_PREDIO } from './constantes.ts'
import { areaPoligono, centroide, dist2Segmento, pontoNoPoligono } from './geom.ts'
import type { MapaCompacto } from './mapa.ts'

export interface PredioInfo {
  id: number
  pts: Float64Array
  andares: number // lajes 0..andares-1 + teto em `andares`
  cx: number; cy: number
  area: number
  celulas: number
  portas: number[] // celulas da rua
}

/** Grade de navegacao da rua (camada 0). Uma celula = CEL metros. */
export class Grade {
  readonly W: number
  readonly H: number
  readonly tipo: Uint8Array
  // celula de predio -> id; celula de rua que e porta -> id do predio. Int16 quando cabe (ate 32 mil
  // predios): no mapa das ilhas (6,7 milhoes de celulas) cada Int32 desses custava 27 MB
  readonly predio: Int16Array | Int32Array
  readonly portaDe: Int16Array | Int32Array
  readonly zona: Int16Array // 0 = fora; k = zona k-1
  readonly seg: Int32Array // celula de muro/portao -> segmento
  readonly corrX: Int8Array // seta de corredor (direcao * 100)
  readonly corrY: Int8Array
  /** celula de ponte -> indice da ponte em mapa.pontes (-1); ponte caida volta a ser agua */
  readonly ponte: Int16Array
  /** celulas que mudaram de tipo desde a ultima leitura (so no mapa muito grande: a grade grossa refaz so esses blocos) */
  mudancas: number[] | null = null
  mudou(c: number): void { if (this.mudancas) this.mudancas.push(c) }
  nPontes = 0
  readonly predios: PredioInfo[] = []
  versao = 0

  readonly mapa: MapaCompacto
  constructor(mapa: MapaCompacto) {
    this.mapa = mapa
    this.W = Math.ceil(mapa.largura / CEL)
    this.H = Math.ceil(mapa.altura / CEL)
    const n = this.W * this.H
    this.tipo = new Uint8Array(n)
    const cabe16 = mapa.predios.length < 32767
    this.predio = (cabe16 ? new Int16Array(n) : new Int32Array(n)).fill(-1)
    this.portaDe = (cabe16 ? new Int16Array(n) : new Int32Array(n)).fill(-1)
    this.zona = new Int16Array(n)
    this.seg = new Int32Array(n).fill(-1)
    this.corrX = new Int8Array(n)
    this.corrY = new Int8Array(n)
    this.ponte = new Int16Array(n).fill(-1)
    this.rasterizar()
  }

  cel(x: number, y: number): number {
    let cx = Math.floor(x / CEL), cy = Math.floor(y / CEL)
    if (cx < 0) cx = 0; else if (cx >= this.W) cx = this.W - 1
    if (cy < 0) cy = 0; else if (cy >= this.H) cy = this.H - 1
    return cy * this.W + cx
  }
  centroX(c: number): number { return ((c % this.W) + 0.5) * CEL }
  centroY(c: number): number { return (Math.floor(c / this.W) + 0.5) * CEL }

  private poligono(pts: ArrayLike<number>, f: (c: number) => void): void {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (let i = 0; i < pts.length; i += 2) {
      if (pts[i] < x0) x0 = pts[i]; if (pts[i] > x1) x1 = pts[i]
      if (pts[i + 1] < y0) y0 = pts[i + 1]; if (pts[i + 1] > y1) y1 = pts[i + 1]
    }
    const cx0 = Math.max(0, Math.floor(x0 / CEL)), cx1 = Math.min(this.W - 1, Math.floor(x1 / CEL))
    const cy0 = Math.max(0, Math.floor(y0 / CEL)), cy1 = Math.min(this.H - 1, Math.floor(y1 / CEL))
    for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++)
      if (pontoNoPoligono((cx + 0.5) * CEL, (cy + 0.5) * CEL, pts)) f(cy * this.W + cx)
  }

  linha(pts: ArrayLike<number>, largura: number, f: (c: number) => void): void {
    const r = largura / 2, r2 = r * r
    for (let i = 0; i + 3 < pts.length; i += 2) {
      const ax = pts[i], ay = pts[i + 1], bx = pts[i + 2], by = pts[i + 3]
      const cx0 = Math.max(0, Math.floor((Math.min(ax, bx) - r) / CEL)), cx1 = Math.min(this.W - 1, Math.floor((Math.max(ax, bx) + r) / CEL))
      const cy0 = Math.max(0, Math.floor((Math.min(ay, by) - r) / CEL)), cy1 = Math.min(this.H - 1, Math.floor((Math.max(ay, by) + r) / CEL))
      for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++)
        if (dist2Segmento((cx + 0.5) * CEL, (cy + 0.5) * CEL, ax, ay, bx, by) <= r2) f(cy * this.W + cx)
    }
  }

  /**
   * Bolsao de rua sem saida (patio entre predios juntados, vao entre contornos) prende quem cai
   * nele: esquadrao, civil e zumbi ficavam empurrando a parede. Regioes livres (4-conexas) com
   * menos de BOLSAO celulas viram parte do predio vizinho. Ilha grande e area ligada por ponte ficam.
   */
  private fecharBolsoes(): void {
    const BOLSAO = 600, W = this.W, H = this.H, n = W * H
    const reg = new Int32Array(n).fill(-1), fila = new Int32Array(n)
    let nr = 0
    for (let c0 = 0; c0 < n; c0++) {
      if (this.tipo[c0] !== G_LIVRE || reg[c0] >= 0) continue
      let a = 0, b = 0, vizPredio = -1
      fila[b++] = c0; reg[c0] = nr
      while (a < b) {
        const c = fila[a++], x = c % W, y = (c - x) / W
        const viz = [x > 0 ? c - 1 : -1, x < W - 1 ? c + 1 : -1, y > 0 ? c - W : -1, y < H - 1 ? c + W : -1]
        for (const v of viz) {
          if (v < 0) continue
          if (this.tipo[v] === G_LIVRE && reg[v] < 0) { reg[v] = nr; fila[b++] = v }
          else if (this.tipo[v] === G_PREDIO && vizPredio < 0) vizPredio = this.predio[v]
        }
      }
      if (b < BOLSAO && vizPredio >= 0) {
        const info = this.predios[vizPredio]
        for (let k = 0; k < b; k++) { const c = fila[k]; this.tipo[c] = G_PREDIO; this.predio[c] = vizPredio; info.celulas++ }
      }
      nr++
    }
  }

  private rasterizar(): void {
    const m = this.mapa, W = this.W
    const agua = (c: number) => { this.tipo[c] = G_AGUA }
    if (m.aguaRaster) {
      const a = m.aguaRaster
      let k = 0, molhado = false
      for (const n of a.rle) {
        if (molhado) for (let t = 0; t < n; t++) {
          const ax = (k + t) % a.w, ay = Math.floor((k + t) / a.w)
          this.poligono([ax * a.cel, ay * a.cel, (ax + 1) * a.cel, ay * a.cel, (ax + 1) * a.cel, (ay + 1) * a.cel, ax * a.cel, (ay + 1) * a.cel], agua)
        }
        k += n; molhado = !molhado
      }
    }
    for (const p of m.agua) this.poligono(p, agua)
    for (const l of m.rios) this.linha(l.pts, l.largura, agua)
    for (const l of m.aterros ?? []) this.linha(l.pts, l.largura, (c) => { if (this.tipo[c] === G_AGUA) this.tipo[c] = G_LIVRE })
    m.pontes.forEach((l, k) => {
      const f = (c: number) => { if (this.tipo[c] === G_AGUA) { this.tipo[c] = G_LIVRE; this.ponte[c] = k } }
      this.linha(l.pts, l.largura, f)
      for (const p of l.partes ?? []) this.linha(p.pts, p.largura, f)
    })
    this.nPontes = m.pontes.length

    m.predios.forEach((p, id) => {
      const pts = Float64Array.from(p.pts)
      const [cx, cy] = centroide(pts)
      const info: PredioInfo = { id, pts, andares: Math.max(1, Math.min(60, p.andares | 0)), cx, cy, area: areaPoligono(pts), celulas: 0, portas: [] }
      this.poligono(pts, (c) => { if (this.tipo[c] !== G_PREDIO) { this.tipo[c] = G_PREDIO; this.predio[c] = id; info.celulas++ } })
      if (info.celulas === 0) {
        const c = this.cel(cx, cy)
        if (this.tipo[c] !== G_PREDIO) { this.tipo[c] = G_PREDIO; this.predio[c] = id; info.celulas = 1 }
      }
      this.predios.push(info)
    })

    this.fecharBolsoes()

    // portas: celula de rua livre vizinha (4) do predio; a mais perto do centro e a mais longe dela
    const cand: number[][] = this.predios.map(() => [])
    for (let c = 0; c < this.tipo.length; c++) {
      if (this.tipo[c] !== G_LIVRE) continue
      const x = c % W, y = Math.floor(c / W)
      const viz = [x > 0 ? c - 1 : -1, x < W - 1 ? c + 1 : -1, y > 0 ? c - W : -1, y < this.H - 1 ? c + W : -1]
      for (const v of viz) if (v >= 0 && this.tipo[v] === G_PREDIO) { const b = this.predio[v]; const l = cand[b]; if (l[l.length - 1] !== c) l.push(c) }
    }
    for (const p of this.predios) {
      const l = cand[p.id]
      if (!l.length) continue
      let melhor = l[0], dm = Infinity
      for (const c of l) { const dx = this.centroX(c) - p.cx, dy = this.centroY(c) - p.cy, d = dx * dx + dy * dy; if (d < dm) { dm = d; melhor = c } }
      p.portas.push(melhor)
      let seg = -1, ds = 16 * CEL * CEL
      for (const c of l) { const dx = this.centroX(c) - this.centroX(melhor), dy = this.centroY(c) - this.centroY(melhor), d = dx * dx + dy * dy; if (d > ds) { ds = d; seg = c } }
      if (seg >= 0) p.portas.push(seg)
      for (const c of p.portas) if (this.portaDe[c] < 0) this.portaDe[c] = p.id
    }
  }
}
