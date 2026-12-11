import { doutrinaDe } from './doutrina.ts'
import { A_C4, ARMADILHAS, CEL, G_LIVRE } from './constantes.ts'
import { Setores, medirInfluencia, type Influencia } from './setores.ts'
import { ABRIGAR, INF32, distSetores, rolar, type Resultado } from './guerra.ts'
import { NOITE } from './aprendizado.ts'
import { VALIDADE_INFO_S } from './reconhecimento.ts'
import { TIME_EXERCITO, TIME_ZUMBI, type Mundo } from './mundo.ts'
import { criarArmadilha, detonar } from './armadilhas.ts'
import { Q_ABRIGANDO, Q_COMBATE, Q_MOVENDO, Q_PARADO, predioAlto } from './esquadroes.ts'

/*
 * COMANDANTE DO EXERCITO DA IA (contra o jogador zumbi, ou contra a horda autonoma)
 *
 *   A cada 20 s mede o mapa e testa planos no jogo de guerra (90 s a frente, um por passo), com a
 *   horda indo para os civis mais perto:
 *     nada       os esquadroes seguem a regra deles (patrulha, caca, recuo)
 *     frente     cada esquadrao de rua vai segurar o setor onde a horda vai morder mais
 *     zona       os esquadroes recuam para a zona
 *     abrigar    esquadrao com horda de mais de 2x a forca dele perto sobe no predio alto e atira de la
 *     ponte X    derruba a ponte por onde a horda vai passar para chegar aos civis (C4)
 *   Medido em pares (ferramentas/pareado.ts: a mesma partida com e sem cada decisao): a "frente" poupou
 *   ~60 mordidas e ~1,5 soldado por decisao em 180 s (22 decisoes, Copacabana). O sinalizador a noite
 *   custou +6,6 soldados por decisao e saiu.
 *   Fica com o melhor se ganhar do "nada". Da ordem so a esquadrao parado ou andando (quem luta, luta).
 *   Radio: o jogador zumbi ouve o que o exercito faz.
 */

const CICLO = 50
const RODADAS = 9
const MARGEM = 64
/** o esquadrao so vai a frente prevista ate esta distancia (m); mandar todos longe deixava a zona sem ninguem */
const ALCANCE_FRENTE = 600
const MAX_PONTES_TESTE = 3

interface Plano { nome: string; destinos: Map<number, number> | null; ponte: number; nota: number; feito: boolean; sold?: number }

export class ComandoExercito {
  readonly st: Setores
  readonly inf: Influencia
  readonly j: number
  private fila: Plano[] = []
  private base: Resultado | null = null
  private baseNota = 0
  private distCiv: Int32Array
  /** celulas de cada ponte (meio da travessia) */
  private meioPonte = new Map<number, number>()
  planosEscolhidos: string[] = []
  pontesDerrubadas = 0
  /** calibracao: [passo, mordidas e soldados perdidos previstos pelo jogo de guerra em 90 s sem plano] (fora da assinatura) */
  previsoes: [number, number, number][] = []
  /**
   * Medicao pareada (ferramentas): antes deste passo o comandante so planeja (sombra) e registra o que
   * faria; a partir dele, aplica. Na partida vale 0 (aplica sempre).
   */
  aplicarDesde = 0
  /** decisoes: passo, plano, ganho previsto sobre o "nada" e se foi aplicada */
  decisoes: { passo: number; nome: string; ganho: number; prevSold: number; baseSold: number; aplicada: boolean }[] = []

  constructor(m: Mundo, st: Setores, inf: Influencia, j: number) {
    this.st = st; this.inf = inf; this.j = j
    this.distCiv = new Int32Array(st.n)
    const g = m.grade, cels = new Map<number, number[]>()
    for (let c = 0; c < g.ponte.length; c++) if (g.ponte[c] >= 0 && g.tipo[c] === G_LIVRE) { const k = g.ponte[c]; if (!cels.has(k)) cels.set(k, []); cels.get(k)!.push(c) }
    for (const [k, l] of cels) this.meioPonte.set(k, l[l.length >> 1])
  }

  passo(m: Mundo): void {
    const f = m.passo % CICLO
    if (f === 36 && this.fila.length === 0) this.iniciarPlano(m)
    else if (this.fila.length) this.avaliarUm(m)
  }

