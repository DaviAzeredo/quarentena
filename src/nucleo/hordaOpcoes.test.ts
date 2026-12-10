import { describe, expect, it } from 'vitest'
import type { MapaCompacto } from './mapa.ts'
import { Simulacao } from './sim.ts'
import { FASE_COMBATE, FASE_FIM, TIME_EXERCITO, TIME_ZUMBI } from './mundo.ts'
import {
  AH_BILE, AH_BOLSA, AH_CASULO, ARMADILHA_H, ARMADILHAS_H, C_ABRIGADO, COLONIA, COR_MUTACAO, CUSPE, ESTOURO, G_ATIRADOR, HP, M_CUSPIDOR, M_ESCALADOR,
  M_PUSTULENTO, MUTACOES, N_MUTACOES, T_CIVIL, T_SOLDADO, T_ZUMBI, mutacaoDaCor,
} from './constantes.ts'
import { COL_TUMOR } from './colonias.ts'
import { lentoEm } from './armadilhasHorda.ts'
import { explosao } from './combate.ts'
import { entrarPredio } from './predios.ts'

/*
 * Opcoes da horda equivalentes as do exercito (2026-12-09): tres mutantes novos (cuspidor,
 * escalador, pustulento), tumor e colonias novas, nivel de colonia, armadilhas da horda (casulo,
 * bolsa acida, bile). Mapa aberto 600 x 600 com uma fileira de predios.
 */
const predio = (x: number, y: number, a = 4, w = 20) => ({ pts: [x, y, x + w, y, x + w, y + w, x, y + w], andares: a })
const mapa = (): MapaCompacto => ({
  versao: 1, nome: 't', largura: 600, altura: 600, ruas: [], agua: [], rios: [], pontes: [], populacaoSugerida: 0, focos: [],
  predios: [predio(100, 100), predio(140, 100), predio(180, 100), predio(220, 100), predio(460, 460)],
})
function sim(prep = false, semente = 6) {
  const s = new Simulacao(mapa(), { semente, populacao: 0, jogadores: [{ time: TIME_EXERCITO, humano: true }, { time: TIME_ZUMBI, humano: true }] })
  s.m.focos = []
  if (!prep) { s.m.fase = FASE_COMBATE; s.m.zumbisIniciados = true }
  s.m.jogadores[1].biomassa = 1000
  s.m.jogadores[0].dinheiro = 99999
  s.m.e.criar(T_CIVIL, 590, 10); s.m.contarPopulacao()
  return s
}
const passos = (s: Simulacao, seg: number) => { for (let t = 0; t < s.m.emPassos(seg) + 4; t++) s.passoMundo() }
/** soldado parado (sem guarnicao: nao anda nem atira) */
function soldado(s: Simulacao, x: number, y: number): number { const i = s.m.e.criar(T_SOLDADO, x, y); s.m.e.dono[i] = 0; s.m.e.hp[i] = HP.soldado; s.m.e.timer[i] = 30000; s.m.contarPopulacao(); return i }
function zumbi(s: Simulacao, x: number, y: number, sub: number): number { const i = s.m.criarZumbi(x, y, 1, sub); s.m.contarPopulacao(); return i }
const conta = (s: Simulacao, f: (i: number) => boolean) => { let n = 0; for (let i = 0; i < s.m.e.hi; i++) if (f(i)) n++; return n }

