import { CEL, E_HOSPITAL, M_ESTALADOR, T_CIVIL, T_ZUMBI } from './constantes.ts'
import { CampoGrosso } from './grosso.ts'
import { Setores, fecharInfluencia, somarEntidades, zerarInfluencia } from './setores.ts'
import { INF32, distSetores, rolar, type Ordem, type Resultado } from './guerra.ts'
import { NOITE } from './aprendizado.ts'
import { PASSA_ZUMBI, TIME_EXERCITO, type Mundo } from './mundo.ts'

/*
 * COMANDANTE DA HORDA (horda autonoma, contra o jogador do exercito)
 *
 *   A cada 20 s mede o mapa (setores de 96 m), gera planos e testa cada um no jogo de guerra (90 s a
 *   frente, um plano por passo): nao fazer nada, atacar uma das frentes (civis ou zona, cada uma pela
 *   sua rota, ponte inclusive), atacar com finta (parte da horda puxa a tropa para outra frente) e
 *   esperar a noite. Fica com o melhor se ganhar do "nada".
 *   Ordem: a horda das frentes se junta num ponto de reuniao fora do fogo (a vista do jogador) e, com
 *   massa ou ao anoitecer, ataca: uivo no mapa e aviso vago no HUD. A finta tambem uiva.
 *   O zumbi so segue a ordem quando esta ocioso (sem alvo a vista e sem barulho): de perto quem manda
 *   e a regra dele.
 */

const CICLO = 50 // passos (20 s)
/** passos da medida fatiada da influencia (antes do plano) */
const FATIAS = 4
/** passos em que o campo de uma ordem fica pronto (mapa todo: ~1 milhao de nos) */
const JANELA_ORDEM = 8
const RODADAS = 9 // 90 s de jogo de guerra
const MAX_FRENTES = 4
/** o plano so vale se ganhar do "nada" por isto (x16 mordidas equivalentes) */
const MARGEM = 32
/** horda minima para o comandante agir (x16): com pouca horda, espalhar mordendo perto rende mais (medido nas ilhas) */
export const MIN_HORDA = 16 * 150
/** reuniao: ate esta massa juntar (fracao x16 da horda da ordem) ou este tempo */
const MASSA_REUNIAO = 10
const TEMPO_REUNIAO = 100 // passos (40 s)
const TEMPO_ATAQUE = 150 // passos (60 s)
/**
 * predio especial do exercito vale como frente: o jogo de guerra so conta mordidas, entao derrubar a
 * base ou o hospital ganha este bonus por peso (hospital pesquisando 3, pronto 1; base 2), em x16
 */
const BONUS_ESPECIAL = 16 * 24

type Fase = 'livre' | 'reunir' | 'atacar' | 'esperarNoite'
interface Plano { nome: string; principal: number; finta: number; noite: boolean; nota: number; feito: boolean; reuniao: number; setoresP: Uint8Array; setoresF: Uint8Array | null }

export class ComandoHorda {
  readonly st: Setores
  readonly inf
  fase: Fase = 'livre'
  plano: Plano | null = null
  /** ordens ativas: 0 principal, 1 finta */
  readonly campos: CampoGrosso[]
  readonly ativa = [false, false]
  readonly espera = [false, false]
  /** por zumbi: ordem (0/1) e geracao em que recebeu */
  private ordemZ: Int8Array
  private genZ: Uint16Array
  private gen = 1
  private setoresOrdem: (Uint8Array | null)[] = [null, null]
  private inicioFase = 0
  /** avaliacao em curso: candidatos e notas */
  private fila: Plano[] = []
  private base: Resultado | null = null
  private baseNota = 0
  private distCiv: Int32Array
  private readonly n: number
  /** estatistica: planos escolhidos e ondas */
  ondas = 0
  planosEscolhidos: string[] = []

  constructor(m: Mundo, st: Setores, inf: import('./setores.ts').Influencia) {
    this.st = st; this.inf = inf; this.n = st.n
    this.campos = [new CampoGrosso(st.gg), new CampoGrosso(st.gg)]
    this.ordemZ = new Int8Array(m.e.tipo.length).fill(-1)
    this.genZ = new Uint16Array(m.e.tipo.length)
    this.distCiv = new Int32Array(st.n)
  }

  /** campos por slot de entidade (a ordem espacial troca os slots) */
  porEntidade(): { [i: number]: number }[] { return [this.ordemZ, this.genZ] }

