import { FAIXAS } from './economia.ts'
import { describe, expect, it } from 'vitest'
import type { MapaCompacto } from './mapa.ts'
import { Simulacao } from './sim.ts'
import { FASE_COMBATE, TIME_EXERCITO, TIME_ZUMBI } from './mundo.ts'
import { M_ESTALADOR, RENDA, T_CIVIL, T_SOLDADO, T_ZUMBI, Z_CACANDO, Z_EMBOSCADA } from './constantes.ts'
import { Q_ABRIGADO, Q_ABRIGANDO, Q_RECUANDO } from './esquadroes.ts'
import { esconderEstalador } from './horda.ts'
import { entrarPredio } from './predios.ts'

const mapa = (predios: { pts: number[]; andares: number }[] = []): MapaCompacto => ({ versao: 1, nome: 't', largura: 400, altura: 400, predios, ruas: [], agua: [], rios: [], pontes: [], populacaoSugerida: 0, focos: [] })
const predio = (x: number, y: number, a = 6) => ({ pts: [x, y, x + 16, y, x + 16, y + 16, x, y + 16], andares: a })
function sim(m: MapaCompacto) {
  const s = new Simulacao(m, { semente: 8, populacao: 0, jogadores: [{ time: TIME_EXERCITO, humano: true }, { time: TIME_ZUMBI, humano: true }] })
  s.m.fase = FASE_COMBATE; s.m.zumbisIniciados = true
  s.m.jogadores[0].dinheiro = 99999
  return s
}
const centro = (s: Simulacao, id: number) => {
  const gu = s.m.guarnicoes.find((g) => g.id === id)!
  let x = 0, y = 0
  for (const i of gu.soldados) { x += s.m.e.x[i]; y += s.m.e.y[i] }
  return [x / gu.soldados.length, y / gu.soldados.length]
}

describe('esquadrao movel', () => {
  it('desembarca na rua e vai ate o ponto mandado', () => {
    const s = sim(mapa()), m = s.m
    s.aplicar({ j: 0, k: 'tropa', a: [60, 60] })
    const gu = m.guarnicoes[0]
    expect(gu.movel).toBe(true)
    expect(gu.soldados.length).toBe(8)
    s.aplicar({ j: 0, k: 'mover', a: [gu.id, 300, 250] })
    for (let t = 0; t < 400; t++) s.passoMundo()
    const [x, y] = centro(s, gu.id)
    expect(Math.hypot(x - 300, y - 250)).toBeLessThan(10)
  })

  it('horda muito maior: sobe num predio perto (altura) em vez de ficar na rua', () => {
    const s = sim(mapa([predio(110, 92)])), m = s.m
    s.aplicar({ j: 0, k: 'tropa', a: [118, 80] })
    const gu = m.guarnicoes[0]
    for (let k = 0; k < 60; k++) m.criarZumbi(118 + (k % 10) * 1.5, 50 + Math.floor(k / 10) * 1.5, 1)
    m.contarPopulacao()
    let subiu = false
    for (let t = 0; t < 200 && !subiu; t++) { s.passoMundo(); subiu = gu.modo === Q_ABRIGANDO || gu.modo === Q_ABRIGADO }
    expect(subiu).toBe(true)
  })

  it('horda muito maior sem predio: recua', () => {
    const s = sim(mapa()), m = s.m
    s.aplicar({ j: 0, k: 'tropa', a: [200, 200] })
    const gu = m.guarnicoes[0]
    for (let k = 0; k < 60; k++) m.criarZumbi(200 + (k % 10) * 1.5, 170 + Math.floor(k / 10) * 1.5, 1)
    m.contarPopulacao()
    let recuou = false
    for (let t = 0; t < 40 && !recuou; t++) { s.passoMundo(); recuou = gu.modo === Q_RECUANDO }
    expect(recuou).toBe(true)
  })

  it('so o dono manda no esquadrao', () => {
    const s = sim(mapa()), m = s.m
    s.aplicar({ j: 0, k: 'tropa', a: [60, 60] })
    const gu = m.guarnicoes[0]
    s.aplicar({ j: 1, k: 'mover', a: [gu.id, 300, 300] })
    expect(gu.dx).toBe(gu.ax)
  })
})

