import { INF } from './constantes.ts'

/*
 * GRADE GROSSA (mapa muito grande)
 *
 *   Perigo, alvo e atrator varriam as 6,7 milhoes de celulas de 3 m das ilhas. Aqui eles sao
 *   calculados em blocos de 2x2 celulas (6 m): um quarto dos nos. A topologia e a da grade fina:
 *   dentro de um bloco, as celulas livres que se tocam pelo lado formam um no (ate 2 por bloco:
 *   um muro de 3 m no meio do bloco separa os dois lados), e dois nos sao vizinhos so se alguma
 *   celula fina de um anda para alguma do outro (diagonal sem cortar quina). Assim viela de 3 m
 *   continua aberta, muro continua fechado e quina de predio nao vira atalho.
 *   Custos em unidades da grade fina: 4 de lado (6 m), 6 na diagonal.
 *   Quem le o campo (civil, zumbi, morador) le o valor do no da sua celula fina e desce/sobe
 *   pelas celulas finas vizinhas; dentro do bloco, anda para a irma que encosta no no melhor, e no
 *   no de fonte vai para a celula fina da fonte.
 */

const DXF = [-1, 1, 0, 0, -1, 1, -1, 1]
const DYF = [0, 0, -1, 1, -1, -1, 1, 1]
/** direcao do bloco vizinho: k (0..7) a partir de (dx, dy) em -1..1 */
const DIR: number[] = []
for (let k = 0; k < 8; k++) DIR[(DYF[k] + 1) * 3 + DXF[k] + 1] = k

export class GradeGrossa {
  readonly W: number
  readonly H: number
  readonly Wc: number
  readonly Hc: number
  /** por celula fina: no dentro do bloco (0 ou 1); 255 = nao passa */
  readonly comp: Uint8Array
  /** por no (bloco*2 + comp): 2 bits por direcao (k*2 + comp do vizinho) */
  readonly adj: Uint16Array
  /** por no: uma celula fina dele (-1 = no nao existe) */
  readonly rep: Int32Array
  versao = -1

  constructor(W: number, H: number) {
    this.W = W; this.H = H
    this.Wc = (W + 1) >> 1; this.Hc = (H + 1) >> 1
    const nb = this.Wc * this.Hc
    this.comp = new Uint8Array(W * H).fill(255)
    this.adj = new Uint16Array(nb * 2)
    this.rep = new Int32Array(nb * 2).fill(-1)
  }

  no(c: number): number {
    const k = this.comp[c]
    if (k === 255) return -1
    const x = c % this.W, y = (c - x) / this.W
    return (((y >> 1) * this.Wc + (x >> 1)) << 1) | k
  }

  /** passa (zumbi) por celula fina, guardado para refazer so os blocos que mudaram */
  private pas: Uint8Array = new Uint8Array(0)

  /** refaz nos e vizinhancas a partir da grade fina (no inicio do mapa) */
  construir(tipo: Uint8Array, passa: Uint8Array, versao: number): void {
    const n = this.W * this.H
    this.pas = new Uint8Array(n)
    for (let c = 0; c < n; c++) this.pas[c] = passa[tipo[c]]
    for (let by = 0; by < this.Hc; by++) for (let bx = 0; bx < this.Wc; bx++) this.nosDoBloco(bx, by)
    for (let by = 0; by < this.Hc; by++) for (let bx = 0; bx < this.Wc; bx++) this.vizinhosDoBloco(bx, by)
    this.versao = versao
  }