describe('mutantes novos', () => {
  it('tabela: 7 mutacoes, cor do ponto propria e inversa', () => {
    expect(MUTACOES.length).toBe(N_MUTACOES)
    expect(new Set(COR_MUTACAO).size).toBe(N_MUTACOES)
    for (let k = 0; k < N_MUTACOES; k++) expect(mutacaoDaCor(COR_MUTACAO[k])).toBe(k)
    const s = sim(), i = zumbi(s, 300, 300, M_PUSTULENTO)
    const pos = new Int16Array(s.m.e.hi * 3), cor = new Uint8Array(s.m.e.hi)
    s.escreverPosicoes(pos, cor)
    expect(cor[i]).toBe(COR_MUTACAO[M_PUSTULENTO])
  })

  it('mutar cria os novos tipos pelo custo', () => {
    const s = sim(), m = s.m
    zumbi(s, 300, 300, 0)
    s.aplicar({ j: 1, k: 'mutar', a: [300, 300, M_CUSPIDOR] })
    expect(m.jogadores[1].biomassa).toBe(1000 - MUTACOES[M_CUSPIDOR].custo)
    expect(conta(s, (i) => m.e.tipo[i] === T_ZUMBI && m.e.sub[i] === M_CUSPIDOR)).toBe(1)
  })

  it('cuspidor: cospe de longe no soldado da rua sem chegar perto, e o soldado zerado vira zumbi', () => {
    const s = sim(), m = s.m
    const z = zumbi(s, 300, 300, M_CUSPIDOR), sd = soldado(s, 312, 300)
    m.e.hp[z] = 30000
    passos(s, CUSPE.cada * 2)
    expect(m.e.tipo[sd] === T_ZUMBI || m.e.hp[sd] < HP.soldado).toBe(true)
    expect(Math.abs(m.e.x[z] - 300)).toBeLessThan(3) // parado cuspindo
    passos(s, CUSPE.cada * Math.ceil(HP.soldado / CUSPE.dano) + 2)
    expect(m.e.tipo[sd]).toBe(T_ZUMBI)
  })

  it('cuspidor: alcanca o posto no teto', () => {
    const s = sim(), m = s.m
    s.aplicar({ j: 0, k: 'guarnicao', a: [0, G_ATIRADOR, 1] })
    const gu = m.guarnicoes[0]
    expect(gu).toBeTruthy()
    const z = zumbi(s, 110, 132, M_CUSPIDOR)
    m.e.hp[z] = 30000
    const antes = gu.soldados.map((i) => m.e.hp[i]).reduce((a, b) => a + b, 0)
    passos(s, CUSPE.cada * 2)
    const depois = gu.soldados.filter((i) => m.e.tipo[i] === T_SOLDADO).map((i) => m.e.hp[i]).reduce((a, b) => a + b, 0)
    expect(depois).toBeLessThan(antes)
  })

  it('escalador entra pela janela no predio barricado; o comum fica arrombando', () => {
    const roda = (sub: number) => {
      const s = sim(), m = s.m, p = 0, porta = m.grade.predios[p].portas[0]
      const px = m.grade.centroX(porta), py = m.grade.centroY(porta)
      s.aplicar({ j: 0, k: 'barricada', a: [p, -1] })
      const hp0 = m.portaHp[p]
      const c = m.e.criar(T_CIVIL, px, py); m.celDe[c] = porta; entrarPredio(m, c, p); m.e.estado[c] = C_ABRIGADO
      const z = zumbi(s, px, py - 4, sub)
      m.e.hp[z] = 30000
      passos(s, 8)
      return { dentro: m.e.camada[z] === p, hp0, hp: m.portaHp[p] }
    }
    const comum = roda(0), esc = roda(M_ESCALADOR)
    expect(comum.hp0).toBeGreaterThan(0)
    expect(comum.dentro).toBe(false)
    expect(comum.hp).toBeLessThan(comum.hp0)
    expect(esc.dentro).toBe(true)
    expect(esc.hp).toBe(esc.hp0)
  })

  it('pustulento estoura ao morder: fere o soldado perto e infecta civis em volta', () => {
    const s = sim(), m = s.m
    const z = zumbi(s, 300, 300, M_PUSTULENTO)
    const civ = m.e.criar(T_CIVIL, 300.4, 300), civ2 = m.e.criar(T_CIVIL, 302.5, 301); m.e.timer[civ] = 30000; m.e.timer[civ2] = 30000
    const sd = soldado(s, 305, 300)
    m.contarPopulacao()
    for (let t = 0; t < 6; t++) s.passoMundo()
    expect(m.e.tipo[z] === T_ZUMBI && m.e.sub[z] === M_PUSTULENTO).toBe(false)
    expect(m.e.tipo[civ]).toBe(T_ZUMBI)
    expect(m.e.tipo[civ2]).toBe(T_ZUMBI)
    expect(m.e.tipo[sd] === T_ZUMBI || m.e.hp[sd] <= HP.soldado - ESTOURO.dano).toBe(true)
  })

  it('pustulento estoura ao morrer por tiro', () => {
    const s = sim(), m = s.m
    const z = zumbi(s, 300, 300, M_PUSTULENTO), sd = soldado(s, 304, 300)
    m.e.timer[z] = 30000
    m.matar(z, 0)
    expect(m.estouros.length).toBe(7)
    s.passoMundo()
    expect(m.estouros.length).toBe(0)
    expect(m.e.tipo[sd]).toBe(T_ZUMBI) // 140 de dano em 100 de vida
  })
})