  /** um passo: planejar (fatiado) e conduzir as fases da onda */
  passo(m: Mundo): void {
    const f = m.passo % CICLO
    // a medida da influencia vai em FATIAS passos antes do plano (no passo 11 do ciclo)
    const f0 = 11 - FATIAS
    if (f === f0 && this.fila.length === 0 && this.fase === 'livre') { zerarInfluencia(this.inf); this.medindo = m.e.hi }
    if (this.medindo > 0 && f >= f0 && f < 11) {
      const k = f - f0, tam = Math.ceil(this.medindo / FATIAS)
      somarEntidades(m, this.st, this.inf, null, k * tam, Math.min(this.medindo, (k + 1) * tam))
    }
    if (f === 11 && this.medindo > 0) { this.medindo = 0; if (this.fila.length === 0 && this.fase === 'livre') this.iniciarPlano(m) }
    else if (this.fila.length) this.avaliarUm(m)
    this.conduzir(m)
    for (let k = 0; k < 2; k++) if (this.campos[k].calculando) this.campos[k].avancar(this.campos[k].orcamentoPara(JANELA_ORDEM, 20000))
  }

  // ---------- planejamento ----------
  /** slots medidos (o hi do comeco da medida); 0 = sem medida em curso */
  private medindo = 0
  private iniciarPlano(m: Mundo): void {
    const st = this.st, inf = this.inf
    fecharInfluencia(m, st, inf)
    let totalZ = 0
    for (let s = 0; s < this.n; s++) totalZ += inf.zum[s]
    if (totalZ < MIN_HORDA) return
    // frentes: predios especiais do exercito primeiro (por peso), depois setores de mais civis e
    // moradores, separados por 3 setores
    this.especiais = pesosEspeciais(m, st)
    const valor = (s: number) => inf.civ[s] + (inf.mor[s] >> 2)
    const ordem: number[] = []
    for (let s = 0; s < this.n; s++) if (st.area[s] && valor(s) > 16 * 8) ordem.push(s)
    ordem.sort((a, b) => valor(b) - valor(a) || a - b)
    const esp = [...this.especiais.keys()].sort((a, b) => this.especiais.get(b)! - this.especiais.get(a)! || a - b)
    const frentes: number[] = []
    for (const s of [...esp, ...ordem]) {
      if (frentes.some((o) => Math.abs(st.cx[o] - st.cx[s]) < 300 && Math.abs(st.cy[o] - st.cy[s]) < 300)) continue
      frentes.push(s)
      if (frentes.length >= MAX_FRENTES) break
    }
    if (!frentes.length) return
    distSetores(st, ordem.slice(0, 64), this.distCiv)
    const noiteAgora = !!m.mem && m.mem.fase === NOITE
    // horda de cada frente: setores com zumbi que chegam a ela por ate 1,5 km
    const dist = frentes.map((s) => { const d = new Int32Array(this.n); distSetores(st, [s], d, null, 2 * 1500 / CEL); return d })
    const grupo = (k: number): Uint8Array => { const u = new Uint8Array(this.n); for (let s = 0; s < this.n; s++) if (inf.zum[s] > 0 && dist[k][s] < INF32) u[s] = 1; return u }
    this.fila = []
    for (let k = 0; k < frentes.length; k++) this.fila.push({ nome: 'frente' + k, principal: frentes[k], finta: -1, noite: noiteAgora, nota: 0, feito: false, reuniao: -1, setoresP: grupo(k), setoresF: null })
    // finta: a frente 1 puxa a tropa enquanto a 0 recebe o grosso (e vice-versa)
    if (frentes.length >= 2) for (const [a, b] of [[0, 1], [1, 0]]) {
      const gp = grupo(a), gf = new Uint8Array(this.n)
      // os setores mais perto da frente da finta vao para ela
      for (let s = 0; s < this.n; s++) if (gp[s] && dist[b][s] < dist[a][s]) { gf[s] = 1; gp[s] = 0 }
      this.fila.push({ nome: `finta${b}->${a}`, principal: frentes[a], finta: frentes[b], noite: noiteAgora, nota: 0, feito: false, reuniao: -1, setoresP: gp, setoresF: gf })
    }
    // esperar a noite (so de dia, perto do entardecer)
    if (!noiteAgora && m.mem && m.mem.anoitecendo) this.fila.push({ nome: 'noite0', principal: frentes[0], finta: -1, noite: true, nota: 0, feito: false, reuniao: -1, setoresP: grupo(0), setoresF: null })
    this.dists = dist
    this.frentes = frentes
    this.base = null
  }
  private dists: Int32Array[] = []
  private frentes: number[] = []
  /** setor -> peso dos especiais do exercito nele (refeito a cada plano) */
  private especiais = new Map<number, number>()

