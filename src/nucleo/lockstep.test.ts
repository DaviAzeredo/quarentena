import { describe, expect, it } from 'vitest'
import { gerarCidade } from './mapa.ts'
import { Simulacao, type Comando } from './sim.ts'
import { TIME_EXERCITO, TIME_ZUMBI } from './mundo.ts'
import { G_ATIRADOR, G_INFANTARIA, M_BRUTAMONTE } from './constantes.ts'

/**
 * 2 x 2: quatro pares, cada um com sua Simulacao, recebendo os mesmos lotes do host.
 * Cada jogador manda comandos do seu lado; o host carimba no tick e repassa a todos.
 */
describe('lockstep 2 x 2', () => {
  it('quatro simulacoes terminam com a mesma assinatura', () => {
    const mapa = gerarCidade(21)
    const cfg = { semente: 99, populacao: 6000, jogadores: [
      { time: TIME_EXERCITO, humano: true }, { time: TIME_EXERCITO, humano: true },
      { time: TIME_ZUMBI, humano: true }, { time: TIME_ZUMBI, humano: true },
    ] }
    const pares = [0, 1, 2, 3].map(() => new Simulacao(mapa, cfg))
    const p0 = pares[0].m.grade.predios
    const alto = p0.reduce((a, b) => (b.andares > a.andares && b.portas.length ? b : a), p0[0])
    // roteiro: cada jogador age em ticks diferentes (como chegaria pela rede)
    const roteiro = new Map<number, Comando[]>([
      [2, [{ j: 0, k: 'zona', a: [300, 300, 450, 300, 450, 420, 300, 420] }, { j: 2, k: 'foco', a: [900, 200] }]],
      [3, [{ j: 1, k: 'guarnicao', a: [alto.id, G_ATIRADOR, alto.andares] }, { j: 3, k: 'foco', a: [200, 800] }]],
      [4, [{ j: 0, k: 'portao', a: [375, 300] }, { j: 1, k: 'hold', a: [600, 600] }]],
      [5, [{ j: 0, k: 'pronto', a: [] }, { j: 1, k: 'pronto', a: [] }, { j: 2, k: 'pronto', a: [] }, { j: 3, k: 'pronto', a: [] }]],
      [60, [{ j: 1, k: 'guarnicao', a: [alto.id, G_INFANTARIA, 2] }, { j: 2, k: 'grito', a: [900, 200] }]],
      [90, [{ j: 0, k: 'bomba', a: [880, 180, 940, 220] }, { j: 3, k: 'mutar', a: [200, 800, M_BRUTAMONTE] }, { j: 2, k: 'marca', a: [400, 280] }]],
      [120, [{ j: 1, k: 'heli', a: [500, 500] }, { j: 0, k: 'vel', a: [4] }]],
    ])
    const assinaturas: number[][] = [[], [], [], []]
    for (let t = 0; t < 400; t++) {
      const lote = roteiro.get(t) ?? []
      // cada par recebe uma copia (como pela rede, via JSON)
      pares.forEach((s, k) => { s.tick(JSON.parse(JSON.stringify(lote))); if (t % 60 === 59) assinaturas[k].push(s.assinatura()) })
    }
    expect(pares[0].m.fase).toBeGreaterThan(0)
    expect(pares[0].m.zonas.length).toBe(1)
    expect(pares[0].m.guarnicoes.length).toBe(2)
    for (let k = 1; k < 4; k++) expect(assinaturas[k]).toEqual(assinaturas[0])
    // focos dos jogadores zumbis foram usados (nao os da IA)
    expect(pares[0].m.focos.every((f) => f.dono === 2 || f.dono === 3)).toBe(true)
  })
})
