import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { Simulacao } from './sim.ts'
import { FASE_COMBATE, FASE_FIM, TIME_EXERCITO, TIME_ZUMBI, type ConfigPartida } from './mundo.ts'
import { G_LIVRE, T_ZUMBI } from './constantes.ts'

/*
 * Bug de 2026-12-09: no ?auto=tutorial-horda (Fundao, 6000, 6 zumbis por foco) a defesa da IA
 * (esquadroes de reforco e helicoptero) zerava a horda e a partida ia para FASE_FIM aos ~60 s:
 * 30 de 32 focos em volta da zona da IA. Agora `tutorial`: exercito so nos postos e a horda
 * zerada renasce nos focos.
 */
const fundao = JSON.parse(readFileSync(new URL('../../public/mapas/fundao.json', import.meta.url), 'utf8'))
const cfg = (tutorial: boolean): ConfigPartida => ({ semente: 4242, populacao: 6000, jogadores: [{ time: TIME_ZUMBI, humano: true }, { time: TIME_EXERCITO, humano: false }], zumbisPorFoco: 6, arvore: true, comandante: false, aprender: false, biomassa: 300, tutorial })

function partida(tutorial: boolean, x: number, y: number): Simulacao {
  const s = new Simulacao(fundao, cfg(tutorial)), g = s.m.grade
  const c = s.m.celulaLivrePerto(x, y, (cc) => g.tipo[cc] === G_LIVRE && g.zona[cc] === 0, 60)
  s.aplicar({ j: 0, k: 'foco', a: [g.centroX(c), g.centroY(c)] })
  s.aplicar({ j: 0, k: 'vel', a: [1] })
  s.aplicar({ j: 0, k: 'pronto', a: [] })
  return s
}
const ate = (s: Simulacao, seg: number) => { while (s.m.fase === FASE_COMBATE && s.m.segundos() < seg) s.tick([]) }

describe('tutorial da horda nao acaba cedo', () => {
  // (890,392): foco colado na zona da IA, o pior caso (fim aos 8 s antes da correcao)
  it('foco colado na zona da IA: sem a correcao acaba; com ela segue no combate', () => {
    const antes = partida(false, 890, 392)
    ate(antes, 120)
    expect(antes.m.fase).toBe(FASE_FIM)
    const s = partida(true, 890, 392)
    ate(s, 180)
    expect(s.m.fase).toBe(FASE_COMBATE)
    expect(s.m.nZumbis).toBeGreaterThan(0)
  }, 60000)

  it('horda zerada no tutorial renasce nos focos em vez de encerrar', () => {
    const s = partida(true, 812, 541), m = s.m, e = m.e
    ate(s, 5)
    for (let i = 0; i < e.hi; i++) if (e.tipo[i] === T_ZUMBI) m.matar(i, 1)
    expect(m.nZumbis).toBe(0)
    s.checarFim()
    expect(m.fase).toBe(FASE_COMBATE)
    expect(m.nZumbis).toBe(6)
  }, 30000)
})
