/**
 * Hash espacial da rua por listas encadeadas: cabeca[celula] -> entidade, prox[entidade] -> proxima.
 * Construir custa O(entidades): so as celulas tocadas no passo anterior sao zeradas.
 * (A versao por contagem varria as ~600 mil celulas do mapa duas vezes por passo.)
 * Ordem dentro da celula: indice crescente (insercao de tras para frente), deterministica.
 */
export class HashEspacial {
  readonly cabeca: Int32Array
  prox: Int32Array
  private tocadas: Int32Array
  private nTocadas = 0
  n = 0
  constructor(celulas: number, cap: number) {
    this.cabeca = new Int32Array(celulas).fill(-1)
    this.prox = new Int32Array(cap)
    this.tocadas = new Int32Array(cap)
  }

  private limpar(): void {
    const cab = this.cabeca, t = this.tocadas
    for (let k = 0; k < this.nTocadas; k++) cab[t[k]] = -1
    this.nTocadas = 0
    this.n = 0
  }

  private inserir(i: number, c: number): void {
    const cab = this.cabeca
    if (cab[c] < 0) this.tocadas[this.nTocadas++] = c
    this.prox[i] = cab[c]
    cab[c] = i
    this.n++
  }

  /** celDe[i] = celula da entidade i ou -1 (fora do hash). mascara: bits (1 << tipo) que entram. */
  construir(celDe: Int32Array, hi: number, tipo?: Uint8Array, mascara = 0xff): void {
    this.limpar()
    for (let i = hi - 1; i >= 0; i--) {
      const c = celDe[i]
      if (c < 0 || (tipo && !((1 << tipo[i]) & mascara))) continue
      this.inserir(i, c)
    }
  }

  /** constroi dois hashes numa passada so: A recebe mascaraA, B recebe mascaraB */
  static construirPar(A: HashEspacial, B: HashEspacial, celDe: Int32Array, hi: number, tipo: Uint8Array, mascaraA: number, mascaraB: number): void {
    A.limpar(); B.limpar()
    for (let i = hi - 1; i >= 0; i--) {
      const c = celDe[i]
      if (c < 0) continue
      const bit = 1 << tipo[i]
      if (bit & mascaraA) A.inserir(i, c)
      else if (bit & mascaraB) B.inserir(i, c)
    }
  }
}