describe('colonias novas e nivel', () => {
  it('tumor rende biomassa, comeca escondido e nao gera zumbi', () => {
    const s = sim(), m = s.m
    const z = zumbi(s, 20, 580, 0); m.e.timer[z] = 30000 // sem horda o tumor nao segura a partida
    s.aplicar({ j: 1, k: 'colonia', a: [4, COL_TUMOR] })
    expect(m.coloniasH[0].vista).toBe(false)
    const b0 = m.jogadores[1].biomassa
    const z0 = conta(s, (i) => m.e.tipo[i] === T_ZUMBI)
    passos(s, COLONIA.cada[COL_TUMOR] * 3)
    const ganho = m.jogadores[1].biomassa - b0
    // passiva (1/s) mais o tumor
    expect(ganho).toBeGreaterThanOrEqual(COLONIA.leva[COL_TUMOR] * 3 + COLONIA.cada[COL_TUMOR] * 3 * 0.9)
    expect(conta(s, (i) => m.e.tipo[i] === T_ZUMBI)).toBe(z0)
  })

  it('contagem da leva no hud nao para em 0 s esperando a janela de 2 s (nem depois de evoluir)', () => {
    const s = sim(), m = s.m
    const z = zumbi(s, 20, 580, 0); m.e.timer[z] = 30000
    s.aplicar({ j: 1, k: 'colonia', a: [4, COL_TUMOR] })
    const c = m.coloniasH[0]
    let levas = 0, zeros = 0
    for (let t = 0; t < m.emPassos(COLONIA.cada[COL_TUMOR] * 4); t++) {
      if (t === 7) s.aplicar({ j: 1, k: 'evoluir', a: [4] })
      const antes = c.prox
      s.passoMundo()
      if (c.prox !== antes && m.passo >= antes) levas++
      else if (Math.ceil(s.hud().colonias[0].prox) === 0) zeros++
    }
    expect(c.nivel).toBe(2)
    expect(levas).toBeGreaterThanOrEqual(3)
    expect(zeros).toBe(0)
  })

  it('colonias de cuspidores e escaladores soltam o tipo delas', () => {
    const s = sim(), m = s.m
    s.aplicar({ j: 1, k: 'colonia', a: [0, M_CUSPIDOR] })
    s.aplicar({ j: 1, k: 'colonia', a: [4, M_ESCALADOR] })
    expect(m.coloniasH.length).toBe(2)
    passos(s, COLONIA.cada[M_CUSPIDOR])
    expect(conta(s, (i) => m.e.tipo[i] === T_ZUMBI && m.e.sub[i] === M_CUSPIDOR)).toBe(COLONIA.leva[M_CUSPIDOR])
    expect(conta(s, (i) => m.e.tipo[i] === T_ZUMBI && m.e.sub[i] === M_ESCALADOR)).toBe(COLONIA.leva[M_ESCALADOR])
  })

  it('evoluir: cobra, sobe ate o nivel 3 e encurta o intervalo', () => {
    const s = sim(), m = s.m
    s.aplicar({ j: 1, k: 'colonia', a: [0, 2] })
    const c = m.coloniasH[0], b = m.jogadores[1].biomassa
    s.aplicar({ j: 0, k: 'evoluir', a: [0] }) // nao e do exercito
    expect(c.nivel).toBe(1)
    s.aplicar({ j: 1, k: 'evoluir', a: [0] })
    expect(c.nivel).toBe(2)
    expect(m.jogadores[1].biomassa).toBe(b - Math.round(COLONIA.custo[2] * COLONIA.nivel.preco[0]))
    s.aplicar({ j: 1, k: 'evoluir', a: [0] }); s.aplicar({ j: 1, k: 'evoluir', a: [0] })
    expect(c.nivel).toBe(3)
    expect(s.hud().colonias[0].cada).toBeCloseTo(COLONIA.cada[2] * COLONIA.nivel.cada[2])
    expect(s.hud().colonias[0].evoluir).toBe(0)
  })
})

