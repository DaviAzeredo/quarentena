import { describe, expect, it } from 'vitest'
import type { MapaCompacto } from './mapa.ts'
import { Simulacao } from './sim.ts'
import { FASE_COMBATE, PASSA_CIVIL, PASSA_ZUMBI, TIME_EXERCITO, TIME_ZUMBI } from './mundo.ts'
import { G_FOGO, G_LIVRE, HP, OPS, T_CIVIL, T_ZUMBI } from './constantes.ts'
import { N_ARVORE, R3, R3A1, R3A2, R3B1, R3B2 } from './arvore.ts'
import { Q_ABRIGANDO, Q_COMBATE, Q_RECUANDO, passoEsquadroes } from './esquadroes.ts'

const predio = (x: number, y: number, a = 6, w = 20) => ({ pts: [x, y, x + w, y, x + w, y + w, x, y + w], andares: a })
const mapa = (): MapaCompacto => ({
  versao: 1, nome: 't', largura: 600, altura: 600, ruas: [], agua: [], rios: [], pontes: [], populacaoSugerida: 0, focos: [],
  predios: [predio(100, 100), predio(200, 100, 8, 40), predio(300, 300), predio(400, 100)],
})
/** cargas por habilidade [para, fogo, pesado, apc, cura] */
function sim(c: number[] = [2, 1, 1, 1, 1]) {
  const s = new Simulacao(mapa(), { semente: 7, populacao: 60, arvore: true, jogadores: [{ time: TIME_EXERCITO, humano: true }, { time: TIME_ZUMBI, humano: true }] })
  s.m.focos = []
  s.m.jogadores[0].dinheiro = 99999
  const v = new Array(N_ARVORE).fill(0)
  ;[R3, R3A1, R3A2, R3B1, R3B2].forEach((k, h) => { v[k] = c[h] })
  // o pai precisa de pelo menos uma carga
  if (v[R3A2] && !v[R3A1]) v[R3A1] = 1
  if ((v[R3A1] || v[R3B1]) && !v[R3]) v[R3] = 1
  if (v[R3B2] && !v[R3B1]) v[R3B1] = 1
  s.aplicar({ j: 0, k: 'arvore', a: v })
  return s
}
const combate = (s: Simulacao) => { s.m.fase = FASE_COMBATE; s.m.zumbisIniciados = true }

