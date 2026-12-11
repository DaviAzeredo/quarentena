import { describe, expect, it } from 'vitest'
import type { MapaCompacto } from './mapa.ts'
import { Simulacao } from './sim.ts'
import { FASE_COMBATE, TIME_EXERCITO, TIME_ZUMBI } from './mundo.ts'
import { CUSTO, GUARNICOES, LIMITE } from './constantes.ts'
import { N_ARVORE, R1, R1A1, R1A2, R1B1, R2, R2A1, R3, R3A1, SP_MAX, spGasto, validarArvore } from './arvore.ts'

const predio = (x: number, y: number, a = 6, w = 20) => ({ pts: [x, y, x + w, y, x + w, y + w, x, y + w], andares: a })
const mapa = (): MapaCompacto => ({
  versao: 1, nome: 't', largura: 600, altura: 600, ruas: [], agua: [], rios: [], pontes: [], populacaoSugerida: 0, focos: [],
  predios: [predio(100, 100), predio(200, 100, 8, 40), predio(300, 300)],
})
function sim(arvore = true) {
  const s = new Simulacao(mapa(), { semente: 3, populacao: 300, arvore, jogadores: [{ time: TIME_EXERCITO, humano: true }, { time: TIME_ZUMBI, humano: true }] })
  s.m.focos = []
  s.m.jogadores[0].dinheiro = 99999
  return s
}
const vetor = (nos: Record<number, number>) => { const v = new Array(N_ARVORE).fill(0); for (const k in nos) v[Number(k)] = nos[k]; return v }

describe('arvore pre-missao', () => {
  it('30 SP, pai antes do filho, valores 0/1 fora do Ramo 3', () => {
    expect(SP_MAX).toBe(30)
    expect(validarArvore(vetor({ [R1]: 1 }))).toBeNull()
    expect(validarArvore(vetor({ [R1A1]: 1 }))).toContain('exige')
    expect(validarArvore(vetor({ [R1]: 2 }))).not.toBeNull()
    expect(validarArvore(vetor({ [R3]: 1, [R3A1]: 15 }))).toContain('30 SP')
    // Etapa 3: Paraquedistas 2 SP por carga, no maximo 3
    expect(spGasto(vetor({ [R3]: 3 }))).toBe(6)
    expect(validarArvore(vetor({ [R3]: 3 }))).toBeNull()
    expect(validarArvore(vetor({ [R3]: 4 }))).toContain('no máximo 3')
  })

  it('kit enxuto: sniper e C4 recusados ate liberar; a arvore so muda na preparacao', () => {
    const s = sim(), m = s.m
    s.aplicar({ j: 0, k: 'guarnicao', a: [0, 1, 6] })
    expect(m.guarnicoes.length).toBe(0)
    s.aplicar({ j: 0, k: 'guarnicao', a: [0, 0, 0] }) // infantaria e kit base
    expect(m.guarnicoes.length).toBe(1)
    s.aplicar({ j: 0, k: 'arvore', a: vetor({ [R2]: 1, [R2A1]: 1, [R1]: 1, [R1B1]: 1 }) })
    s.aplicar({ j: 0, k: 'guarnicao', a: [2, 1, 6] })
    expect(m.guarnicoes.filter((g) => g.tipo === 1).length).toBe(1)
    m.fase = FASE_COMBATE
    s.aplicar({ j: 0, k: 'arvore', a: vetor({}) })
    expect(m.jogadores[0].arvore[R2A1]).toBe(1)
  })

  it('refazer devolve o dinheiro das unidades que perderam o no', () => {
    const s = sim(), m = s.m
    s.aplicar({ j: 0, k: 'arvore', a: vetor({ [R2]: 1, [R2A1]: 1 }) })
    const d0 = m.jogadores[0].dinheiro
    s.aplicar({ j: 0, k: 'guarnicao', a: [1, 1, 8] })
    expect(m.jogadores[0].dinheiro).toBe(d0 - GUARNICOES[1].custo)
    s.aplicar({ j: 0, k: 'arvore', a: vetor({ [R2]: 1 }) })
    expect(m.guarnicoes.filter((g) => g.ativa).length).toBe(0)
    expect(m.jogadores[0].dinheiro).toBe(d0)
  })

  it('torreta da arvore nao recarrega', () => {
    const s = sim(), m = s.m
    s.aplicar({ j: 0, k: 'arvore', a: vetor({ [R1]: 1, [R1A1]: 1, [R1A2]: 1 }) })
    s.aplicar({ j: 0, k: 'guarnicao', a: [1, 3, 8] })
    const gu = m.guarnicoes[0]
    expect(gu.tipo).toBe(3)
    gu.pentes = 0
    s.aplicar({ j: 0, k: 'reabastecer', a: [gu.id] })
    expect(gu.pentes).toBe(0)
  })

  it('passivas: +2 zonas e muro 15% mais barato (R1); alcance pela area do predio (R1-A1)', () => {
    const s = sim(), m = s.m
    const zona = (x: number) => [x, 400, x + 40, 400, x + 40, 440, x, 440]
    const d0 = m.jogadores[0].dinheiro
    s.aplicar({ j: 0, k: 'zona', a: zona(20) })
    const semR1 = d0 - m.jogadores[0].dinheiro
    s.aplicar({ j: 0, k: 'arvore', a: vetor({ [R1]: 1, [R1A1]: 1, [R2]: 1, [R2A1]: 1 }) })
    const d1 = m.jogadores[0].dinheiro
    s.aplicar({ j: 0, k: 'zona', a: zona(80) })
    const comR1 = d1 - m.jogadores[0].dinheiro
    expect(comR1 - CUSTO.zonaBase).toBeLessThan((semR1 - CUSTO.zonaBase) * 0.9)
    for (let k = 0; k < 4; k++) s.aplicar({ j: 0, k: 'zona', a: zona(140 + k * 60) })
    expect(m.zonas.length).toBe(LIMITE.zonasPorJogador + 2)
    s.aplicar({ j: 0, k: 'guarnicao', a: [1, 1, 8] })
    const h = s.hud(), u = h.unidades[0]
    const s2 = sim(false); s2.aplicar({ j: 0, k: 'guarnicao', a: [1, 1, 8] })
    expect(u.alcance).toBeGreaterThan(s2.hud().unidades[0].alcance)
    expect(h.jogadores[0].arvore[R1A1]).toBe(1)
  })
})
