/**
 * Quem vence cada nivel na duracao do nivel, com a semente fixa dele (sem o 4o argumento). A escada
 * so funciona se o lado parado perde e quem joga como a IA fica perto da meta (niveis.ts):
 *   node --experimental-strip-types ferramentas/niveis.ts [niveis=1,2,3] [variantes=exPassivo,exIA,hzPassiva,hzIA] [semente]
 * exPassivo: exercito humano parado contra a horda do nivel. exIA: a defesa da IA no lugar do humano
 * (referencia de um jogador razoavel). hzPassiva: horda humana parada. hzIA: a horda da IA no lugar.
 */
import { readFileSync } from 'node:fs'
import { Simulacao } from '../src/nucleo/sim.ts'
import { TIME_EXERCITO, TIME_ZUMBI, FASE_FIM } from '../src/nucleo/mundo.ts'
import { PASSOS_POR_S } from '../src/nucleo/constantes.ts'
import { gerarCidade } from '../src/nucleo/mapa.ts'
import { NIVEIS, configDe, salaDoSurto } from '../src/niveis.ts'

const niveis = (process.argv[2] ?? '1,2,3').split(',').map(Number)
const variantes = (process.argv[3] ?? 'exPassivo,exIA,hzPassiva,hzIA').split(',')
const semente = Number(process.argv[4] ?? 7)

for (const n of niveis) {
  const nv = NIVEIS[n - 1]
  const mapa = nv.mapa === 'procedural' ? gerarCidade(semente, 2100, 1800) : JSON.parse(readFileSync(new URL(`../public/mapas/${nv.mapa}.json`, import.meta.url), 'utf8'))
  for (const v of variantes) {
    const time = v.startsWith('ex') ? TIME_EXERCITO : TIME_ZUMBI
    // exOnline: sala de dois humanos parados (exercito e horda), sem IA
    const membros = v === 'exOnline' ? [{ id: 0, time, nome: 'h' }, { id: 1, time: TIME_ZUMBI, nome: 'z' }] : [{ id: 0, time, nome: 'h' }]
    // CURTO=1: o Surto Curto do nivel (12 min num setor)
    const cfg = process.env.CURTO ? configDe(membros, { ...salaDoSurto(n), ...(process.argv[4] ? { semente } : {}) }) : configDe(membros, { mapa: nv.mapa, populacao: nv.populacao, semente: process.argv[4] ? semente : nv.semente, nivel: n })
    if (v.endsWith('IA')) cfg.jogadores[0].humano = false
    if (process.env.ZPF) cfg.zumbisPorFoco = Number(process.env.ZPF)
    if (process.env.META) cfg.metaVivos = Number(process.env.META)
    const t0 = performance.now()
    const s = new Simulacao(mapa, cfg), m = s.m
    // exGuia: so o que o guia do nivel 1 pede (arvore, zona, sniper, esquadrao, hospital; paraquedistas no combate)
    let ops: number[] | null = null
    if (v === 'exGuia') {
      const L = m.grade.predios, cx = mapa.largura / 2, cy = mapa.altura / 2
      let alto = L[0], nota = -1
      for (const p of L) { if (!p.portas.length) continue; const d = Math.hypot(p.cx - cx, p.cy - cy); if (d > 700) continue; const nn = p.andares * 1000 - d; if (nn > nota) { nota = nn; alto = p } }
      const hosp = L.filter((p) => p.portas.length && p.id !== alto.id).sort((a, b) => Math.hypot(a.cx - alto.cx + 70, a.cy - alto.cy + 50) - Math.hypot(b.cx - alto.cx + 70, b.cy - alto.cy + 50))[0]
      const W = m.grade.W, c0 = alto.portas[0]
      const vet = new Array(15).fill(0); vet[5] = 1; vet[6] = 1; vet[10] = 1
      s.aplicar({ j: 0, k: 'arvore', a: vet })
      s.aplicar({ j: 0, k: 'zona', a: [alto.cx - 90, alto.cy - 90, alto.cx + 90, alto.cy - 90, alto.cx + 90, alto.cy + 90, alto.cx - 90, alto.cy + 90] })
      s.aplicar({ j: 0, k: 'guarnicao', a: [alto.id, 1, alto.andares] })
      s.aplicar({ j: 0, k: 'tropa', a: [((c0 % W) + 0.5) * 3, (Math.floor(c0 / W) + 0.5) * 3] })
      s.aplicar({ j: 0, k: 'especial', a: [hosp.id, 2] })
      ops = [0, alto.cx + 150, alto.cy + 150]
      // EXTRA=n: mais n esquadroes nas portas dos predios mais perto (o que o guia pede depois)
      const perto = L.filter((p) => p.portas.length && p.id !== alto.id).sort((a, b) => Math.hypot(a.cx - alto.cx, a.cy - alto.cy) - Math.hypot(b.cx - alto.cx, b.cy - alto.cy))
      for (let k = 0; k < Number(process.env.EXTRA ?? 0); k++) { const pp = perto[(k + 1) * 6], c = pp.portas[0]; s.aplicar({ j: 0, k: 'tropa', a: [((c % W) + 0.5) * 3, (Math.floor(c / W) + 0.5) * 3] }) }
    }
    for (let j = 0; j < m.jogadores.length; j++) s.aplicar({ j, k: 'pronto', a: [] })
    if (ops) for (let k = 0; k < 60 * PASSOS_POR_S; k++) { s.passoMundo(); if (k === 30 * PASSOS_POR_S) s.aplicar({ j: 0, k: 'ops', a: ops }) }
    const fim = (process.env.DUR ? Number(process.env.DUR) * 60 : nv.duracaoS) * PASSOS_POR_S + 10
    let marcos = ''
    for (let k = 0; k < fim && m.fase !== FASE_FIM; k++) {
      s.passoMundo()
      if (m.passo % (PASSOS_POR_S * Number(process.env.MARCO ?? 300)) === 0) marcos += ` ${Math.round(m.segundos() / 60)}:${Math.round((m.nCivis + m.resgatados) / (m.civisIniciais || 1) * 100)}%`
    }
    const r = m.resultado
    const h = s.hud()
    const lado = r ? (r.vencedor === TIME_EXERCITO ? 'EXERCITO' : 'HORDA') : 'nenhum'
    console.log(`nivel ${n} ${v.padEnd(9)} -> ${lado.padEnd(8)} em ${(m.segundos() / 60).toFixed(1)} min | ${r?.motivo ?? ''} | VIVOS ${((m.nCivis + m.resgatados) / (m.civisIniciais || 1) * 100).toFixed(0)}% seguros ${(h.seguros / (h.civisIniciais || 1) * 100).toFixed(0)}% infect ${(h.infectados / (h.civisIniciais || 1) * 100).toFixed(0)}% zumbis ${m.nZumbis} | ${((performance.now() - t0) / 1000).toFixed(0)} s | ${m.extracao ? `extracao aos ${(m.extracao.desde / 150).toFixed(0)} min (${m.extracao.motivo}), base ${m.extracao.base}, evacuados ${m.extracao.evacuados} (${m.extracao.pontos.map((p) => p.evacuados).join('/')}), estrelas ${m.resultado?.estrelas ?? '-'} ` : ''}| doutrina ${m.doutrinas.map((d) => (d ? `${d.trocas} trocas, fim ${d.atual}` : '')).filter(Boolean).join(' ')} |${marcos}`)
  }
}
