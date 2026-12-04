import { describe, expect, it } from 'vitest'
import type { MapaCompacto } from './mapa.ts'
import { Simulacao } from './sim.ts'
import { FASE_COMBATE, TIME_EXERCITO, TIME_ZUMBI } from './mundo.ts'
import { T_CIVIL } from './constantes.ts'
import { EM_CASA, totalMoradores } from './moradores.ts'

const predio = (x: number, y: number, a = 6) => ({ pts: [x, y, x + 20, y, x + 20, y + 20, x, y + 20], andares: a })
const mapa = (): MapaCompacto => ({
  versao: 1, nome: 't', largura: 500, altura: 500, ruas: [], agua: [], rios: [], pontes: [], populacaoSugerida: 0, focos: [],
  predios: [predio(100, 100), predio(160, 100, 3), predio(300, 300, 10), predio(360, 300)],
})
function sim(pop: number) {
  const s = new Simulacao(mapa(), { semente: 5, populacao: pop, jogadores: [{ time: TIME_EXERCITO, humano: true }, { time: TIME_ZUMBI, humano: true }] })
  s.m.focos = []
  s.m.jogadores[0].dinheiro = 99999
  return s
}
const naRua = (s: Simulacao) => { let n = 0; for (let i = 0; i < s.m.e.hi; i++) if (s.m.e.tipo[i] === T_CIVIL && s.m.e.camada[i] < 0) n++; return n }

describe('moradores: a cidade comeca em casa', () => {
  it('a maioria nasce dentro dos predios, proporcional ao tamanho; a populacao fecha', () => {
    const s = sim(1000), m = s.m
    expect(totalMoradores(m)).toBe(Math.round(1000 * EM_CASA))
    expect(m.civisIniciais).toBe(1000)
    expect(m.nCivis).toBe(1000)
    expect(naRua(s)).toBe(1000 - totalMoradores(m))
    // o predio de 10 andares tem mais gente que o de 3
    expect(m.moradores[2]).toBeGreaterThan(m.moradores[1])
  })

  it('zumbi perto da porta: parte foge para a rua, parte fica trancada', () => {
    const s = sim(1000), m = s.m
    m.fase = FASE_COMBATE; m.zumbisIniciados = true
    const antes = m.moradores[0], rua0 = naRua(s)
    const p = m.grade.predios[0], c = p.portas[0]
    // na rua, a uns 6 m da porta (nunca dentro do predio)
    const cz = m.celulaLivrePerto(m.grade.centroX(c), m.grade.centroY(c), (q) => m.grade.tipo[q] === 0 && Math.abs(m.grade.centroX(q) - m.grade.centroX(c)) + Math.abs(m.grade.centroY(q) - m.grade.centroY(c)) >= 6, 6)
    const z = m.criarZumbi(m.grade.centroX(cz), m.grade.centroY(cz), 1)
    m.e.timer[z] = 30000 // parado: so assusta
    m.contarPopulacao()
    for (let t = 0; t < 120; t++) s.passoMundo()
    expect(m.moradores[0]).toBeLessThan(antes)
    expect(m.moradores[0]).toBeGreaterThan(0)
    expect(naRua(s)).toBeGreaterThan(rua0)
  })

  it('zumbi arromba a porta trancada na rua e entra: quem ficou vira gente no predio', () => {
    const s = sim(1000), m = s.m
    m.fase = FASE_COMBATE; m.zumbisIniciados = true
    const p = m.grade.predios[2]
    const n0 = m.moradores[2]
    const z = m.criarZumbi(m.grade.centroX(p.portas[0]), m.grade.centroY(p.portas[0]), 1)
    m.contarPopulacao()
    // primeiro arromba a porta que os moradores trancaram (na rua), depois entra
    let arrombando = false
    for (let t = 0; t < 400 && m.moradores[2] > 0; t++) { s.passoMundo(); if (m.trancaHp[2] > 0 && m.e.camada[z] < 0) arrombando = true }
    expect(arrombando).toBe(true)
    expect(m.trancaHp[2]).toBe(0)
    expect(m.moradores[2]).toBe(0)
    let dentro = 0
    for (let i = 0; i < m.e.hi; i++) if (m.e.camada[i] === 2 && m.e.tipo[i] !== 0 && i !== z) dentro++
    expect(dentro).toBeGreaterThan(0)
    expect(dentro).toBeLessThanOrEqual(n0)
  })

  it('soldado perto e zona para onde ir: o predio evacua', () => {
    const s = sim(1000), m = s.m
    s.aplicar({ j: 0, k: 'zona', a: [250, 250, 420, 250, 420, 420, 250, 420] })
    expect(m.zonas.length).toBe(1)
    m.fase = FASE_COMBATE; m.zumbisIniciados = true
    const p = m.grade.predios[0]
    s.aplicar({ j: 0, k: 'tropa', a: [m.grade.centroX(p.portas[0]), m.grade.centroY(p.portas[0])] })
    for (let t = 0; t < 300 && m.moradores[0] > 0; t++) s.passoMundo()
    expect(m.moradores[0]).toBe(0)
  })

  it('predio dentro da zona segura: quem esta em casa conta como seguro', () => {
    const s = sim(1000), m = s.m
    const h0 = s.hud().seguros
    s.aplicar({ j: 0, k: 'zona', a: [250, 250, 420, 250, 420, 420, 250, 420] })
    s.passoMundo(); s.passoMundo(); s.passoMundo(); s.passoMundo(); s.passoMundo()
    expect(s.hud().seguros).toBeGreaterThanOrEqual(h0 + m.moradores[2] + m.moradores[3])
  })

  it('mesma semente, mesma assinatura com moradores saindo', () => {
    const rodar = () => {
      const s = sim(1500), m = s.m
      m.fase = FASE_COMBATE; m.zumbisIniciados = true
      for (let k = 0; k < 6; k++) m.criarZumbi(130 + k, 90, 1)
      m.contarPopulacao()
      for (let t = 0; t < 150; t++) s.passoMundo()
      return s.assinatura()
    }
    expect(rodar()).toBe(rodar())
  })
})
