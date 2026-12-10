import { INF } from './constantes.ts'

/**
 * Campo de distancia multi-fonte (Dial): custo 2 ortogonal, 3 diagonal, sem cortar quina.
 * Fontes podem ter valor inicial proprio (o uivador comeca mais "perto" que o zumbi comum).
 * Baldes circulares de 4: cada celula entra no mesmo balde no maximo uma vez.
 */
export class CalculadorCampo {
  private baldes: Int32Array[]
  private tam = new Int32Array(4)
  private ordem: Int32Array
  private chaves: Int32Array

  readonly W: number
  readonly H: number
  constructor(W: number, H: number) {
    this.W = W; this.H = H
    // baldes, ordem e chaves crescem sob demanda (dobram): no mapa de 6,7 milhoes de celulas o
    // tamanho cheio custava 160 MB, e a fronteira real e uma fracao disso
    const n = Math.min(W * H, 1 << 16)
    this.baldes = [new Int32Array(n), new Int32Array(n), new Int32Array(n), new Int32Array(n)]
    this.ordem = new Int32Array(n)
    this.chaves = new Int32Array(n)
  }

  /** garante espaco para mais uma celula no balde bi (dobra; nunca passa do numero de celulas) */
  private crescer(bi: number): Int32Array {
    const v = this.baldes[bi], nv = new Int32Array(Math.min(this.W * this.H, v.length * 2))
    nv.set(v)
    this.baldes[bi] = nv
    return nv
  }

