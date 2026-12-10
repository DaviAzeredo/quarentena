import { CEL, GUARNICOES, MUTACOES, NIVEL, PE_DIREITO, T_CIVIL, T_SOLDADO, T_ZUMBI } from './constantes.ts'
import type { Reconhecimento } from './reconhecimento.ts'
import type { GradeGrossa } from './grosso.ts'
import type { Grade } from './grade.ts'
import type { Mundo } from './mundo.ts'
import { BL, DIA, NOITE } from './aprendizado.ts'

/*
 * SETORES (base dos comandantes)
 *
 *   Quadrados de 96 m (32x32 celulas, 16x16 blocos grossos). Dentro do quadrado, cada componente
 *   conexo de terra (pela grade grossa, que tem a topologia da fina) e um setor: ilha e margem nao se
 *   misturam. Id estavel: quadrado*4 + componente (ate 4; o resto vai no ultimo). Vizinhanca em bits
 *   (8 direcoes x 4 componentes) e a ponte por aresta. Quando a grade muda (muro, ponte caida) refaz
 *   so os quadrados tocados.
 *   Por cima, o mapa de influencia: zumbis, civis, moradores, fogo da tropa, luz e letalidade aprendida.
 */

export const LADO_SETOR = 32 // celulas finas
const LADO_BLOCOS = LADO_SETOR / 2
const DX = [-1, 1, 0, 0, -1, 1, -1, 1]
const DY = [0, 0, -1, 1, -1, -1, 1, 1]
const DIR: number[] = []
for (let k = 0; k < 8; k++) DIR[(DY[k] + 1) * 3 + DX[k] + 1] = k

export class Setores {
  readonly gg: GradeGrossa
  readonly Sw: number
  readonly Sh: number
  /** setores possiveis (quadrados * 4) */
  readonly n: number
  /** por no grosso: componente dentro do quadrado (0..3); 255 = sem setor */
  readonly compNo: Uint8Array
  /** por setor: nos grossos (0 = setor nao existe), centro em metros, uma celula fina */
  readonly area: Int32Array
  readonly cx: Float64Array
  readonly cy: Float64Array
  readonly cel: Int32Array
  /** por setor: vizinhos em bits (direcao*4 + componente do vizinho) */
  readonly viz: Uint32Array
  /** aresta setor*32 + bit -> indice da ponte que ela atravessa */
  readonly ponte = new Map<number, number>()
  versao = -1

  constructor(gg: GradeGrossa) {
    this.gg = gg
    this.Sw = Math.ceil(gg.Wc / LADO_BLOCOS); this.Sh = Math.ceil(gg.Hc / LADO_BLOCOS)
    this.n = this.Sw * this.Sh * 4
    this.compNo = new Uint8Array(gg.adj.length).fill(255)
    this.area = new Int32Array(this.n); this.cx = new Float64Array(this.n); this.cy = new Float64Array(this.n); this.cel = new Int32Array(this.n).fill(-1)
    this.viz = new Uint32Array(this.n)
  }

  quadradoDoNo(no: number): number {
    const b = no >> 1, Wc = this.gg.Wc, bx = b % Wc, by = (b - bx) / Wc
    return Math.floor(by / LADO_BLOCOS) * this.Sw + Math.floor(bx / LADO_BLOCOS)
  }
  /** setor da celula fina (-1 = sem setor: agua, predio, muro) */
  setor(c: number): number {
    const no = this.gg.no(c)
    if (no < 0) return -1
    const k = this.compNo[no]
    return k === 255 ? -1 : this.quadradoDoNo(no) * 4 + k
  }
  setorXY(g: Grade, x: number, y: number): number { return this.setor(g.cel(x, y)) }

  construir(g: Grade): void {
    for (let q = 0; q < this.Sw * this.Sh; q++) this.componentes(q, g)
    for (let q = 0; q < this.Sw * this.Sh; q++) this.vizinhos(q, g)
    this.versao = g.versao
  }

