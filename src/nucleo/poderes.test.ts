import { describe, expect, it } from 'vitest'
import type { MapaCompacto } from './mapa.ts'
import { Simulacao } from './sim.ts'
import { FASE_COMBATE, TIME_EXERCITO, TIME_ZUMBI } from './mundo.ts'
import { OCULTO_EXERCITO, PODERES, T_CIVIL, T_SOLDADO, T_ZUMBI } from './constantes.ts'
import { entrarPredio } from './predios.ts'

const predio = (x: number, y: number, a = 4, w = 20) => ({ pts: [x, y, x + w, y, x + w, y + w, x, y + w], andares: a })
const mapa = (): MapaCompacto => ({
  versao: 1, nome: 't', largura: 600, altura: 600, ruas: [], agua: [], rios: [], pontes: [], populacaoSugerida: 0, focos: [],
  predios: [predio(100, 100), predio(300, 300), predio(460, 100)],
})
function sim() {
  const s = new Simulacao(mapa(), { semente: 6, populacao: 0, jogadores: [{ time: TIME_EXERCITO, humano: true }, { time: TIME_ZUMBI, humano: true }] })
  s.m.focos = []
  s.m.fase = FASE_COMBATE; s.m.zumbisIniciados = true
  s.m.jogadores[1].biomassa = 1000
  s.m.jogadores[0].dinheiro = 99999
  return s
}
const zumbis = (s: Simulacao, x: number, y: number, n: number, dono = 1) => {
  const ids: number[] = []
  for (let k = 0; k < n; k++) ids.push(s.m.criarZumbi(x + (k % 5) * 1.5, y + Math.floor(k / 5) * 1.5, dono))
  s.m.contarPopulacao()
  return ids
}
const bio = (s: Simulacao) => s.m.jogadores[1].biomassa

