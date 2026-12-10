/**
 * RESOLUCAO DINAMICA E NIVEL DE DETALHE (ideia da Republica, codigo proprio). Alvo: 60 q/s.
 *
 *   densidade   pixel ratio do canvas: teto min(dpr, 1,5) no PC e 1,25 no celular (tela de 3x
 *               a 1,25 ja e nitida no jogo de pontos; 2-3x era o maior gasto de placa).
 *               Media de 90 quadros acima de 20 ms (perdeu vsync em ~1 de cada 5) desce 0,25.
 *               Sobe so com folga de verdade: intervalo no vsync E trabalho do laco curto
 *               (com vsync o intervalo fica em 16,7 ms mesmo com sobra; so ele nao basta).
 *               Cada queda dobra a espera antes de tentar subir de novo (sem serrote).
 *               Pico acima de 100 ms (aba voltando, montar o mapa) fica fora da conta; quatro
 *               seguidos sao ritmo da placa (entram como 100 ms).
 *   nivel       2 alto, 1 medio, 0 baixo. So cai quando a densidade ja esta no piso;
 *               sobe antes da densidade. Cada nivel corta arvore, alcance de janela e brilho.
 *   mexendo     camera em movimento numa vista lenta: desenha com no maximo 1,0 (celular) ou
 *               1,25 (PC) e volta a nitidez ao parar. Quadro rapido mexendo nunca devolve densidade.
 *
 * ?densidade=N fixa o teto e ?nivel=N fixa o nivel (diagnostico / comparar).
 */
export const TETO_PC = 1.5
export const TETO_CELULAR = 1.25
const DESCE_MS = 20
const SOBE_MS = 17.4
/** trabalho medio do laco (ms) abaixo do qual da para subir */
const SOBE_TRABALHO_MS = 6
const LENTA_MS = 18

export class Qualidade {
  readonly densidadeMax: number
  readonly densidadeMin: number
  readonly celular: boolean
  densidade: number
  nivel = 2
  private fixo = -1
  private janelaMs = 0
  private janelaTrab = 0
  private janelaN = 0
  private mexendo = false
  private lenta = false
  /** mudou e precisa aplicar antes do proximo desenho */
  pendente = true
  private lentos = 0
  /** janelas a esperar antes de subir (dobra a cada queda) */
  private espera = 0
  private quedas = 0

  constructor(dpr: number, celular = false, busca: string = globalThis.location?.search ?? '') {
    const q = new URLSearchParams(busca)
    this.celular = celular
    this.densidadeMax = Math.min(dpr || 1, Number(q.get('densidade')) || (celular ? TETO_CELULAR : TETO_PC))
    this.densidadeMin = Math.min(1, this.densidadeMax)
    this.densidade = this.densidadeMax
    if (q.has('nivel')) { this.fixo = Math.max(0, Math.min(2, Number(q.get('nivel')) | 0)); this.nivel = this.fixo }
  }

  get densidadeAtual(): number {
    return this.mexendo && this.lenta ? Math.min(this.densidade, this.celular ? 1 : 1.25) : this.densidade
  }

  mexer(m: boolean): void {
    if (m === this.mexendo) return
    const antes = this.densidadeAtual
    this.mexendo = m
    this.janelaMs = 0; this.janelaTrab = 0; this.janelaN = 0
    if (this.densidadeAtual !== antes) this.pendente = true
  }

  /** ms: tempo entre dois quadros seguidos; trabalho: ms do laco (camera ate o render devolver) */
  registrar(ms: number, trabalho = 0): void {
    // um pico isolado (aba voltando, montar o mapa) fica fora; quatro seguidos sao o ritmo da placa
    // (um celular preso abaixo de 10 q/s nunca descia quando todo quadro lento era descartado)
    if (ms > 100) { if (++this.lentos < 4) return; ms = 100 } else this.lentos = 0
    this.janelaMs += ms
    this.janelaTrab += trabalho
    if (++this.janelaN < (this.mexendo ? 20 : 90)) return
    const media = this.janelaMs / this.janelaN, trab = this.janelaTrab / this.janelaN
    this.janelaMs = 0; this.janelaTrab = 0; this.janelaN = 0
    const antes = this.densidadeAtual, nivelAntes = this.nivel
    if (media > LENTA_MS) this.lenta = true
    if (this.mexendo) { if (this.densidadeAtual !== antes) this.pendente = true; return }
    if (media < 17.2) this.lenta = false
    if (this.espera > 0) this.espera--
    if (media > DESCE_MS) {
      if (this.densidade > this.densidadeMin) this.densidade = Math.max(this.densidadeMin, this.densidade - 0.25)
      else if (this.fixo < 0 && this.nivel > 0) this.nivel--
      this.quedas = Math.min(4, this.quedas + 1)
      this.espera = 1 << this.quedas
    } else if (media < SOBE_MS && trab < SOBE_TRABALHO_MS && this.espera === 0) {
      if (this.fixo < 0 && this.nivel < 2) this.nivel++
      else if (this.densidade < this.densidadeMax) this.densidade = Math.min(this.densidadeMax, this.densidade + 0.25)
    }
    if (this.densidadeAtual !== antes || this.nivel !== nivelAntes) this.pendente = true
  }
}
