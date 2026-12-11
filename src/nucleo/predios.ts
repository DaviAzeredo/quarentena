import {
  C_ABRIGADO, C_PANICO, CEL_INT, DEGRAUS, DT, G_PREDIO, INF, MUTACOES, PE_DIREITO, S_POSTO, S_SUBINDO,
  T_CIVIL, T_SOLDADO, T_ZUMBI, VEL, Z_CACANDO, Z_CERCO, Z_EMBOSCADA,
} from './constantes.ts'
import { CalculadorCampo, descer } from './campo.ts'
import { pontoNoPoligono } from './geom.ts'
import type { PredioInfo } from './grade.ts'
import type { Mundo } from './mundo.ts'
import { mistura } from './rng.ts'
import { lugarNoPosto } from './postos.ts'

const CAP_DEGRAU = 2 // pessoas por degrau: escada estreita vira gargalo
const PASSA_INT = Uint8Array.from([0, 1])
const RAIO_ESCADA = 0.9

/**
 * Interior de um predio: lajes iguais ao footprint (celulas de 1,5 m), uma escada
 * de 18 degraus por andar e as portas do terreo. Criado so quando alguem entra.
 * Niveis 0..F: 0 terreo, F = teto (cobertura).
 */
export class Interior {
  readonly F: number
  readonly ox: number; readonly oy: number
  readonly w: number; readonly h: number
  readonly mask: Uint8Array
  readonly escada: number
  readonly ex: number; readonly ey: number
  readonly distEscada: Uint16Array
  readonly distPorta: Uint16Array
  readonly portasInt: number[] // celula interna de cada porta (mesma ordem de PredioInfo.portas)
  readonly janelas: number[]
  readonly ocup: Uint8Array // ocupacao por degrau: (andar * 18 + degrau-1)

  readonly p: PredioInfo
  constructor(p: PredioInfo, ruaX: (c: number) => number, ruaY: (c: number) => number) {
    this.p = p
    this.F = p.andares
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (let i = 0; i < p.pts.length; i += 2) {
      x0 = Math.min(x0, p.pts[i]); x1 = Math.max(x1, p.pts[i]); y0 = Math.min(y0, p.pts[i + 1]); y1 = Math.max(y1, p.pts[i + 1])
    }
    this.ox = x0; this.oy = y0
    this.w = Math.max(1, Math.ceil((x1 - x0) / CEL_INT)); this.h = Math.max(1, Math.ceil((y1 - y0) / CEL_INT))
    const n = this.w * this.h
    this.mask = new Uint8Array(n)
    let algum = false
    for (let cy = 0; cy < this.h; cy++) for (let cx = 0; cx < this.w; cx++)
      if (pontoNoPoligono(x0 + (cx + 0.5) * CEL_INT, y0 + (cy + 0.5) * CEL_INT, p.pts)) { this.mask[cy * this.w + cx] = 1; algum = true }
    if (!algum) this.mask[this.cel(p.cx, p.cy)] = 1
    // escada: celula mais perto do centroide
    let esc = 0, dm = Infinity
    for (let c = 0; c < n; c++) if (this.mask[c]) {
      const dx = this.cx(c) - p.cx, dy = this.cy(c) - p.cy, d = dx * dx + dy * dy
      if (d < dm) { dm = d; esc = c }
    }
    this.escada = esc; this.ex = this.cx(esc); this.ey = this.cy(esc)
    const calc = new CalculadorCampo(this.w, this.h)
    this.distEscada = new Uint16Array(n)
    calc.calcular(this.distEscada, this.mask, PASSA_INT, Int32Array.of(esc), null, 1, 60000)
    // portas: celula interna mais perto de cada porta da rua
    this.portasInt = p.portas.map((pc) => {
      const px = ruaX(pc), py = ruaY(pc)
      let melhor = esc, d0 = Infinity
      for (let c = 0; c < n; c++) if (this.mask[c]) {
        const dx = this.cx(c) - px, dy = this.cy(c) - py, d = dx * dx + dy * dy
        if (d < d0) { d0 = d; melhor = c }
      }
      return melhor
    })
    this.distPorta = new Uint16Array(n)
    calc.calcular(this.distPorta, this.mask, PASSA_INT, Int32Array.from(this.portasInt.length ? this.portasInt : [esc]), null, Math.max(1, this.portasInt.length), 60000)
    // janelas: celulas da borda, longe da escada
    this.janelas = []
    for (let c = 0; c < n; c++) {
      if (!this.mask[c]) continue
      const x = c % this.w, y = (c - x) / this.w
      const borda = x === 0 || y === 0 || x === this.w - 1 || y === this.h - 1 || !this.mask[c - 1] || !this.mask[c + 1] || !this.mask[c - this.w] || !this.mask[c + this.w]
      if (borda && c !== esc) this.janelas.push(c)
    }
    if (!this.janelas.length) this.janelas.push(esc)
    this.ocup = new Uint8Array(Math.max(1, this.F * DEGRAUS))
  }