  /** a grade fina mudou nestas celulas (muro, portao, ponte caida): refaz so os blocos delas e os vizinhos */
  atualizar(tipo: Uint8Array, passa: Uint8Array, celulas: number[], versao: number): void {
    const W = this.W, Wc = this.Wc, Hc = this.Hc
    const blocos = new Set<number>()
    for (const c of celulas) {
      this.pas[c] = passa[tipo[c]]
      const x = c % W, y = (c - x) / W
      blocos.add((y >> 1) * Wc + (x >> 1))
    }
    const viz = new Set<number>()
    for (const b of blocos) {
      const bx = b % Wc, by = (b - bx) / Wc
      this.nosDoBloco(bx, by)
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = bx + dx, ny = by + dy
        if (nx >= 0 && ny >= 0 && nx < Wc && ny < Hc) viz.add(ny * Wc + nx)
      }
    }
    for (const b of [...viz].sort((a, b2) => a - b2)) { const bx = b % Wc; this.vizinhosDoBloco(bx, (b - bx) / Wc) }
    this.versao = versao
  }

  /** nos do bloco: celulas livres que se tocam pelo lado (no maximo 2 componentes num 2x2) */
  private nosDoBloco(bx: number, by: number): void {
    const W = this.W, H = this.H, pas = this.pas, comp = this.comp, rep = this.rep
    const x = bx * 2, y = by * 2, b = by * this.Wc + bx
    const temX = x + 1 < W, temY = y + 1 < H
    const a0 = y * W + x, a1 = a0 + 1, a2 = a0 + W, a3 = a2 + 1
    const p0 = pas[a0] === 1, p1 = temX && pas[a1] === 1, p2 = temY && pas[a2] === 1, p3 = temX && temY && pas[a3] === 1
    let c0 = 255, c1 = 255, c2 = 255, c3 = 255, n = 0
    if (p0) c0 = n++
    if (p1) c1 = p0 ? c0 : n++
    if (p2) c2 = p0 ? c0 : n++
    if (p3) {
      if (p1 && p2) { if (c1 !== c2) { c2 = c1; n = 1 } c3 = c1 }
      else if (p1) c3 = c1
      else if (p2) c3 = c2
      else c3 = n++
    }
    rep[b * 2] = -1; rep[b * 2 + 1] = -1
    comp[a0] = c0
    if (temX) comp[a1] = c1
    if (temY) comp[a2] = c2
    if (temX && temY) comp[a3] = c3
    if (p3) rep[b * 2 + c3] = a3
    if (p2) rep[b * 2 + c2] = a2
    if (p1) rep[b * 2 + c1] = a1
    if (p0) rep[b * 2 + c0] = a0
  }

  /** vizinhos dos nos do bloco: celula fina livre que anda para celula fina livre de outro bloco */
  private vizinhosDoBloco(bx: number, by: number): void {
    const W = this.W, H = this.H, Wc = this.Wc, pas = this.pas, comp = this.comp, adj = this.adj
    const b = by * Wc + bx
    adj[b * 2] = 0; adj[b * 2 + 1] = 0
    for (let s = 0; s < 4; s++) {
      const x = bx * 2 + (s & 1), y = by * 2 + (s >> 1)
      if (x >= W || y >= H) continue
      const a = y * W + x
      if (comp[a] === 255) continue
      const na = (b << 1) | comp[a]
      for (let k = 0; k < 8; k++) {
        const nx = x + DXF[k], ny = y + DYF[k]
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue
        const bdx = (nx >> 1) - bx, bdy = (ny >> 1) - by
        if (bdx === 0 && bdy === 0) continue
        if (pas[ny * W + nx] !== 1) continue
        if (k >= 4 && (pas[y * W + nx] !== 1 || pas[ny * W + x] !== 1)) continue
        adj[na] |= 1 << (DIR[(bdy + 1) * 3 + bdx + 1] * 2 + comp[ny * W + nx])
      }
    }
  }
}

/**
 * Campo de distancia nos nos da grade grossa (Dial, custos 4 e 6, baldes de 8), calculado em fatias
 * (orcamento em nos, contado: lockstep) num buffer de tras que vira o da frente ao acabar.
 */
export class CampoGrosso {
  readonly g: GradeGrossa
  /** frente (quem le) e tras (em calculo); fonte: a celula fina que deu origem ao no de valor minimo */
  dist: Uint16Array
  /** no de fonte -> celula fina da fonte (so os nos semeados: um Int32 por no custava 27 MB por campo) */
  fonte = new Map<number, number>()
  private distT: Uint16Array
  private fonteT = new Map<number, number>()
  private baldes: Int32Array[] = []
  private tam = new Int32Array(8)
  private fontes = new Int32Array(1024)
  private chaves = new Int32Array(1024)
  private ordem = new Int32Array(1024)
  private nF = 0
  private prox = 0
  private pendentes = 0
  private d = 0
  private k = 0
  private n = -1
  private ativo = false
  private limite = 0
  private mascaraFina: Uint16Array | null = null
  private mascaraNo: Uint16Array | null = null
  /** mascara por bloco de 8x8 celulas finas (4x4 nos): 0 = nao expande. Le um Uint8 pequeno em vez de mascaraFina[rep[N]] (duas leituras espalhadas em 13 MB) */
  private blocos: Uint8Array | null = null
  private bwBlocos = 0
  private feitasAgora = 0
  ultimoTotal = 0

  /** campo so de subir (perigo): ninguem desce ate a fonte, entao nao guarda o mapa no -> fonte (190 mil Map.set no inicio) */
  private readonly semFonte: boolean

  constructor(g: GradeGrossa, semFonte = false) {
    this.g = g; this.semFonte = semFonte
    const n = g.adj.length
    this.dist = new Uint16Array(n).fill(INF); this.distT = new Uint16Array(n).fill(INF)
    const t = Math.min(n, 1 << 15)
    for (let b = 0; b < 8; b++) this.baldes.push(new Int32Array(t))
  }

