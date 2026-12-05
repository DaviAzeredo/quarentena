import { describe, expect, it } from 'vitest'
import type { MapaCompacto } from './mapa.ts'
import { Simulacao } from './sim.ts'
import { FASE_COMBATE, TIME_EXERCITO, TIME_ZUMBI } from './mundo.ts'
import { M_BAIACU, M_CORREDOR, M_ESTALADOR, MUTACOES, T_CIVIL, T_SOLDADO, T_ZUMBI } from './constantes.ts'
import { Q_ABRIGADO, Q_ABRIGANDO } from './esquadroes.ts'
import { entrarPredio } from './predios.ts'

const predio = (x: number, y: number, a = 5, w = 16) => ({ pts: [x, y, x + w, y, x + w, y + w, x, y + w], andares: a })
const mapa = (predios: { pts: number[]; andares: number }[] = []): MapaCompacto => ({ versao: 1, nome: 't', largura: 600, altura: 600, predios, ruas: [], agua: [], rios: [], pontes: [], populacaoSugerida: 0, focos: [] })
function sim(m: MapaCompacto, humanoZumbi = false) {
  const jog = humanoZumbi ? [{ time: TIME_EXERCITO, humano: true }, { time: TIME_ZUMBI, humano: true }] : [{ time: TIME_EXERCITO, humano: true }]
  const s = new Simulacao(m, { semente: 4, populacao: 0, jogadores: jog })
  s.m.fase = FASE_COMBATE; s.m.zumbisIniciados = true; s.m.focos = []
  s.m.jogadores[0].dinheiro = 99999
  s.m.e.criar(T_CIVIL, 590, 590) // sem civil a partida acaba
  return s
}
/** um drone por cima do ponto durante um passo: o exercito so sabe o que ha dentro do predio assim (ou entrando) */
function dronePassa(s: Simulacao, x: number, y: number): void {
  const m = s.m
  m.aeronaves.push({ id: m.novoId(), tipo: 'drone', dono: 0, x, y, z: 28, ang: 0, alvoX: x, alvoY: y, predio: -1, fase: 1, t: 0, municao: 0, cargas: 0, embarcados: 0 })
  s.passoMundo()
  m.aeronaves = m.aeronaves.filter((a) => a.tipo !== 'drone')
}
const contar = (s: Simulacao, sub: number) => { let n = 0; for (let i = 0; i < s.m.e.hi; i++) if (s.m.e.tipo[i] === T_ZUMBI && s.m.e.sub[i] === sub) n++; return n }

describe('evolucao natural da horda (sem jogador zumbi)', () => {
  it('com o tempo surgem corredores e estaladores; baiacu e mais lento', () => {
    const s = sim(mapa([predio(300, 200), predio(100, 450)])), m = s.m
    for (let k = 0; k < 300; k++) { const z = m.criarZumbi(100 + (k % 30) * 6, 100 + Math.floor(k / 30) * 6, -1); m.e.timer[z] = 30000 }
    m.contarPopulacao()
    for (let t = 0; t < m.emPassos(30); t++) s.passoMundo()
    expect(contar(s, M_CORREDOR)).toBe(0) // cedo demais
    for (let t = 0; t < m.emPassos(300); t++) s.passoMundo()
    expect(contar(s, M_CORREDOR)).toBeGreaterThan(0)
    expect(contar(s, M_ESTALADOR)).toBeGreaterThan(0)
    // baiacu nao nasce de comum na rua: so das colonias de estaladores (teste abaixo)
    expect(MUTACOES[M_BAIACU].vel).toBeLessThan(MUTACOES[0].vel)
  })
  it('com jogador zumbi humano a evolucao e dele (biomassa), nao natural', () => {
    const s = sim(mapa(), true), m = s.m
    for (let k = 0; k < 200; k++) { const z = m.criarZumbi(100 + (k % 20) * 6, 100 + Math.floor(k / 20) * 6, 1); m.e.timer[z] = 30000 }
    m.contarPopulacao()
    for (let t = 0; t < m.emPassos(330); t++) s.passoMundo()
    expect(contar(s, M_CORREDOR) + contar(s, M_BAIACU)).toBe(0)
  })
})