describe('operacoes especiais (Ramo 3)', () => {
  it('carga: so no combate, gasta uma por uso, recusa sem carga', () => {
    const s = sim(), m = s.m
    s.aplicar({ j: 0, k: 'ops', a: [0, 300, 250] })
    expect(m.guarnicoes.length).toBe(0) // preparacao
    combate(s)
    s.aplicar({ j: 0, k: 'ops', a: [0, 300, 250] })
    s.aplicar({ j: 0, k: 'ops', a: [0, 320, 250] })
    s.aplicar({ j: 0, k: 'ops', a: [0, 340, 250] }) // terceira: sem carga
    expect(m.guarnicoes.length).toBe(2)
    expect(s.hud().jogadores[0].cargas[0]).toBe(0)
    // paraquedista nao reembolsa
    const d0 = m.jogadores[0].dinheiro
    s.aplicar({ j: 0, k: 'reembolso', a: [m.guarnicoes[0].id] })
    expect(m.jogadores[0].dinheiro).toBe(d0)
  })

  it('paraquedistas sao elite: nivel cheio, vida em dobro, mais pentes; a tropa comum nao', () => {
    const s = sim(), m = s.m
    combate(s)
    s.aplicar({ j: 0, k: 'tropa', a: [480, 480] })
    s.aplicar({ j: 0, k: 'ops', a: [0, 480, 520] })
    const [comum, para] = m.guarnicoes
    expect(comum.elite).toBeFalsy()
    expect(para.elite).toBe(true)
    expect(para.nivel).toBe(OPS.para.nivel)
    expect(comum.nivel).toBe(1)
    expect(m.e.hp[para.soldados[0]]).toBe(HP.soldado * OPS.para.vida)
    expect(m.e.hp[comum.soldados[0]]).toBe(HP.soldado)
    expect(para.pentes).toBe(comum.pentes + OPS.para.pentes)
    expect(para.municao).toBeGreaterThan(comum.municao)
    expect(s.unidade(para.id, false).elite).toBe(true)
  })

  it('horda de 40 longe de predio: a tropa comum recua, o paraquedista segura e luta', () => {
    const modo = (ops: boolean): Set<number> => {
      const s = sim(), m = s.m
      combate(s)
      if (ops) s.aplicar({ j: 0, k: 'ops', a: [0, 480, 480] })
      else s.aplicar({ j: 0, k: 'tropa', a: [480, 480] })
      const gu = m.guarnicoes[0]
      for (let k = 0; k < 40; k++) { const z = m.criarZumbi(470 + (k % 10) * 1.5, 450 + Math.floor(k / 10) * 1.5, -1); m.e.timer[z] = 30000 }
      m.contarPopulacao()
      const vistos = new Set<number>()
      for (let t = 0; t < 40; t++) { s.passoMundo(); vistos.add(gu.modo) }
      return vistos
    }
    expect(modo(false).has(Q_RECUANDO)).toBe(true)
    const elite = modo(true)
    expect(elite.has(Q_RECUANDO)).toBe(false)
    expect(elite.has(Q_COMBATE)).toBe(true)
  })

  it('incendiario: linha que zumbi nao atravessa, queima quem estava nela e apaga', () => {
    expect(PASSA_ZUMBI[G_FOGO]).toBe(0)
    expect(PASSA_CIVIL[G_FOGO]).toBe(0)
    const s = sim(), m = s.m
    combate(s)
    const z = m.criarZumbi(300, 450, 1)
    m.contarPopulacao(); s.passoMundo()
    s.aplicar({ j: 0, k: 'ops', a: [1, 250, 450, 350, 450] })
    expect(m.e.tipo[z]).not.toBe(T_ZUMBI)
    expect(m.grade.tipo[m.grade.cel(300, 450)]).toBe(G_FOGO)
    expect(s.estruturas()!.fogo.length).toBeGreaterThan(0)
    for (let t = 0; t < m.emPassos(OPS.fogo.dur) + 2; t++) s.passoMundo()
    expect(m.grade.tipo[m.grade.cel(300, 450)]).toBe(G_LIVRE)
    expect(m.fogos.length).toBe(0)
  })

  it('ataque pesado: derruba o predio da linha sem Demolicao', () => {
    const s = sim(), m = s.m
    combate(s)
    const p = m.grade.predios[2]
    s.aplicar({ j: 0, k: 'ops', a: [2, p.cx - 60, p.cy, p.cx + 60, p.cy] })
    for (let t = 0; t < 40; t++) s.passoMundo()
    expect(m.desabado[2]).toBe(1)
  })

  it('blindado: um veiculo forte com a metralhadora, nunca entra em predio', () => {
    const s = sim(), m = s.m
    combate(s)
    s.aplicar({ j: 0, k: 'ops', a: [3, 300, 250] })
    const gu = m.guarnicoes[0]
    expect(gu.apc).toBe(true)
    expect(gu.soldados.length).toBe(1)
    expect(m.e.hp[gu.soldados[0]]).toBe(OPS.apc.vida)
    expect(s.hud().unidades[0].apc).toBe(true)
    gu.modo = Q_ABRIGANDO; gu.predio = 0
    passoEsquadroes(m)
    expect(gu.modo).not.toBe(Q_ABRIGANDO)
    expect(gu.predio).toBe(-1)
  })

  it('a cura: exige a pesquisa; zumbi no raio vira civil; contagio para na geracao maxima', () => {
    const s = sim(), m = s.m
    combate(s)
    const zs: number[] = []
    for (let k = 0; k < 40; k++) { const z = m.criarZumbi(300 + (k % 8) * 1.2, 450 + ((k / 8) | 0) * 1.2, 1); m.e.timer[z] = 9999; zs.push(z) }
    m.contarPopulacao(); s.passoMundo()
    s.aplicar({ j: 0, k: 'ops', a: [4, 300, 450] })
    expect(m.curando.length).toBe(0)
    expect(s.hud().jogadores[0].cargas[4]).toBe(1) // recusada: carga fica
    m.jogadores[0].curaPronta = true
    s.aplicar({ j: 0, k: 'ops', a: [4, 300, 452] })
    expect(m.curando.length).toBeGreaterThan(0)
    const nz0 = m.nZumbis
    let gMax = 0
    for (let t = 0; t < m.emPassos(OPS.cura.tempo * 4); t++) { s.passoMundo(); for (const i of m.curando) gMax = Math.max(gMax, m.e.curaGer[i]) }
    expect(m.curados).toBeGreaterThan(0)
    expect(gMax).toBeLessThanOrEqual(OPS.cura.geracoes)
    const civis = zs.filter((z) => m.e.tipo[z] === T_CIVIL).length
    expect(civis).toBe(m.curados)
    expect(m.nZumbis).toBeLessThanOrEqual(nz0 - m.curados)
  })

  it('determinismo: mesmas ordens, mesma assinatura', () => {
    const rodar = () => {
      const s = sim(), m = s.m
      combate(s); m.jogadores[0].curaPronta = true
      for (let k = 0; k < 20; k++) m.criarZumbi(300 + k, 450, 1)
      m.contarPopulacao()
      s.aplicar({ j: 0, k: 'ops', a: [1, 250, 400, 350, 400] })
      s.aplicar({ j: 0, k: 'ops', a: [4, 305, 450] })
      s.aplicar({ j: 0, k: 'ops', a: [3, 200, 300] })
      for (let t = 0; t < 120; t++) s.passoMundo()
      return s.assinatura()
    }
    expect(rodar()).toBe(rodar())
  })
})
