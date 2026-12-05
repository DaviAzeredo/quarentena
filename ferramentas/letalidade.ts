/**
 * Letalidade da horda contra a tropa (meta do David: esquadrao isolado cai):
 *   node --experimental-strip-types ferramentas/letalidade.ts [sementes=4] [mapa=copacabana]
 * Cenas fixas numa rua reta do mapa real, exercito humano (sem IA), sem civis por perto:
 *   A  esquadrao de 8 parado, dia, 32 comuns chegando (4x)       meta: perde >= 5
 *   B  o mesmo a noite sem luz (kit sem sinalizador), 16 comuns    meta: perde >= 5
 *   B2 o mesmo com o sinalizador do kit (so registro: a luz salva)
 *   C  o mesmo de dia, 8 comuns (1x, controle)                     meta: perde <= 2 e vence
 *   D  posto de infantaria num predio de 5+ andares, 60 na porta   meta: cai em <= 3 min
 *   E1 4 baiacus de dia; E2 10 corredores de dia (so registro)
 * Saida por cena: soldados perdidos (media e por semente; ^ = o esquadrao subiu num predio perto e
 * deixou de estar isolado na rua), zumbis abatidos, segundos ate o 1o contato.
 */
import { readFileSync } from 'node:fs'
import { Simulacao } from '../src/nucleo/sim.ts'
import { FASE_COMBATE, TIME_EXERCITO } from '../src/nucleo/mundo.ts'
import { G_INFANTARIA, G_LIVRE, M_BAIACU, M_COMUM, M_CORREDOR, MUTACOES, PASSOS_POR_S, T_CIVIL, T_SOLDADO, T_ZUMBI, Z_CACANDO } from '../src/nucleo/constantes.ts'

const nSementes = Number(process.argv[2] ?? 4)
const nomeMapa = process.argv[3] ?? 'copacabana'
const mapa = JSON.parse(readFileSync(new URL(`../public/mapas/${nomeMapa}.json`, import.meta.url), 'utf8'))
const P_NOITE = Math.round(800 * PASSOS_POR_S)

function nova(semente: number) {
  const s = new Simulacao(mapa, { semente, populacao: 0, jogadores: [{ time: TIME_EXERCITO, humano: true }], aprender: false })
  const m = s.m
  m.fase = FASE_COMBATE; m.zumbisIniciados = true; m.focos = []
  m.jogadores[0].dinheiro = 99999
  m.moradores.fill(0)
  return s
}

/** rua reta: celula livre com 60 m livres a leste (para a horda vir de um lado); varia com a semente */
function rua(s: Simulacao, semente: number): [number, number] {
  const g = s.m.grade, W = g.W
  let achadas = 0
  for (let c = Math.floor(g.tipo.length / 3); c < g.tipo.length; c += 97) {
    const x = c % W, y = (c - x) / W
    if (x + 22 >= W || y < 4 || y + 4 >= g.H) continue
    let ok = true
    for (let dx = -3; dx <= 22 && ok; dx++) for (let dy = -2; dy <= 2 && ok; dy++) if (g.tipo[(y + dy) * W + x + dx] !== G_LIVRE) ok = false
    if (!ok) continue
    if (achadas++ < semente * 7) continue
    return [g.centroX(c), g.centroY(c)]
  }
  throw new Error('sem rua reta')
}

function horda(s: Simulacao, x: number, y: number, n: number, sub = M_COMUM): void {
  const m = s.m
  for (let k = 0; k < n; k++) {
    const z = m.criarZumbi(x + 40 + (k % 4) * 3, y - 4 + ((k >> 2) % 4) * 2.5 + (k >> 4) * 0.6, -1, sub)
    m.e.estado[z] = Z_CACANDO
    m.e.hp[z] = MUTACOES[sub].hp
  }
}

interface Res { perdidos: number; abatidos: number; contato: number; vivosZ: number; abrigou?: boolean }
function rodar(s: Simulacao, passos: number, inicial: number): Res {
  const m = s.m, e = m.e
  // um civil longe para a partida nao acabar
  m.e.criar(T_CIVIL, 5, 5)
  m.contarPopulacao()
  const z0 = m.zumbisMortos
  let contato = -1, abrigou = false
  for (let t = 0; t < passos; t++) {
    s.passoMundo(); m.eventos.length = 0; m.mensagens.length = 0
    if (m.guarnicoes[0] && m.guarnicoes[0].movel && m.guarnicoes[0].predio >= 0) abrigou = true
    if (contato < 0) {
      outer: for (let i = 0; i < e.hi; i++) if (e.tipo[i] === T_SOLDADO && e.camada[i] < 0) {
        for (let j = 0; j < e.hi; j++) if (e.tipo[j] === T_ZUMBI && (e.x[j] - e.x[i]) ** 2 + (e.y[j] - e.y[i]) ** 2 < 1) { contato = t / PASSOS_POR_S; break outer }
      }
    }
    if (m.fase !== FASE_COMBATE) break
  }
  let sold = 0, zv = 0
  for (let i = 0; i < e.hi; i++) { if (e.tipo[i] === T_SOLDADO) sold++; if (e.tipo[i] === T_ZUMBI) zv++ }
  return { perdidos: inicial - sold, abatidos: m.zumbisMortos - z0, contato, vivosZ: zv, abrigou }
}

