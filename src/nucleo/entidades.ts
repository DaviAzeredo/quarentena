import { T_VAZIO } from './constantes.ts'

/** Entidades em estrutura de arrays (SoA). Indice = slot estavel enquanto viva. */
export class Entidades {
  readonly cap: number
  readonly x: Float32Array; readonly y: Float32Array; readonly z: Float32Array
  readonly vx: Float32Array; readonly vy: Float32Array
  readonly tipo: Uint8Array; readonly sub: Uint8Array; readonly estado: Uint8Array
  readonly dono: Int8Array
  readonly hp: Int16Array
  readonly camada: Int32Array // -1 rua; >= 0 id do predio
  readonly andar: Int16Array
  readonly degrau: Int8Array // 0 na laje; 1..18 na escada de `andar` para `andar+1`
  readonly passo: Float32Array // progresso ate o proximo degrau
  readonly alvo: Int32Array // andar alvo / guarnicao / hold
  readonly timer: Int16Array
  readonly folego: Uint8Array
  readonly mira: Int32Array // alvo atual do soldado
  /** zumbi curando: passo em que vira civil (0 = nao) e a geracao da cura (contagio) */
  readonly curaAte: Int32Array
  readonly curaGer: Uint8Array
  private livres: Int32Array
  private nLivres = 0
  hi = 0 // maior slot usado + 1
  vivos = 0

  constructor(cap: number) {
    this.cap = cap
    this.x = new Float32Array(cap); this.y = new Float32Array(cap); this.z = new Float32Array(cap)
    this.vx = new Float32Array(cap); this.vy = new Float32Array(cap)
    this.tipo = new Uint8Array(cap); this.sub = new Uint8Array(cap); this.estado = new Uint8Array(cap)
    this.dono = new Int8Array(cap)
    this.hp = new Int16Array(cap)
    this.camada = new Int32Array(cap).fill(-1)
    this.andar = new Int16Array(cap)
    this.degrau = new Int8Array(cap)
    this.passo = new Float32Array(cap)
    this.alvo = new Int32Array(cap)
    this.timer = new Int16Array(cap)
    this.folego = new Uint8Array(cap)
    this.mira = new Int32Array(cap).fill(-1)
    this.curaAte = new Int32Array(cap); this.curaGer = new Uint8Array(cap)
    this.livres = new Int32Array(cap)
  }

  /** menor slot livre primeiro: deterministico e compacto */
  criar(tipo: number, x: number, y: number): number {
    let i: number
    if (this.nLivres > 0) i = this.livres[--this.nLivres]
    else if (this.hi < this.cap) i = this.hi++
    else return -1
    this.tipo[i] = tipo; this.sub[i] = 0; this.estado[i] = 0; this.dono[i] = -1
    this.x[i] = x; this.y[i] = y; this.z[i] = 0; this.vx[i] = 0; this.vy[i] = 0
    this.hp[i] = 1; this.camada[i] = -1; this.andar[i] = 0; this.degrau[i] = 0; this.passo[i] = 0
    this.alvo[i] = -1; this.timer[i] = 0; this.folego[i] = 0; this.mira[i] = -1
    this.curaAte[i] = 0; this.curaGer[i] = 0
    this.vivos++
    return i
  }

  /** todos os campos por slot (a ordem espacial troca os slots de lugar em todos juntos) */
  campos(): { [i: number]: number }[] {
    return [this.x, this.y, this.z, this.vx, this.vy, this.tipo, this.sub, this.estado, this.dono, this.hp, this.camada, this.andar,
      this.degrau, this.passo, this.alvo, this.timer, this.folego, this.mira, this.curaAte, this.curaGer]
  }

  remover(i: number): void {
    if (this.tipo[i] === T_VAZIO) return
    this.tipo[i] = T_VAZIO
    this.livres[this.nLivres++] = i
    this.vivos--
  }
}
