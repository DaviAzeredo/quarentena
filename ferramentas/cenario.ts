/**
 * Cenario real para medir a IA tatica (nao teste de mapa vazio):
 *   node --experimental-strip-types ferramentas/cenario.ts [mapa] [pop] [segundos] [esquadroes] [semente]
 * Mapa de public/mapas (copacabana, zonasul). A defesa da IA monta zona, sniper, torreta, infantaria e
 * morteiro; o script desembarca `esquadroes` de rua (1 na zona, o resto perto dos focos).
 * A cada 30 s: civis, zumbis por tipo (rua/dentro), estado de cada unidade, tiros e abates.
 * APRENDER=0: sem o aprendizado na partida (o mundo de antes, bit a bit).
 */
import { readFileSync } from 'node:fs'
import { Simulacao } from '../src/nucleo/sim.ts'
import { TIME_EXERCITO, TIME_ZUMBI } from '../src/nucleo/mundo.ts'
import { C_CALMO, C_HOLD, C_PANICO, C_SALVO, GUARNICOES, T_CIVIL, T_SOLDADO, T_ZUMBI, MUTACOES } from '../src/nucleo/constantes.ts'
import { NOMES_MODO } from '../src/nucleo/esquadroes.ts'
import { luzDoDia } from '../src/nucleo/armadilhas.ts'
import { totalMoradores } from '../src/nucleo/moradores.ts'

const nomeMapa = process.argv[2] ?? 'copacabana'
const pop = Number(process.argv[3] ?? 60000)
const segundos = Number(process.argv[4] ?? 360)
const nEsq = Number(process.argv[5] ?? 3)
const semente = Number(process.argv[6] ?? 7)
const mapa = JSON.parse(readFileSync(new URL(`../public/mapas/${nomeMapa}.json`, import.meta.url), 'utf8'))
// IA=0: exercito humano parado (sem defesa da IA); POSTOS=foco: sniper, morteiro e torreta nos predios altos perto do 1o foco
const semIA = process.env.IA === '0', postosNoFoco = process.env.POSTOS === 'foco'
// HORDA_IA=1: a horda e um jogador da IA (colonias e poderes, iaHorda.ts), como na partida solo do exercito
const s = new Simulacao(mapa, { semente, populacao: pop, jogadores: process.env.HORDA_IA === '1' ? [{ time: TIME_EXERCITO, humano: semIA }, { time: TIME_ZUMBI, humano: false }] : [{ time: TIME_EXERCITO, humano: semIA }], zumbisPorFoco: 10, aprender: process.env.APRENDER !== '0' })
const m = s.m, e = m.e
m.jogadores[0].dinheiro += 3000 * nEsq
const z0 = m.zonas[0]
let zx = 0, zy = 0
if (z0) { for (let k = 0; k < z0.pts.length; k += 2) { zx += z0.pts[k]; zy += z0.pts[k + 1] } zx /= z0.pts.length / 2; zy /= z0.pts.length / 2 }
const pontos: [number, number][] = []
if (z0) pontos.push([zx + 60, zy])
for (let k = 0; k + 1 < mapa.focos.length && pontos.length < nEsq; k += 2) pontos.push([mapa.focos[k] + 70, mapa.focos[k + 1] + 40])
for (const [x, y] of pontos.slice(0, nEsq)) s.aplicar({ j: 0, k: 'tropa', a: [x, y] })
if (postosNoFoco) {
  const fx = mapa.focos[0], fy = mapa.focos[1], usados = new Set<number>()
  for (const tipo of [1, 2, 3]) {
    let melhor = -1, h = -1
    for (const p of m.grade.predios) {
      if (usados.has(p.id) || !p.portas.length) continue
      const d = Math.sqrt((p.cx - fx) ** 2 + (p.cy - fy) ** 2)
      if (d > 140 || d < 40) continue
      if (p.andares > h) { h = p.andares; melhor = p.id }
    }
    if (melhor < 0) continue
    usados.add(melhor)
    s.aplicar({ j: 0, k: 'guarnicao', a: [melhor, tipo, h] })
  }
}
s.aplicar({ j: 0, k: 'pronto', a: [] })