  /** a grade (e a grossa) mudou nestas celulas: refaz os quadrados delas e a vizinhanca em volta */
  atualizar(g: Grade, celulas: number[]): void {
    const qs = new Set<number>()
    for (const c of celulas) { const x = c % g.W, y = (c - x) / g.W; qs.add(Math.floor(y / LADO_SETOR) * this.Sw + Math.floor(x / LADO_SETOR)) }
    const viz = new Set<number>()
    for (const q of [...qs].sort((a, b) => a - b)) {
      this.componentes(q, g)
      const qx = q % this.Sw, qy = (q - qx) / this.Sw
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const nx = qx + dx, ny = qy + dy; if (nx >= 0 && ny >= 0 && nx < this.Sw && ny < this.Sh) viz.add(ny * this.Sw + nx) }
    }
    for (const q of [...viz].sort((a, b) => a - b)) this.vizinhos(q, g)
    this.versao = g.versao
  }

  /** componentes conexos (pela grade grossa) dos nos do quadrado q */
  private componentes(q: number, g: Grade): void {
    const gg = this.gg, Wc = gg.Wc, qx = q % this.Sw, qy = (q - qx) / this.Sw
    const bx0 = qx * LADO_BLOCOS, by0 = qy * LADO_BLOCOS, bx1 = Math.min(Wc, bx0 + LADO_BLOCOS), by1 = Math.min(gg.Hc, by0 + LADO_BLOCOS)
    for (let k = 0; k < 4; k++) { const s = q * 4 + k; this.area[s] = 0; this.cx[s] = 0; this.cy[s] = 0; this.cel[s] = -1 }
    for (let by = by0; by < by1; by++) for (let bx = bx0; bx < bx1; bx++) for (let k = 0; k < 2; k++) this.compNo[((by * Wc + bx) << 1) | k] = 255
    let prox = 0
    const fila: number[] = []
    for (let by = by0; by < by1; by++) for (let bx = bx0; bx < bx1; bx++) for (let k = 0; k < 2; k++) {
      const no0 = ((by * Wc + bx) << 1) | k
      if (gg.rep[no0] < 0 || this.compNo[no0] !== 255) continue
      const comp = Math.min(3, prox++)
      fila.length = 0; fila.push(no0); this.compNo[no0] = comp
      for (let i = 0; i < fila.length; i++) {
        const no = fila[i], a = gg.adj[no], b = no >> 1, nbx = b % Wc, nby = (b - nbx) / Wc
        const s = q * 4 + comp, rc = gg.rep[no]
        this.area[s]++; this.cx[s] += g.centroX(rc); this.cy[s] += g.centroY(rc); if (this.cel[s] < 0) this.cel[s] = rc
        for (let d = 0; d < 8; d++) {
          const bits = (a >> (d * 2)) & 3
          if (!bits) continue
          const vx = nbx + DX[d], vy = nby + DY[d]
          if (vx < bx0 || vy < by0 || vx >= bx1 || vy >= by1) continue
          for (let c2 = 0; c2 < 2; c2++) if (bits & (1 << c2)) { const N = ((vy * Wc + vx) << 1) | c2; if (this.compNo[N] === 255) { this.compNo[N] = comp; fila.push(N) } }
        }
      }
    }
    for (let k = 0; k < 4; k++) { const s = q * 4 + k; if (this.area[s]) { this.cx[s] /= this.area[s]; this.cy[s] /= this.area[s] } }
  }

  /** vizinhanca entre setores (e a ponte da aresta) a partir das arestas grossas que saem do quadrado */
  private vizinhos(q: number, g: Grade): void {
    const gg = this.gg, Wc = gg.Wc, qx = q % this.Sw, qy = (q - qx) / this.Sw
    const bx0 = qx * LADO_BLOCOS, by0 = qy * LADO_BLOCOS, bx1 = Math.min(Wc, bx0 + LADO_BLOCOS), by1 = Math.min(gg.Hc, by0 + LADO_BLOCOS)
    for (let k = 0; k < 4; k++) { const s = q * 4 + k; this.viz[s] = 0; for (let bit = 0; bit < 32; bit++) this.ponte.delete(s * 32 + bit) }
    const pontesDoNo = (no: number): number => {
      const b = no >> 1, bx = b % Wc, by = (b - bx) / Wc, k = no & 1
      for (let t = 0; t < 4; t++) {
        const x = bx * 2 + (t & 1), y = by * 2 + (t >> 1)
        if (x >= g.W || y >= g.H) continue
        const c = y * g.W + x
        if (gg.comp[c] === k && g.ponte[c] >= 0) return g.ponte[c]
      }
      return -1
    }
    for (let by = by0; by < by1; by++) for (let bx = bx0; bx < bx1; bx++) for (let k = 0; k < 2; k++) {
      const no = ((by * Wc + bx) << 1) | k
      const cs = this.compNo[no]
      if (cs === 255) continue
      const a = gg.adj[no]
      if (!a) continue
      const s = q * 4 + cs
      for (let d = 0; d < 8; d++) {
        const bits = (a >> (d * 2)) & 3
        if (!bits) continue
        const vx = bx + DX[d], vy = by + DY[d]
        if (vx >= bx0 && vy >= by0 && vx < bx1 && vy < by1) continue
        const sqx = Math.floor(vx / LADO_BLOCOS) - qx, sqy = Math.floor(vy / LADO_BLOCOS) - qy
        const dir = DIR[(sqy + 1) * 3 + sqx + 1]
        for (let c2 = 0; c2 < 2; c2++) {
          if (!(bits & (1 << c2))) continue
          const N = ((vy * Wc + vx) << 1) | c2, cn = this.compNo[N]
          if (cn === 255) continue
          const bit = dir * 4 + cn
          this.viz[s] |= (1 << bit) >>> 0
          const p = pontesDoNo(no) >= 0 ? pontesDoNo(no) : pontesDoNo(N)
          if (p >= 0 && !this.ponte.has(s * 32 + bit)) this.ponte.set(s * 32 + bit, p)
        }
      }
    }
  }

  /** setor vizinho pelo bit (direcao*4 + componente) */
  vizinho(s: number, bit: number): number {
    const q = s >> 2, qx = q % this.Sw, qy = (q - qx) / this.Sw, d = bit >> 2
    return ((qy + DY[d]) * this.Sw + qx + DX[d]) * 4 + (bit & 3)
  }
  /** custo da aresta em unidades de campo (2 por celula de 3 m): lado 64, diagonal 90 */
  static custo(bit: number): number { return (bit >> 2) < 4 ? 64 : 90 }
}

