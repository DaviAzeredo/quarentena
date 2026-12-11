import { CEL, CICLO, G_ATIRADOR, G_INFANTARIA, G_METRALHADORA, G_MORTEIRO, M_BAIACU, M_CORREDOR, M_ESTALADOR } from './constantes.ts'
import { Rng, mistura } from './rng.ts'
import { TIME_EXERCITO, TIME_ZUMBI, type Mundo } from './mundo.ts'

/*
 * APRENDIZADO NA PARTIDA (memoria do adversario)
 *
 *   Aprendizado online, nao rede neural: contadores inteiros por bloco de 24 m e por fase do dia
 *   (dia/noite), com esquecimento, e um bandido de dois bracos para a postura noturna da tropa.
 *   Tudo inteiro e com rng proprio (nunca m.rng): com `aprender:false` o mundo e bit a bit o de antes,
 *   e com aprendizado todo par do lockstep aprende igual.
 *
 *   horda    aprende quando nao ha jogador zumbi humano: evita o barulho de onde a tropa mata
 *            (na fase em que mata), muda a mistura de mutacoes pela eficacia de cada tipo na fase e
 *            o estalador da o bote mais longe a noite se a emboscada noturna rende.
 *   exercito aprende quando o exercito e da IA: patrulha onde o surto costuma abrir, sobe o nivel
 *            do posto que combate o tipo que mais morde, poe holofote antes da noite onde a noite
 *            mordeu e escolhe cacar ou segurar a noite pelo resultado.
 */

/** celulas por lado de bloco (8 x 3 m = 24 m) */
export const BL = 8
/** peso de um evento (o esquecimento tira 1/16 por vez) */
export const UM = 16
/** passos entre esquecimentos (16 s): meia-vida de ~3 min na fase */
export const ESQUECE = 40
export const DIA = 0
export const NOITE = 1
/** raio do bote do estalador (celulas): 4 = 12 m, como antes; a noite ate o dobro */
export const BOTE = 4
/** blocos de cada lado na soma da letalidade (5 x 5 = 120 m: a tropa mata longe de onde atira) */
const R_LETAL = 2
/** mortes (x UM) minimas na janela e razao mortes/mordidas para a horda evitar o barulho dali */
const LETAL_MIN = 8 * UM
const LETAL_RAZAO = 3
/** evidencia (x UM) para o fator de um tipo sair de x1; peso cheio com 32 eventos */
const EVID_MIN = 8 * UM
const EVID_CHEIA = 32 * UM
/** pontos quentes guardados por fase e distancia minima entre eles (blocos) */
const N_QUENTES = 8
const SEP_QUENTES = 4
/** postura noturna: braco 0 cacar com luz, 1 segurar posicao; 1/8 das vezes explora */
export const CACAR = 0
export const SEGURAR = 1
export const NOMES_POSTURA = ['caca com sinalizador', 'segura posicao']
/** afinidade posto x mutacao (quem combate o que): [infantaria, atirador, morteiro, metralhadora] x [comum, baiacu, corredor, estalador] */
const AFINIDADE: number[][] = []
AFINIDADE[G_INFANTARIA] = [1, 0, 1, 2]
AFINIDADE[G_ATIRADOR] = [1, 2, 0, 1]
AFINIDADE[G_MORTEIRO] = [2, 1, 0, 0]
AFINIDADE[G_METRALHADORA] = [1, 0, 2, 0]
const NOME_MUT = ['comum', 'baiacu', 'corredor', 'estalador']
const NOME_POSTO = ['a infantaria', 'o sniper', 'o morteiro', 'a torreta']

function par(n: number): [Int32Array, Int32Array] { return [new Int32Array(n), new Int32Array(n)] }

