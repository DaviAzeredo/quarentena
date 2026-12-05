/**
 * Prova do aprendizado na partida (A/B pareado: mesma semente com APRENDER=0 e APRENDER=1):
 *   node --experimental-strip-types ferramentas/aprende.ts [horda|exercito] [mapa] [pop] [minutos] [semente] [troca_min]
 *
 * horda    exercito humano parado: sniper, morteiro, torreta e 2 infantarias nos predios altos perto do
 *          foco A (zona de morte). Na `troca` (min) reembolsa tudo e monta igual perto do foco B.
 *          A cada 5 min: abates dentro da zona de morte, mordidas, zumbis perto dela, blocos letais por
 *          fase e a distancia do centro deles a zona de morte atual, fatores de mutacao e bote.
 * exercito exercito da IA contra um robo zumbi de script (FOCO=400 zumbis no foco inicial): novoFoco perto do ponto Q sempre que a recarga
 *          deixa, corredor a noite e baiacu de dia perto de Q, grito na zona a noite. Na `troca` Q muda.
 *          Mede quanto um esquadrao leva para chegar a 50 m de cada foco novo, holofotes, perdas por fase
 *          e a postura noturna aprendida.
 */
import { readFileSync } from 'node:fs'
import { Simulacao } from '../src/nucleo/sim.ts'
import { TIME_EXERCITO, TIME_ZUMBI } from '../src/nucleo/mundo.ts'
import { A_HOLOFOTE, G_ATIRADOR, G_INFANTARIA, G_METRALHADORA, G_MORTEIRO, M_BAIACU, M_CORREDOR, PASSOS_POR_S, T_SOLDADO, T_ZUMBI } from '../src/nucleo/constantes.ts'
import { DIA, NOITE, UM } from '../src/nucleo/aprendizado.ts'
import { luzDoDia } from '../src/nucleo/armadilhas.ts'