/** mapa de influencia por setor (inteiros; zumbis em "comuns equivalentes" x16) */
export class Influencia {
  readonly zum: Int32Array
  readonly civ: Int32Array
  readonly mor: Int32Array
  /** abates de zumbi comum por rodada de 10 s que a tropa da no setor (x16), de dia e de noite */
  readonly fogoDia: Int32Array
  readonly fogoNoite: Int32Array
  /** soldados dentro de predio, pelo setor da porta (postos e esquadroes abrigados): o cerco os derruba */
  readonly sold: Int32Array
  readonly luz: Uint8Array
  /** letalidade aprendida: mortes de zumbi e mordidas (Memoria) por fase */
  readonly mortes: [Int32Array, Int32Array]
  readonly mordidas: [Int32Array, Int32Array]
  /** esquadroes na rua (o jogo de guerra move: reagem a horda); o fogo deles nao entra em fogoDia/fogoNoite */
  esq: { id: number; s: number; n: number; fogoDia: number; fogoNoite: number }[] = []
  passo = -1

  constructor(n: number) {
    this.zum = new Int32Array(n); this.civ = new Int32Array(n); this.mor = new Int32Array(n)
    this.fogoDia = new Int32Array(n); this.fogoNoite = new Int32Array(n); this.sold = new Int32Array(n)
    this.luz = new Uint8Array(n)
    this.mortes = [new Int32Array(n), new Int32Array(n)]; this.mordidas = [new Int32Array(n), new Int32Array(n)]
  }
}

/** peso de cada mutacao em "comuns" (x16): o baiacu aguenta 12 tiros, o corredor morde de longe */
export const PESO_ZUMBI = [16, 16 * 6, 16 + 8, 16 * 2]

/**
 * `rec`: visao do exercito. Zumbi dentro de predio so conta o que o catalogo sabe (soldado no andar ou
 * drone, visto desde `desde`), como comum; a horda le a verdade.
 */
export function medirInfluencia(m: Mundo, st: Setores, inf: Influencia, rec: Reconhecimento | null = null, desde = 0): void {
  zerarInfluencia(inf)
  somarEntidades(m, st, inf, rec, 0, m.e.hi)
  fecharInfluencia(m, st, inf, rec, desde)
}

/** comeco de uma medida fatiada (zera tudo) */
export function zerarInfluencia(inf: Influencia): void {
  inf.esq = []
  inf.zum.fill(0); inf.civ.fill(0); inf.mor.fill(0); inf.fogoDia.fill(0); inf.fogoNoite.fill(0); inf.sold.fill(0); inf.luz.fill(0)
  for (const f of inf.mortes) f.fill(0)
  for (const f of inf.mordidas) f.fill(0)
}

/**
 * soma as entidades dos slots [i0, i1). Com 200 mil o setor de cada uma (duas faltas de cache no mapa
 * de 6,7 milhoes de celulas) custava 30 ms num passo: o comandante da horda mede em fatias
 */
export function somarEntidades(m: Mundo, st: Setores, inf: Influencia, rec: Reconhecimento | null, i0: number, i1: number): void {
  const e = m.e, g = m.grade
  const portaSetor = (p: number) => { const pr = g.predios[p]; return pr.portas.length ? st.setor(pr.portas[0]) : -1 }
  for (let i = i0; i < i1; i++) {
    const t = e.tipo[i]
    if (t !== T_ZUMBI && t !== T_CIVIL && t !== T_SOLDADO) continue
    const s = e.camada[i] >= 0 ? portaSetor(e.camada[i]) : st.setor(m.celDe[i] >= 0 ? m.celDe[i] : g.cel(e.x[i], e.y[i]))
    if (s < 0) continue
    if (t === T_ZUMBI) { if (!rec || e.camada[i] < 0) inf.zum[s] += PESO_ZUMBI[e.sub[i]] }
    else if (t === T_CIVIL) inf.civ[s] += 16
    else if (e.camada[i] >= 0) inf.sold[s] += 16
  }
}

