/**
 * RESOLUCAO DINAMICA E NIVEL DE DETALHE (ideia da Republica, codigo proprio).
 *
 *   densidade   pixel ratio do canvas: ate 2 (celular 3x esticava pixel em 2x2 a 1,5).
 *               Media de 90 quadros acima de 30 ms desce 0,25; abaixo de 21 ms sobe.
 *               A faixa entre os dois segura a oscilacao. Pico acima de 100 ms (aba
 *               voltando, montar o mapa) nao e ritmo da placa: fica fora da conta; quatro
 *               seguidos sao (entram como 100 ms).
 *   nivel       2 alto, 1 medio, 0 baixo. So cai quando a densidade ja esta no piso;
 *               sobe antes da densidade. Cada nivel corta arvore, alcance de janela e brilho.
 *   mexendo     camera em movimento numa vista lenta: desenha com no maximo 1,25 e
 *               volta a nitidez ao parar. Quadro rapido mexendo nunca devolve densidade.
 *
 * ?densidade=N fixa o teto e ?nivel=N fixa o nivel (diagnostico / comparar).
 */
const DENSIDADE_MEXENDO = 1.25
const DESCE_MS = 30
const SOBE_MS = 21
const LENTA_MS = 20.5

export class Qualidade {
  readonly densidadeMax: number
  readonly densidadeMin: number
  densidade: number
  nivel = 2
  private fixo = -1
  private janelaMs = 0
  private janelaN = 0
  private mexendo = false
  private lenta = false
  /** mudou e precisa aplicar antes do proximo desenho */
  pendente = true
  private lentos = 0

  constructor(dpr: number, celular = false) {
    const q = new URLSearchParams(location.search)
    this.densidadeMax = Math.min(dpr || 1, Number(q.get('densidade')) || 2)
    this.densidadeMin = Math.min(1, this.densidadeMax)
    // celular comeca no meio (1,5) e sobe se aguentar: comecar no topo era o mais pesado possivel
    this.densidade = celular ? Math.min(this.densidadeMax, 1.5) : this.densidadeMax
    if (q.has('nivel')) { this.fixo = Math.max(0, Math.min(2, Number(q.get('nivel')) | 0)); this.nivel = this.fixo }
  }

  get densidadeAtual(): number {
    return this.mexendo && this.lenta ? Math.min(this.densidade, DENSIDADE_MEXENDO) : this.densidade
  }

  mexer(m: boolean): void {
    if (m === this.mexendo) return
    const antes = this.densidadeAtual
    this.mexendo = m
    this.janelaMs = 0; this.janelaN = 0
    if (this.densidadeAtual !== antes) this.pendente = true
  }

  /** tempo entre dois quadros seguidos (ms) */
  registrar(ms: number): void {
    // um pico isolado (aba voltando, montar o mapa) fica fora; quatro seguidos sao o ritmo da placa
    // (um celular preso abaixo de 10 q/s nunca descia quando todo quadro lento era descartado)
    if (ms > 100) { if (++this.lentos < 4) return; ms = 100 } else this.lentos = 0
    this.janelaMs += ms
    if (++this.janelaN < (this.mexendo ? 20 : 90)) return
    const media = this.janelaMs / this.janelaN
    this.janelaMs = 0; this.janelaN = 0
    const antes = this.densidadeAtual, nivelAntes = this.nivel
    if (media > LENTA_MS) this.lenta = true
    if (this.mexendo) { if (this.densidadeAtual !== antes) this.pendente = true; return }
    if (media < 18.5) this.lenta = false
    if (media > DESCE_MS) {
      if (this.densidade > this.densidadeMin) this.densidade = Math.max(this.densidadeMin, this.densidade - 0.25)
      else if (this.fixo < 0 && this.nivel > 0) this.nivel--
    } else if (media < SOBE_MS) {
      if (this.fixo < 0 && this.nivel < 2) this.nivel++
      else if (this.densidade < this.densidadeMax) this.densidade = Math.min(this.densidadeMax, this.densidade + 0.25)
    }
    if (this.densidadeAtual !== antes || this.nivel !== nivelAntes) this.pendente = true
  }
}
