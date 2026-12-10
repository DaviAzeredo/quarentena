import { describe, expect, it } from 'vitest'
import type { MapaCompacto } from './mapa.ts'
import { DURACAO_MAX_S, Simulacao } from './sim.ts'
import { FASE_COMBATE, FASE_FIM, TIME_EXERCITO, TIME_ZUMBI } from './mundo.ts'
import { PASSOS_POR_S, T_CIVIL, T_ZUMBI } from './constantes.ts'
import { passoMoradores } from './moradores.ts'
import { atualizarCampos } from './campos.ts'

const predio = (x: number, y: number, a = 6) => ({ pts: [x, y, x + 20, y, x + 20, y + 20, x, y + 20], andares: a })
const mapa = (): MapaCompacto => ({
  versao: 1, nome: 't', largura: 500, altura: 500, ruas: [], agua: [], rios: [], pontes: [], populacaoSugerida: 0, focos: [],
  predios: [predio(100, 100), predio(300, 300, 10)],
})
function sim(pop: number) {
  const s = new Simulacao(mapa(), { semente: 5, populacao: pop, jogadores: [{ time: TIME_EXERCITO, humano: true }, { time: TIME_ZUMBI, humano: true }] })
  s.m.focos = []
  s.m.fase = FASE_COMBATE; s.m.zumbisIniciados = true
  return s
}
/** apaga todas as entidades de um tipo (e os moradores, se civil) */
function sumir(s: Simulacao, tipo: number) {
  const e = s.m.e
  for (let i = 0; i < e.hi; i++) if (e.tipo[i] === tipo) e.remover(i)
  if (tipo === T_CIVIL) s.m.moradores.fill(0)
  s.m.contarPopulacao()
}

describe('fim da partida (2 h, so civis ou zumbis zerados)', () => {
  it('nenhum civil (nem em casa): a horda vence por contaminacao total', () => {
    const s = sim(200), m = s.m
    m.criarZumbi(250, 250, 1)
    sumir(s, T_CIVIL)
    s.checarFim()
    expect(m.fase).toBe(FASE_FIM)
    expect(m.resultado?.vencedor).toBe(TIME_ZUMBI)
    expect(m.resultado?.motivo).toContain('Contaminacao total')
  })

  it('nenhum zumbi de pe: o exercito vence', () => {
    const s = sim(200), m = s.m
    sumir(s, T_ZUMBI)
    s.checarFim()
    expect(m.resultado?.vencedor).toBe(TIME_EXERCITO)
  })

  it('zona caida e tropa morta nao encerram mais: ainda ha civil em casa', () => {
    const s = sim(200), m = s.m
    s.aplicar({ j: 0, k: 'zona', a: [200, 200, 260, 200, 260, 260, 200, 260] })
    for (const z of m.zonas) { z.rompida = true; z.zumbisDentro = 1 }
    m.criarZumbi(230, 230, 1)
    m.contarPopulacao()
    expect(m.nSoldados).toBe(0)
    s.checarFim()
    expect(m.fase).toBe(FASE_COMBATE)
  })

  it('2 h esgotadas: surto fora de controle e poucos seguros, a horda vence; zumbis a 1%, o exercito', () => {
    expect(DURACAO_MAX_S).toBe(7200)
    const s = sim(200), m = s.m
    for (let k = 0; k < 40; k++) m.criarZumbi(240 + k, 240, 1)
    m.contarPopulacao()
    m.passo = DURACAO_MAX_S * PASSOS_POR_S
    s.checarFim()
    expect(m.resultado?.vencedor).toBe(TIME_ZUMBI)

    const s2 = sim(1000), m2 = s2.m
    m2.criarZumbi(240, 240, 1)
    m2.contarPopulacao()
    m2.passo = DURACAO_MAX_S * PASSOS_POR_S
    s2.checarFim()
    expect(m2.resultado?.vencedor).toBe(TIME_EXERCITO)
  })
})

describe('a horda acha quem ficou em casa', () => {
  it('faro: zumbi sem alvo a vista vai ate a porta da casa com morador e ela tranca', () => {
    const s = sim(400), m = s.m
    sumir(s, T_CIVIL)
    m.moradores[0] = 80 // so o predio 0 tem gente
    m.contarPopulacao()
    const p = m.grade.predios[0]
    const z = m.criarZumbi(420, 420, 1)
    atualizarCampos(m, true)
    const d0 = Math.hypot(m.e.x[z] - p.cx, m.e.y[z] - p.cy)
    for (let t = 0; t < 600 && !m.alarmado[0]; t++) s.passoMundo()
    expect(m.alarmado[0]).toBe(1)
    expect(Math.hypot(m.e.x[z] - p.cx, m.e.y[z] - p.cy)).toBeLessThan(d0 / 3)
  })

  it('comida acaba: os moradores saem em levas (fora da zona)', () => {
    const s = sim(400), m = s.m
    const b = 1, n0 = m.moradores[b]
    expect(n0).toBeGreaterThan(0)
    expect(m.estoqueAte[b]).toBeGreaterThanOrEqual(25 * 60 * PASSOS_POR_S)
    m.passo = m.estoqueAte[b] - 10
    for (let t = 0; t < 5; t++) { m.passo++; passoMoradores(m) }
    expect(m.evacuando[b]).toBe(0)
    for (let t = 0; t < 200; t++) { m.passo++; passoMoradores(m) }
    expect(m.evacuando[b]).toBe(1)
    expect(m.moradores[b]).toBeLessThan(n0)
  })
})