  get calculando(): boolean { return this.ativo }

  /** fontes em celulas finas (com valor inicial opcional); mascara fina (por celula) ou por no; INF = nao expande ali */
  iniciar(fontes: Int32Array, iniciais: Uint16Array | null, nF: number, limite: number, mascaraFina: Uint16Array | null, mascaraNo: Uint16Array | null, blocos: Uint8Array | null = null, bwBlocos = 0): void {
    this.blocos = blocos; this.bwBlocos = bwBlocos
    this.distT.fill(INF); this.fonteT.clear()
    if (nF > this.fontes.length) { const t = Math.max(nF, this.fontes.length * 2); this.fontes = new Int32Array(t); this.chaves = new Int32Array(t); this.ordem = new Int32Array(t) }
    let maxIni = 0
    for (let k = 0; k < nF; k++) { this.fontes[k] = fontes[k]; const v = iniciais ? iniciais[k] : 0; this.chaves[k] = v; if (v > maxIni) maxIni = v }
    const cont = new Int32Array(maxIni + 2)
    for (let k = 0; k < nF; k++) cont[this.chaves[k] + 1]++
    for (let v = 1; v < cont.length; v++) cont[v] += cont[v - 1]
    for (let k = 0; k < nF; k++) this.ordem[cont[this.chaves[k]]++] = k
    this.limite = limite; this.mascaraFina = mascaraFina; this.mascaraNo = mascaraNo
    this.nF = nF; this.prox = 0; this.pendentes = 0; this.k = 0; this.n = -1; this.feitasAgora = 0
    this.tam.fill(0)
    this.ativo = true
    if (nF === 0) return
    // as fontes entram no avancar, dentro do orcamento (190 mil fontes custavam 10 ms num passo so)
    this.d = this.chaves[this.ordem[0]]
  }

  private por(v: number, no: number): void {
    const bi = v & 7
    let bb = this.baldes[bi]
    if (this.tam[bi] === bb.length) bb = this.crescer(bi)
    bb[this.tam[bi]++] = no
    this.pendentes++
  }

  /** a proxima fonte da fila entra no campo (se melhora o no dela) */
  private injetaUma(): void {
    const k = this.ordem[this.prox++], c = this.fontes[k], v = this.chaves[k]
    if (c < 0) return
    const no = this.g.no(c), dist = this.distT
    if (no >= 0 && v < dist[no]) { dist[no] = v; if (!this.semFonte) this.fonteT.set(no, c); this.por(v, no) }
  }

  /** processa ate `orcamento` nos; true = terminou e o campo novo ja esta na frente */
  avancar(orcamento: number): boolean {
    if (!this.ativo) return true
    const g = this.g, Wc = g.Wc, adj = g.adj, rep = g.rep, dist = this.distT, limite = this.limite
    const mf = this.mascaraFina, mn = this.mascaraNo, baldes = this.baldes, tam = this.tam, bl = this.blocos, bwB = this.bwBlocos
    // deslocamento do bloco vizinho por direcao (o bit so existe se o vizinho existe: sem conta de borda)
    const off0 = -1, off1 = 1, off2 = -Wc, off3 = Wc, off4 = -Wc - 1, off5 = -Wc + 1, off6 = Wc - 1, off7 = Wc + 1
    let feitas = 0
    while (this.pendentes > 0 || this.prox < this.nF) {
      if (this.n < 0) {
        if (this.pendentes === 0 && this.chaves[this.ordem[this.prox]] > this.d) this.d = this.chaves[this.ordem[this.prox]]
        // fontes ate d entram antes de tirar o balde de d; cada uma conta no orcamento
        while (this.prox < this.nF && this.chaves[this.ordem[this.prox]] <= this.d) {
          if (feitas >= orcamento) { this.feitasAgora += feitas; return false }
          feitas++
          this.injetaUma()
        }
        const bi = this.d & 7
        this.n = tam[bi]; tam[bi] = 0; this.k = 0
      }
      const d = this.d, balde = baldes[d & 7], n = this.n
      const d4 = d + 4, d6 = d + 6, b4 = d4 & 7, b6 = d6 & 7
      let k = this.k, pend = this.pendentes
      while (k < n) {
        if (feitas >= orcamento) { this.k = k; this.pendentes = pend; this.feitasAgora += feitas; return false }
        feitas++
        const no = balde[k++]
        pend--
        if (dist[no] !== d || d >= limite) continue
        const a = adj[no]
        if (a === 0) continue
        const b = no >> 1
        const bxb = bl !== null ? b % Wc : 0, byb = bl !== null ? (b - bxb) / Wc : 0
        for (let dir = 0; dir < 8; dir++) {
          const bits = (a >> (dir * 2)) & 3
          if (bits === 0) continue
          if (bl !== null && bl[((byb + DYF[dir]) >> 2) * bwB + ((bxb + DXF[dir]) >> 2)] === 0) continue
          const nb = b + (dir === 0 ? off0 : dir === 1 ? off1 : dir === 2 ? off2 : dir === 3 ? off3 : dir === 4 ? off4 : dir === 5 ? off5 : dir === 6 ? off6 : off7)
          const nd = dir < 4 ? d4 : d6, bi = dir < 4 ? b4 : b6
          for (let cmp = 0; cmp < 2; cmp++) {
            if ((bits & (1 << cmp)) === 0) continue
            const N = (nb << 1) | cmp
            if (nd >= dist[N]) continue
            if (mf !== null && mf[rep[N]] === INF) continue
            if (mn !== null && mn[N] === INF) continue
            dist[N] = nd
            let bb = baldes[bi]
            if (tam[bi] === bb.length) bb = this.crescer(bi)
            bb[tam[bi]++] = N
            pend++
          }
        }
      }
      this.k = k; this.pendentes = pend
      this.n = -1
      this.d++
    }
    this.ativo = false
    this.ultimoTotal = this.feitasAgora + feitas
    // troca: o campo novo vai para a frente
    const t = this.dist; this.dist = this.distT; this.distT = t
    this.geracao++
    const f = this.fonte; this.fonte = this.fonteT; this.fonteT = f
    this.novoSelo()
    return true
  }

