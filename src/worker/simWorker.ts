/// <reference lib="webworker" />
import { Simulacao } from '../nucleo/sim.ts'
import type { DoWorker, ParaWorker } from '../protocolo.ts'

let sim: Simulacao | null = null
const enviar = (m: DoWorker, tr: Transferable[] = []) => (self as unknown as Worker).postMessage(m, tr)
let msMedia = 0
const livresPos: Int16Array[] = [], livresCor: Uint8Array[] = []

self.onmessage = (ev: MessageEvent<ParaWorker>) => {
  const d = ev.data
  try {
    if (d.tipo === 'iniciar') {
      sim = new Simulacao(d.mapa, d.cfg)
      enviar({ tipo: 'pronto', civis: sim.m.civisIniciais })
      quadro(0)
      return
    }
    if (d.tipo === 'devolve') { if (livresPos.length < 3) { livresPos.push(d.pos); livresCor.push(d.cor) } return }
    if (d.tipo === 'ticks' && sim) {
      let assinatura = 0, assinaturaTick = -1
      for (const t of d.lote) {
        if (t.tick !== sim.m.tick) continue // fora de ordem: ignora (o driver garante a ordem)
        const p0 = sim.m.passo, a = performance.now()
        sim.tick(t.cmds)
        const passos = sim.m.passo - p0
        if (passos > 0) msMedia = msMedia * 0.9 + ((performance.now() - a) / passos) * 0.1
        if (sim.m.tick % 60 === 0) { assinatura = sim.assinatura(); assinaturaTick = sim.m.tick }
      }
      quadro(assinatura, assinaturaTick)
    }
  } catch (err) {
    enviar({ tipo: 'erro', msg: String((err as Error)?.stack ?? err) })
  }
}

function quadro(assinatura: number, assinaturaTick = -1): void {
  if (!sim) return
  const n = sim.m.e.hi
  let pos = livresPos.pop(), cor = livresCor.pop()
  if (!pos || !cor || pos.length < n * 3) { pos = new Int16Array(Math.max(1024, Math.ceil(n * 1.1)) * 3); cor = new Uint8Array(pos.length / 3) }
  sim.escreverPosicoes(pos, cor)
  const origem = sim.m.origem ?? undefined
  sim.m.origem = null
  const eventos = Float32Array.from(sim.m.eventos)
  sim.m.eventos.length = 0
  enviar({
    tipo: 'quadro', tick: sim.m.tick, n, pos, cor, eventos, hud: sim.hud(), estruturas: sim.estruturas(),
    aeronaves: sim.aeronaves(), assinatura, assinaturaTick, msPasso: msMedia, origem,
  }, origem ? [pos.buffer, cor.buffer, eventos.buffer, origem.buffer] : [pos.buffer, cor.buffer, eventos.buffer])
}
