import type { Comando } from '../nucleo/sim.ts'

export interface Lote { tick: number; cmds: Comando[] }

/**
 * Relogio do lockstep. Quem tem relogio (solo ou host) carimba os comandos no proximo tick
 * e solta um lote a cada 100 ms. O host tambem manda o lote para os pares.
 * Contrapressao: se o worker local ficou mais de 4 ticks para tras, ou o par mais lento
 * mais de 12 (1,2 s, com folga para a latencia), o relogio espera: ninguem fica para tras.
 */
export class Relogio {
  tick = 0
  processado = 0
  private fila: Comando[] = []
  private ultimo = 0
  private timer = 0
  pausado = false
  /** host: tick processado pelo par mais lento (rede). O relogio espera por ele. */
  limitePares: () => number = () => Infinity
  private aoLote: (l: Lote) => void
  constructor(aoLote: (l: Lote) => void) { this.aoLote = aoLote }

  enfileirar(c: Comando): void { this.fila.push(c) }

  iniciar(): void {
    this.ultimo = performance.now()
    const laco = () => {
      const agora = performance.now()
      let n = Math.min(3, Math.floor((agora - this.ultimo) / 100))
      if (n > 0) this.ultimo += n * 100
      if (agora - this.ultimo > 1000) this.ultimo = agora
      while (n-- > 0 && !this.pausado && this.tick - this.processado <= 4 && this.tick - this.limitePares() <= 12) {
        const l = { tick: this.tick, cmds: this.fila.splice(0) }
        this.tick++
        this.aoLote(l)
      }
    }
    this.timer = window.setInterval(laco, 25)
  }
  parar(): void { clearInterval(this.timer) }
}
