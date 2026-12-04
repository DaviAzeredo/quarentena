/** Hash espacial da rua por ordenacao por contagem: reconstruido em O(n + celulas) a cada passo. */
export class HashEspacial {
  readonly inicio: Int32Array // celulas + 1
  itens: Int32Array
  pos: Int32Array
  n = 0
  constructor(celulas: number, cap: number) {
    this.inicio = new Int32Array(celulas + 1)
    this.pos = new Int32Array(celulas)
    this.itens = new Int32Array(cap)
  }
  /** celDe[i] = celula da entidade i ou -1 (fora do hash). mascara: bits (1 << tipo) que entram. */
  construir(celDe: Int32Array, hi: number, tipo?: Uint8Array, mascara = 0xff): void {
    const ini = this.inicio
    ini.fill(0)
    if (tipo) for (let i = 0; i < hi; i++) { if (!((1 << tipo[i]) & mascara)) continue; const c = celDe[i]; if (c >= 0) ini[c + 1]++ }
    else for (let i = 0; i < hi; i++) { const c = celDe[i]; if (c >= 0) ini[c + 1]++ }
    for (let c = 1; c < ini.length; c++) ini[c] += ini[c - 1]
    const pos = this.pos
    pos.set(ini.subarray(0, ini.length - 1))
    if (tipo) for (let i = 0; i < hi; i++) { if (!((1 << tipo[i]) & mascara)) continue; const c = celDe[i]; if (c >= 0) this.itens[pos[c]++] = i }
    else for (let i = 0; i < hi; i++) { const c = celDe[i]; if (c >= 0) this.itens[pos[c]++] = i }
    this.n = ini[ini.length - 1]
  }

  /** constroi dois hashes numa passada so: A recebe mascaraA, B recebe mascaraB */
  static construirPar(A: HashEspacial, B: HashEspacial, celDe: Int32Array, hi: number, tipo: Uint8Array, mascaraA: number, mascaraB: number): void {
    const ia = A.inicio, ib = B.inicio
    ia.fill(0); ib.fill(0)
    for (let i = 0; i < hi; i++) {
      const c = celDe[i]
      if (c < 0) continue
      const bit = 1 << tipo[i]
      if (bit & mascaraA) ia[c + 1]++
      else if (bit & mascaraB) ib[c + 1]++
    }
    const n = ia.length
    for (let c = 1; c < n; c++) { ia[c] += ia[c - 1]; ib[c] += ib[c - 1] }
    const pa = A.pos, pb = B.pos
    pa.set(ia.subarray(0, n - 1)); pb.set(ib.subarray(0, n - 1))
    const xa = A.itens, xb = B.itens
    for (let i = 0; i < hi; i++) {
      const c = celDe[i]
      if (c < 0) continue
      const bit = 1 << tipo[i]
      if (bit & mascaraA) xa[pa[c]++] = i
      else if (bit & mascaraB) xb[pb[c]++] = i
    }
    A.n = ia[n - 1]; B.n = ib[n - 1]
  }
}