  private crescer(bi: number): Int32Array {
    const bb = this.baldes[bi], nv = new Int32Array(Math.min(this.g.adj.length, bb.length * 2))
    nv.set(bb); this.baldes[bi] = nv
    return nv
  }

  /** calcula inteiro agora (sem fatiar) */
  calcular(fontes: Int32Array, iniciais: Uint16Array | null, nF: number, limite: number, mascaraFina: Uint16Array | null, mascaraNo: Uint16Array | null): void {
    this.iniciar(fontes, iniciais, nF, limite, mascaraFina, mascaraNo)
    this.avancar(Infinity)
  }

  orcamentoPara(passos: number, minimo: number): number { return Math.max(minimo, Math.ceil((this.ultimoTotal * 1.2) / passos)) }

  /** valor do campo na celula fina (o do no dela); INF onde zumbi nao passa ou nao alcancou */
  valor(c: number): number {
    const no = this.g.no(c)
    return no < 0 ? INF : this.dist[no]
  }

  /**
   * Vizinho fino de menor valor (descer). Sem vizinho de no melhor: a celula irma (mesmo no) que
   * encosta num no melhor; no no de fonte, o passo para a celula fina da fonte. -1 se nada melhora.
   */
  descer(tipo: Uint8Array, passa: Uint8Array, c: number, versaoFina = -1): number { return this.memorizado(tipo, passa, c, 1, versaoFina) }

  /** vizinho fino de maior valor (fugir); INF conta como o maior */
  subir(tipo: Uint8Array, passa: Uint8Array, c: number, versaoFina = -1): number { return this.memorizado(tipo, passa, c, -1, versaoFina) }

  /**
   * Memoria do passo por celula fina: 4 bits de selo + 4 de direcao (0-7, 8 = nenhum). Com 200 mil
   * zumbis muitos descem da mesma celula no mesmo campo; o passo cru le 8 vizinhos espalhados em
   * 6,7 milhoes de celulas. Exata: o selo muda quando o campo troca, a grade grossa muda ou a grade
   * fina muda (versaoFina; sem ela, -1, nao memoriza). Ocupa 1 byte por celula fina.
   */
  private memo: Uint8Array | null = null
  private selo = 1
  /** sobe a cada troca do campo (quem guarda valor() de fora sabe que mudou) */
  geracao = 0
  private memoFina = -2
  private memoGrossa = -2
  private memoPassa: Uint8Array | null = null
  private memoSinal = 0

  /** novo selo (o campo trocou); ao dar a volta (15) zera a memoria */
  private novoSelo(): void {
    if (++this.selo > 15) { this.selo = 1; if (this.memo) this.memo.fill(0) }
  }

