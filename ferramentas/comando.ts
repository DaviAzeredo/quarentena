/**
 * A/B dos comandantes (planejam no jogo de guerra por setores de 96 m):
 *   node --experimental-strip-types ferramentas/comando.ts [mapa=copacabana] [pop=60000] [minutos=15] [sementes=4]
 * Exercito da IA contra a horda autonoma, mesma semente em 4 modos: nenhum, so horda, so exercito, os dois.
 * Mede infectados, soldados perdidos, zumbis abatidos, ondas da horda, planos do exercito, pontes
 * derrubadas e passo medio. Calibracao: mordidas previstas pelo jogo de guerra (90 s, sem plano) contra
 * as infeccoes reais nos 90 s seguintes.
 */
import { readFileSync } from 'node:fs'
import { Simulacao } from '../src/nucleo/sim.ts'
import { TIME_EXERCITO } from '../src/nucleo/mundo.ts'
import { PASSOS_POR_S } from '../src/nucleo/constantes.ts'

const nomeMapa = process.argv[2] ?? 'copacabana', pop = Number(process.argv[3] ?? 60000), minutos = Number(process.argv[4] ?? 15), nSem = Number(process.argv[5] ?? 4)
const mapa = JSON.parse(readFileSync(new URL(`../public/mapas/${nomeMapa}.json`, import.meta.url), 'utf8'))
const modos: [string, boolean | 'horda' | 'exercito'][] = [['nenhum', false], ['horda', 'horda'], ['exercito', 'exercito'], ['ambos', true]]
const so = process.env.MODO
const tot: Record<string, number[]> = {}
const calib: [number, number][] = [], calibS: [number, number][] = []
const s0 = Number(process.env.S0 ?? 1)
for (let sem = s0; sem < s0 + nSem; sem++) for (const [nome, cmd] of modos) {
  if (so && so !== nome) continue
  const s = new Simulacao(mapa, { semente: sem, populacao: pop, jogadores: [{ time: TIME_EXERCITO, humano: false }], zumbisPorFoco: 10, comandante: cmd })
  const m = s.m
  s.aplicar({ j: 0, k: 'pronto', a: [] })
  const N = Math.round(minutos * 60 * PASSOS_POR_S)
  const infPasso = new Int32Array(N + 2), soldPasso = new Int32Array(N + 2)
  let t = 0
  for (let k = 0; k < N; k++) {
    const a = performance.now(); s.passoMundo(); t += performance.now() - a
    m.eventos.length = 0; m.mensagens.length = 0
    infPasso[m.passo] = m.infectados; soldPasso[m.passo] = m.soldadosPerdidos
    if (m.fase !== 1) break
  }
  const ce = m.cmdExercito
  if (ce && nome === 'exercito') for (const [p, prev, prevS] of ce.previsoes) { const f = Math.min(p + Math.round(90 * PASSOS_POR_S), m.passo); if (f > p) { calib.push([prev, infPasso[f] - infPasso[p]]); calibS.push([prevS, soldPasso[f] - soldPasso[p]]) } }
  const linha = [m.infectados, m.soldadosPerdidos, m.zumbisMortos, m.cmdHorda?.ondas ?? 0, ce?.planosEscolhidos.length ?? 0, ce?.pontesDerrubadas ?? 0, t / Math.max(1, m.passo)]
  console.log(`s${sem} ${nome.padEnd(8)} infectados ${linha[0]} soldadosPerdidos ${linha[1]} abatidos ${linha[2]} ondas ${linha[3]} planosExercito ${linha[4]} (${(ce?.planosEscolhidos ?? []).slice(-6).join(',')}) pontes ${linha[5]} | horda ${(m.cmdHorda?.planosEscolhidos ?? []).slice(-6).join(',')} | passo ${linha[6].toFixed(1)} ms | limpezas ${m.guarnicoes.reduce((a, g) => a + g.limpezas, 0)} abandonadas ${m.guarnicoes.reduce((a, g) => a + g.abortos, 0)}`)
  for (let k = 0; k < linha.length; k++) ((tot[nome] ??= []), (tot[nome][k] = (tot[nome][k] ?? 0) + linha[k] / nSem))
}
console.log('\nMEDIA (infectados, soldadosPerdidos, abatidos, ondas, planosExercito, pontes, ms/passo)')
for (const [k, v] of Object.entries(tot)) console.log(k.padEnd(9), v.map((x) => x.toFixed(1)).join('  '))
function correl(nome: string, calib: [number, number][]): void {
  if (!calib.length) return
  const n = calib.length, mx = calib.reduce((a, c) => a + c[0], 0) / n, my = calib.reduce((a, c) => a + c[1], 0) / n
  let sxy = 0, sxx = 0, syy = 0
  for (const [x, y] of calib) { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; syy += (y - my) ** 2 }
  console.log(`CALIBRACAO ${nome} (exercito): ${n} previsoes, previsto medio ${mx.toFixed(1)} x real medio ${my.toFixed(1)} por 90 s, correlacao ${(sxy / Math.sqrt(sxx * syy || 1)).toFixed(2)}`)
}
if (calib.length) { correl('mordidas', calib); correl('soldados', calibS) }
