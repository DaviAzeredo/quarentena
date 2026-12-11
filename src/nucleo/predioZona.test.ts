import { describe, expect, it } from 'vitest'
import type { MapaCompacto } from './mapa.ts'
import { Simulacao } from './sim.ts'
import { TIME_EXERCITO, TIME_ZUMBI } from './mundo.ts'
import { LIMITE, T_SOLDADO } from './constantes.ts'
import { criarZona } from './estruturas.ts'

const predio = (x: number, y: number, a = 3, w = 20) => ({ pts: [x, y, x + w, y, x + w, y + w, x, y + w], andares: a })
const mapa = (): MapaCompacto => ({ versao: 1, nome: 't', largura: 1200, altura: 600, ruas: [], agua: [], rios: [], pontes: [], populacaoSugerida: 0, focos: [], predios: [predio(100, 100), predio(560, 300)] })
const sim = () => new Simulacao(mapa(), { semente: 3, populacao: 0, comandante: false, aprender: false, jogadores: [{ time: TIME_EXERCITO, humano: true }, { time: TIME_ZUMBI, humano: true }] })

describe('contador de tropa do predio', () => {
  it('o HUD manda os soldados de dentro de cada predio, de qualquer unidade (esquadrao incluido)', () => {
    const s = sim(), m = s.m, p = m.grade.predios[0].id
    for (let k = 0; k < 4; k++) { const i = m.e.criar(T_SOLDADO, 110, 110); m.e.dono[i] = 0; m.e.camada[i] = p }
    m.contarOcupacao()
    m.tick = 0
    const h = s.hud()
    expect(h.soldadosPredio?.[p]).toBe(4)
    m.tick = 3
    expect(s.hud().soldadosPredio).toBeNull() // so a cada ~1 s
  })
})

describe('zona segura', () => {
  it(`aceita ate ${LIMITE.areaZona} m2 (um quadrado de ~316 m passa; ~400 m nao)`, () => {
    const s = sim(), m = s.m
    m.jogadores[0].dinheiro = 1e7
    const q = (x: number, y: number, l: number) => [x, y, x + l, y, x + l, y + l, x, y + l]
    expect(criarZona(m, 0, q(420, 120, 316))).toBe(true)
    expect(m.zonas[0].area).toBeGreaterThan(90000)
    const s2 = sim(); s2.m.jogadores[0].dinheiro = 1e7
    expect(criarZona(s2.m, 0, q(380, 100, 400))).toBe(false)
  })
})