  private memorizado(tipo: Uint8Array, passa: Uint8Array, c: number, sinal: number, versaoFina: number): number {
    if (versaoFina < 0) return this.passo(tipo, passa, c, sinal)
    const g = this.g
    let memo = this.memo
    if (memo === null) { memo = this.memo = new Uint8Array(g.W * g.H) }
    if (this.memoFina !== versaoFina || this.memoGrossa !== g.versao || this.memoPassa !== passa || this.memoSinal !== sinal) {
      this.memoFina = versaoFina; this.memoGrossa = g.versao; this.memoPassa = passa; this.memoSinal = sinal
      this.novoSelo()
    }
    const v = memo[c], W = g.W
    if ((v >> 4) === this.selo) { const k = v & 15; return k === 8 ? -1 : c + DYF[k] * W + DXF[k] }
    const n = this.passo(tipo, passa, c, sinal)
    let k = 8
    if (n >= 0) {
      const x = c % W, dx = (n % W) - x, dy = (n - c - dx) / W
      k = DIR[(dy + 1) * 3 + dx + 1]
    }
    memo[c] = (this.selo << 4) | k
    return n
  }

  /** valor do no na celula fina (x, y) = c, sem divisao (o laco do zumbi chama muito) */
  private v(x: number, y: number, c: number): number {
    const k = this.g.comp[c]
    return k === 255 ? INF : this.dist[(((y >> 1) * this.g.Wc + (x >> 1)) << 1) | k]
  }

  private passo(tipo: Uint8Array, passa: Uint8Array, c: number, sinal: number): number {
    const g = this.g, W = g.W, H = g.H, x = c % W, y = (c - x) / W
    const comp = g.comp, dist = this.dist, Wc = g.Wc
    const k0 = comp[c]
    const v0 = k0 === 255 ? INF : dist[(((y >> 1) * Wc + (x >> 1)) << 1) | k0]
    let melhor = -1, vm = v0
    for (let k = 0; k < 8; k++) {
      const nx = x + DXF[k], ny = y + DYF[k]
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue
      const n = ny * W + nx
      if (!passa[tipo[n]]) continue
      if (k >= 4 && (!passa[tipo[y * W + nx]] || !passa[tipo[ny * W + x]])) continue
      const kn = comp[n]
      const v = kn === 255 ? INF : dist[(((ny >> 1) * Wc + (nx >> 1)) << 1) | kn]
      if (sinal > 0 ? v < vm : v > vm) { vm = v; melhor = n }
    }
    if (melhor >= 0) return melhor
    const kc = g.comp[c]
    if (kc === 255) return -1
    const no = (((y >> 1) * g.Wc + (x >> 1)) << 1) | kc
    // mesma altura no bloco: a irma que encosta num no melhor
    for (let k = 0; k < 8; k++) {
      const nx = x + DXF[k], ny = y + DYF[k]
      if (nx < 0 || ny < 0 || nx >= W || ny >= H || (nx >> 1) !== (x >> 1) || (ny >> 1) !== (y >> 1)) continue
      const n = ny * W + nx
      if (!passa[tipo[n]] || g.comp[n] !== kc) continue
      if (k >= 4 && (!passa[tipo[y * W + nx]] || !passa[tipo[ny * W + x]])) continue
      if (this.encosta(tipo, passa, nx, ny, v0, sinal)) return n
    }
    // no de fonte (descendo): vai para a celula fina da fonte
    if (sinal > 0) {
      const f = this.fonte.get(no) ?? -1
      if (f >= 0 && f !== c) {
        const fx = f % W, fy = (f - fx) / W
        const sx = fx > x ? 1 : fx < x ? -1 : 0, sy = fy > y ? 1 : fy < y ? -1 : 0
        for (const [dx, dy] of [[sx, sy], [sx, 0], [0, sy]]) {
          if (dx === 0 && dy === 0) continue
          const nx = x + dx, ny = y + dy
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue
          const n = ny * W + nx
          if (!passa[tipo[n]]) continue
          if (dx !== 0 && dy !== 0 && (!passa[tipo[y * W + nx]] || !passa[tipo[ny * W + x]])) continue
          return n
        }
      }
    }
    return -1
  }

  /** a celula (x, y) tem vizinho fino de no melhor que v0? */
  private encosta(tipo: Uint8Array, passa: Uint8Array, x: number, y: number, v0: number, sinal: number): boolean {
    const W = this.g.W, H = this.g.H
    for (let k = 0; k < 8; k++) {
      const nx = x + DXF[k], ny = y + DYF[k]
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue
      const q = ny * W + nx
      if (!passa[tipo[q]]) continue
      if (k >= 4 && (!passa[tipo[y * W + nx]] || !passa[tipo[ny * W + x]])) continue
      const v = this.v(nx, ny, q)
      if (sinal > 0 ? v < v0 : v > v0) return true
    }
    return false
  }

}