export class Memoria {
  readonly horda: boolean
  readonly exercito: boolean
  readonly rng: Rng
  readonly bw: number
  readonly bh: number
  /** por fase e bloco: zumbis abatidos, mordidas (civil ou soldado), soldados perdidos, focos do jogador zumbi */
  readonly mortesZ: [Int32Array, Int32Array]
  readonly mordidas: [Int32Array, Int32Array]
  readonly perdasS: [Int32Array, Int32Array]
  readonly focos: [Int32Array, Int32Array]
  /** por fase e mutacao: abatidos e mordidas dadas */
  readonly mortesPor: [Int32Array, Int32Array]
  readonly infPor: [Int32Array, Int32Array]
  /** por fase: bloco que a horda evita (o barulho dali nao chama) */
  readonly letal: [Uint8Array, Uint8Array]
  readonly nLetal = [0, 0]
  /** por fase e mutacao: fator da cota de evolucao (64 = x1, de 32 a 128) */
  readonly fatorMut: [Int32Array, Int32Array]
  /** raio do bote do estalador a noite (celulas) */
  raioBoteNoite = BOTE
  /** por fase: blocos quentes [bloco, valor, ...] (onde o surto abre e morde) */
  readonly quentes: [number[], number[]] = [[], []]
  /** postura noturna: valor medio (x64) e tentativas de cada braco */
  readonly valorPostura = new Int32Array(2)
  readonly tentativas = new Int32Array(2)
  /** posto preferido para subir nivel pela ameaca aprendida (-1 = sem evidencia) */
  postoPreferido = -1
  fase = DIA
  /** ultimo minuto do dia e o entardecer: hora de preparar a noite */
  anoitecendo = false
  /** numero do ciclo de dia e noite em que a IA ja pos os holofotes */
  cicloHolofotes = -1
  ciclo = 0
  private ultimoEsquece = 0
  private readonly avisado = new Set<string>()
  private readonly soma: Int32Array

  constructor(m: Mundo, horda: boolean, exercito: boolean) {
    this.horda = horda
    this.exercito = exercito
    this.rng = new Rng(mistura((m.cfg.semente ^ 0x5eed1e) | 0))
    this.bw = Math.ceil(m.grade.W / BL)
    this.bh = Math.ceil(m.grade.H / BL)
    const n = this.bw * this.bh
    this.mortesZ = par(n); this.mordidas = par(n); this.perdasS = par(n); this.focos = par(n)
    this.mortesPor = par(4); this.infPor = par(4)
    this.letal = [new Uint8Array(n), new Uint8Array(n)]
    this.fatorMut = [new Int32Array(4).fill(64), new Int32Array(4).fill(64)]
    this.soma = new Int32Array((this.bw + 1) * (this.bh + 1) * 2)
  }

  bloco(x: number, y: number): number {
    let bx = Math.floor(x / (BL * CEL)), by = Math.floor(y / (BL * CEL))
    if (bx < 0) bx = 0; else if (bx >= this.bw) bx = this.bw - 1
    if (by < 0) by = 0; else if (by >= this.bh) by = this.bh - 1
    return by * this.bw + bx
  }
  blocoDaCelula(c: number, W: number): number {
    const x = c % W, y = (c - x) / W
    return Math.floor(y / BL) * this.bw + Math.floor(x / BL)
  }
  centroX(b: number): number { return ((b % this.bw) + 0.5) * BL * CEL }
  centroY(b: number): number { return (Math.floor(b / this.bw) + 0.5) * BL * CEL }

  // ---------- eventos (ganchos em Mundo.matar / Mundo.infectar / mordidas / comandos zumbis) ----------
  morteZ(x: number, y: number, sub: number): void { this.mortesZ[this.fase][this.bloco(x, y)] += UM; this.mortesPor[this.fase][sub] += UM }
  mordida(x: number, y: number): void { this.mordidas[this.fase][this.bloco(x, y)] += UM }
  perdaS(x: number, y: number): void { this.perdasS[this.fase][this.bloco(x, y)] += UM }
  mordeu(sub: number): void { this.infPor[this.fase][sub] += UM }
  foco(x: number, y: number): void { this.focos[this.fase][this.bloco(x, y)] += UM }

