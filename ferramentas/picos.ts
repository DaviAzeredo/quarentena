/**
 * Picos de passo (travadas): conta passos acima de 60 e de 100 ms depois do aquecimento do JIT.
 *   node --experimental-strip-types ferramentas/picos.ts [mapa=zonasul] [pop=50000] [passos=900]
 * Padrao: estresse (40% da populacao vira zumbi no inicio, espalhado). SURTO=1: surto normal a
 * partir dos focos do mapa (10 por foco), como numa partida.
 * Pico de 100-500 ms costuma ser desotimizacao do V8 numa funcao gigante (ramo raro rodando pela
 * primeira vez): confira com --trace-deopt. Rode varias vezes: o tempo do JIT varia entre rodadas.
 */
import { readFileSync } from 'node:fs'
import { Simulacao } from '../src/nucleo/sim.ts'
import { TIME_EXERCITO } from '../src/nucleo/mundo.ts'

const nome = process.argv[2] ?? 'zonasul', pop = Number(process.argv[3] ?? 50000), N = Number(process.argv[4] ?? 900)
const mapa = JSON.parse(readFileSync(new URL(`../public/mapas/${nome}.json`, import.meta.url), 'utf8'))
const s = new Simulacao(mapa, { semente: 1, populacao: pop, jogadores: [{ time: TIME_EXERCITO, humano: false }], zumbisPorFoco: process.env.SURTO === '1' ? 10 : 300, aprender: process.env.APRENDER !== '0', comandante: process.env.COMANDANTE === '0' ? false : undefined })
const m = s.m
s.tick([{ j: 0, k: 'pronto', a: [] }])
if (process.env.SURTO !== '1') for (let i = 0; i < m.e.hi; i++) if (m.e.tipo[i] === 1 && (i * 2654435761 >>> 0) % 1000 < 400) m.infectar(i, -1)
m.contarPopulacao()
const t: number[] = [], picos: string[] = []
for (let k = 0; k < N; k++) {
  const a = performance.now(); s.passoMundo(); const ms = performance.now() - a
  m.eventos.length = 0
  if (m.passo <= 60) continue // aquecimento do JIT
  t.push(ms)
  if (ms > 60) picos.push(m.passo + ':' + Math.round(ms))
}
t.sort((a, b) => b - a)
console.log(`${nome} ${pop}: passo medio ${(t.reduce((a, b) => a + b, 0) / t.length).toFixed(1)} ms, max ${t[0].toFixed(0)}, >60 ms ${t.filter((v) => v > 60).length}, >100 ms ${t.filter((v) => v > 100).length}`)
console.log('picos (passo:ms):', picos.join(' ') || '-')