  private avaliarUm(m: Mundo): void {
    const st = this.st
    if (!this.base) {
      this.base = rolar({ st, inf: this.inf, noite: !!m.mem && m.mem.fase === NOITE, ordens: [], distCiv: this.distCiv, semPonte: null, destinoEsq: null, rodadas: RODADAS, fluxo: 'gotas' })
      this.baseNota = nota(this.base)
      return
    }
    const p = this.fila.find((q) => !q.feito)
    if (p) {
      const ki = this.frentes.indexOf(p.principal), kf = p.finta >= 0 ? this.frentes.indexOf(p.finta) : -1
      const ordens: Ordem[] = [{ dist: this.dists[ki], setores: p.setoresP }]
      if (kf >= 0 && p.setoresF) ordens.push({ dist: this.dists[kf], setores: p.setoresF })
      const r = rolar({ st, inf: this.inf, noite: p.noite, ordens, distCiv: this.distCiv, semPonte: null, destinoEsq: null, rodadas: RODADAS, fluxo: 'gotas' })
      p.nota = nota(r) + BONUS_ESPECIAL * (this.especiais.get(p.principal) ?? 0)
      // esperar a noite custa o tempo de espera (o dia perdido): desconto de 1/4
      if (p.nome.startsWith('noite')) p.nota = Math.floor((p.nota * 3) / 4)
      p.feito = true
      return
    }
    // todos avaliados: escolhe
    let melhor: Plano | null = null
    for (const q of this.fila) if (!melhor || q.nota > melhor.nota) melhor = q
    this.fila = []
    if (!melhor || melhor.nota < this.baseNota + MARGEM) return
    this.aplicar(m, melhor)
  }

  // ---------- ordens ----------
  private aplicar(m: Mundo, p: Plano): void {
    const st = this.st, ki = this.frentes.indexOf(p.principal)
    this.plano = p
    this.planosEscolhidos.push(p.nome)
    this.gen = (this.gen + 1) & 0xffff || 1
    this.setoresOrdem = [p.setoresP, p.setoresF]
    // reuniao: no caminho da frente, ~300 m antes dela, fora do fogo da tropa
    const d = this.dists[ki]
    let reuniao = -1, melhorD = INF32
    for (let s = 0; s < this.n; s++) {
      if (!p.setoresP[s] && d[s] >= INF32) continue
      if (d[s] < 2 * 200 / CEL || d[s] > 2 * 500 / CEL || this.inf.fogoDia[s] > 0) continue
      const alvoD = Math.abs(d[s] - 2 * 300 / CEL)
      if (alvoD < melhorD) { melhorD = alvoD; reuniao = s }
    }
    p.reuniao = reuniao
    if (reuniao >= 0) { this.fase = p.noite && m.mem?.fase !== NOITE ? 'esperarNoite' : 'reunir'; this.ordenar(m, 0, [st.cel[reuniao]], true) }
    else { this.fase = 'atacar'; this.atacar(m) }
    // a finta sai ja: e ela que tem de puxar a tropa
    if (p.finta >= 0 && p.setoresF) { this.ordenar(m, 1, this.alvosDoSetor(m, p.finta), false); this.uivar(m, p.finta, 'Uivos') }
    else this.ativa[1] = false
    this.inicioFase = m.passo
  }

  private conduzir(m: Mundo): void {
    if (this.fase === 'livre' || !this.plano) return
    const p = this.plano, desde = m.passo - this.inicioFase
    if (this.fase === 'reunir' || this.fase === 'esperarNoite') {
      // massa juntou (ou deu o tempo) -> ataca; esperando a noite, so quando escurece
      if (this.fase === 'esperarNoite') { if (m.mem?.fase === NOITE) { this.fase = 'reunir'; this.inicioFase = m.passo } return }
      if (desde >= TEMPO_REUNIAO || (desde % 10 === 0 && this.juntou(m))) this.atacar(m)
      return
    }
    if (this.fase === 'atacar' && desde >= TEMPO_ATAQUE) { this.fase = 'livre'; this.ativa[0] = this.ativa[1] = false; this.plano = null; void p }
  }

  private juntou(m: Mundo): boolean {
    const p = this.plano!
    if (p.reuniao < 0) return true
    const e = m.e, g = m.grade
    let perto = 0, total = 0
    const rx = this.st.cx[p.reuniao], ry = this.st.cy[p.reuniao]
    for (let i = 0; i < e.hi; i++) {
      if (e.tipo[i] !== T_ZUMBI || e.camada[i] >= 0 || this.genZ[i] !== this.gen || this.ordemZ[i] !== 0) continue
      total++
      const dx = e.x[i] - rx, dy = e.y[i] - ry
      if (dx * dx + dy * dy < 120 * 120) perto++
    }
    void g
    return total > 0 && perto * 16 >= total * MASSA_REUNIAO
  }