describe('poderes da horda', () => {
  it('so a horda usa, cobra biomassa e respeita a recarga', () => {
    const s = sim()
    zumbis(s, 250, 250, 5)
    s.aplicar({ j: 0, k: 'frenesi', a: [250, 250] })
    expect(s.m.frenesis.length).toBe(0)
    s.aplicar({ j: 1, k: 'frenesi', a: [250, 250] })
    expect(s.m.frenesis.length).toBe(1)
    expect(bio(s)).toBe(1000 - PODERES.frenesi.custo)
    s.aplicar({ j: 1, k: 'frenesi', a: [250, 250] })
    expect(s.m.frenesis.length).toBe(1)
    expect(bio(s)).toBe(1000 - PODERES.frenesi.custo)
  })

  it('frenesi acelera os zumbis do dono no raio e acaba no prazo', () => {
    const corre = (com: boolean) => {
      const s = sim(), m = s.m
      const [z] = zumbis(s, 250, 250, 1)
      m.e.mira[z] = -1
      m.marcas.push({ x: 450, y: 250, dono: 1, ate: 99999 })
      if (com) s.aplicar({ j: 1, k: 'frenesi', a: [250, 250] })
      const x0 = m.e.x[z]
      for (let t = 0; t < 20; t++) s.passoMundo()
      return m.e.x[z] - x0
    }
    expect(corre(true)).toBeGreaterThan(corre(false) * 1.3)
    const s = sim()
    s.aplicar({ j: 1, k: 'frenesi', a: [250, 250] })
    for (let t = 0; t < PODERES.frenesi.dur * 2.5 + 2; t++) s.passoMundo()
    expect(s.m.frenesis.length).toBe(0)
  })

  it('despertar tira da porta os zumbis do dono parados nos predios do raio', () => {
    const s = sim(), m = s.m
    const zs = zumbis(s, 110, 125, 6)
    for (const z of zs) entrarPredio(m, z, 0)
    const longe = zumbis(s, 470, 125, 3)
    for (const z of longe) entrarPredio(m, z, 2)
    s.aplicar({ j: 1, k: 'despertar', a: [110, 110] })
    for (const z of zs) expect(m.e.camada[z]).toBe(-1)
    for (const z of longe) expect(m.e.camada[z]).toBe(2)
    expect(m.marcas.length).toBe(1)
  })

  it('acido corroi o muro no raio; sem muro nao cobra', () => {
    const s = sim(), m = s.m
    s.aplicar({ j: 0, k: 'muro', a: [200, 451.5, 260, 451.5] })
    expect(m.segmentos.length).toBeGreaterThan(0)
    const antes = bio(s)
    s.aplicar({ j: 1, k: 'acido', a: [50, 550] })
    expect(bio(s)).toBe(antes)
    const hp0 = m.segmentos.map((g) => g.hp)
    s.aplicar({ j: 1, k: 'acido', a: [230, 450] })
    expect(m.segmentos.some((g, k) => g.hp < hp0[k])).toBe(true)
    expect(bio(s)).toBe(antes - PODERES.acido.custo)
  })

  it('nevoa esconde o zumbi da rua do exercito e a tropa nao atira nele de longe', () => {
    const mortos = (com: boolean) => {
      const s = sim(), m = s.m
      // posto fixo no predio 1 (300..320): zumbis a ~40 m, parados
      const zs = zumbis(s, 355, 305, 10)
      for (const z of zs) m.e.timer[z] = 30000
      s.aplicar({ j: 0, k: 'guarnicao', a: [1, 0, 0] })
      expect(m.guarnicoes.length).toBe(1)
      if (com) s.aplicar({ j: 1, k: 'nevoa', a: [358, 307] })
      if (com) {
        const pos = new Int16Array(m.e.hi * 3), cor = new Uint8Array(m.e.hi)
        s.escreverPosicoes(pos, cor)
        for (const z of zs) expect(cor[z] & OCULTO_EXERCITO).toBeTruthy()
      }
      for (let t = 0; t < 60; t++) { s.passoMundo(); for (const z of zs) if (m.e.tipo[z] === T_ZUMBI) m.e.timer[z] = 30000 }
      return zs.filter((z) => m.e.tipo[z] !== T_ZUMBI).length
    }
    expect(mortos(false)).toBeGreaterThan(0)
    expect(mortos(true)).toBe(0)
  })

  it('ninho solta zumbis na porta e acaba com soldado na porta', () => {
    const s = sim(), m = s.m
    s.aplicar({ j: 1, k: 'ninho', a: [1] })
    expect(m.ninhos.length).toBe(1)
    const z0 = m.nZumbis
    for (let t = 0; t < m.emPassos(PODERES.ninho.cada) + 2; t++) s.passoMundo()
    m.contarPopulacao()
    expect(m.nZumbis).toBeGreaterThanOrEqual(z0 + PODERES.ninho.leva)
    const porta = m.grade.predios[1].portas[0]
    const sold = m.e.criar(T_SOLDADO, m.grade.centroX(porta), m.grade.centroY(porta)); m.e.dono[sold] = 0; m.e.timer[sold] = 30000
    // os zumbis do ninho morderiam o soldado: some com eles a cada passo
    for (let t = 0; t < m.emPassos(PODERES.ninho.cada) + 2; t++) {
      s.passoMundo()
      for (let i = 0; i < m.e.hi; i++) if (m.e.tipo[i] === T_ZUMBI) m.e.remover(i)
      m.e.x[sold] = m.grade.centroX(porta); m.e.y[sold] = m.grade.centroY(porta)
    }
    expect(m.ninhos.length).toBe(0)
  })

  it('partida com todos os poderes segue deterministica', () => {
    const roda = () => {
      const s = sim(), m = s.m
      zumbis(s, 250, 250, 20)
      for (let k = 0; k < 30; k++) m.e.criar(T_CIVIL, 200 + (k % 6) * 3, 280 + Math.floor(k / 6) * 3)
      m.contarPopulacao()
      s.aplicar({ j: 0, k: 'muro', a: [200, 451.5, 260, 451.5] })
      s.aplicar({ j: 1, k: 'frenesi', a: [250, 250] })
      s.aplicar({ j: 1, k: 'nevoa', a: [250, 250] })
      s.aplicar({ j: 1, k: 'ninho', a: [0] })
      s.aplicar({ j: 1, k: 'esporos', a: [205, 283] })
      s.aplicar({ j: 1, k: 'acido', a: [230, 450] })
      s.aplicar({ j: 1, k: 'despertar', a: [110, 110] })
      for (let t = 0; t < 120; t++) s.passoMundo()
      return s.assinatura()
    }
    expect(roda()).toBe(roda())
  })

  it('esporos infectam civis expostos e recusam com tropa perto', () => {
    const s = sim(), m = s.m
    const cs: number[] = []
    for (let k = 0; k < 10; k++) cs.push(m.e.criar(T_CIVIL, 250 + (k % 5) * 2, 250 + Math.floor(k / 5) * 2))
    m.contarPopulacao()
    s.aplicar({ j: 1, k: 'esporos', a: [254, 251] })
    expect(cs.filter((i) => m.e.tipo[i] === T_ZUMBI).length).toBe(PODERES.esporos.max)
    const s2 = sim(), m2 = s2.m
    for (let k = 0; k < 5; k++) m2.e.criar(T_CIVIL, 250 + k, 250)
    m2.e.criar(T_SOLDADO, 270, 250)
    m2.contarPopulacao()
    s2.aplicar({ j: 1, k: 'esporos', a: [252, 250] })
    expect(m2.infectados).toBe(0)
  })
})