  cel(x: number, y: number): number {
    let cx = Math.floor((x - this.ox) / CEL_INT), cy = Math.floor((y - this.oy) / CEL_INT)
    if (cx < 0) cx = 0; else if (cx >= this.w) cx = this.w - 1
    if (cy < 0) cy = 0; else if (cy >= this.h) cy = this.h - 1
    return cy * this.w + cx
  }
  cx(c: number): number { return this.ox + ((c % this.w) + 0.5) * CEL_INT }
  cy(c: number): number { return this.oy + (Math.floor(c / this.w) + 0.5) * CEL_INT }

  /** posicao do degrau k (1..18) da escada que sai do nivel f */
  degrauX(k: number): number { return k <= 9 ? this.ex - 0.6 + ((k - 1) * 1.2) / 8 : this.ex + 0.6 - ((k - 10) * 1.2) / 8 }
  degrauY(k: number): number { return k <= 9 ? this.ey - 0.35 : this.ey + 0.35 }
  degrauZ(f: number, k: number): number { return f * PE_DIREITO + (k * PE_DIREITO) / DEGRAUS }

  idx(f: number, k: number): number { return f * DEGRAUS + k - 1 }
  livre(f: number, k: number): boolean { return f >= 0 && f < this.F && k >= 1 && k <= DEGRAUS && this.ocup[this.idx(f, k)] < CAP_DEGRAU }
  ocupar(f: number, k: number): void { this.ocup[this.idx(f, k)]++ }
  liberarDegrau(f: number, k: number): void { const j = this.idx(f, k); if (this.ocup[j] > 0) this.ocup[j]-- }
}

export function interiorDe(m: Mundo, b: number): Interior {
  let it = m.interiores[b]
  if (!it) {
    const g = m.grade
    it = new Interior(g.predios[b], (c) => g.centroX(c), (c) => g.centroY(c))
    m.interiores[b] = it
    m.versaoEstruturas++
  }
  return it
}

/** entidade da rua entra pela porta (celula de rua `portaDe`) */
export function entrarPredio(m: Mundo, i: number, b: number): void {
  const e = m.e, it = interiorDe(m, b), p = m.grade.predios[b]
  const c = m.celDe[i]
  let k = p.portas.indexOf(c)
  if (k < 0) k = 0
  const ci = it.portasInt[k] ?? it.escada
  e.camada[i] = b; e.andar[i] = 0; e.degrau[i] = 0; e.passo[i] = 0
  e.x[i] = it.cx(ci); e.y[i] = it.cy(ci); e.z[i] = 0
  e.vx[i] = 0; e.vy[i] = 0
  m.celDe[i] = -1
  if (e.tipo[i] === T_CIVIL) {
    e.estado[i] = C_PANICO
    e.alvo[i] = Math.min(it.F, 1 + m.rng.i(it.F)) // nivel onde vai se esconder
  } else if (e.tipo[i] === T_ZUMBI) {
    e.estado[i] = Z_CACANDO
  }
}

