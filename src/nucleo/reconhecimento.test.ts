import { describe, expect, it } from 'vitest'
import type { MapaCompacto } from './mapa.ts'
import { Simulacao } from './sim.ts'
import { FASE_COMBATE, TIME_EXERCITO } from './mundo.ts'
import { CICLO, OCULTO_EXERCITO, PASSOS_POR_S, T_CIVIL } from './constantes.ts'
import { Q_SAINDO } from './esquadroes.ts'
import { entrarPredio } from './predios.ts'

/*
 * Regra do David (2026-12-05): o exercito so sabe quantos zumbis ha num andar com um soldado nele ou
 * depois que um drone passa e cataloga. Antes, a tropa lia a ocupacao verdadeira (m.ocZumb) de longe.
 */
const predio = (x: number, y: number, a = 6, w = 16) => ({ pts: [x, y, x + w, y, x + w, y + w, x, y + w], andares: a })
const mapa = (predios: { pts: number[]; andares: number }[] = []): MapaCompacto => ({ versao: 1, nome: 't', largura: 600, altura: 600, predios, ruas: [], agua: [], rios: [], pontes: [], populacaoSugerida: 0, focos: [] })
function sim(mp: MapaCompacto) {
  const s = new Simulacao(mp, { semente: 4, populacao: 0, jogadores: [{ time: TIME_EXERCITO, humano: true }] })
  s.m.fase = FASE_COMBATE; s.m.zumbisIniciados = true; s.m.focos = []
  s.m.jogadores[0].dinheiro = 99999
  s.m.e.criar(T_CIVIL, 590, 590) // sem civil a partida acaba
  return s
}
/** zumbis parados no andar f do predio b */
function dentro(s: Simulacao, b: number, f: number, n: number): number[] {
  const m = s.m, p = m.grade.predios[b], out: number[] = []
  for (let k = 0; k < n; k++) { const z = m.criarZumbi(m.grade.centroX(p.portas[0]), m.grade.centroY(p.portas[0]), -1); entrarPredio(m, z, b); m.e.andar[z] = f; m.e.timer[z] = 30000; out.push(z) }
  m.contarPopulacao()
  return out
}
/** um drone por cima do ponto durante um passo */
function dronePassa(s: Simulacao, x: number, y: number): void {
  const m = s.m
  m.aeronaves.push({ id: m.novoId(), tipo: 'drone', dono: 0, x, y, z: 28, ang: 0, alvoX: x, alvoY: y, predio: -1, fase: 1, t: 0, municao: 0, cargas: 0, embarcados: 0 })
  s.passoMundo()
  m.aeronaves = m.aeronaves.filter((a) => a.tipo !== 'drone')
}

describe('o que o exercito sabe de cada andar', () => {
  it('soldado no andar 0 sabe so do andar 0; os zumbis do andar 3 ficam desconhecidos', () => {
    const s = sim(mapa([predio(200, 200)])), m = s.m
    m.fase = 0
    s.aplicar({ j: 0, k: 'guarnicao', a: [0, 0, 0] })
    m.fase = FASE_COMBATE
    dentro(s, 0, 3, 3)
    s.passoMundo()
    expect(m.ocZumb[0]).toBe(3) // estao la
    expect(m.rec.andar(0, 0, 0)).toBe(0)
    expect(m.rec.andar(0, 3, 0)).toBe(-1) // ninguem viu
    expect(m.rec.conhecidos(0, 0)).toBe(0)
  })

  it('drone passando por cima cataloga todos os andares', () => {
    const s = sim(mapa([predio(200, 200)])), m = s.m
    dentro(s, 0, 3, 3)
    s.passoMundo()
    expect(m.rec.andar(0, 3, 0)).toBe(-1)
    dronePassa(s, 208, 208)
    expect(m.rec.andar(0, 3, 0)).toBe(3)
    expect(m.rec.andar(0, 1, 0)).toBe(0)
    expect(m.rec.conhecidos(0, 0)).toBe(3)
  })

  it('esquadrao nao vai limpar predio de que nada sabe; depois do drone, vai', () => {
    const s = sim(mapa([predio(300, 300)])), m = s.m
    s.aplicar({ j: 0, k: 'tropa', a: [260, 308] })
    const gu = m.guarnicoes[0]
    dentro(s, 0, 2, 2)
    for (let t = 0; t < 40; t++) s.passoMundo()
    expect(gu.limpar).toBe(0)
    dronePassa(s, 308, 308)
    for (let t = 0; t < 40 && !gu.limpar; t++) s.passoMundo()
    expect(gu.limpar).toBe(1)
  })

  it('limpando, acha mais zumbis do que soldados e sai (nao sabia antes de entrar)', () => {
    const s = sim(mapa([predio(300, 300)])), m = s.m
    s.aplicar({ j: 0, k: 'tropa', a: [260, 308] })
    const gu = m.guarnicoes[0]
    dentro(s, 0, 1, 2)
    dronePassa(s, 308, 308) // o drone viu 2
    dentro(s, 0, 3, 30) // depois entraram mais 30 no andar 3 (o esquadrao tem 8)
    let saiu = false
    for (let t = 0; t < 600 && !saiu; t++) { s.passoMundo(); saiu = gu.abortos > 0 }
    expect(saiu).toBe(true)
    expect(gu.modo === Q_SAINDO || gu.predio < 0).toBe(true)
  })
})