  /** um passo do mundo: fase do dia e, a cada 16 s, esquece a fase atual e refaz o que se tira dela */
  atualizar(m: Mundo, luz: number): void {
    const C = m.ciclo, ciclo = C.dia + C.tarde + C.noite + C.manha
    const s = m.segundos(), t = s % ciclo
    this.ciclo = Math.floor(s / ciclo)
    const antes = this.fase
    this.fase = luz < 0.3 ? NOITE : DIA
    this.anoitecendo = this.fase === DIA && t >= C.dia - 60 * (C.dia / CICLO.dia) && t < C.dia + C.tarde
    if (antes !== this.fase) this.aoMudarFase(m)
    if (m.passo - this.ultimoEsquece < ESQUECE) return
    this.ultimoEsquece = m.passo
    const f = this.fase
    // so a fase atual esquece: a memoria da noite atravessa o dia inteira ate a noite seguinte
    for (const a of [this.mortesZ[f], this.mordidas[f], this.perdasS[f], this.focos[f], this.mortesPor[f], this.infPor[f]]) {
      for (let k = 0; k < a.length; k++) { const v = a[k]; if (v) a[k] = v - ((v + 15) >> 4) }
    }
    if (this.horda) { this.refazLetal(m, f); this.refazFatores(m, f) }
    if (this.exercito) { this.refazQuentes(f); this.refazPosto(m) }
  }

  /** a horda evita o barulho desta celula agora? */
  evita(c: number, W: number): boolean { return this.letal[this.fase][this.blocoDaCelula(c, W)] === 1 }

  /** fator da cota da mutacao (x64): no entardecer ja vale o da noite (a horda chega a noite pronta) */
  fatorCota(sub: number): number { return this.fatorMut[this.anoitecendo ? NOITE : this.fase][sub] }

  /** raio do bote do estalador agora (celulas) */
  raioBote(): number { return this.horda && this.fase === NOITE ? this.raioBoteNoite : BOTE }