/** algum civil ou soldado na rua a ~12 m das portas do predio? */
function alvoNaPorta(m: Mundo, b: number): boolean {
  const g = m.grade, W = g.W, H = g.H, cab = m.hashAlvo.cabeca
  // bote: 12 m; a horda que aprende que a emboscada noturna rende salta de mais longe no escuro (ate 24 m)
  const r = m.mem ? m.mem.raioBote() : 4
  for (const c of g.predios[b].portas) {
    const cx = c % W, cy = (c - cx) / W
    for (let dy = -r; dy <= r; dy++) {
      const ny = cy + dy
      if (ny < 0 || ny >= H) continue
      for (let dx = -r; dx <= r; dx++) {
        const nx = cx + dx
        if (nx < 0 || nx >= W) continue
        const n = ny * W + nx
        if (cab[n] >= 0) return true
      }
    }
  }
  return false
}

/** sai pela porta k para a rua */
export function sairPredio(m: Mundo, i: number, b: number, k: number): void {
  const e = m.e, g = m.grade, p = g.predios[b]
  const c = p.portas[k] ?? p.portas[0]
  if (c === undefined) return
  e.camada[i] = -1; e.andar[i] = 0; e.degrau[i] = 0; e.z[i] = 0
  e.x[i] = g.centroX(c) + m.jitter(i) * 0.5; e.y[i] = g.centroY(c) + m.jitter(i + 3) * 0.5
  e.vx[i] = 0; e.vy[i] = 0
  e.timer[i] = 3 // nao reentra no mesmo instante
}

/** coloca a entidade direto num nivel (preparacao: tropa ja posicionada) */
export function posicionarNoNivel(m: Mundo, i: number, b: number, nivel: number, slot: number): void {
  const e = m.e, it = interiorDe(m, b)
  const j = it.janelas[(mistura(b * 977 + slot * 131) + slot) % it.janelas.length]
  e.camada[i] = b; e.andar[i] = nivel; e.degrau[i] = 0; e.passo[i] = 0
  e.x[i] = it.cx(j); e.y[i] = it.cy(j); e.z[i] = nivel * PE_DIREITO
  m.celDe[i] = -1
}

function degrausPorS(m: Mundo, i: number): number {
  const t = m.e.tipo[i]
  if (t === T_ZUMBI) return MUTACOES[m.e.sub[i]].degrausPorS
  if (t === T_SOLDADO) return VEL.degrausSoldado
  return VEL.degrausCivil
}

function velLaje(m: Mundo, i: number): number {
  const t = m.e.tipo[i]
  if (t === T_ZUMBI) return MUTACOES[m.e.sub[i]].vel * 0.8
  if (t === T_SOLDADO) return VEL.soldado
  return m.e.estado[i] === C_PANICO ? 2.4 : 1
}

/** move na laje com colisao contra o footprint */
function moverLaje(m: Mundo, it: Interior, i: number, dx: number, dy: number, vel: number): void {
  const e = m.e
  const l = Math.sqrt(dx * dx + dy * dy)
  if (l < 1e-4) return
  const passo = Math.min(vel * DT, l)
  const nx = e.x[i] + (dx / l) * passo, ny = e.y[i] + (dy / l) * passo
  const dentro = (x: number, y: number) => {
    const cx = Math.floor((x - it.ox) / CEL_INT), cy = Math.floor((y - it.oy) / CEL_INT)
    return cx >= 0 && cy >= 0 && cx < it.w && cy < it.h && it.mask[cy * it.w + cx] === 1
  }
  if (dentro(nx, ny)) { e.x[i] = nx; e.y[i] = ny }
  else if (dentro(nx, e.y[i])) e.x[i] = nx
  else if (dentro(e.x[i], ny)) e.y[i] = ny
}

function seguirCampo(m: Mundo, it: Interior, i: number, campo: Uint16Array, vel: number): void {
  const e = m.e, c = it.cel(e.x[i], e.y[i])
  const n = descer(campo, it.w, it.h, it.mask, PASSA_INT, c)
  if (n >= 0) moverLaje(m, it, i, it.cx(n) - e.x[i], it.cy(n) - e.y[i], vel)
  else moverLaje(m, it, i, it.ex - e.x[i], it.ey - e.y[i], vel) // mesma celula: centro da escada
}

