/**
 * Perf headless do nucleo. Meta (plano): <= 15 ms por passo no notebook com 100k entidades,
 * que vira <= 60 ms no celular de referencia (CPU ~4x mais lenta). Fator x4 declarado, nao medido.
 */
import { gerarCidade } from '../src/nucleo/mapa.ts'
import { Simulacao } from '../src/nucleo/sim.ts'
import { TIME_EXERCITO } from '../src/nucleo/mundo.ts'
import { atualizarCampos } from '../src/nucleo/campos.ts'
import { readFileSync, existsSync } from 'node:fs'

const pop = Number(process.argv[2] ?? 100000)
const arqMapa = process.argv[3]
const mapa = arqMapa && existsSync(arqMapa) ? JSON.parse(readFileSync(arqMapa, 'utf8')) : gerarCidade(7, 1500, 1500)
const s = new Simulacao(mapa, { semente: 1, populacao: pop, jogadores: [{ time: TIME_EXERCITO, humano: false }], zumbisPorFoco: 300 })
const m = s.m
console.log('mapa        :', mapa.nome, mapa.largura + 'x' + mapa.altura, 'm; grade', m.W + 'x' + m.H, '=', m.W * m.H, 'celulas;', m.grade.predios.length, 'predios')
console.log('entidades   :', m.e.vivos)
s.tick([{ j: 0, k: 'pronto', a: [] }])
const fracZ = Number(process.argv[4] ?? 0.4)
for (let i = 0; i < m.e.hi; i++) if (m.e.tipo[i] === 1 && (i * 2654435761 >>> 0) % 1000 < fracZ * 1000) m.infectar(i, -1)
m.contarPopulacao()
console.log('surto pesado:', (fracZ * 100).toFixed(0) + '% viram zumbi no inicio')
// aquecimento: surto se espalha
for (let k = 0; k < 600; k++) s.passoMundo()
m.contarPopulacao()
console.log('apos 60 s   : civis', m.nCivis, 'zumbis', m.nZumbis, 'soldados', m.nSoldados, 'interiores', m.interiores.filter(Boolean).length)

const t0 = performance.now(); for (let k = 0; k < 20; k++) atualizarCampos(m, true); const tc = (performance.now() - t0) / 20 / 4
const N = 300
const amostras: number[] = []
for (let k = 0; k < N; k++) { const a = performance.now(); s.passoMundo(); amostras.push(performance.now() - a) }
amostras.sort((a, b) => a - b)
const media = amostras.reduce((a, b) => a + b, 0) / N
m.contarPopulacao()
console.log('final       : civis', m.nCivis, 'zumbis', m.nZumbis, 'dentro de predios', m.ocInicio[m.ocInicio.length - 1])
console.log('campo (1x)  :', tc.toFixed(2), 'ms')
console.log('passo media :', media.toFixed(2), 'ms   p50', amostras[N >> 1].toFixed(2), '  p95', amostras[Math.floor(N * 0.95)].toFixed(2), '  max', amostras[N - 1].toFixed(2))
console.log('celular x4  :', (media * 4).toFixed(1), 'ms  (orcamento 60 ms a 10 Hz)')
console.log('META <= 15ms:', media <= 15 ? 'sim' : 'NAO')
