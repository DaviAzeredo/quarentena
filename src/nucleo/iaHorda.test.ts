import { describe, expect, it } from 'vitest'
import type { MapaCompacto } from './mapa.ts'
import { Simulacao } from './sim.ts'
import { FASE_COMBATE, TIME_EXERCITO, TIME_ZUMBI, type Guarnicao } from './mundo.ts'
import { AH_BILE, HP, M_CORREDOR, M_CUSPIDOR, T_CIVIL, T_SOLDADO, T_ZUMBI } from './constantes.ts'
import { IA_HORDA } from './iaHorda.ts'

/*
 * Horda da IA como jogador (partida solo do exercito): funda colonia perto da massa e longe da
 * tropa e usa os poderes, pelo orcamento de biomassa, sem o comandante.
 */
const predio = (x: number, y: number, a = 4, w = 20) => ({ pts: [x, y, x + w, y, x + w, y + w, x, y + w], andares: a })
const mapa = (): MapaCompacto => ({
  versao: 1, nome: 't', largura: 600, altura: 600, ruas: [], agua: [], rios: [], pontes: [], populacaoSugerida: 0, focos: [],
  predios: [predio(100, 100), predio(200, 100), predio(300, 100), predio(460, 460)],
})
function sim(semente = 3) {
  const s = new Simulacao(mapa(), { semente, populacao: 0, jogadores: [{ time: TIME_EXERCITO, humano: true }, { time: TIME_ZUMBI, humano: false }], comandante: false, aprender: false })
  const m = s.m
  m.focos = []; m.fase = FASE_COMBATE; m.zumbisIniciados = true
  m.jogadores[1].biomassa = 400
  // massa da horda no meio da fileira e civis por perto
  for (let k = 0; k < 30; k++) m.criarZumbi(195 + (k % 6) * 2, 150 + Math.floor(k / 6) * 2, 1)
  for (let k = 0; k < 40; k++) m.e.criar(T_CIVIL, 160 + (k % 8) * 3, 175 + Math.floor(k / 8) * 3)
  m.e.criar(T_CIVIL, 590, 10)
  m.contarPopulacao()
  return s
}

describe('IA da horda', () => {
  it('funda colonia de corredores perto da massa depois de IA_HORDA.coloniaAPartir e usa frenesi', () => {
    const s = sim(), m = s.m
    for (let t = 0; t < m.emPassos(IA_HORDA.coloniaAPartir) - 30; t++) s.passoMundo()
    expect(m.coloniasH.length).toBe(0)
    for (let t = 0; t < 60; t++) s.passoMundo()
    expect(m.coloniasH.length).toBe(1)
    expect(m.coloniasH[0].tipo).toBe(M_CORREDOR)
    expect(m.coloniasH[0].dono).toBe(1)
    expect([0, 1, 2]).toContain(m.coloniasH[0].predio)
    expect((m.jogadores[1].recargas.frenesi ?? 0)).toBeGreaterThan(0)
  })

  it('nao funda colonia com a porta perto da tropa', () => {
    const s = sim(), m = s.m
    m.jogadores[0].dinheiro = 99999
    for (const p of [0, 1, 2]) s.aplicar({ j: 0, k: 'guarnicao', a: [p, 1, 4] })
    for (let t = 0; t < m.emPassos(IA_HORDA.coloniaAPartir) + 30; t++) s.passoMundo()
    expect(m.coloniasH.length).toBe(0)
  })

  it('usa as opcoes novas: cuspidor contra a tropa, armadilha no caminho dela e bile nos civis', () => {
    const s = sim(), m = s.m
    // soldado parado a 40 m da massa (sem guarnicao nao atira nem anda), contado como tropa por um esquadrao falso
    const sd = m.e.criar(T_SOLDADO, 205, 195); m.e.dono[sd] = 0; m.e.hp[sd] = HP.soldado; m.e.timer[sd] = 30000
    m.guarnicoes.push({ id: 999, predio: -1, andar: 0, tipo: 0, dono: 0, pentes: 0, municao: 0, recarga: 0, soldados: [sd], ativa: true, movel: true, modo: 0, dx: 0, dy: 0, ax: 205, ay: 195, campo: null, campoCel: -1, calmo: 0, ameaca: 0, zx: 0, zy: 0, nivel: 1, investido: 0, fogo: 0, fx: 0, fy: 0, campoVer: 0, cheio: 1, origem: 0, proxPatrulha: 1e9, limpar: -1, limpaDesde: 0, abortos: 0, limpezas: 0, patrulha: 0, dMelhor: 0, tMelhor: 0 } as unknown as Guarnicao)
    m.contarPopulacao()
    for (let t = 0; t < 60; t++) s.passoMundo()
    let cusp = 0
    for (let i = 0; i < m.e.hi; i++) if (m.e.tipo[i] === T_ZUMBI && m.e.sub[i] === M_CUSPIDOR) cusp++
    expect(cusp + m.jogadores[1].mutacoes).toBeGreaterThan(0)
    expect(m.armadilhasH.some((a) => a.dono === 1 && a.tipo !== AH_BILE) || (m.jogadores[1].recargas.iaArmadilha ?? 0) > 0).toBe(true)
    expect(m.armadilhasH.some((a) => a.tipo === AH_BILE) || (m.jogadores[1].recargas.iaBile ?? 0) > 0).toBe(true)
  })

  it('deterministica', () => {
    const roda = () => { const s = sim(9); for (let t = 0; t < m0(s) + 200; t++) s.passoMundo(); return [s.assinatura(), s.m.coloniasH.length] }
    const m0 = (s: Simulacao) => s.m.emPassos(IA_HORDA.coloniaAPartir)
    expect(roda()).toEqual(roda())
  })
})