// infeccoes: onde (rua/dentro) e de quem estava em que estado
const inf = { rua: 0, dentro: 0, panicoRua: 0, soldados: 0 }
const infectarOrig = m.infectar.bind(m)
m.infectar = (i: number, dono: number) => {
  if (e.tipo[i] === T_CIVIL) { if (e.camada[i] >= 0) inf.dentro++; else { inf.rua++; if (e.estado[i] === C_PANICO) inf.panicoRua++ } }
  else if (e.tipo[i] === T_SOLDADO) inf.soldados++
  infectarOrig(i, dono)
}

console.log(`${mapa.nome}: pop ${pop}, ${m.grade.predios.length} predios, ${m.guarnicoes.length} unidades, zona ${z0 ? 'sim' : 'nao'} em (${zx.toFixed(0)},${zy.toFixed(0)})`)
const nomeTipo = (t: number, movel: boolean) => (movel ? 'Esquadrao' : GUARNICOES[t].nome)
let tPassos = 0, nPassos = 0
const posEst = new Map<number, [number, number]>()
function relatorio(): void {
  const civ = { calmo: 0, panico: 0, salvo: 0, dentro: 0 }
  const zr = [0, 0, 0, 0], zd = [0, 0, 0, 0], est = [0, 0, 0, 0, 0, 0]
  for (let i = 0; i < e.hi; i++) {
    const t = e.tipo[i]
    if (t === T_CIVIL) {
      if (e.camada[i] >= 0) civ.dentro++
      else if (e.estado[i] === C_CALMO) civ.calmo++
      else if (e.estado[i] === C_PANICO) civ.panico++
      else if (e.estado[i] === C_SALVO || e.estado[i] === C_HOLD) civ.salvo++
    } else if (t === T_ZUMBI) {
      if (e.camada[i] >= 0) zd[e.sub[i]]++; else { zr[e.sub[i]]++; est[e.estado[i]]++ }
    }
  }
  const tt = m.segundos()
  console.log(`\n== ${Math.floor(tt / 60)}:${String(Math.floor(tt % 60)).padStart(2, '0')}  luz ${luzDoDia(m).toFixed(2)}  passo medio ${(tPassos / Math.max(1, nPassos)).toFixed(1)} ms`)
  console.log(`civis: calmo ${civ.calmo} panico ${civ.panico} salvo ${civ.salvo} dentro ${civ.dentro} emCasa ${totalMoradores(m)} | infectados ${m.infectados} (rua ${inf.rua}, panico ${inf.panicoRua}, dentro ${inf.dentro}) soldados perdidos ${m.soldadosPerdidos}`)
  const ativas = m.guarnicoes.filter((g) => g.ativa)
  console.log(`unidades ativas ${ativas.length} (soldados ${m.nSoldados}) | tiros ${m.guarnicoes.reduce((a, g) => a + g.tiros, 0)} abates das unidades ${m.guarnicoes.reduce((a, g) => a + g.abates, 0)} | luzes ${m.luzes.length} | dinheiro ${Math.floor(m.jogadores[0].dinheiro)}`)
  // estaladores na rua indo para a colonia: quantos, distancia media a porta, quantos parados desde o ultimo relatorio
  let nEst = 0, dEst = 0, presos = 0
  for (let i = 0; i < e.hi; i++) {
    if (e.tipo[i] !== T_ZUMBI || e.sub[i] !== 3 || e.camada[i] >= 0 || e.estado[i] !== 4 || e.alvo[i] < 0) continue
    const p = m.grade.predios[e.alvo[i]], c = p.portas[0]
    nEst++; dEst += Math.sqrt((m.grade.centroX(c) - e.x[i]) ** 2 + (m.grade.centroY(c) - e.y[i]) ** 2)
    const ant = posEst.get(i)
    if (ant && Math.abs(ant[0] - e.x[i]) + Math.abs(ant[1] - e.y[i]) < 3) presos++
    posEst.set(i, [e.x[i], e.y[i]])
  }
  console.log(`estaladores a caminho da colonia: ${nEst}, distancia media ${(dEst / Math.max(1, nEst)).toFixed(0)} m, parados 30 s: ${presos} | mordidas por tipo (comum/baiacu/corredor/estalador) ${m.infPor ? m.infPor.join('/') : '?'}`)
  console.log(`zumbis rua: ${MUTACOES.map((st, k) => st.nome + ' ' + zr[k]).join(', ')} | dentro: ${zd.join('/')} | estados rua vag/cac/cerco/conv/emb/ordem ${est.join('/')} | abatidos ${m.zumbisMortos}`)
  for (const gu of m.guarnicoes) {
    if (!gu.ativa) { console.log(`  #${gu.id} ${nomeTipo(gu.tipo, gu.movel)} PERDIDA tiros ${gu.tiros} abates ${gu.abates}`); continue }
    let x = 0, y = 0, n = 0, dentro = 0
    for (const i of gu.soldados) { x += e.x[i]; y += e.y[i]; n++; if (e.camada[i] >= 0) dentro++ }
    x /= n || 1; y /= n || 1
    const modo = gu.movel ? NOMES_MODO[gu.modo] : 'fixo'
    const dist = gu.movel ? Math.sqrt((gu.dx - x) ** 2 + (gu.dy - y) ** 2).toFixed(0) : '-'
    const extra = gu.movel ? ` nv ${gu.nivel} sinais ${gu.sinais}${gu.escolta ? ' ESCOLTA' : ''}${gu.reabastecer ? ' REPOR' + gu.reabastecer : ''}${gu.limpar ? ' LIMPAR' : ''}` : ` nv ${gu.nivel}`
    console.log(`  #${gu.id} ${nomeTipo(gu.tipo, gu.movel)} ${modo} sold ${n} (dentro ${dentro}) pos (${x.toFixed(0)},${y.toFixed(0)}) dest ${dist} m ameaca ${gu.ameaca} predio ${gu.predio} mun ${gu.municao}/${gu.pentes} tiros ${gu.tiros} abates ${gu.abates}${extra}`)
  }
}
const resumo = process.env.RESUMO === '1'
let tTotal = 0, tMax = 0
const total = Math.round(segundos / 0.4)
for (let k = 1; k <= total; k++) {
  const a = performance.now(); s.passoMundo(); const dt = performance.now() - a; tPassos += dt; nPassos++; tTotal += dt; if (dt > tMax) tMax = dt
  m.eventos.length = 0; m.mensagens.length = 0
  if (k % 75 === 0 && !resumo) { relatorio(); tPassos = 0; nPassos = 0 }
  if (m.fase !== 1) { console.log('FIM:', m.resultado?.motivo); break }
}