/**
 * Anda rumo ao nivel `alvo`. Retorna true se ja esta nele (na laje).
 * Na escada avanca 1 degrau por vez, respeitando a capacidade e a barricada do patamar.
 */
function rumoNivel(m: Mundo, it: Interior, b: number, i: number, alvo: number): boolean {
  const e = m.e
  const f = e.andar[i], k = e.degrau[i]
  if (k === 0 && f === alvo) return true
  if (k === 0) {
    // na laje: vai ate a escada
    const dx = it.ex - e.x[i], dy = it.ey - e.y[i]
    if (dx * dx + dy * dy > RAIO_ESCADA * RAIO_ESCADA) { seguirCampo(m, it, i, it.distEscada, velLaje(m, i)); return false }
    if (alvo > f) { if (it.livre(f, 1)) { e.degrau[i] = 1; it.ocupar(f, 1); e.passo[i] = 0 } }
    else if (it.livre(f - 1, DEGRAUS)) { e.andar[i] = f - 1; e.degrau[i] = DEGRAUS; it.ocupar(f - 1, DEGRAUS); e.passo[i] = 0 }
    posDegrau(m, it, i)
    return false
  }
  // na escada
  let p = e.passo[i] + degrausPorS(m, i) * DT
  while (p >= 1) {
    const sobe = alvo > f || (alvo === f && false)
    const nk = sobe ? e.degrau[i] + 1 : e.degrau[i] - 1
    if (nk > DEGRAUS) {
      // chega ao patamar de cima: barricada segura zumbi
      const bar = m.patamar.get(b)
      if (bar && bar[f + 1] > 0 && e.tipo[i] === T_ZUMBI) {
        const dano = Math.ceil(MUTACOES[e.sub[i]].danoMuro * DT)
        bar[f + 1] = Math.max(0, bar[f + 1] - dano)
        if (bar[f + 1] === 0) m.versaoEstruturas++
        e.estado[i] = Z_CERCO
        p = 0; break
      }
      it.liberarDegrau(f, e.degrau[i])
      e.andar[i] = f + 1; e.degrau[i] = 0
      e.x[i] = it.degrauX(18); e.y[i] = it.degrauY(18); e.z[i] = (f + 1) * PE_DIREITO
      p = 0; break
    }
    if (nk < 1) {
      it.liberarDegrau(f, e.degrau[i])
      e.degrau[i] = 0
      e.x[i] = it.degrauX(1); e.y[i] = it.degrauY(1); e.z[i] = f * PE_DIREITO
      p = 0; break
    }
    if (!it.livre(f, nk)) { p = 0.99; break } // degrau cheio: espera
    it.liberarDegrau(f, e.degrau[i]); it.ocupar(f, nk); e.degrau[i] = nk
    p -= 1
  }
  e.passo[i] = p
  if (e.degrau[i] > 0) posDegrau(m, it, i)
  return false
}

function posDegrau(m: Mundo, it: Interior, i: number): void {
  const e = m.e, k = e.degrau[i]
  if (k === 0) return
  e.x[i] = it.degrauX(k); e.y[i] = it.degrauY(k); e.z[i] = it.degrauZ(e.andar[i], k)
}

/** nivel "efetivo" de quem esta na escada (para perseguir) */
function nivelDe(m: Mundo, j: number): number {
  return m.e.degrau[j] > 9 ? m.e.andar[j] + 1 : m.e.andar[j]
}

/** a tropa dentro do predio conta como sabido o andar visto nos ultimos 10 s */
const FRESCO_TROPA_S = 10

let alvos = new Int32Array(256)
/**
 * alvos do predio agrupados por nivel (contagem estavel): o zumbi procura do proprio nivel para fora e
 * para quando o nivel seguinte ja custa mais que o melhor achado (dn^2 * 400). Mesmo minimo da varredura
 * inteira, sem o O(zumbis x alvos) do predio cheio (era um terco do passo com 200 mil zumbis).
 */