describe('estalador', () => {
  it('escondido nao aparece para o exercito e da o bote em quem passa na porta', () => {
    const s = sim(mapa([predio(200, 200)])), m = s.m
    const z = esconderEstalador(m, 0, 1)
    expect(m.e.estado[z]).toBe(Z_EMBOSCADA)
    const pos = new Int16Array(m.e.hi * 3), cor = new Uint8Array(m.e.hi)
    s.escreverPosicoes(pos, cor)
    expect(cor[z] & 0x7f).toBe(12) // codigo de oculto: o cliente do exercito nao desenha (e esta num andar que ninguem viu: bit 0x80)
    // civil passa perto da porta
    const porta = m.grade.predios[0].portas[0]
    const civ = m.e.criar(T_CIVIL, m.grade.centroX(porta) + 6, m.grade.centroY(porta))
    m.contarPopulacao()
    for (let t = 0; t < 60 && m.e.tipo[civ] === T_CIVIL; t++) s.passoMundo()
    expect(m.e.estado[z] === Z_CACANDO || m.e.tipo[civ] === T_ZUMBI).toBe(true)
    expect(m.e.tipo[civ]).toBe(T_ZUMBI)
  })

  it('soldado perto revela a emboscada', () => {
    const s = sim(mapa([predio(200, 200)])), m = s.m
    const z = esconderEstalador(m, 0, 1)
    const p = m.grade.predios[0]
    // soldado parado a 30 m: nao ve
    const sold = m.e.criar(T_SOLDADO, p.cx + 40, p.cy)
    m.e.timer[sold] = 0
    for (let t = 0; t < 4; t++) s.passoMundo()
    expect(m.e.folego[z]).toBe(0)
    m.e.x[sold] = p.cx + 10
    for (let t = 0; t < 4; t++) s.passoMundo()
    expect(m.e.folego[z]).toBe(1)
  })

  it('drone varre e revela de longe', () => {
    const s = sim(mapa([predio(200, 200)])), m = s.m
    const z = esconderEstalador(m, 0, 1)
    s.aplicar({ j: 0, k: 'drone', a: [208, 208] })
    expect(m.aeronaves.some((a) => a.tipo === 'drone')).toBe(true)
    for (let t = 0; t < 120 && m.e.folego[z] === 0; t++) s.passoMundo()
    expect(m.e.folego[z]).toBe(1)
    expect(m.e.sub[z]).toBe(M_ESTALADOR)
  })
})

describe('economia e barricada', () => {
  it('exercito ganha dinheiro por segundo', () => {
    const s = sim(mapa()), m = s.m
    // acima do piso, na faixa Inicio (x1,2; economia.ts)
    m.jogadores[0].dinheiro = 5000
    for (let t = 0; t < 25; t++) s.passoMundo() // 10 s
    expect(m.jogadores[0].dinheiro).toBeCloseTo(5000 + RENDA.porSegundo * 10 * FAIXAS[0].passiva, 0)
  })
  it('barricada inteira nao se compra de novo; danificada so cobra o conserto', () => {
    const s = sim(mapa([predio(200, 200)])), m = s.m
    s.aplicar({ j: 0, k: 'barricada', a: [0, -1] })
    const d1 = m.jogadores[0].dinheiro
    s.aplicar({ j: 0, k: 'barricada', a: [0, -1] })
    expect(m.jogadores[0].dinheiro).toBe(d1)
    m.portaHp[0] = Math.floor(m.portaHp[0] / 2)
    s.aplicar({ j: 0, k: 'barricada', a: [0, -1] })
    expect(d1 - m.jogadores[0].dinheiro).toBeGreaterThan(100)
    expect(d1 - m.jogadores[0].dinheiro).toBeLessThan(140)
  })
})