/** fim da medida: moradores, catalogo, fogo dos postos, luzes e letalidade aprendida */
export function fecharInfluencia(m: Mundo, st: Setores, inf: Influencia, rec: Reconhecimento | null = null, desde = 0): void {
  const e = m.e, g = m.grade
  const portaSetor = (p: number) => { const pr = g.predios[p]; return pr.portas.length ? st.setor(pr.portas[0]) : -1 }
  for (let p = 0; p < g.predios.length; p++) if (m.moradores[p] > 0) { const s = portaSetor(p); if (s >= 0) inf.mor[s] += m.moradores[p] * 16 }
  if (rec) for (let p = 0; p < g.predios.length; p++) { const k = rec.conhecidos(p, desde); if (k > 0) { const s = portaSetor(p); if (s >= 0) inf.zum[s] += k * PESO_ZUMBI[0] } }
  // fogo: abates de comum por 10 s = soldados x cadencia x acerto x dano/hp x 10 (x16), no alcance do posto
  for (const gu of m.guarnicoes) {
    if (!gu.ativa || !gu.soldados.length) continue
    const sg = GUARNICOES[gu.tipo], nv = gu.nivel - 1
    const pr = gu.predio >= 0 ? g.predios[gu.predio] : null
    let x = 0, y = 0
    if (pr && !gu.movel) { x = pr.cx; y = pr.cy } else { for (const i of gu.soldados) { x += e.x[i]; y += e.y[i] } x /= gu.soldados.length; y /= gu.soldados.length }
    const z = pr && !gu.movel ? gu.andar * PE_DIREITO : 0
    const alc = (sg.alcanceBase + sg.alcancePorM * (z + 1.5)) * NIVEL.alcance[nv]
    const porRodada = gu.soldados.length * sg.cadencia * NIVEL.cadencia[nv] * sg.acerto * Math.min(1, (sg.dano * NIVEL.dano[nv]) / MUTACOES[0].hp) * 10 * (sg.area > 0 ? 3 : 1) * 0.5
    if (gu.movel && gu.predio < 0) {
      // esquadrao na rua: fogo so no proprio setor (alcance 32 m), e ele anda no jogo de guerra
      const s0 = st.setorXY(g, x, y)
      if (s0 >= 0) inf.esq.push({ id: gu.id, s: s0, n: gu.soldados.length * 16, fogoDia: Math.round(porRodada * 16), fogoNoite: Math.round(porRodada * 16 * 0.35) })
      continue
    }
    const r = Math.ceil((alc + 48) / (LADO_SETOR * CEL))
    const q0x = Math.floor(x / (LADO_SETOR * CEL)), q0y = Math.floor(y / (LADO_SETOR * CEL))
    for (let qy = q0y - r; qy <= q0y + r; qy++) for (let qx = q0x - r; qx <= q0x + r; qx++) {
      if (qx < 0 || qy < 0 || qx >= st.Sw || qy >= st.Sh) continue
      for (let k = 0; k < 4; k++) {
        const s = (qy * st.Sw + qx) * 4 + k
        if (!st.area[s]) continue
        const dx = st.cx[s] - x, dy = st.cy[s] - y
        if (dx * dx + dy * dy > (alc + 48) * (alc + 48)) continue
        inf.fogoDia[s] += Math.round(porRodada * 16)
        // a noite so ve 35% do alcance (lanterna 24 m), salvo onde ha luz
        const vn = Math.max(24, alc * 0.35)
        inf.fogoNoite[s] += Math.round(porRodada * 16 * (dx * dx + dy * dy <= vn * vn ? 1 : 0.35))
      }
    }
  }
  for (const l of m.luzes) { const s = st.setorXY(g, l.x, l.y); if (s >= 0) inf.luz[s] = 1 }
  // letalidade aprendida (Memoria: blocos de 24 m, 4x4 por setor)
  const mem = m.mem
  if (mem) for (let f = DIA; f <= NOITE; f++) for (let b = 0; b < mem.mortesZ[f].length; b++) {
    const mz = mem.mortesZ[f][b], md = mem.mordidas[f][b]
    if (!mz && !md) continue
    const s = st.setorXY(g, mem.centroX(b), mem.centroY(b))
    if (s < 0) continue
    inf.mortes[f][s] += mz; inf.mordidas[f][s] += md
  }
  inf.passo = m.passo
  void BL
}