  /**
   * dist: saida (INF onde nao alcanca). passa: tabela por tipo de celula (1 = passavel).
   * fontes/iniciais: nF fontes. limite: nao expande alem deste custo.
   */
  calcular(dist: Uint16Array, tipo: Uint8Array, passa: Uint8Array, fontes: Int32Array, iniciais: Uint16Array | null, nF: number, limite: number, mascara: Uint16Array | null = null, toque: Toque | null = null, elipse: Float64Array | null = null): void {
    const W = this.W, H = this.H
    // com `toque`, dist ja esta todo INF (rascunho): nada de varrer a grade inteira, e cada celula
    // alcancada fica anotada para voltar a INF depois (o BFS limitado custa o que alcanca, nao o mapa)
    if (toque) toque.n = 0
    else dist.fill(INF)
    if (nF === 0) return
    if (nF > this.ordem.length) { const t = Math.max(nF, this.ordem.length * 2); this.ordem = new Int32Array(t); this.chaves = new Int32Array(t) }
    // ordena fontes pelo valor inicial (contagem): iniciais sao pequenos
    let maxIni = 0
    for (let k = 0; k < nF; k++) { const v = iniciais ? iniciais[k] : 0; this.chaves[k] = v; if (v > maxIni) maxIni = v }
    const cont = new Int32Array(maxIni + 2)
    for (let k = 0; k < nF; k++) cont[this.chaves[k] + 1]++
    for (let v = 1; v < cont.length; v++) cont[v] += cont[v - 1]
    for (let k = 0; k < nF; k++) this.ordem[cont[this.chaves[k]]++] = k
    let prox = 0

    const b = this.baldes, tam = this.tam, mk = mascara
    tam.fill(0)
    let pendentes = 0
    let d = this.chaves[this.ordem[0]]
    // poe a celula no balde do custo v (cresce o balde se lotou)
    const por = (v: number, c: number) => {
      if (toque) toque.anotar(c)
      const bi = v & 3
      let bb = b[bi]
      if (tam[bi] === bb.length) bb = this.crescer(bi)
      bb[tam[bi]++] = c
      pendentes++
    }
    const injeta = (ate: number) => {
      while (prox < nF && this.chaves[this.ordem[prox]] <= ate) {
        const k = this.ordem[prox++], c = fontes[k], v = this.chaves[k]
        if (c >= 0 && passa[tipo[c]] && v < dist[c]) { dist[c] = v; por(v, c) }
      }
    }
    injeta(d)
    while (pendentes > 0 || prox < nF) {
      if (pendentes === 0) { d = this.chaves[this.ordem[prox]]; injeta(d) }
      const bi = d & 3
      // o balde atual nao cresce enquanto e lido (custos >= 2 caem em outros baldes)
      const balde = b[bi]
      // o balde atual pode crescer enquanto o processamos? nao: custos >= 2
      const n = tam[bi]
      tam[bi] = 0
      for (let k = 0; k < n; k++) {
        const c = balde[k]
        pendentes--
        if (dist[c] !== d) continue
        if (d >= limite) continue
        const x = c % W, y = (c - x) / W
        // elipse (trajeto): so expande entre os dois focos; a borda recebe valor mas nao cresce
        if (elipse) {
          const ax = x - elipse[0], ay = y - elipse[1], bx = x - elipse[2], by = y - elipse[3]
          if (Math.sqrt(ax * ax + ay * ay) + Math.sqrt(bx * bx + by * by) > elipse[4]) continue
        }
        const e = x > 0 && passa[tipo[c - 1]] === 1, dd = x < W - 1 && passa[tipo[c + 1]] === 1
        const s = y > 0 && passa[tipo[c - W]] === 1, nn = y < H - 1 && passa[tipo[c + W]] === 1
        const d2 = d + 2, d3 = d + 3
        if (e && d2 < dist[c - 1] && (mk === null || mk[c - 1] !== INF)) { dist[c - 1] = d2; por(d2, c - 1) }
        if (dd && d2 < dist[c + 1] && (mk === null || mk[c + 1] !== INF)) { dist[c + 1] = d2; por(d2, c + 1) }
        if (s && d2 < dist[c - W] && (mk === null || mk[c - W] !== INF)) { dist[c - W] = d2; por(d2, c - W) }
        if (nn && d2 < dist[c + W] && (mk === null || mk[c + W] !== INF)) { dist[c + W] = d2; por(d2, c + W) }
        if (e && s && passa[tipo[c - W - 1]] && d3 < dist[c - W - 1] && (mk === null || mk[c - W - 1] !== INF)) { dist[c - W - 1] = d3; por(d3, c - W - 1) }
        if (dd && s && passa[tipo[c - W + 1]] && d3 < dist[c - W + 1] && (mk === null || mk[c - W + 1] !== INF)) { dist[c - W + 1] = d3; por(d3, c - W + 1) }
        if (e && nn && passa[tipo[c + W - 1]] && d3 < dist[c + W - 1] && (mk === null || mk[c + W - 1] !== INF)) { dist[c + W - 1] = d3; por(d3, c + W - 1) }
        if (dd && nn && passa[tipo[c + W + 1]] && d3 < dist[c + W + 1] && (mk === null || mk[c + W + 1] !== INF)) { dist[c + W + 1] = d3; por(d3, c + W + 1) }
      }
      d++
      injeta(d)
    }
  }
}

/** celulas tocadas por um BFS (com repeticao: uma celula rebaixada entra de novo; zerar duas vezes e inofensivo) */
export class Toque {
  lista = new Int32Array(1 << 14)
  n = 0
  anotar(c: number): void {
    if (this.n === this.lista.length) { const nv = new Int32Array(this.lista.length * 2); nv.set(this.lista); this.lista = nv }
    this.lista[this.n++] = c
  }
}

/**
 * Campo recortado: so a janela (retangulo) que o BFS alcancou; fora dela e INF. Um esquadrao com
 * campo do mapa inteiro custava 3,9 MB na Zona Sul (30 esquadroes = 117 MB, e o GC do celular travava).
 */
export class CampoJanela {
  x0 = 0; y0 = 0; w = 0; h = 0
  d = new Uint16Array(0)
  readonly W: number
  constructor(W: number) { this.W = W }
  ler(c: number): number {
    const x = (c % this.W) - this.x0, y = ((c / this.W) | 0) - this.y0
    return x >= 0 && y >= 0 && x < this.w && y < this.h ? this.d[y * this.w + x] : INF
  }
}