  // ---------- horda ----------
  private refazLetal(m: Mundo, f: number): void {
    const bw = this.bw, bh = this.bh, W1 = bw + 1, S = this.soma, mz = this.mortesZ[f], md = this.mordidas[f], L = this.letal[f]
    // somas 2D (imagem integral) de mortes e mordidas: janela 5 x 5 em O(1)
    for (let x = 0; x <= bw; x++) { S[x * 2] = 0; S[x * 2 + 1] = 0 }
    for (let y = 1; y <= bh; y++) {
      let lm = 0, ld = 0
      S[y * W1 * 2] = 0; S[y * W1 * 2 + 1] = 0
      for (let x = 1; x <= bw; x++) {
        const b = (y - 1) * bw + (x - 1)
        lm += mz[b]; ld += md[b]
        const k = (y * W1 + x) * 2, ku = ((y - 1) * W1 + x) * 2
        S[k] = S[ku] + lm; S[k + 1] = S[ku + 1] + ld
      }
    }
    let n = 0
    for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
      const x0 = Math.max(0, bx - R_LETAL), x1 = Math.min(bw, bx + R_LETAL + 1), y0 = Math.max(0, by - R_LETAL), y1 = Math.min(bh, by + R_LETAL + 1)
      const a = (y1 * W1 + x1) * 2, b = (y0 * W1 + x1) * 2, c = (y1 * W1 + x0) * 2, d = (y0 * W1 + x0) * 2
      const mortes = S[a] - S[b] - S[c] + S[d], mord = S[a + 1] - S[b + 1] - S[c + 1] + S[d + 1]
      const v = mortes >= LETAL_MIN && mortes > LETAL_RAZAO * (mord + UM) ? 1 : 0
      L[by * bw + bx] = v; n += v
    }
    const antes = this.nLetal[f]
    this.nLetal[f] = n
    if (antes === 0 && n > 0) this.avisar(m, TIME_EXERCITO, 'letal' + f, f === NOITE ? 'A horda aprendeu onde voces matam de noite: o tiro dali nao a chama mais' : 'A horda aprendeu onde voces matam de dia: o tiro dali nao a chama mais')
  }

  private refazFatores(m: Mundo, f: number): void {
    const inf = this.infPor[f], mor = this.mortesPor[f], F = this.fatorMut[f]
    const ef = (s: number) => Math.floor(((inf[s] + 2 * UM) * 64) / (mor[s] + 2 * UM))
    const e0 = ef(0)
    for (let s = 1; s < 4; s++) {
      const evid = inf[s] + mor[s]
      if (evid < EVID_MIN) { F[s] = 64; continue }
      let bruto = Math.floor((64 * ef(s)) / Math.max(1, e0))
      if (bruto < 32) bruto = 32; else if (bruto > 128) bruto = 128
      const peso = Math.min(evid, EVID_CHEIA)
      F[s] = 64 + Math.floor(((bruto - 64) * peso) / EVID_CHEIA)
    }
    if (f === NOITE) {
      const r = Math.floor((BOTE * F[M_ESTALADOR]) / 64)
      this.raioBoteNoite = r < BOTE ? BOTE : r > 2 * BOTE ? 2 * BOTE : r
    }
    for (const s of [M_BAIACU, M_CORREDOR, M_ESTALADOR]) {
      if (F[s] >= 96) this.avisar(m, TIME_EXERCITO, 'mais' + s + f, `A horda aprendeu: o ${NOME_MUT[s]} rende ${f === NOITE ? 'a noite' : 'de dia'}, vem mais dele`)
      else if (F[s] <= 40) this.avisar(m, TIME_EXERCITO, 'menos' + s + f, `A horda aprendeu: voces matam o ${NOME_MUT[s]} ${f === NOITE ? 'a noite' : 'de dia'}, vem menos dele`)
    }
  }

  private aoMudarFase(m: Mundo): void {
    // anoitecer com o dia letal e a noite livre: a horda vem no escuro
    if (this.horda && this.fase === NOITE && this.nLetal[DIA] > this.nLetal[NOITE] + 2) this.avisar(m, TIME_EXERCITO, 'noite' + this.ciclo, 'A horda aprendeu: de dia voces dominam, entao ela vem a noite')
  }

  // ---------- exercito ----------
  /** ate 8 blocos de maior foco + mordida na fase, separados */
  private refazQuentes(f: number): void {
    const fo = this.focos[f], md = this.mordidas[f], out = this.quentes[f], bw = this.bw
    out.length = 0
    for (let b = 0; b < fo.length; b++) {
      const v = fo[b] * 2 + md[b]
      if (v < 2 * UM) continue
      const bx = b % bw, by = (b - bx) / bw
      let perto = -1
      for (let k = 0; k < out.length; k += 2) {
        const ox = out[k] % bw, oy = (out[k] - ox) / bw
        if (Math.abs(ox - bx) < SEP_QUENTES && Math.abs(oy - by) < SEP_QUENTES) { perto = k; break }
      }
      if (perto >= 0) { if (v > out[perto + 1]) { out[perto] = b; out[perto + 1] = v } continue }
      if (out.length < N_QUENTES * 2) { out.push(b, v); continue }
      let menor = 0
      for (let k = 2; k < out.length; k += 2) if (out[k + 1] < out[menor + 1]) menor = k
      if (v > out[menor + 1]) { out[menor] = b; out[menor + 1] = v }
    }
  }

  /** ameaca por mutacao: mordidas por abatido (o tipo que a tropa nao segura) -> posto que o combate */
  private refazPosto(m: Mundo): void {
    let evid = 0
    const am = [0, 0, 0, 0]
    for (let s = 0; s < 4; s++) {
      const inf = this.infPor[0][s] + this.infPor[1][s], mor = this.mortesPor[0][s] + this.mortesPor[1][s]
      evid += inf
      am[s] = Math.floor(((inf + UM) * 64) / (mor + 2 * UM))
    }
    if (evid < EVID_MIN) { this.postoPreferido = -1; return }
    // o tipo que mais morde por abatido; o posto que melhor o combate (empate: o que combate mais a mistura toda)
    let pior = 0
    for (let s = 1; s < 4; s++) if (am[s] > am[pior]) pior = s
    let melhor = -1, af = -1, nota = -1
    for (const t of [G_INFANTARIA, G_ATIRADOR, G_MORTEIRO, G_METRALHADORA]) {
      let v = 0
      for (let s = 0; s < 4; s++) v += AFINIDADE[t][s] * am[s]
      const a = AFINIDADE[t][pior]
      if (a > af || (a === af && v > nota)) { af = a; nota = v; melhor = t }
    }
    if (melhor !== this.postoPreferido) this.avisar(m, TIME_ZUMBI, 'posto' + melhor + pior, `O exercito aprendeu: o ${NOME_MUT[pior]} e a ameaca, reforca ${NOME_POSTO[melhor]}`)
    this.postoPreferido = melhor
  }

  /** bloco quente perto (blocos da fase): [x, y, valor] dos candidatos */
  quentesAgora(): number[] { return this.quentes[this.fase] }

  /** perdas de soldado aprendidas a noite (x UM) */
  perdasNoite(): number { let s = 0; const a = this.perdasS[NOITE]; for (let k = 0; k < a.length; k++) s += a[k]; return s }

  /** postura noturna: o melhor braco (empate: cacar), 1/8 das vezes um sorteado */
  escolherPostura(): number {
    if ((this.rng.u32() & 7) === 0) return this.rng.u32() & 1
    return this.valorPostura[SEGURAR] > this.valorPostura[CACAR] ? SEGURAR : CACAR
  }

  /** resultado de uma tentativa (abates - 3 x perdas em 30 s) */
  recompensa(m: Mundo, braco: number, r: number): void {
    const antes = this.valorPostura[SEGURAR] > this.valorPostura[CACAR] ? SEGURAR : CACAR
    const n = ++this.tentativas[braco], v = r * 64
    this.valorPostura[braco] = n === 1 ? v : this.valorPostura[braco] + ((v - this.valorPostura[braco]) >> 2)
    const depois = this.valorPostura[SEGURAR] > this.valorPostura[CACAR] ? SEGURAR : CACAR
    if (depois !== antes && this.tentativas[CACAR] + this.tentativas[SEGURAR] >= 4) this.avisar(m, TIME_ZUMBI, 'postura' + depois + this.ciclo, `O exercito aprendeu: a noite ${NOMES_POSTURA[depois]}`)
  }

  private avisar(m: Mundo, time: number, chave: string, txt: string): void {
    if (this.avisado.has(chave)) return
    this.avisado.add(chave)
    for (const j of m.jogadores) if (j.time === time && j.humano) m.msg(j.id, txt)
  }

  /** entra na assinatura do lockstep (so com aprendizado ligado) */
  assinar(mix: (v: number) => void): void {
    for (const v of this.rng.estado()) mix(v)
    for (let f = 0; f < 2; f++) {
      let a = 0, b = 0, c = 0, d = 0
      const mz = this.mortesZ[f], md = this.mordidas[f], ps = this.perdasS[f], fo = this.focos[f]
      for (let k = 0; k < mz.length; k++) { a = (a + mz[k] * (k + 1)) | 0; b = (b + md[k] * (k + 1)) | 0; c = (c + ps[k]) | 0; d = (d + fo[k]) | 0 }
      mix(a); mix(b); mix(c); mix(d); mix(this.nLetal[f])
      for (let s = 0; s < 4; s++) { mix(this.fatorMut[f][s]); mix(this.infPor[f][s]); mix(this.mortesPor[f][s]) }
    }
    mix(this.valorPostura[0]); mix(this.valorPostura[1]); mix(this.postoPreferido + 1); mix(this.raioBoteNoite)
  }
}
