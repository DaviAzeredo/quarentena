import type { Comando, EstruturasSnapshot, Hud } from './nucleo/sim.ts'
import type { ConfigPartida } from './nucleo/mundo.ts'
import type { MapaCompacto } from './nucleo/mapa.ts'

/** main -> worker */
export type ParaWorker =
  | { tipo: 'iniciar'; mapa: MapaCompacto; cfg: ConfigPartida }
  | { tipo: 'ticks'; lote: { tick: number; cmds: Comando[] }[] }
  | { tipo: 'devolve'; pos: Int16Array; cor: Uint8Array } // buffers voltam para reuso (sem lixo)

/** worker -> main */
export interface Quadro {
  tipo: 'quadro'
  tick: number
  n: number
  pos: Int16Array // x*4, y*4, z*4
  cor: Uint8Array
  /** ordem espacial: origem[slot] = slot de quem esta ali no quadro anterior (so quando mudou) */
  origem?: Int32Array
  eventos: Float32Array
  hud: Hud
  estruturas: EstruturasSnapshot | null
  aeronaves: number[]
  assinatura: number // so a cada 60 ticks (senao 0)
  assinaturaTick: number
  msPasso: number // custo medio do passo do mundo
}
export type DoWorker = Quadro | { tipo: 'pronto'; civis: number } | { tipo: 'erro'; msg: string }