describe('armadilhas da horda', () => {
  it('casulo: escondido, arma depois do surto, civil nao aciona, soldado aciona e solta a leva', () => {
    const s = sim(true), m = s.m
    s.aplicar({ j: 1, k: 'armadilhaH', a: [AH_CASULO, 300, 300] })
    s.aplicar({ j: 0, k: 'armadilhaH', a: [AH_CASULO, 350, 300] }) // exercito nao arma
    expect(m.armadilhasH.length).toBe(1)
    expect(s.estruturas()!.armadilhasH[0].vista).toBe(false)
    m.fase = FASE_COMBATE; m.zumbisIniciados = true
    const z = zumbi(s, 20, 580, 0); m.e.timer[z] = 30000
    const civ = m.e.criar(T_CIVIL, 303, 300); m.e.timer[civ] = 30000; m.contarPopulacao()
    passos(s, ARMADILHA_H.arma + 2)
    expect(m.armadilhasH.length).toBe(1) // civil em cima, armado: nada
    const z0 = conta(s, (i) => m.e.tipo[i] === T_ZUMBI)
    soldado(s, 305, 300)
    s.passoMundo(); s.passoMundo()
    expect(m.armadilhasH.length).toBe(0)
    expect(conta(s, (i) => m.e.tipo[i] === T_ZUMBI) - z0).toBeGreaterThanOrEqual(ARMADILHAS_H[AH_CASULO].leva as number)
  })

  it('casulo e bolsa: nao armam antes do tempo, recusam perto da tropa e tem recarga no surto', () => {
    const s = sim(), m = s.m
    s.aplicar({ j: 1, k: 'armadilhaH', a: [AH_BOLSA, 300, 300] })
    const a = m.armadilhasH[0]
    soldado(s, a.x + 1, a.y)
    s.passoMundo(); s.passoMundo()
    expect(m.armadilhasH.length).toBe(1) // ainda armando
    s.aplicar({ j: 1, k: 'detonarH', a: [a.id] })
    expect(m.armadilhasH.length).toBe(1)
    s.aplicar({ j: 1, k: 'armadilhaH', a: [AH_CASULO, 400, 400] })
    expect(m.armadilhasH.length).toBe(1) // recarga
    passos(s, ARMADILHA_H.recarga)
    s.aplicar({ j: 0, k: 'guarnicao', a: [1, G_ATIRADOR, 4] })
    s.aplicar({ j: 1, k: 'armadilhaH', a: [AH_CASULO, 150, 125] }) // posto a menos de 25 m
    expect(m.armadilhasH.filter((x) => x.tipo === AH_CASULO).length).toBe(0)
  })

  it('tumor nao segura o fim: 0 zumbis com so um tumor acaba a partida', () => {
    const s = sim(), m = s.m
    s.aplicar({ j: 1, k: 'colonia', a: [4, COL_TUMOR] })
    for (let t = 0; t < 10; t++) s.passoMundo()
    expect(m.fase).toBe(FASE_FIM)
  })

  it('bolsa: armada, soldado em cima estoura e fere; detonar estoura; explosao do exercito destroi', () => {
    const s = sim(), m = s.m
    const z = zumbi(s, 20, 580, 0); m.e.timer[z] = 30000
    s.aplicar({ j: 1, k: 'armadilhaH', a: [AH_BOLSA, 300, 300] })
    const a = m.armadilhasH[0]
    passos(s, ARMADILHA_H.arma)
    const sd = soldado(s, a.x + 1, a.y)
    s.passoMundo(); s.passoMundo()
    expect(m.armadilhasH.length).toBe(0)
    expect(m.e.tipo[sd]).toBe(T_ZUMBI)
    s.aplicar({ j: 1, k: 'armadilhaH', a: [AH_BOLSA, 400, 400] })
    passos(s, ARMADILHA_H.arma)
    const sd2 = soldado(s, m.armadilhasH[0].x + 6, m.armadilhasH[0].y)
    s.aplicar({ j: 1, k: 'detonarH', a: [m.armadilhasH[0].id] })
    s.passoMundo()
    expect(m.e.tipo[sd2]).toBe(T_ZUMBI)
    passos(s, ARMADILHA_H.recarga)
    s.aplicar({ j: 1, k: 'armadilhaH', a: [AH_CASULO, 200, 400] })
    expect(m.armadilhasH.length).toBe(1)
    explosao(m, 200, 400, 6, 100, 0, 0)
    expect(m.armadilhasH.length).toBe(0)
  })

  it('bile: so no surto, deixa a celula lenta e seca no tempo', () => {
    const s = sim(true), m = s.m
    s.aplicar({ j: 1, k: 'armadilhaH', a: [AH_BILE, 300, 300] })
    expect(m.armadilhasH.length).toBe(0)
    m.fase = FASE_COMBATE; m.zumbisIniciados = true
    // um zumbi longe e preso: sem horda a partida acaba
    const z = zumbi(s, 20, 580, 0); m.e.timer[z] = 30000
    s.aplicar({ j: 1, k: 'armadilhaH', a: [AH_BILE, 300, 300] })
    expect(m.armadilhasH[0].vista).toBe(true)
    const c = m.grade.cel(300, 300), longe = m.grade.cel(300, 340)
    expect(lentoEm(m, c)).toBe(ARMADILHAS_H[AH_BILE].lento)
    expect(lentoEm(m, longe)).toBe(1)
    passos(s, ARMADILHAS_H[AH_BILE].dur as number)
    expect(m.armadilhasH.length).toBe(0)
    expect(lentoEm(m, c)).toBe(1)
  })

  it('limite por tipo e biomassa', () => {
    const s = sim(), m = s.m
    for (let k = 0; k < 6; k++) { s.aplicar({ j: 1, k: 'armadilhaH', a: [AH_CASULO, 100 + k * 40, 400] }); m.jogadores[1].recargas.armadilhaH = 0 }
    expect(m.armadilhasH.length).toBe(ARMADILHAS_H[AH_CASULO].max)
    m.jogadores[1].biomassa = 0
    s.aplicar({ j: 1, k: 'armadilhaH', a: [AH_BOLSA, 300, 500] })
    expect(m.armadilhasH.length).toBe(ARMADILHAS_H[AH_CASULO].max)
  })
})

it('deterministico com as opcoes novas', () => {
  const roda = () => {
    const s = sim(false, 9), m = s.m
    for (let k = 0; k < 40; k++) zumbi(s, 280 + (k % 8) * 3, 280 + Math.floor(k / 8) * 3, 0)
    for (let k = 0; k < 30; k++) { const c = m.e.criar(T_CIVIL, 330 + (k % 6) * 4, 330 + Math.floor(k / 6) * 4); void c }
    m.contarPopulacao()
    s.aplicar({ j: 1, k: 'mutar', a: [280, 280, M_CUSPIDOR] })
    s.aplicar({ j: 1, k: 'mutar', a: [300, 290, M_PUSTULENTO] })
    s.aplicar({ j: 1, k: 'colonia', a: [4, COL_TUMOR] })
    s.aplicar({ j: 1, k: 'colonia', a: [0, M_ESCALADOR] })
    s.aplicar({ j: 1, k: 'armadilhaH', a: [AH_CASULO, 360, 360] })
    s.aplicar({ j: 1, k: 'armadilhaH', a: [AH_BILE, 340, 340] })
    passos(s, 60)
    return s.assinatura()
  }
  expect(roda()).toBe(roda())
})