/**
 * BFS limitado num rascunho do tamanho da grade (sempre INF em repouso) e recorte na janela.
 * Custo proporcional ao que alcanca; o rascunho volta a INF no fim.
 */
export function calcularJanela(calc: CalculadorCampo, saida: CampoJanela, rascunho: Uint16Array, toque: Toque, tipo: Uint8Array, passa: Uint8Array, fontes: Int32Array, nF: number, limite: number, elipse: Float64Array | null = null): void {
  calc.calcular(rascunho, tipo, passa, fontes, null, nF, limite, null, toque, elipse)
  const W = calc.W, l = toque.lista, n = toque.n
  let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1
  for (let k = 0; k < n; k++) {
    const c = l[k], x = c % W, y = (c - x) / W
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y
  }
  if (n === 0) { saida.w = 0; saida.h = 0; return }
  const w = x1 - x0 + 1, h = y1 - y0 + 1
  if (saida.d.length < w * h) saida.d = new Uint16Array(Math.max(w * h, saida.d.length * 2))
  saida.x0 = x0; saida.y0 = y0; saida.w = w; saida.h = h
  saida.d.fill(INF, 0, w * h)
  for (let k = 0; k < n; k++) {
    const c = l[k], x = c % W, y = (c - x) / W
    saida.d[(y - y0) * w + (x - x0)] = rascunho[c]
  }
  for (let k = 0; k < n; k++) rascunho[l[k]] = INF
}

/** descer num campo recortado (mesma regra de `descer`) */
export function descerJanela(cj: CampoJanela, W: number, H: number, tipo: Uint8Array, passa: Uint8Array, c: number): number {
  const x = c % W, y = (c - x) / W
  let melhor = -1, vm = cj.ler(c)
  for (let k = 0; k < 8; k++) {
    const nx = x + DX[k], ny = y + DY[k]
    if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue
    const n = ny * W + nx
    if (!passa[tipo[n]]) continue
    if (k >= 4 && (!passa[tipo[y * W + nx]] || !passa[tipo[ny * W + x]])) continue
    const v = cj.ler(n)
    if (v < vm) { vm = v; melhor = n }
  }
  return melhor
}

const DX = [-1, 1, 0, 0, -1, 1, -1, 1]
const DY = [0, 0, -1, 1, -1, -1, 1, 1]

/** vizinho de menor valor (descer o campo). -1 se nenhum melhora. */
export function descer(dist: Uint16Array, W: number, H: number, tipo: Uint8Array, passa: Uint8Array, c: number): number {
  const x = c % W, y = (c - x) / W
  let melhor = -1, vm = dist[c]
  for (let k = 0; k < 8; k++) {
    const nx = x + DX[k], ny = y + DY[k]
    if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue
    const n = ny * W + nx
    if (!passa[tipo[n]]) continue
    if (k >= 4 && (!passa[tipo[y * W + nx]] || !passa[tipo[ny * W + x]])) continue
    if (dist[n] < vm) { vm = dist[n]; melhor = n }
  }
  return melhor
}

/** vizinho de maior valor (fugir do perigo). INF conta como o maior. */
export function subir(dist: Uint16Array, W: number, H: number, tipo: Uint8Array, passa: Uint8Array, c: number): number {
  const x = c % W, y = (c - x) / W
  let melhor = -1, vm = dist[c]
  for (let k = 0; k < 8; k++) {
    const nx = x + DX[k], ny = y + DY[k]
    if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue
    const n = ny * W + nx
    if (!passa[tipo[n]]) continue
    if (k >= 4 && (!passa[tipo[y * W + nx]] || !passa[tipo[ny * W + x]])) continue
    if (dist[n] > vm) { vm = dist[n]; melhor = n }
  }
  return melhor
}