  private iniciarPlano(m: Mundo): void {
    const st = this.st, inf = this.inf
    // o exercito so sabe dos zumbis dentro de predio pelo catalogo (soldado no andar ou drone, 2 min)
    medirInfluencia(m, st, inf, m.rec, m.passo - m.emPassos(VALIDADE_INFO_S))
    let totalZ = 0
    for (let s = 0; s < st.n; s++) totalZ += inf.zum[s]
    if (totalZ < 16 * 10 || !inf.esq.length && m.ponteHp.every((h) => h <= 0)) return
    const civis: number[] = []
    for (let s = 0; s < st.n; s++) if (inf.civ[s] + (inf.mor[s] >> 2) > 16 * 4) civis.push(s)
    distSetores(st, civis, this.distCiv)
    this.base = null
    this.fila = [{ nome: 'nada', destinos: null, ponte: -1, nota: 0, feito: false }]
  }

  private rodar(m: Mundo, destinos: Map<number, number> | null, ponte: number): Resultado {
    const semPonte = ponte >= 0 ? new Set([ponte]) : null
    return rolar({ st: this.st, inf: this.inf, noite: !!m.mem && m.mem.fase === NOITE, ordens: [], distCiv: this.distCiv, semPonte, destinoEsq: destinos, rodadas: RODADAS })
  }

  private avaliarUm(m: Mundo): void {
    const st = this.st, inf = this.inf
    if (!this.base) {
      this.base = this.rodar(m, null, -1)
      this.baseNota = nota(this.base)
      this.previsoes.push([m.passo, (this.base.mordidas + this.base.moradores) / 16, this.base.soldados / 16])
      this.fila[0].nota = this.baseNota; this.fila[0].feito = true
      // candidatos a partir de onde a horda vai morder no "nada"
      const quentes = [...this.base.porSetor.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([s]) => s)
      if (quentes.length && inf.esq.length) {
        const dest = new Map<number, number>()
        // cada esquadrao vai ao setor quente mais perto dele (ate 600 m); o resto segue a regra
        for (const q of inf.esq) {
          let melhor = -1, dm = ALCANCE_FRENTE * ALCANCE_FRENTE
          for (const s of quentes.slice(0, 6)) { const dx = st.cx[s] - st.cx[q.s], dy = st.cy[s] - st.cy[q.s], d = dx * dx + dy * dy; if (d < dm) { dm = d; melhor = s } }
          if (melhor >= 0) dest.set(q.id, melhor)
        }
        if (dest.size) this.fila.push({ nome: 'frente', destinos: dest, ponte: -1, nota: 0, feito: false })
      }
      const zona = m.zonas.find((z) => z.dono === this.j && !z.caida)
      if (zona && inf.esq.length) {
        let zx = 0, zy = 0
        for (let k = 0; k < zona.pts.length; k += 2) { zx += zona.pts[k]; zy += zona.pts[k + 1] }
        const sz = st.setorXY(m.grade, zx / (zona.pts.length / 2), zy / (zona.pts.length / 2))
        if (sz >= 0) { const dest = new Map<number, number>(); for (const q of inf.esq) dest.set(q.id, sz); this.fila.push({ nome: 'zona', destinos: dest, ponte: -1, nota: 0, feito: false }) }
      }
      // abrigar: esquadrao com horda de mais de 2x a forca dele a 1 setor sobe no predio alto e atira de la
      if (inf.esq.length) {
        const dest = new Map<number, number>()
        for (const q of inf.esq) {
          let z = inf.zum[q.s]
          const v = st.viz[q.s]
          for (let bit = 0; bit < 32; bit++) if ((v >>> bit) & 1) z += inf.zum[st.vizinho(q.s, bit)]
          if (z > 2 * q.n) dest.set(q.id, ABRIGAR)
        }
        if (dest.size) this.fila.push({ nome: 'abrigar', destinos: dest, ponte: -1, nota: 0, feito: false })
      }
      // pontes: as de pe mais perto de horda (ate 3), testa derrubar cada uma
      const pontes: [number, number][] = []
      for (const [k, c] of this.meioPonte) {
        if (m.ponteHp[k] <= 0) continue
        const s = st.setor(c)
        if (s < 0) continue
        let z = 0
        const v = st.viz[s]
        z += inf.zum[s]
        for (let bit = 0; bit < 32; bit++) if ((v >>> bit) & 1) z += inf.zum[st.vizinho(s, bit)]
        if (z > 16 * 5) pontes.push([z, k])
      }
      pontes.sort((a, b) => b[0] - a[0] || a[1] - b[1])
      for (const [, k] of pontes.slice(0, MAX_PONTES_TESTE)) this.fila.push({ nome: 'ponte' + k, destinos: null, ponte: k, nota: 0, feito: false })
      return
    }
    const p = this.fila.find((q) => !q.feito)
    if (p) { const r = this.rodar(m, p.destinos, p.ponte); p.nota = nota(r); p.sold = r.soldados; p.feito = true; return }
    let melhor: Plano | null = null
    // a doutrina pesa os planos (Contencao gosta da frente; Muralha e Altura, de abrigar e da zona)
    const vies = doutrinaDe(m, this.j).vies
    const v = (q: Plano) => q.nota + (vies[q.ponte >= 0 ? 'ponte' : q.nome] ?? 0)
    for (const q of this.fila) if (!melhor || v(q) > v(melhor)) melhor = q
    this.fila = []
    if (!melhor || melhor.nome === 'nada' || v(melhor) < this.baseNota + MARGEM) return
    const aplicada = m.passo >= this.aplicarDesde
    this.decisoes.push({ passo: m.passo, nome: melhor.nome, ganho: melhor.nota - this.baseNota, prevSold: melhor.sold ?? 0, baseSold: this.base!.soldados, aplicada })
    if (aplicada) this.aplicar(m, melhor)
  }