{
  let salvos = 0, zr = 0
  for (let i = 0; i < e.hi; i++) { if (e.tipo[i] === T_CIVIL && e.camada[i] < 0 && (e.estado[i] === C_SALVO || e.estado[i] === C_HOLD)) salvos++; if (e.tipo[i] === T_ZUMBI && e.camada[i] < 0) zr++ }
  const postos = m.guarnicoes.filter((g) => !g.movel).map((g) => `${GUARNICOES[g.tipo].nome[0]}:${g.tiros ?? '?'}/${g.abates ?? '?'}`).join(' ')
  let baiacus = 0
  for (let i = 0; i < e.hi; i++) if (e.tipo[i] === T_ZUMBI && e.sub[i] === 1) baiacus++
  console.log(`RESUMO ${nomeMapa} s${semente} postos(tiros/abates) ${postos} | colateral ${m.mortosColateral} | baiacus vivos ${baiacus}`)
  const hz = m.jogadores.find((j) => j.time === TIME_ZUMBI)
  console.log(`RESUMO ${nomeMapa} s${semente} colonias ${m.coloniasH.map((c) => c.tipo).join(',') || '-'} ninhos ${m.ninhos.length} mutacoes IA ${hz ? hz.mutacoes : '-'} armadilhas ${m.armadilhasH.map((a) => a.tipo).join(',') || '-'} biomassa IA ${hz ? Math.floor(hz.biomassa) : '-'} | passo medio total ${(tTotal / Math.max(1, total)).toFixed(1)} ms max ${tMax.toFixed(0)} ms`)
  console.log(`RESUMO ${nomeMapa} s${semente} t${segundos}: infectados ${m.infectados} rua ${inf.rua} panicoRua ${inf.panicoRua} dentro ${inf.dentro} | salvos ${salvos} | abatidos ${m.zumbisMortos} | soldadosPerdidos ${m.soldadosPerdidos} | zumbis ${m.nZumbis} (rua ${zr}) | passo ${(tPassos / Math.max(1, nPassos)).toFixed(1)} ms`)
}
