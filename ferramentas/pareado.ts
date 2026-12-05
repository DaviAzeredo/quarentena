/**
 * Medicao pareada das decisoes do comandante do exercito (o que o plano muda de verdade):
 *   node --experimental-strip-types ferramentas/pareado.ts [mapa=copacabana] [pop=60000] [minutos=12] [semente=1] [amostras=6]
 * 1) uma partida-sombra: o comandante planeja e registra as decisoes, sem aplicar;
 * 2) para cada decisao amostrada, a mesma partida (mesma semente) que aplica so a partir dela.
 * Ate a decisao as duas sao identicas (deterministico): a diferenca nos 90 s e 180 s seguintes e o
 * efeito daquela decisao. Sai por decisao: plano, ganho previsto, delta de mordidas e de soldados.
 */
import { readFileSync } from 'node:fs'
import { Simulacao } from '../src/nucleo/sim.ts'
import { TIME_EXERCITO } from '../src/nucleo/mundo.ts'
import { PASSOS_POR_S } from '../src/nucleo/constantes.ts'

const nomeMapa = process.argv[2] ?? 'copacabana', pop = Number(process.argv[3] ?? 60000), minutos = Number(process.argv[4] ?? 12), sem = Number(process.argv[5] ?? 1), amostras = Number(process.argv[6] ?? 6)
const mapa = JSON.parse(readFileSync(new URL(`../public/mapas/${nomeMapa}.json`, import.meta.url), 'utf8'))
const H90 = Math.round(90 * PASSOS_POR_S), H180 = 2 * H90
function partida(desde: number, ate: number): { inf: Int32Array; sold: Int32Array; s: Simulacao } {
  const s = new Simulacao(mapa, { semente: sem, populacao: pop, jogadores: [{ time: TIME_EXERCITO, humano: false }], zumbisPorFoco: Number(process.env.FOCO ?? 10), comandante: true })
  const m = s.m
  m.cmdExercito!.aplicarDesde = desde
  s.aplicar({ j: 0, k: 'pronto', a: [] })
  const inf = new Int32Array(ate + 2), sold = new Int32Array(ate + 2)
  while (m.passo < ate && m.fase === 1) { s.passoMundo(); m.eventos.length = 0; m.mensagens.length = 0; inf[m.passo] = m.infectados; sold[m.passo] = m.soldadosPerdidos }
  return { inf, sold, s }
}
const fim = Math.round(minutos * 60 * PASSOS_POR_S)
const sombra = partida(1e9, fim)
const dec = sombra.s.m.cmdExercito!.decisoes.filter((d) => d.passo + H180 <= fim)
const passo = Math.max(1, Math.floor(dec.length / amostras))
const escolhidas = dec.filter((_, k) => k % passo === 0).slice(0, amostras)
console.log(`${nomeMapa} s${sem}: ${dec.length} decisoes na sombra (${[...new Set(dec.map((d) => d.nome))].join(',')}), medindo ${escolhidas.length}`)
for (const d of escolhidas) {
  const ap = partida(d.passo, d.passo + H180)
  const a = ap.s.m.cmdExercito!.decisoes.find((x) => x.passo === d.passo)
  const dI90 = (ap.inf[d.passo + H90] - ap.inf[d.passo]) - (sombra.inf[d.passo + H90] - sombra.inf[d.passo])
  const dI180 = (ap.inf[d.passo + H180] - ap.inf[d.passo]) - (sombra.inf[d.passo + H180] - sombra.inf[d.passo])
  const dS180 = (ap.sold[d.passo + H180] - ap.sold[d.passo]) - (sombra.sold[d.passo + H180] - sombra.sold[d.passo])
  console.log(`DEC s${sem} passo ${d.passo} ${d.nome.padEnd(8)} ganhoPrev ${(d.ganho / 16).toFixed(1)} soldPrev ${((d.prevSold - d.baseSold) / 16).toFixed(1)} | real: dMordidas90 ${dI90} dMordidas180 ${dI180} dSoldados180 ${dS180} ${a?.aplicada ? '' : '(NAO APLICOU)'}`)
}