  private atacar(m: Mundo): void {
    const p = this.plano!
    this.fase = 'atacar'
    this.inicioFase = m.passo
    this.ondas++
    this.ordenar(m, 0, this.alvosDoSetor(m, p.principal), false)
    this.uivar(m, p.principal, 'Uivos')
  }

  /** alvos da ordem: as portas dos especiais do setor, senao civis na rua dele (ate 48), senao a celula */
  private alvosDoSetor(m: Mundo, s: number): number[] {
    const e = m.e, out: number[] = []
    for (const sp of m.especiais) if (m.timeDe(sp.dono) === TIME_EXERCITO) for (const c of m.grade.predios[sp.predio].portas) if (this.st.setor(c) === s) out.push(c)
    if (out.length) return out
    for (let i = 0; i < e.hi && out.length < 48; i++) if (e.tipo[i] === T_CIVIL && e.camada[i] < 0 && m.celDe[i] >= 0 && this.st.setor(m.celDe[i]) === s) out.push(m.celDe[i])
    if (!out.length) out.push(this.st.cel[s])
    return out
  }

  private ordenar(m: Mundo, k: number, celulas: number[], espera: boolean): void {
    const F = Int32Array.from(celulas)
    // so inicia: as fatias vao no passo() (aqui somava duas fatias no mesmo passo: 26 + 17 ms)
    this.campos[k].iniciar(F, null, F.length, 60000, null, null)
    this.ativa[k] = true
    this.espera[k] = espera
    void m
  }

  /** uivo: a horda anuncia a onda (som e circulo no mapa) e o jogador do exercito ouve de que lado */
  private uivar(m: Mundo, s: number, txt: string): void {
    const x = this.st.cx[s], y = this.st.cy[s]
    if (m.eventos.length < 6000) m.eventos.push(5, x, y, 140)
    const W = m.grade.W * CEL, H = m.grade.H * CEL
    const lado = Math.abs(x - W / 2) > Math.abs(y - H / 2) ? (x > W / 2 ? 'a leste' : 'a oeste') : (y > H / 2 ? 'ao norte' : 'ao sul')
    for (const j of m.jogadores) if (j.time === TIME_EXERCITO && j.humano) m.msg(j.id, `${txt} ${lado}: a horda se move`)
  }

  // ---------- leitura pelo zumbi ----------
  /** ordem do zumbi i na celula c (-1 = nenhuma); o zumbi entra na ordem se esta num setor dela */
  ordemDe(i: number, c: number, sub: number): number {
    if (sub === M_ESTALADOR) return -1
    if (this.genZ[i] === this.gen) return this.ordemZ[i]
    this.genZ[i] = this.gen
    let o = -1
    const s = this.st.setor(c)
    if (s >= 0) for (let k = 0; k < 2; k++) if (this.ativa[k] && this.setoresOrdem[k]?.[s]) { o = k; break }
    this.ordemZ[i] = o
    return o
  }

  /** para onde o zumbi da ordem k anda; -2 = chegou e espera (reuniao); -1 = nada a fazer */
  proximo(m: Mundo, k: number, c: number): number {
    const cg = this.campos[k]
    if (!this.ativa[k]) return -1
    const v = cg.valor(c)
    if (v >= 0xffff) return -1
    if (this.espera[k] && v <= 12) return -2
    // versaoFina: memoriza o passo por celula (sem ela cada zumbi da ordem relia os 8 vizinhos)
    return cg.descer(m.grade.tipo, PASSA_ZUMBI, c, m.grade.versao)
  }
}

/** peso de cada setor com especial do exercito: hospital pesquisando 3 (pronto 1), base 2 */
function pesosEspeciais(m: Mundo, st: Setores): Map<number, number> {
  const out = new Map<number, number>()
  for (const sp of m.especiais) {
    if (m.timeDe(sp.dono) !== TIME_EXERCITO) continue
    const pr = m.grade.predios[sp.predio]
    if (!pr.portas.length) continue
    const s = st.setor(pr.portas[0])
    if (s < 0) continue
    const peso = sp.tipo === E_HOSPITAL ? (m.jogadores[sp.dono]?.curaPronta ? 1 : 3) : 2
    out.set(s, (out.get(s) ?? 0) + peso)
  }
  return out
}

/**
 * nota do plano para a horda: mordidas + 3x soldados derrubados - metade dos zumbis perdidos + o avanco
 * rumo ao alvo (um zumbi andando 16 setores vale uma mordida: so desempata quando o alvo passa do horizonte de 90 s)
 */
function nota(r: Resultado): number { return r.mordidas + r.moradores + 3 * r.soldados - (r.zumbisPerdidos >> 1) + (r.avanco >> 10) }