  private aplicar(m: Mundo, p: Plano): void {
    this.planosEscolhidos.push(p.nome)
    if (p.destinos) {
      for (const [id, s] of p.destinos) {
        const gu = m.guarnicoes.find((g) => g.id === id && g.ativa)
        if (!gu || !gu.movel || gu.predio >= 0 || gu.reabastecer === 1 || gu.escolta) continue
        if (s === ABRIGAR) {
          // sobe no predio alto mais perto (ate 60 m), como o recuo tatico; a regra o desce quando acalmar
          let cx = 0, cy = 0
          for (const i of gu.soldados) { cx += m.e.x[i]; cy += m.e.y[i] }
          const pr = predioAlto(m, cx / gu.soldados.length, cy / gu.soldados.length, 60)
          if (pr >= 0) { gu.modo = Q_ABRIGANDO; gu.predio = pr; gu.andar = Math.min(3, m.grade.predios[pr].andares); gu.calmo = 0; gu.dMelhor = Infinity; gu.tMelhor = m.passo }
          continue
        }
        if (gu.modo !== Q_PARADO && gu.modo !== Q_MOVENDO) continue
        gu.dx = this.st.cx[s]; gu.dy = this.st.cy[s]; gu.modo = Q_MOVENDO; gu.patrulha = 1
        gu.dMelhor = Infinity; gu.tMelhor = m.passo; gu.proxPatrulha = m.passo + CICLO
      }
      this.radio(m, p.nome === 'zona' ? 'Radio: tropas recuando para a zona' : p.nome === 'abrigar' ? 'Radio: esquadroes subindo nos predios' : 'Radio: esquadroes cortando o caminho da horda')
    }
    if (p.ponte >= 0) {
      const c = this.meioPonte.get(p.ponte)!, g = m.grade
      const jog = m.jogadores[this.j]
      if (jog.dinheiro >= ARMADILHAS[A_C4].custo && criarArmadilha(m, this.j, A_C4, g.centroX(c), g.centroY(c))) {
        const a = m.armadilhas[m.armadilhas.length - 1]
        if (detonar(m, this.j, a.id)) { this.pontesDerrubadas++; this.radio(m, 'Radio: ponte derrubada, a horda nao passa') }
      }
    }
    void Q_COMBATE; void INF32; void CEL
  }

  private radio(m: Mundo, txt: string): void {
    for (const j of m.jogadores) if (j.time === TIME_ZUMBI && j.humano) m.msg(j.id, txt)
    void TIME_EXERCITO
  }
}

/** nota do plano para o exercito: - mordidas - 3x soldados perdidos + metade dos abates */
function nota(r: Resultado): number { return -(r.mordidas + r.moradores) - 3 * r.soldados + (r.abates >> 1) }