let alvosNiv = new Int32Array(256)
let inicioNiv = new Int32Array(64)
let nivMax = -1
function agruparPorNivel(m: Mundo, n: number): void {
  const e = m.e
  let mx = 0
  for (let q = 0; q < n; q++) { const v = nivelDe(m, alvos[q]); if (v > mx) mx = v }
  nivMax = mx
  if (inicioNiv.length < mx + 2) inicioNiv = new Int32Array(mx + 2)
  if (alvosNiv.length < n) alvosNiv = new Int32Array(alvos.length)
  inicioNiv.fill(0, 0, mx + 2)
  for (let q = 0; q < n; q++) inicioNiv[nivelDe(m, alvos[q]) + 1]++
  for (let v = 1; v <= mx + 1; v++) inicioNiv[v] += inicioNiv[v - 1]
  const pos = inicioNiv.slice(0, mx + 1)
  for (let q = 0; q < n; q++) { const j = alvos[q]; alvosNiv[pos[nivelDe(m, j)]++] = j }
  void e
}

/** todos os interiores com gente: civis se escondem, soldados sobem, zumbis caçam */
export function passoInteriores(m: Mundo): void {
  const e = m.e, itens = m.ocItens, ini = m.ocInicio
  if (alvos.length < itens.length) alvos = new Int32Array(itens.length)
  for (let b = 0; b < m.interiores.length; b++) {
    const a = ini[b], z = ini[b + 1]
    if (a === z) continue
    const it = m.interiores[b]
    if (!it) continue
    const temZumbi = m.ocZumb[b] > 0
    // nivel mais baixo com zumbi (civis fogem para cima dele)
    let zMin = 99999, zMax = -1
    if (temZumbi) for (let k = a; k < z; k++) { const j = itens[k]; if (e.tipo[j] === T_ZUMBI) { const n = e.andar[j]; if (n < zMin) zMin = n; if (n > zMax) zMax = n } }
    // tropa no predio: com o dobro dos zumbis, desce e retoma; senao recua para acima do zumbi mais alto.
    // A tropa so sabe do andar onde ha soldado (ou do que o drone viu): le o catalogo do exercito, nao a ocupacao
    let retoma = true, zMaxSabido = -1
    if (m.ocSold[b] > 0) {
      const desde = m.passo - m.emPassos(FRESCO_TROPA_S), kz = m.rec.conhecidos(b, desde)
      retoma = kz === 0 || m.ocSold[b] >= 2 * kz
      zMaxSabido = m.rec.andarMaisAlto(b, desde)
    }
    const resgateVindo = m.aeronaves.length > 0 && m.aeronaves.some((av) => av.tipo === 'resgate' && av.predio === b && av.fase <= 1)
    let nAlvos = 0
    if (temZumbi) for (let k = a; k < z; k++) { const j = itens[k]; const t = e.tipo[j]; if (t === T_CIVIL || t === T_SOLDADO) alvos[nAlvos++] = j }
    if (nAlvos > 0) agruparPorNivel(m, nAlvos)

    for (let k = a; k < z; k++) {
      // corpo por tipo em funcao propria: ramo raro que roda pela primeira vez desotimiza so ela, nao o laco
      const i = itens[k], t = e.tipo[i]
      if (t === T_CIVIL) civilDentro(m, it, b, i, temZumbi, zMin, resgateVindo)
      else if (t === T_SOLDADO) soldadoDentro(m, it, b, i, zMaxSabido, retoma)
      else if (t === T_ZUMBI) zumbiDentro(m, it, b, i, nAlvos)
    }
  }
  void G_PREDIO
}