describe('zona moldada pelas ruas', () => {
  it('predio meio dentro entra inteiro, pouco dentro sai inteiro, e o muro fica na calcada', () => {
    // A: 80% dentro do poligono; B: 20% dentro
    const s = sim(mapa([{ pts: [100, 100, 150, 100, 150, 130, 100, 130], andares: 4 }, { pts: [190, 100, 240, 100, 240, 130, 190, 130], andares: 4 }]))
    const m = s.m, g = m.grade
    s.aplicar({ j: 0, k: 'zona', a: [90, 90, 200, 90, 200, 145, 90, 145] })
    expect(m.zonas.length).toBe(1)
    const A = g.predios[0], B = g.predios[1]
    expect(g.zona[g.cel(A.cx, A.cy)]).toBe(1)
    expect(g.zona[g.cel(B.cx, B.cy)]).toBe(0)
    // nenhum muro dentro de predio: todo muro e calcada/rua
    for (const sg of m.segmentos) for (const c of sg.celulas) expect(g.predio[c]).toBe(-1)
    // o predio B (de fora) nao ganhou celula de zona
    for (let c = 0; c < g.tipo.length; c++) if (g.predio[c] === 1) expect(g.zona[c]).toBe(0)
  })
})

describe('alocacao de origem', () => {
  it('guarnicao posta no predio se espalha: maioria no terreo e no teto', () => {
    const s = sim(mapa([predio(110, 92, 8)])), m = s.m
    m.fase = 0
    s.aplicar({ j: 0, k: 'guarnicao', a: [0, 0, 8] })
    const gu = m.guarnicoes[0]
    expect(gu.origem).toBe(1)
    const andares = gu.soldados.map((i) => m.e.andar[i]).sort((a, b) => a - b)
    expect(andares).toEqual([0, 0, 8, 8])
  })

  it('zumbis invadem: o terreo recua para cima; com vantagem, desce e retoma', () => {
    const s = sim(mapa([predio(110, 92, 8)])), m = s.m
    m.fase = 0
    s.aplicar({ j: 0, k: 'guarnicao', a: [0, 0, 8] })
    const gu = m.guarnicoes[0]
    m.fase = FASE_COMBATE
    const terreo = gu.soldados.filter((i) => m.e.andar[i] === 0)
    // horda dentro no terreo, maior que a tropa
    const p = m.grade.predios[0]
    const zs: number[] = []
    for (let k = 0; k < 6; k++) { const z = m.criarZumbi(m.grade.centroX(p.portas[0]), m.grade.centroY(p.portas[0]), 1); entrarPredio(m, z, 0); m.e.timer[z] = 30000; zs.push(z) }
    m.contarPopulacao()
    let subiu = false
    for (let t = 0; t < 60 && !subiu; t++) { s.passoMundo(); subiu = terreo.every((i) => m.e.tipo[i] !== T_SOLDADO || m.e.andar[i] >= 1 || m.e.degrau[i] > 0) }
    expect(subiu).toBe(true)
    // horda cai para menos da metade da tropa: retoma o terreo
    for (const z of zs) if (m.e.tipo[z] === T_ZUMBI) m.matar(z, 0)
    m.contarPopulacao()
    let voltou = false
    for (let t = 0; t < 200 && !voltou; t++) { s.passoMundo(); voltou = terreo.some((i) => m.e.tipo[i] === T_SOLDADO && m.e.andar[i] === 0 && m.e.degrau[i] === 0) }
    expect(voltou).toBe(true)
  })

  it('esquadrao posto na rua patrulha: vai sozinho atras da horda perto', () => {
    const s = sim(mapa()), m = s.m
    s.aplicar({ j: 0, k: 'tropa', a: [100, 100] })
    const gu = m.guarnicoes[0]
    expect(gu.origem).toBe(0)
    for (let k = 0; k < 5; k++) { const z = m.criarZumbi(260 + k, 100, 1); m.e.timer[z] = 30000 }
    m.e.criar(T_CIVIL, 380, 380) // um civil longe: sem civil a partida acaba
    m.contarPopulacao()
    for (let t = 0; t < 300; t++) s.passoMundo()
    const [x] = centro(s, gu.id)
    expect(x).toBeGreaterThan(170)
  })
})

describe('postos fixos', () => {
  it('sniper, morteiro e torreta vao sempre para o teto, qualquer andar pedido', () => {
    const s = sim(mapa([predio(110, 92, 7)])), m = s.m
    m.fase = 0
    for (const tipo of [1, 2, 3]) s.aplicar({ j: 0, k: 'guarnicao', a: [0, tipo, 2] })
    expect(m.guarnicoes.length).toBe(3)
    for (const gu of m.guarnicoes) {
      expect(gu.movel).toBe(false)
      expect(gu.andar).toBe(7)
      for (const i of gu.soldados) expect(m.e.andar[i]).toBe(7)
    }
  })
})