function cenaRua(semente: number, n: number, noite: boolean, sub = M_COMUM, sinais = -1): Res {
  const s = nova(semente), m = s.m
  const [x, y] = rua(s, semente)
  if (noite) m.passo = P_NOITE
  s.aplicar({ j: 0, k: 'tropa', a: [x, y] })
  const gu = m.guarnicoes[0]
  gu.origem = 1 // fica e luta (nao sai patrulhando)
  if (sinais >= 0) gu.sinais = sinais // sem sinalizador no kit: noite sem luz nenhuma
  horda(s, x, y, n, sub)
  return rodar(s, Math.round(90 * PASSOS_POR_S), gu.soldados.length)
}

function cenaPosto(semente: number): Res & { cai: number } {
  const s = nova(semente), m = s.m, g = m.grade
  const altos = g.predios.filter((p) => p.andares >= 5 && p.portas.length).sort((a, b) => a.id - b.id)
  const p = altos[(semente * 13) % altos.length]
  s.aplicar({ j: 0, k: 'guarnicao', a: [p.id, G_INFANTARIA, 3] })
  const gu = m.guarnicoes[0]
  const n0 = gu.soldados.length
  const c = p.portas[0]
  for (let k = 0; k < 60; k++) { const z = m.criarZumbi(g.centroX(c) + (k % 6) - 2.5, g.centroY(c) + Math.floor(k / 6) * 0.5 - 2.5, -1); m.e.estado[z] = Z_CACANDO }
  m.e.criar(T_CIVIL, 5, 5)
  m.contarPopulacao()
  let cai = -1
  const z0 = m.zumbisMortos
  for (let t = 0; t < Math.round(300 * PASSOS_POR_S); t++) {
    s.passoMundo(); m.eventos.length = 0; m.mensagens.length = 0
    if (!gu.ativa || gu.soldados.length === 0) { cai = t / PASSOS_POR_S; break }
  }
  let zv = 0
  for (let i = 0; i < m.e.hi; i++) if (m.e.tipo[i] === T_ZUMBI) zv++
  return { perdidos: n0 - gu.soldados.length, abatidos: m.zumbisMortos - z0, contato: -1, vivosZ: zv, cai }
}

const cenas: [string, (sm: number) => Res & { cai?: number }][] = [
  ['A dia 4x (32)', (sm) => cenaRua(sm, 32, false)],
  ['B noite 2x sem luz', (sm) => cenaRua(sm, 16, true, M_COMUM, 0)],
  ['B2 noite 2x c/ sinaliz.', (sm) => cenaRua(sm, 16, true)],
  ['C dia 1x (8)', (sm) => cenaRua(sm, 8, false)],
  ['D posto 60 na porta', (sm) => cenaPosto(sm)],
  ['E1 4 baiacus', (sm) => cenaRua(sm, 4, false, M_BAIACU)],
  ['E2 10 corredores', (sm) => cenaRua(sm, 10, false, M_CORREDOR)],
]
for (const [nome, f] of cenas) {
  const rs = Array.from({ length: nSementes }, (_, k) => f(k + 1))
  const med = (k: keyof Res) => (rs.reduce((a, r) => a + (r[k] as number), 0) / rs.length).toFixed(1)
  const cai = rs.map((r) => (r.cai === undefined ? '' : r.cai < 0 ? 'segurou' : r.cai.toFixed(0) + 's')).join(' ')
  console.log(`${nome.padEnd(22)} perdidos ${med('perdidos')} [${rs.map((r) => r.perdidos + (r.abrigou ? '^' : '')).join(' ')}] abatidos ${med('abatidos')} zumbis vivos ${med('vivosZ')} contato ${rs.map((r) => (r.contato < 0 ? '-' : r.contato.toFixed(0))).join('/')}${cai.trim() ? ' cai ' + cai : ''}`)
}