/** civil no predio: com zumbi (ou resgate vindo) sobe; senao fica abrigado e espalha na laje */
function civilDentro(m: Mundo, it: Interior, b: number, i: number, temZumbi: boolean, zMin: number, resgateVindo: boolean): void {
  const e = m.e
  if (temZumbi || resgateVindo) {
    if (zMin <= e.andar[i] + 1 || resgateVindo) e.alvo[i] = it.F
    e.estado[i] = C_PANICO
  }
  if (rumoNivel(m, it, b, i, e.alvo[i])) {
    if (!temZumbi) e.estado[i] = C_ABRIGADO
    // espalha um pouco na laje
    if (((i + m.passo) & 15) === 0) {
      const j = it.janelas[mistura(i) % it.janelas.length]
      e.vx[i] = it.cx(j); e.vy[i] = it.cy(j)
    }
    if (e.vx[i] !== 0) moverLaje(m, it, i, e.vx[i] - e.x[i], e.vy[i] - e.y[i], 0.6)
  }
}

/** soldado no predio: andar da guarnicao, recua acima da invasao, retoma com o dobro, sai com o esquadrao */
function soldadoDentro(m: Mundo, it: Interior, b: number, i: number, zMax: number, retoma: boolean): void {
  const e = m.e
  const gu = m.guarnicoes.find((gg) => gg.id === e.alvo[i])
  // o andar dele: esquadrao posto no predio espalhado (folego guarda o andar); o resto no andar da guarnicao
  const base = gu ? (gu.movel && gu.origem === 1 ? Math.min(it.F, e.folego[i]) : gu.andar) : 0
  // limpando: varre andar por andar (gu.andar: o mais baixo ainda nao visto vazio, do catalogo do
  // exercito); nao sabe onde esta o zumbi antes de pisar no andar
  const limpa = !!gu && gu.movel && gu.limpar === 1
  const nivel = limpa ? Math.min(it.F, gu.andar) : retoma || base > zMax ? base : Math.min(it.F, zMax + 1)
  // alvo mudou depois de postado: volta a andar
  if (e.estado[i] === S_POSTO && e.degrau[i] === 0 && e.andar[i] !== nivel) e.estado[i] = S_SUBINDO
  if (gu && gu.movel && gu.modo === 6) {
    // esquadrao descendo para voltar a rua
    if (rumoNivel(m, it, b, i, 0)) {
      const c = it.cel(e.x[i], e.y[i])
      const kp = it.portasInt.indexOf(c)
      if (kp >= 0 || it.distPorta[c] === 0 || it.distPorta[c] === INF) { sairPredio(m, i, b, Math.max(0, kp)); e.estado[i] = S_POSTO; e.timer[i] = 0 }
      else seguirCampo(m, it, i, it.distPorta, VEL.soldado)
    }
    return
  }
  if (e.estado[i] === S_SUBINDO) {
    if (rumoNivel(m, it, b, i, nivel)) {
      const slot = gu ? gu.soldados.indexOf(i) : 0
      // posto fixo: a tripulacao vai ao ponto da borda do posto; o resto a uma janela
      let tx: number, ty: number
      if (gu && gu.borda && gu.predio === b && nivel === gu.andar) [tx, ty] = lugarNoPosto(m, gu, slot)
      else { const jn = it.janelas[(mistura(b * 977 + slot * 131) + slot) % it.janelas.length]; tx = it.cx(jn); ty = it.cy(jn) }
      const dx = tx - e.x[i], dy = ty - e.y[i]
      if (dx * dx + dy * dy < 0.25) { e.estado[i] = S_POSTO; if (gu && gu.borda) { e.x[i] = tx; e.y[i] = ty } } // posto: cravado no ponto de tiro
      else moverLaje(m, it, i, dx, dy, VEL.soldado)
    }
  }
}

