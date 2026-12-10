import { describe, expect, it } from 'vitest'
import type { MapaCompacto } from './mapa.ts'
import { Simulacao } from './sim.ts'
import { FASE_COMBATE, TIME_EXERCITO, TIME_ZUMBI } from './mundo.ts'
import { DT, E_BASE, E_HOSPITAL, ESPECIAL } from './constantes.ts'
import { passoEspeciais } from './especiais.ts'
import { predioHpMax } from './desabamento.ts'
import { entrarPredio } from './predios.ts'

const predio = (x: number, y: number, a = 6, w = 20) => ({ pts: [x, y, x + w, y, x + w, y + w, x, y + w], andares: a })
const mapa = (): MapaCompacto => ({
  versao: 1, nome: 't', largura: 600, altura: 600, ruas: [], agua: [], rios: [], pontes: [], populacaoSugerida: 0, focos: [],
  predios: [predio(100, 100), predio(200, 100, 8, 40), predio(300, 300), predio(400, 100)],
})
function sim() {
  const s = new Simulacao(mapa(), { semente: 5, populacao: 100, jogadores: [{ time: TIME_EXERCITO, humano: true }, { time: TIME_ZUMBI, humano: true }] })
  s.m.focos = []
  s.m.jogadores[0].dinheiro = 99999
  return s
}
const zumbiDentro = (s: Simulacao, b: number) => {
  const m = s.m, p = m.grade.predios[b]
  const z = m.criarZumbi(m.grade.centroX(p.portas[0]), m.grade.centroY(p.portas[0]), 1)
  entrarPredio(m, z, b); m.e.timer[z] = 99999
  m.contarPopulacao(); m.contarOcupacao()
  return z
}

