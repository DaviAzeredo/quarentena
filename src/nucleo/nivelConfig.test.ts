import { describe, expect, it } from 'vitest'
import type { MapaCompacto } from './mapa.ts'
import { Simulacao } from './sim.ts'
import { FASE_COMBATE, FASE_FIM, FASE_PREP, TIME_EXERCITO, TIME_ZUMBI, type ConfigPartida } from './mundo.ts'
import { N_ARVORE, R2, R2A1, R3, R3A1 } from './arvore.ts'
import { PASSOS_POR_S } from './constantes.ts'

const predio = (x: number, y: number, a = 6) => ({ pts: [x, y, x + 20, y, x + 20, y + 20, x, y + 20], andares: a })
const mapa = (): MapaCompacto => ({
  versao: 1, nome: 't', largura: 500, altura: 500, ruas: [], agua: [], rios: [], pontes: [], populacaoSugerida: 0, focos: [],
  predios: [predio(100, 100), predio(300, 300, 10)],
})
const cfg = (extra: Partial<ConfigPartida>): ConfigPartida => ({ semente: 9, populacao: 200, arvore: true, jogadores: [{ time: TIME_EXERCITO, humano: true }, { time: TIME_ZUMBI, humano: true }], ...extra })
const vetor = (nos: Record<number, number>) => { const v = new Array(N_ARVORE).fill(0); for (const k in nos) v[Number(k)] = nos[k]; return v }

describe('SP e duracao vindos do nivel', () => {
  it('arvore acima do SP do nivel e recusada; dentro dele vale; o HUD mostra o SP', () => {
    const s = new Simulacao(mapa(), cfg({ sp: 10 }))
    expect(s.m.fase).toBe(FASE_PREP)
    // 2 + 3 + 5 + 2 = 12 > 10
    s.aplicar({ j: 0, k: 'arvore', a: vetor({ [R2]: 1, [R2A1]: 1, [R3]: 5, [R3A1]: 1 }) })
    expect(s.m.jogadores[0].arvore[R2]).toBe(0)
    // 2 + 3 + 1 = 6 (o que o guia do nivel 1 pede)
    s.aplicar({ j: 0, k: 'arvore', a: vetor({ [R2]: 1, [R2A1]: 1, [R3]: 1 }) })
    expect(s.m.jogadores[0].arvore[R2A1]).toBe(1)
    expect(s.hud().sp).toBe(10)
    // sem nivel: 30 SP
    expect(new Simulacao(mapa(), cfg({})).hud().sp).toBe(30)
  })

  it('a partida acaba na duracao do nivel, nao nas 2 h', () => {
    const s = new Simulacao(mapa(), cfg({ duracaoS: 1200 })), m = s.m
    m.focos = []
    m.fase = FASE_COMBATE; m.zumbisIniciados = true
    for (let k = 0; k < 40; k++) m.criarZumbi(240 + k, 240, 1)
    m.contarPopulacao()
    m.passo = 1199 * PASSOS_POR_S
    s.checarFim()
    expect(m.fase).toBe(FASE_COMBATE)
    m.passo = 1200 * PASSOS_POR_S
    s.checarFim()
    expect(m.fase).toBe(FASE_FIM)
    expect(m.resultado?.motivo).toContain('Tempo esgotado')
    expect(s.hud().duracaoS).toBe(1200)
  })

  it('mesma config de nivel: assinatura igual nos dois aparelhos', () => {
    const a = new Simulacao(mapa(), cfg({ sp: 15, duracaoS: 1800 })), b = new Simulacao(mapa(), cfg({ sp: 15, duracaoS: 1800 }))
    for (const s of [a, b]) { s.aplicar({ j: 0, k: 'arvore', a: vetor({ [R2]: 1, [R2A1]: 1 }) }); s.aplicar({ j: 0, k: 'pronto', a: [] }); s.aplicar({ j: 1, k: 'pronto', a: [] }) }
    for (let k = 0; k < 60; k++) { a.tick([]); b.tick([]) }
    expect(a.assinatura()).toBe(b.assinatura())
  })
})

describe('fim por tempo com meta de vivos do nivel', () => {
  const fim = (vivos: number, meta?: number) => {
    const s = new Simulacao(mapa(), cfg({ duracaoS: 600, metaVivos: meta })), m = s.m
    m.focos = []
    m.fase = FASE_COMBATE; m.zumbisIniciados = true
    for (let k = 0; k < 40; k++) m.criarZumbi(240 + k, 240, 1)
    m.contarPopulacao()
    // finge a fracao de vivos mexendo nos civis iniciais
    m.civisIniciais = Math.round((m.nCivis + m.resgatados) / vivos)
    m.passo = 600 * PASSOS_POR_S
    s.checarFim()
    return m.resultado?.vencedor
  }
  it('acima da meta o exercito vence; abaixo, a horda', () => {
    expect(fim(0.3, 0.2)).toBe(TIME_EXERCITO)
    expect(fim(0.1, 0.2)).toBe(TIME_ZUMBI)
  })
  it('sem meta (atalho de teste) vale a regra antiga: 75% seguros', () => {
    expect(fim(0.9)).toBe(TIME_ZUMBI)
  })
})