/** zumbi no predio: emboscada na porta, caca o alvo mais perto pelos andares, sai quando nao ha ninguem */
function zumbiDentro(m: Mundo, it: Interior, b: number, i: number, nAlvos: number): void {
  const e = m.e
  if (e.timer[i] > 0) { e.timer[i]--; return }
  if (e.estado[i] === Z_EMBOSCADA) {
    // espera no terreo, perto da porta. Bote: alvo dentro do predio ou passando a 12 m da porta
    if (nAlvos > 0) { e.estado[i] = Z_CACANDO; e.folego[i] = 1 }
    else {
      if (rumoNivel(m, it, b, i, 0) && ((i + m.passo) & 1) === 0 && alvoNaPorta(m, b)) {
        e.estado[i] = Z_CACANDO; e.folego[i] = 1
        sairPredio(m, i, b, 0)
        if (m.eventos.length < 6000) m.eventos.push(6, e.x[i], e.y[i], 0)
      }
      return
    }
  }
  // alvo mais proximo no predio (so entre civis e soldados). Guarda o alvo e so
  // revarre a cada 4 passos: predio cheio vira O(zumbis x alvos / 4)
  let melhor = -1, dm = 1e9
  const nz = nivelDe(m, i)
  const mi = e.mira[i]
  const valido = mi >= 0 && e.camada[mi] === b && (e.tipo[mi] === T_CIVIL || e.tipo[mi] === T_SOLDADO)
  if (valido && ((i + m.passo) & 3) !== 0) melhor = mi
  else if (nAlvos > 0) {
    const xi = e.x[i], yi = e.y[i]
    for (let k = 0; k * k * 400 < dm; k++) {
      const lo = nz - k, hi = nz + k
      if (lo < 0 && hi > nivMax) break
      for (let lado = 0; lado < (k === 0 ? 1 : 2); lado++) {
        const v = lado === 0 ? lo : hi
        if (v < 0 || v > nivMax) continue
        const pen = k * k * 400
        for (let q = inicioNiv[v], qf = inicioNiv[v + 1]; q < qf; q++) {
          const j = alvosNiv[q], tj = e.tipo[j]
          if (tj !== T_CIVIL && tj !== T_SOLDADO) continue
          const dx = e.x[j] - xi, dy = e.y[j] - yi
          const d = dx * dx + dy * dy + pen
          if (d < dm) { dm = d; melhor = j }
        }
      }
    }
  }
  e.mira[i] = melhor
  if (melhor < 0) {
    // ninguem: desce e sai (sem pressa: decide em passos alternados)
    if (((i + m.passo) & 1) !== 0 && e.degrau[i] === 0) return
    if (rumoNivel(m, it, b, i, 0)) {
      const c = it.cel(e.x[i], e.y[i])
      const kp = it.portasInt.indexOf(c)
      if (kp >= 0 || it.distPorta[c] === 0 || it.distPorta[c] === INF) sairPredio(m, i, b, Math.max(0, kp))
      else seguirCampo(m, it, i, it.distPorta, velLaje(m, i))
    }
    return
  }
  const alvoN = nivelDe(m, melhor)
  const mesmo = e.andar[i] === e.andar[melhor] && e.degrau[i] === 0 && e.degrau[melhor] === 0
  const escadaJunto = e.andar[i] === e.andar[melhor] && Math.abs(e.degrau[i] - e.degrau[melhor]) <= 1 && (e.degrau[i] > 0 || e.degrau[melhor] > 0)
  if (mesmo || escadaJunto) {
    const dx = e.x[melhor] - e.x[i], dy = e.y[melhor] - e.y[i], dz = e.z[melhor] - e.z[i]
    if (dx * dx + dy * dy + dz * dz < 0.9) {
      m.mordeu(e.sub[i])
      if (e.tipo[melhor] === T_CIVIL) m.infectar(melhor, e.dono[i])
      else { const hp = e.hp[melhor] - m.danoEm(melhor, MUTACOES[e.sub[i]].ataque); if (hp <= 0) m.infectar(melhor, e.dono[i]); else e.hp[melhor] = hp; e.timer[i] = 2 }
      return
    }
    if (mesmo) { moverLaje(m, it, i, dx, dy, velLaje(m, i)); return }
  }
  rumoNivel(m, it, b, i, alvoN)
}

/** zumbi convertido dentro do predio fica no lugar; soldado novo: entra e sobe */
export function soldadoEntra(m: Mundo, i: number, b: number): void {
  entrarPredio(m, i, b)
  m.e.estado[i] = S_SUBINDO
}

export { S_POSTO }
