import { ORDEM, ordenarZumbis } from '../src/nucleo/ordem.ts'
/**
 * Custo por sistema do passo, com N esquadroes na rua (o celular trava com muitos esquadroes).
 *   node --experimental-strip-types ferramentas/sistemas.ts [mapa=zonasul] [pop=100000] [esquadroes=30] [passos=300]
 * Repete a ordem de Simulacao.passoMundo cronometrando cada parte. Surto normal pelos focos do mapa,
 * mais 40% da populacao virando zumbi se ESTRESSE=1. Mede depois de 60 passos de aquecimento do JIT.
 */
import { readFileSync } from 'node:fs'
import { Simulacao } from '../src/nucleo/sim.ts'
import { TIME_EXERCITO, FASE_COMBATE } from '../src/nucleo/mundo.ts'
import { CEL, DT, RENDA, T_CIVIL, T_SOLDADO, T_VAZIO, T_ZUMBI } from '../src/nucleo/constantes.ts'
import { atualizarCampos, sincronizarGrossa } from '../src/nucleo/campos.ts'
import { passoCivis } from '../src/nucleo/civis.ts'
import { passoZumbis } from '../src/nucleo/zumbis.ts'
import { criarEsquadrao, passoEsquadroes } from '../src/nucleo/esquadroes.ts'
import { passoInteriores } from '../src/nucleo/predios.ts'
import { passoCombate } from '../src/nucleo/combate.ts'
import { passoApoio } from '../src/nucleo/apoio.ts'
import { passoHorda, revelarEmboscadas } from '../src/nucleo/horda.ts'
import { luzDoDia, passoArmadilhas } from '../src/nucleo/armadilhas.ts'
import { iaDefesaPasso } from '../src/nucleo/iaDefesa.ts'
import { passoMoradores } from '../src/nucleo/moradores.ts'
import { HashEspacial } from '../src/nucleo/hash.ts'
import { passoNavios } from '../src/nucleo/navio.ts'
import { passoEspeciais } from '../src/nucleo/especiais.ts'
import { E_BASE, E_HOSPITAL, G_AGUA, G_OBUS } from '../src/nucleo/constantes.ts'

const nome = process.argv[2] ?? 'zonasul', pop = Number(process.argv[3] ?? 100000)
const nEsq = Number(process.argv[4] ?? 30), N = Number(process.argv[5] ?? 300)
const mapa = JSON.parse(readFileSync(new URL(`../public/mapas/${nome}.json`, import.meta.url), 'utf8'))
const s = new Simulacao(mapa, { semente: 1, populacao: pop, jogadores: [{ time: TIME_EXERCITO, humano: true }], zumbisPorFoco: 10 })
const m = s.m, g = m.grade
m.jogadores[0].dinheiro = 1e9
// esquadroes espalhados em celulas de rua numa grade regular
let postos = 0
const passoG = Math.max(8, Math.floor(Math.sqrt((g.W * g.H) / Math.max(1, nEsq))))
for (let cy = passoG >> 1; cy < g.H && postos < nEsq; cy += passoG) for (let cx = passoG >> 1; cx < g.W && postos < nEsq; cx += passoG) {
  const c = m.celulaLivrePerto(cx * CEL + 1.5, cy * CEL + 1.5, (q) => g.tipo[q] === 0, 40)
  if (c < 0) continue
  const antes = m.guarnicoes.length
  s.aplicar({ j: 0, k: 'tropa', a: [g.centroX(c), g.centroY(c)] })
  if (m.guarnicoes.length > antes) postos++
}
// EXTRAS=1: 6 obus nos predios mais altos, 2 navios na agua aberta, 2 bases e 2 hospitais (arvore M4/M5)
if (process.env.EXTRAS === '1') {
  const altos = g.predios.filter((p) => p.portas.length).sort((a, b) => b.andares - a.andares || b.area - a.area)
  for (let k = 0; k < 6; k++) s.aplicar({ j: 0, k: 'guarnicao', a: [altos[k].id, G_OBUS, altos[k].andares] })
  for (let k = 0; k < 2; k++) s.aplicar({ j: 0, k: 'especial', a: [altos[6 + k].id, E_BASE] })
  for (let k = 0; k < 2; k++) s.aplicar({ j: 0, k: 'especial', a: [altos[8 + k].id, E_HOSPITAL] })
  let nv = 0
  for (let c = 0; c < g.tipo.length && nv < 2; c += 997) if (g.tipo[c] === G_AGUA) { const antes = m.navios.length; s.aplicar({ j: 0, k: 'navio', a: [g.centroX(c), g.centroY(c)] }); if (m.navios.length > antes) nv++ }
  console.log('extras: obus', m.guarnicoes.filter((q) => q.tipo === G_OBUS).length, 'navios', m.navios.length, 'especiais', m.especiais.length)
}
s.tick([{ j: 0, k: 'pronto', a: [] }])
if (process.env.ESTRESSE === '1') { for (let i = 0; i < m.e.hi; i++) if (m.e.tipo[i] === T_CIVIL && (i * 2654435761 >>> 0) % 1000 < Number(process.env.FRAC ?? 0.4) * 1000) m.infectar(i, -1); m.contarPopulacao() }
// TODOS=1: os moradores tambem viram zumbi na porta (fim de partida: a horda inteira na rua, quase sem civil)
if (process.env.TODOS === '1') {
  for (const p of g.predios) { const n = m.moradores[p.id]; if (!n || !p.portas.length) continue; m.moradores[p.id] = 0; for (let k = 0; k < n; k++) { const c = p.portas[k % p.portas.length]; m.criarZumbi(g.centroX(c) + m.jitter(k) , g.centroY(c) + m.jitter(k + 7), -1) } }
  m.contarPopulacao()
}
void criarEsquadrao; void FASE_COMBATE