describe('predios especiais', () => {
  it('converte com porta, cobra, limite de 2 por tipo, um especial por predio', () => {
    const s = sim(), m = s.m, d0 = m.jogadores[0].dinheiro
    s.aplicar({ j: 0, k: 'especial', a: [0, E_BASE] })
    expect(m.especiais.length).toBe(1)
    expect(m.jogadores[0].dinheiro).toBe(d0 - ESPECIAL.custo[E_BASE])
    s.aplicar({ j: 0, k: 'especial', a: [0, E_HOSPITAL] }) // ja e especial
    s.aplicar({ j: 0, k: 'especial', a: [1, E_BASE] })
    s.aplicar({ j: 0, k: 'especial', a: [2, E_BASE] }) // terceira base
    expect(m.especiais.filter((e) => e.tipo === E_BASE).length).toBe(2)
    s.aplicar({ j: 1, k: 'especial', a: [3, E_HOSPITAL] }) // horda nao converte
    expect(m.especiais.length).toBe(2)
  })

  it('zona caida: o predio dela nao vira especial', () => {
    const s = sim(), m = s.m
    s.aplicar({ j: 0, k: 'zona', a: [370, 70, 450, 70, 450, 150, 370, 150] })
    expect(m.zonas.length).toBe(1)
    m.zonas[0].caida = true
    s.aplicar({ j: 0, k: 'especial', a: [3, E_HOSPITAL] })
    expect(m.especiais.length).toBe(0)
    m.zonas[0].caida = false
    s.aplicar({ j: 0, k: 'especial', a: [3, E_HOSPITAL] })
    expect(m.especiais.length).toBe(1)
  })

  it('base: esquadrao de 8 na porta a cada 90 s, pago, ate 6 vivos', () => {
    const s = sim(), m = s.m
    s.aplicar({ j: 0, k: 'especial', a: [1, E_BASE] })
    m.fase = FASE_COMBATE
    const n0 = m.guarnicoes.length, d0 = m.jogadores[0].dinheiro
    passoEspeciais(m)
    expect(m.guarnicoes.length).toBe(n0 + 1)
    expect(m.guarnicoes.at(-1)!.soldados.length).toBe(8)
    expect(m.jogadores[0].dinheiro).toBe(d0 - ESPECIAL.base.custo)
    passoEspeciais(m) // antes de 90 s: nada
    expect(m.guarnicoes.length).toBe(n0 + 1)
    for (let k = 0; k < 10; k++) { m.passo += m.emPassos(ESPECIAL.base.cada); passoEspeciais(m) }
    expect(m.especiais[0].esquadroes.length).toBe(ESPECIAL.base.vivos)
    // sem dinheiro: nao sai
    const s2 = sim(); s2.aplicar({ j: 0, k: 'especial', a: [1, E_BASE] }); s2.m.fase = FASE_COMBATE; s2.m.jogadores[0].dinheiro = 100
    const g0 = s2.m.guarnicoes.length; passoEspeciais(s2.m)
    expect(s2.m.guarnicoes.length).toBe(g0)
  })

  it('hospital: 100% em 40 min; dois hospitais rendem 1,5x; zumbi dentro para a pesquisa', () => {
    const passos = (s: Simulacao) => { let n = 0; while (!s.m.jogadores[0].curaPronta && n < 1e5) { passoEspeciais(s.m); n++ } return n * DT }
    const s1 = sim(); s1.aplicar({ j: 0, k: 'especial', a: [0, E_HOSPITAL] }); s1.m.fase = FASE_COMBATE
    expect(Math.abs(passos(s1) - ESPECIAL.hospital.segundos)).toBeLessThanOrEqual(DT * 1.01)
    const s2 = sim(); s2.aplicar({ j: 0, k: 'especial', a: [0, E_HOSPITAL] }); s2.aplicar({ j: 0, k: 'especial', a: [2, E_HOSPITAL] }); s2.m.fase = FASE_COMBATE
    expect(Math.abs(passos(s2) - ESPECIAL.hospital.segundos / 1.5)).toBeLessThanOrEqual(DT * 1.01)
    const s3 = sim(); s3.aplicar({ j: 0, k: 'especial', a: [2, E_HOSPITAL] }); s3.m.fase = FASE_COMBATE
    zumbiDentro(s3, 2)
    s3.m.predioHp[2] = 1e9 // so a pausa, sem desabar
    for (let k = 0; k < 50; k++) passoEspeciais(s3.m)
    expect(s3.m.jogadores[0].cura).toBe(0)
    expect(s3.m.especiais[0].parado).toBe(true)
  })

  it('zumbi derruba o especial: desaba e o hospital perde o que fez', () => {
    const s = sim(), m = s.m
    s.aplicar({ j: 0, k: 'especial', a: [0, E_HOSPITAL] }); s.aplicar({ j: 0, k: 'especial', a: [2, E_HOSPITAL] })
    m.fase = FASE_COMBATE
    for (let k = 0; k < 500; k++) passoEspeciais(m)
    expect(m.especiais[1].feito).toBeGreaterThan(0)
    zumbiDentro(s, 2)
    m.predioHp[2] = 1
    passoEspeciais(m)
    expect(m.desabado[2]).toBe(1)
    expect(m.especiais.length).toBe(1)
    // sobra so o que o hospital de pe fez
    expect(m.jogadores[0].cura).toBeCloseTo(m.especiais[0].feito, 9)
    expect(s.estruturas()!.especiais.length).toBe(1)
    expect(s.hud().especiais[0].predio).toBe(0)
  })

  it('a horda acha o especial vazio e derruba (pelo passo do mundo)', () => {
    const s = sim(), m = s.m
    s.aplicar({ j: 0, k: 'especial', a: [3, E_BASE] })
    m.jogadores[0].dinheiro = 0 // a base nao gera tropa: so a horda contra o predio
    m.fase = FASE_COMBATE; m.zumbisIniciados = true
    for (let k = 0; k < 30; k++) m.criarZumbi(400 + (k % 6) * 2, 230 + ((k / 6) | 0) * 2, 1)
    m.contarPopulacao()
    for (let t = 0; t < 900 && !m.desabado[3]; t++) s.passoMundo()
    expect(m.predioHp[3] >= 0 && m.predioHp[3] < predioHpMax(m, 3) || m.desabado[3] === 1).toBe(true)
  })

  it('a porta do especial chama a horda (fonte do atrator)', () => {
    const s = sim(), m = s.m
    s.aplicar({ j: 0, k: 'especial', a: [3, E_BASE] })
    m.fase = FASE_COMBATE
    for (let t = 0; t < 30; t++) s.passoMundo()
    const c = m.grade.predios[3].portas[0]
    expect(m.atrator[c]).toBe(0)
  })
})
