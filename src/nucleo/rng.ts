/** sfc32: rapido, 128 bits de estado, so operacoes inteiras de 32 bits. Deterministico em qualquer motor. */
export class Rng {
  a: number; b: number; c: number; d: number
  constructor(semente: number) {
    this.a = 0x9e3779b9; this.b = 0x243f6a88; this.c = 0xb7e15162; this.d = semente | 0
    for (let i = 0; i < 15; i++) this.u32()
  }
  u32(): number {
    const t = (((this.a + this.b) | 0) + this.d) | 0
    this.d = (this.d + 1) | 0
    this.a = this.b ^ (this.b >>> 9)
    this.b = (this.c + (this.c << 3)) | 0
    this.c = (this.c << 21) | (this.c >>> 11)
    this.c = (this.c + t) | 0
    return t >>> 0
  }
  /** [0,1) */
  f(): number { return this.u32() / 4294967296 }
  /** inteiro em [0,n) */
  i(n: number): number { return Math.floor(this.f() * n) }
  entre(a: number, b: number): number { return a + (b - a) * this.f() }
  estado(): number[] { return [this.a, this.b, this.c, this.d] }
}

/** hash inteiro de 32 bits (para sementes derivadas por id) */
export function mistura(x: number): number {
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d)
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b)
  return (x ^ (x >>> 16)) >>> 0
}