// conta as chamadas do BFS (CALC=1): quantas, quanto tempo, e o limite pedido
const calcStat = { n: 0, ms: 0, porLim: new Map<number, [number, number]>(), pilhas: new Map<string, number>() }
if (process.env.CALC === '1') {
  const orig = m.calc.calcular.bind(m.calc)
  m.calc.calcular = (...a: Parameters<typeof orig>) => { const t0 = performance.now(); orig(...a); const dt = performance.now() - t0; calcStat.n++; calcStat.ms += dt; const l = a[6]; const v = calcStat.porLim.get(l) ?? [0, 0]; v[0]++; v[1] += dt; calcStat.porLim.set(l, v); passoCalls.push(l + ':' + dt.toFixed(1) + (a[9] ? 'e' : '')); if (l >= 1000 && process.env.PILHA) { const q = (new Error().stack ?? '').split(String.fromCharCode(10)).slice(2, 4).map((z) => z.trim().replace(/.*[\/]src[\/]/, '')).join(' < '); const k = l + ' ' + q; calcStat.pilhas.set(k, (calcStat.pilhas.get(k) ?? 0) + 1) } }
}
const passoCalls: string[] = []
if (process.env.PIOR && m.cmdHorda) { const ch = m.cmdHorda as any
  for (const f of ['iniciarPlano', 'avaliarUm', 'conduzir', 'aplicar', 'ordenar']) { const o = ch[f]; ch[f] = (...a: unknown[]) => { const t0 = performance.now(); const r = o.apply(ch, a); const d = performance.now() - t0; if (d > 2) passoCalls.push('ch.' + f + ':' + d.toFixed(1)); return r } }
  for (const [k, cg] of ch.campos.entries()) for (const f of ['avancar', 'iniciar']) { const o = cg[f]; cg[f] = (...a: unknown[]) => { const t0 = performance.now(); const r = o.apply(cg, a); const d = performance.now() - t0; if (d > 2) passoCalls.push('chc' + k + '.' + f + ':' + d.toFixed(1)); return r } }
}
if (process.env.PIOR) for (const [nm, cg] of [['atr', m.cgAtrator], ['per', m.cgPerigo], ['alv', m.cgAlvo], ['gg', m.grossa]] as const) {
  if (!cg) continue
  for (const f of ['avancar', 'iniciar', 'atualizar'] as const) {
    const o = (cg as any)[f]; if (!o) continue
    ;(cg as any)[f] = (...a: unknown[]) => { const t0 = performance.now(); const r = o.apply(cg, a); const d = performance.now() - t0; if (d > 2) passoCalls.push(nm + '.' + f + ':' + d.toFixed(1)); return r }
  }
}
const nomes = ['hash', 'ocup+rec', 'campos', 'moradores', 'civis', 'comandantes', 'zumbis', 'esquadroes', 'interiores', 'armadilhas', 'combate', 'apoio', 'horda', 'iaDefesa', 'contagem']
const soma = new Float64Array(nomes.length), maxs = new Float64Array(nomes.length)
const tot: number[] = []
const t = performance.now.bind(performance)
for (let k = 0; k < N + 60; k++) {
  const p = new Float64Array(nomes.length + 1)
  passoCalls.length = 0
  let a = t(), i0 = 0
  const marca = () => { const b = t(); p[i0++] = b - a; a = b }
  m.passo++
  if (process.env.ORDEM !== '0' && m.passo % ORDEM.cada === 0 && m.nZumbis >= ORDEM.minimo) ordenarZumbis(m)
  const e = m.e, W = g.W, H = g.H, celDe = m.celDe, cam = e.camada, tp = e.tipo, ex = e.x, ey = e.y
  for (let i = 0; i < e.hi; i++) {
    if (tp[i] === T_VAZIO || cam[i] >= 0) { celDe[i] = -1; continue }
    let cx = Math.floor(ex[i] / CEL), cy = Math.floor(ey[i] / CEL)
    if (cx < 0) cx = 0; else if (cx >= W) cx = W - 1
    if (cy < 0) cy = 0; else if (cy >= H) cy = H - 1
    celDe[i] = cy * W + cx
  }
  HashEspacial.construirPar(m.hash, m.hashAlvo, celDe, e.hi, tp, 1 << T_ZUMBI, (1 << T_CIVIL) | (1 << T_SOLDADO)); marca()
  m.contarOcupacao(); m.rec.atualizar(m); if (m.mem) m.mem.atualizar(m, luzDoDia(m)); marca()
  atualizarCampos(m); marca()
  passoMoradores(m); marca()
  passoCivis(m); marca()
  if (m.cmdHorda || m.cmdExercito) { sincronizarGrossa(m); if (m.cmdHorda) m.cmdHorda.passo(m); if (m.cmdExercito) m.cmdExercito.passo(m) }
  marca()
  passoZumbis(m); marca()
  passoEsquadroes(m); marca()
  passoInteriores(m); marca()
  passoArmadilhas(m); marca()
  passoCombate(m); marca()
  passoNavios(m); passoEspeciais(m); passoApoio(m); marca()
  passoHorda(m); if ((m.passo & 1) === 0) revelarEmboscadas(m); marca()
  iaDefesaPasso(m); marca()
  if (m.passo % 5 === 0) { for (const jog of m.jogadores) jog.dinheiro += RENDA.porSegundo * 5 * DT; m.contarPopulacao(); s.checarFim() }
  marca()
  m.eventos.length = 0
  if (k < 60) continue
  if (process.env.CALC === '1' && p[7] > 25) console.log(`  pico esquadroes ${p[7].toFixed(1)} ms: ${passoCalls.join(' ')}`)
  let s2 = 0
  for (let q = 0; q < nomes.length; q++) { soma[q] += p[q]; if (p[q] > maxs[q]) maxs[q] = p[q]; s2 += p[q] }
  tot.push(s2)
  if (process.env.PIOR && s2 > 70) console.log('PIOR', s2.toFixed(0), nomes.map((n, q) => p[q] > 3 ? n + ' ' + p[q].toFixed(0) : '').filter(Boolean).join(' '), passoCalls.join(' '))
}
m.contarPopulacao()
tot.sort((a, b) => a - b)
const med = tot.reduce((a, b) => a + b, 0) / tot.length
console.log(`${nome} pop ${pop}, ${postos} esquadroes, soldados ${m.nSoldados}, zumbis ${m.nZumbis}, civis ${m.nCivis}`)
console.log(`passo: media ${med.toFixed(1)} ms, p95 ${tot[Math.floor(tot.length * 0.95)].toFixed(1)}, max ${tot[tot.length - 1].toFixed(1)}`)
for (let q = 0; q < nomes.length; q++) console.log(`  ${nomes[q].padEnd(12)} media ${(soma[q] / tot.length).toFixed(2).padStart(6)} ms   max ${maxs[q].toFixed(1).padStart(6)}`)
if (process.env.CALC === '1') {
  console.log(`BFS: ${calcStat.n} chamadas, ${calcStat.ms.toFixed(0)} ms no total (${N + 60} passos)`)
  for (const [l, [n, ms]] of [...calcStat.porLim].sort((a, b) => b[1][1] - a[1][1]).slice(0, 8)) console.log(`  limite ${String(l).padStart(5)}: ${n} chamadas, ${(ms / n).toFixed(2)} ms cada`)
}
if (process.env.PILHA) for (const [k, v] of calcStat.pilhas) console.log('   ', v, k)