describe('esquadrao de rua caca de verdade', () => {
  it('patrulha so vai aonde da para chegar a pe', () => {
    // patio fechado por quatro predios colados, com zumbis dentro; horda alcancavel do outro lado
    const anel = [predio(200, 200, 5, 20), predio(220, 200, 5, 20), predio(240, 200, 5, 20), predio(200, 220, 5, 20), predio(240, 220, 5, 20), predio(200, 240, 5, 20), predio(220, 240, 5, 20), predio(240, 240, 5, 20)]
    const s = sim(mapa(anel)), m = s.m
    const patio: number[] = [], fora: number[] = []
    for (let k = 0; k < 4; k++) { const z = m.criarZumbi(229 + k, 230, -1); m.e.timer[z] = 30000; patio.push(z) }
    for (let k = 0; k < 3; k++) { const z = m.criarZumbi(120 + k, 400, -1); m.e.timer[z] = 30000; fora.push(z) }
    m.contarPopulacao()
    s.aplicar({ j: 0, k: 'tropa', a: [180, 300] })
    const gu = m.guarnicoes[0]
    let maisPerto = Infinity
    for (let t = 0; t < 250; t++) {
      s.passoMundo()
      let x = 0, y = 0, n = 0
      for (const i of gu.soldados) if (m.e.tipo[i] === T_SOLDADO) { x += m.e.x[i]; y += m.e.y[i]; n++ }
      maisPerto = Math.min(maisPerto, Math.hypot(x / n - 230, y / n - 230))
    }
    // a horda alcancavel morreu; o patio fechado nao virou destino (ninguem empurrou a parede)
    expect(fora.every((z) => m.e.tipo[z] !== T_ZUMBI)).toBe(true)
    expect(patio.every((z) => m.e.tipo[z] === T_ZUMBI)).toBe(true)
    expect(maisPerto).toBeGreaterThan(30)
  })

  it('entra no predio com zumbis, limpa e sai', () => {
    const s = sim(mapa([predio(300, 300, 6)])), m = s.m
    s.aplicar({ j: 0, k: 'tropa', a: [260, 308] })
    const gu = m.guarnicoes[0]
    const p = m.grade.predios[0]
    const zs: number[] = []
    for (let k = 0; k < 4; k++) { const z = m.criarZumbi(m.grade.centroX(p.portas[0]), m.grade.centroY(p.portas[0]), -1); entrarPredio(m, z, 0); m.e.andar[z] = 2; m.e.timer[z] = 30000; zs.push(z) }
    m.contarPopulacao()
    dronePassa(s, 308, 308) // sem o drone (ou um soldado no andar) ninguem sabe dos zumbis la dentro
    let entrou = false
    for (let t = 0; t < 600 && zs.some((z) => m.e.tipo[z] === T_ZUMBI); t++) { s.passoMundo(); if (gu.modo === Q_ABRIGANDO || gu.modo === Q_ABRIGADO) entrou = true }
    expect(entrou).toBe(true)
    expect(zs.every((z) => m.e.tipo[z] !== T_ZUMBI)).toBe(true)
    let saiu = false
    for (let t = 0; t < 300 && !saiu; t++) { s.passoMundo(); saiu = gu.predio < 0 }
    expect(saiu).toBe(true)
  })
})

describe('tiro dentro do predio', () => {
  it('guarnicao segura a invasao atirando enquanto recua (6 zumbis contra 4)', () => {
    const s = sim(mapa([predio(200, 200, 6, 20)])), m = s.m
    m.fase = 0
    s.aplicar({ j: 0, k: 'guarnicao', a: [0, 0, 0] })
    m.fase = FASE_COMBATE
    const gu = m.guarnicoes[0], p = m.grade.predios[0]
    const zs: number[] = []
    for (let k = 0; k < 6; k++) { const z = m.criarZumbi(m.grade.centroX(p.portas[0]), m.grade.centroY(p.portas[0]), -1); entrarPredio(m, z, 0); zs.push(z) }
    m.contarPopulacao()
    for (let t = 0; t < 60 && zs.some((z) => m.e.tipo[z] === T_ZUMBI); t++) s.passoMundo()
    expect(zs.every((z) => m.e.tipo[z] !== T_ZUMBI)).toBe(true)
    expect(gu.soldados.length).toBeGreaterThanOrEqual(3)
  })
})

describe('colonias de estaladores', () => {
  it('estaladores nao vagam: formam colonia num predio e o baiacu sai dela', () => {
    const s = sim(mapa([predio(300, 200, 6, 20), predio(100, 450)])), m = s.m
    for (let k = 0; k < 300; k++) { const z = m.criarZumbi(100 + (k % 30) * 6, 100 + Math.floor(k / 30) * 6, -1); m.e.timer[z] = 30000 }
    m.contarPopulacao()
    for (let t = 0; t < m.emPassos(200); t++) s.passoMundo()
    // estaladores: todos com colonia e indo para ela (ou dentro), nenhum vagando
    const est: number[] = []
    for (let i = 0; i < m.e.hi; i++) if (m.e.tipo[i] === T_ZUMBI && m.e.sub[i] === M_ESTALADOR) est.push(i)
    expect(est.length).toBeGreaterThan(2)
    const colonias = new Set(est.map((i) => m.e.alvo[i]))
    expect([...colonias].every((p) => p >= 0)).toBe(true)
    expect(colonias.size).toBe(1) // os novos vao para a colonia que ja existe
    // deixa entrarem (sem o timer de teste) e o tempo do baiacu chegar
    for (const i of est) m.e.timer[i] = 0
    let baiacuSaiu = false
    for (let t = 0; t < m.emPassos(200) && !baiacuSaiu; t++) {
      s.passoMundo()
      for (let i = 0; i < m.e.hi; i++) if (m.e.tipo[i] === T_ZUMBI && m.e.sub[i] === M_BAIACU && est.includes(i)) baiacuSaiu = true
    }
    expect(baiacuSaiu).toBe(true) // o baiacu veio de um estalador da colonia
  })
})