describe('exercito da IA: drone de reconhecimento', () => {
  it('a IA manda o drone aos predios perto do esquadrao, descobre os zumbis e o esquadrao vai limpar', () => {
    const s = new Simulacao(mapa([predio(300, 300)]), { semente: 4, populacao: 0, jogadores: [{ time: TIME_EXERCITO, humano: false }] }), m = s.m
    m.fase = FASE_COMBATE; m.zumbisIniciados = true; m.focos = []
    m.e.criar(T_CIVIL, 590, 590)
    const jog = m.jogadores[0]
    jog.dinheiro = 99999
    s.aplicar({ j: 0, k: 'tropa', a: [240, 308] })
    jog.dinheiro = 600 // da para o drone (300), nao para outro esquadrao
    jog.recargas.helicoptero = jog.recargas.bombardeio = jog.recargas.resgate = 1e9
    const gu = m.guarnicoes[0]
    dentro(s, 0, 2, 2)
    let drone = false
    for (let t = 0; t < 200 && !gu.limpar; t++) { s.passoMundo(); if (m.aeronaves.some((a) => a.tipo === 'drone')) drone = true }
    expect(drone).toBe(true)
    expect(m.rec.andar(0, 2, 0)).toBeGreaterThanOrEqual(0)
    expect(gu.limpar).toBe(1)
  })
})

describe('zona: predio da area', () => {
  it('cria a zona sobre predio com zumbi que ninguem viu; com o drone sabendo, recusa', () => {
    const area = [180, 180, 260, 180, 260, 260, 180, 260]
    const s1 = sim(mapa([predio(200, 200)])), m1 = s1.m
    dentro(s1, 0, 2, 3)
    s1.passoMundo()
    s1.aplicar({ j: 0, k: 'zona', a: area })
    expect(m1.zonas.length).toBe(1)
    const s2 = sim(mapa([predio(200, 200)])), m2 = s2.m
    dentro(s2, 0, 2, 3)
    dronePassa(s2, 208, 208)
    s2.aplicar({ j: 0, k: 'zona', a: area })
    expect(m2.zonas.length).toBe(0)
    expect(m2.mensagens.some((mm) => /predio da area/.test(mm.txt))).toBe(true)
  })
})

describe('tela do exercito', () => {
  it('zumbi dentro de predio sai marcado oculto, salvo no andar com soldado ou sob o drone', () => {
    const s = sim(mapa([predio(200, 200)])), m = s.m
    m.fase = 0
    s.aplicar({ j: 0, k: 'guarnicao', a: [0, 0, 0] })
    m.fase = FASE_COMBATE
    const [z0] = dentro(s, 0, 0, 1) // andar 0, com a tropa
    const [z3] = dentro(s, 0, 3, 1) // andar 3, ninguem
    const zr = m.criarZumbi(400, 400, -1); m.e.timer[zr] = 30000 // na rua
    s.passoMundo()
    const pos = new Int16Array(m.e.hi * 3), cor = new Uint8Array(m.e.hi)
    s.escreverPosicoes(pos, cor)
    expect(cor[z3] & OCULTO_EXERCITO).toBe(OCULTO_EXERCITO)
    expect(cor[z0] & OCULTO_EXERCITO).toBe(0)
    expect(cor[zr] & OCULTO_EXERCITO).toBe(0)
    dronePassa(s, 208, 208)
    s.escreverPosicoes(pos, cor)
    expect(cor[z3] & OCULTO_EXERCITO).toBe(0)
  })

  it('zumbi no teto: visto de dia (satelite), oculto a noite sem soldado nem drone', () => {
    const s = sim(mapa([predio(200, 200)])), m = s.m
    m.fase = FASE_COMBATE
    const [zt] = dentro(s, 0, 6, 1) // teto do predio de 6 andares
    const [z5] = dentro(s, 0, 5, 1) // ultimo andar coberto
    const pos = new Int16Array(m.e.hi * 3), cor = new Uint8Array(m.e.hi)
    s.escreverPosicoes(pos, cor)
    expect(cor[zt] & OCULTO_EXERCITO).toBe(0)
    expect(cor[z5] & OCULTO_EXERCITO).toBe(OCULTO_EXERCITO)
    m.passo = (CICLO.dia + CICLO.tarde + 60) * PASSOS_POR_S // noite
    s.escreverPosicoes(pos, cor)
    expect(cor[zt] & OCULTO_EXERCITO).toBe(OCULTO_EXERCITO)
  })
})
