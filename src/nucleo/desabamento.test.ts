import { describe, expect, it } from 'vitest'
import type { MapaCompacto } from './mapa.ts'
import { Simulacao } from './sim.ts'
import { FASE_COMBATE, PASSA_CIVIL, PASSA_ZUMBI, TIME_EXERCITO, TIME_ZUMBI } from './mundo.ts'
import { G_AGUA, G_ESCOMBRO, G_OBUS, GUARNICOES, NAVIO, T_ZUMBI } from './constantes.ts'
import { N_ARVORE, R1, R1B1, R1B2, R2, R2A1, R2A2, R2B1, R2B2 } from './arvore.ts'
import { ferirPredio, predioHpMax } from './desabamento.ts'
import { explosao } from './combate.ts'
import { entrarPredio } from './predios.ts'

const predio = (x: number, y: number, a = 6, w = 20) => ({ pts: [x, y, x + w, y, x + w, y + w, x, y + w], andares: a })
const mapa = (): MapaCompacto => ({
  versao: 1, nome: 't', largura: 600, altura: 600, ruas: [], rios: [], pontes: [], populacaoSugerida: 0, focos: [],
  agua: [[450, 0, 600, 0, 600, 600, 450, 600]],
  predios: [predio(100, 100), predio(200, 100, 8, 40), predio(300, 300)],
})
function sim(nos: number[] = []) {
  const s = new Simulacao(mapa(), { semente: 3, populacao: 200, arvore: true, jogadores: [{ time: TIME_EXERCITO, humano: true }, { time: TIME_ZUMBI, humano: true }] })
  s.m.focos = []
  s.m.jogadores[0].dinheiro = 99999
  const v = new Array(N_ARVORE).fill(0); for (const k of nos) v[k] = 1
  s.aplicar({ j: 0, k: 'arvore', a: v })
  return s
}

describe('predio com vida e desabamento', () => {
  it('escombro nas ruas coladas: ninguem atravessa; quem estava dentro morre', () => {
    expect(PASSA_ZUMBI[G_ESCOMBRO]).toBe(0)
    expect(PASSA_CIVIL[G_ESCOMBRO]).toBe(0)
    const s = sim([R1, R1B1, R1B2]), m = s.m
    m.fase = FASE_COMBATE; m.zumbisIniciados = true
    const p = m.grade.predios[0]
    const z = m.criarZumbi(m.grade.centroX(p.portas[0]), m.grade.centroY(p.portas[0]), 1)
    entrarPredio(m, z, 0)
    m.contarPopulacao()
    const civis0 = m.nCivis, moradores0 = m.moradores[0]
    expect(moradores0).toBeGreaterThan(0)
    expect(ferirPredio(m, 0, predioHpMax(m, 0) - 1, 0)).toBe(false)
    expect(ferirPredio(m, 0, 5, 0)).toBe(true)
    expect(m.desabado[0]).toBe(1)
    expect(m.e.tipo[z]).not.toBe(T_ZUMBI)
    expect(m.moradores[0]).toBe(0)
    // a contagem de civis cai junto (o fim por 0 civis continua valendo)
    m.contarPopulacao()
    expect(m.nCivis).toBeLessThanOrEqual(civis0 - moradores0)
    expect(m.escombros.length).toBeGreaterThan(0)
    for (const c of m.escombros) expect(m.grade.tipo[c]).toBe(G_ESCOMBRO)
    expect(s.estruturas()!.desabados).toContain(0)
  })

  it('sem Demolicao o predio fica de pe com vida zero; o ataque pesado derruba sempre', () => {
    const s = sim([R1]), m = s.m
    expect(ferirPredio(m, 1, 1e9, 0)).toBe(false)
    expect(m.desabado[1]).toBe(0)
    explosao(m, m.grade.predios[2].cx, m.grade.predios[2].cy, 20, 100, 0, 1e6, true)
    expect(m.desabado[2]).toBe(1)
  })
})

describe('obus e navio', () => {
  it('obus: precisa da arvore, alcanca longe e nao atira na zona cega', () => {
    const s0 = sim([R2]); s0.aplicar({ j: 0, k: 'guarnicao', a: [1, G_OBUS, 8] })
    expect(s0.m.guarnicoes.length).toBe(0)
    const s = sim([R2, R2A1, R2A2]), m = s.m
    s.aplicar({ j: 0, k: 'guarnicao', a: [1, G_OBUS, 8] })
    expect(m.guarnicoes[0].tipo).toBe(G_OBUS)
    m.fase = FASE_COMBATE; m.zumbisIniciados = true
    // so zumbis dentro da zona cega (perto do soldado na borda do teto)
    const sol = m.guarnicoes[0].soldados[0], sx = m.e.x[sol], sy = m.e.y[sol]
    for (let k = 0; k < 8; k++) { const z = m.criarZumbi(sx - 25, sy - 20 + k * 0.3, 1); m.e.timer[z] = 9999 }
    m.contarPopulacao()
    for (let t = 0; t < 120; t++) s.passoMundo()
    expect(m.granadas.length + m.guarnicoes[0].tiros).toBe(0)
    // um grupo longe (fora da zona cega): atira
    for (let k = 0; k < 8; k++) { const z = m.criarZumbi(380 + k * 0.4, 560, 1); m.e.timer[z] = 9999 }
    m.contarPopulacao()
    for (let t = 0; t < 120; t++) s.passoMundo()
    expect(m.guarnicoes[0].tiros).toBeGreaterThan(0)
    expect(GUARNICOES[G_OBUS].alcanceMin).toBeGreaterThan(0)
  })

  it('navio: so na agua aberta, com a arvore; atira salvas na aglomeracao', () => {
    const s0 = sim([R2, R2B1]); s0.aplicar({ j: 0, k: 'navio', a: [540, 300] })
    expect(s0.m.navios.length).toBe(0)
    const s = sim([R2, R2B1, R2B2]), m = s.m
    expect(m.grade.tipo[m.grade.cel(540, 300)]).toBe(G_AGUA)
    s.aplicar({ j: 0, k: 'navio', a: [300, 200] }) // em terra
    expect(m.navios.length).toBe(0)
    s.aplicar({ j: 0, k: 'navio', a: [540, 300] })
    expect(m.navios.length).toBe(1)
    m.fase = FASE_COMBATE; m.zumbisIniciados = true
    for (let k = 0; k < 10; k++) { const z = m.criarZumbi(400 + k * 0.4, 300, 1); m.e.timer[z] = 9999 }
    m.contarPopulacao()
    for (let t = 0; t < NAVIO.cada * 2.5 + 10; t++) s.passoMundo()
    expect(m.navios[0].tiros).toBeGreaterThanOrEqual(NAVIO.salva)
  })
})