const modo = process.argv[2] ?? 'horda'
const nomeMapa = process.argv[3] ?? 'copacabana'
const pop = Number(process.argv[4] ?? 60000)
const minutos = Number(process.argv[5] ?? 60)
const semente = Number(process.argv[6] ?? 7)
const troca = Number(process.argv[7] ?? 0)
const aprender = process.env.APRENDER !== '0'
const mapa = JSON.parse(readFileSync(new URL(`../public/mapas/${nomeMapa}.json`, import.meta.url), 'utf8'))
const jogadores = modo === 'horda' ? [{ time: TIME_EXERCITO, humano: true }] : [{ time: TIME_EXERCITO, humano: false }, { time: TIME_ZUMBI, humano: true }]
const s = new Simulacao(mapa, { semente, populacao: pop, jogadores, zumbisPorFoco: modo === 'horda' ? 10 : Number(process.env.FOCO ?? 400), aprender })
const m = s.m, e = m.e, g = m.grade
const R = 150 // raio da zona de morte (m)
const d2 = (ax: number, ay: number, bx: number, by: number) => (ax - bx) * (ax - bx) + (ay - by) * (ay - by)
const fase = () => (luzDoDia(m) < 0.3 ? NOITE : DIA)
const hora = () => { const t = m.segundos(); return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}` }

// ---------- contadores por janela ----------
let jan = { abatesZM: 0, mordidas: 0, perdas: 0, abates: 0 }
const tot = { abatesZM: [0, 0], mordidas: [0, 0], perdas: [0, 0], abates: [0, 0] }
let cx = 0, cy = 0 // centro da zona de morte atual (modo horda)
const matarOrig = m.matar.bind(m), infectarOrig = m.infectar.bind(m)
m.matar = (i: number, dono: number) => {
  if (e.tipo[i] === T_ZUMBI) { jan.abates++; tot.abates[fase()]++; if (modo === 'horda' && d2(e.x[i], e.y[i], cx, cy) < R * R) { jan.abatesZM++; tot.abatesZM[fase()]++ } }
  else if (e.tipo[i] === T_SOLDADO) { jan.perdas++; tot.perdas[fase()]++ }
  matarOrig(i, dono)
}
m.infectar = (i: number, dono: number) => {
  if (e.tipo[i] === T_SOLDADO) { jan.perdas++; tot.perdas[fase()]++ } else { jan.mordidas++; tot.mordidas[fase()]++ }
  infectarOrig(i, dono)
}
const mensagens: string[] = []

// ---------- modo horda: zona de morte do jogador humano ----------
function montarZona(fx: number, fy: number): void {
  const usados = new Set<number>(), plano = [G_ATIRADOR, G_MORTEIRO, G_METRALHADORA, G_INFANTARIA, G_INFANTARIA]
  let sx = 0, sy = 0, n = 0
  for (const tipo of plano) {
    let melhor = -1, h = -1
    for (const p of g.predios) {
      if (usados.has(p.id) || !p.portas.length) continue
      const dd = d2(p.cx, p.cy, fx, fy)
      if (dd > 140 * 140 || dd < 40 * 40) continue
      if (p.andares > h) { h = p.andares; melhor = p.id }
    }
    if (melhor < 0) continue
    usados.add(melhor)
    m.jogadores[0].dinheiro += 3000
    s.aplicar({ j: 0, k: 'guarnicao', a: [melhor, tipo, tipo === G_INFANTARIA ? Math.min(3, h) : h] })
    sx += g.predios[melhor].cx; sy += g.predios[melhor].cy; n++
  }
  cx = sx / Math.max(1, n); cy = sy / Math.max(1, n)
}

// ---------- modo exercito: robo zumbi ----------
let qx = 0, qy = 0
const focosPendentes: { x: number; y: number; t: number }[] = []
const chegadas: number[] = [] // segundos ate um esquadrao a 50 m
function robo(): void {
  const jog = m.jogadores[1]
  if ((jog.recargas.novoFoco ?? 0) <= m.passo && jog.biomassa >= 30) {
    for (let k = 0; k < 24; k++) {
      const a = (k * 2.399) % 6.283, r = 10 + k * 5
      const x = qx + r * Math.cos(a), y = qy + r * Math.sin(a)
      const ok = s.m.jogadores[1].biomassa
      s.aplicar({ j: 1, k: 'novoFoco', a: [x, y] })
      if (s.m.jogadores[1].biomassa < ok) { focosPendentes.push({ x, y, t: m.segundos() }); break }
    }
  }
  // mutacao perto de Q: corredor a noite, baiacu de dia
  const tipo = fase() === NOITE ? M_CORREDOR : M_BAIACU
  if (jog.biomassa >= (tipo === M_BAIACU ? 70 : 45)) s.aplicar({ j: 1, k: 'mutar', a: [qx, qy, tipo] })
  // grito na zona a noite
  if (fase() === NOITE && (jog.recargas.grito ?? 0) <= m.passo && m.zonas[0]) {
    const z = m.zonas[0]
    let zx = 0, zy = 0
    for (let k = 0; k < z.pts.length; k += 2) { zx += z.pts[k]; zy += z.pts[k + 1] }
    s.aplicar({ j: 1, k: 'grito', a: [zx / (z.pts.length / 2), zy / (z.pts.length / 2)] })
  }
}
function checarChegadas(): void {
  for (let k = focosPendentes.length - 1; k >= 0; k--) {
    const f = focosPendentes[k]
    let chegou = false
    for (const gu of m.guarnicoes) {
      if (!gu.ativa || !gu.movel) continue
      for (const i of gu.soldados) if (e.camada[i] < 0 && d2(e.x[i], e.y[i], f.x, f.y) < 50 * 50) { chegou = true; break }
      if (chegou) break
    }
    if (chegou || m.segundos() - f.t > 300) { chegadas.push(chegou ? m.segundos() - f.t : 300); focosPendentes.splice(k, 1) }
  }
}

// ---------- montagem ----------
let [fax, fay, fbx, fby] = mapa.focos
if (modo === 'horda') montarZona(fax, fay)
else {
  // robo: os dois focos do mapa mais longe da zona da IA (A primeiro, B na troca)
  const z = m.zonas[0], zx = z ? z.pts[0] : 0, zy = z ? z.pts[1] : 0
  const fs: [number, number][] = []
  for (let k = 0; k + 1 < mapa.focos.length; k += 2) fs.push([mapa.focos[k], mapa.focos[k + 1]])
  fs.sort((a, b) => d2(b[0], b[1], zx, zy) - d2(a[0], a[1], zx, zy))
  ;[[fax, fay], [fbx, fby]] = [fs[0], fs[1] ?? fs[0]]
  s.aplicar({ j: 1, k: 'foco', a: [fax, fay] }); qx = fax; qy = fay
}
s.aplicar({ j: 0, k: 'pronto', a: [] })
if (modo !== 'horda') s.aplicar({ j: 1, k: 'pronto', a: [] })
console.log(`${modo} ${mapa.nome} pop ${pop} ${minutos} min semente ${semente} aprender ${aprender ? 'sim' : 'nao'} troca ${troca || '-'} | ${modo === 'horda' ? `zona de morte em (${cx.toFixed(0)},${cy.toFixed(0)})` : `Q em (${qx.toFixed(0)},${qy.toFixed(0)})`}`)

function relatorio(): void {
  const mem = m.mem
  let perto = 0
  if (modo === 'horda') for (let i = 0; i < e.hi; i++) if (e.tipo[i] === T_ZUMBI && e.camada[i] < 0 && d2(e.x[i], e.y[i], cx, cy) < R * R) perto++
  let linha = `${hora()} ${fase() === NOITE ? 'NOITE' : 'dia  '} | abates ${jan.abates} mordidas ${jan.mordidas} perdasS ${jan.perdas} | zumbis ${m.nZumbis} civis ${m.nCivis}`
  if (modo === 'horda') {
    linha += ` | ZM: abates ${jan.abatesZM} zumbis perto ${perto}`
    if (mem) {
      // centro dos blocos letais da fase e distancia a zona de morte atual
      const f = mem.fase, L = mem.letal[f]
      let bx = 0, by = 0, n = 0
      for (let b = 0; b < L.length; b++) if (L[b]) { bx += mem.centroX(b); by += mem.centroY(b); n++ }
      const dist = n ? Math.sqrt(d2(bx / n, by / n, cx, cy)).toFixed(0) : '-'
      linha += ` | letal dia ${mem.nLetal[DIA]} noite ${mem.nLetal[NOITE]} (centro a ${dist} m) | fator d/n corr ${mem.fatorMut[DIA][M_CORREDOR]}/${mem.fatorMut[NOITE][M_CORREDOR]} baiacu ${mem.fatorMut[DIA][M_BAIACU]}/${mem.fatorMut[NOITE][M_BAIACU]} est ${mem.fatorMut[DIA][3]}/${mem.fatorMut[NOITE][3]} bote ${mem.raioBoteNoite}`
    }
  } else {
    const ch = chegadas.splice(0)
    const holo = m.armadilhas.filter((a) => a.ativa && a.tipo === A_HOLOFOTE).length
    linha += ` | focos novos ${ch.length} chegada media ${ch.length ? (ch.reduce((a, b) => a + b, 0) / ch.length).toFixed(0) : '-'} s | holofotes ${holo} | esquadroes ${m.guarnicoes.filter((gu) => gu.ativa && gu.movel).length}`
    if (mem) linha += ` | postura cacar ${(mem.valorPostura[0] / 64).toFixed(1)} (${mem.tentativas[0]}) segurar ${(mem.valorPostura[1] / 64).toFixed(1)} (${mem.tentativas[1]}) | posto pref ${mem.postoPreferido} | quentes ${mem.quentes[DIA].length / 2}/${mem.quentes[NOITE].length / 2}`
  }
  console.log(linha)
  jan = { abatesZM: 0, mordidas: 0, perdas: 0, abates: 0 }
}

const total = Math.round(minutos * 60 * PASSOS_POR_S), cada = Math.round(300 * PASSOS_POR_S)
let tPassos = 0
for (let k = 1; k <= total; k++) {
  if (troca && k === Math.round(troca * 60 * PASSOS_POR_S)) {
    if (modo === 'horda') {
      for (const gu of m.guarnicoes.slice()) if (gu.ativa) s.aplicar({ j: 0, k: 'reembolso', a: [gu.id] })
      montarZona(fbx, fby)
      console.log(`-- ${hora()} TROCA: zona de morte agora em (${cx.toFixed(0)},${cy.toFixed(0)})`)
    } else { qx = fbx; qy = fby; console.log(`-- ${hora()} TROCA: Q agora em (${qx.toFixed(0)},${qy.toFixed(0)})`) }
  }
  if (modo !== 'horda' && k % 10 === 0) { robo(); checarChegadas() }
  const a = performance.now(); s.passoMundo(); tPassos += performance.now() - a
  for (const mm of m.mensagens) if (/aprendeu/.test(mm.txt)) mensagens.push(`${hora()} ${mm.txt}`)
  m.eventos.length = 0; m.mensagens.length = 0
  if (k % cada === 0) relatorio()
  if (m.fase !== 1) { console.log('FIM:', m.resultado?.motivo, hora()); break }
}
for (const t of mensagens) console.log('MSG', t)
console.log(`TOTAL ${modo} s${semente} aprender ${aprender ? 1 : 0}: abates dia/noite ${tot.abates.join('/')} | zona de morte dia/noite ${tot.abatesZM.join('/')} | mordidas dia/noite ${tot.mordidas.join('/')} | perdasS dia/noite ${tot.perdas.join('/')} | infectados ${m.infectados} | passo medio ${(tPassos / total).toFixed(1)} ms`)
void UM
