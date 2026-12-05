import { describe, expect, it } from 'vitest'
import type { MapaCompacto } from './mapa.ts'
import { DURACAO_MAX_S, Simulacao } from './sim.ts'
import { FASE_COMBATE, FASE_FIM, TIME_EXERCITO, TIME_ZUMBI } from './mundo.ts'
import { A_HOLOFOTE, G_ATIRADOR, G_METRALHADORA, M_BAIACU, M_COMUM, M_CORREDOR, M_ESTALADOR, PASSOS_POR_S, T_CIVIL, T_ZUMBI, Z_CACANDO } from './constantes.ts'
import { BOTE, CACAR, DIA, ESQUECE, NOITE, SEGURAR, UM } from './aprendizado.ts'
import { esconderEstalador } from './horda.ts'
import { Q_ABRIGANDO } from './esquadroes.ts'

/*
 * Aprendizado na partida: cada caso compara a mesma cena com e sem `aprender` (o comportamento
 * muda pelo que a memoria aprendeu, nao por regra fixa) e falha no codigo de antes.
 */
type P = { pts: number[]; andares: number }
const mapa = (predios: P[] = [], L = 600): MapaCompacto => ({ versao: 1, nome: 't', largura: L, altura: L, predios, ruas: [], agua: [], rios: [], pontes: [], populacaoSugerida: 0, focos: [] })
const predio = (x: number, y: number, a = 5, w = 16): P => ({ pts: [x, y, x + w, y, x + w, y + w, x, y + w], andares: a })
function sim(mp: MapaCompacto, aprender = true, humano = true) {
  const s = new Simulacao(mp, { semente: 3, populacao: 0, jogadores: [{ time: TIME_EXERCITO, humano }], aprender })
  s.m.fase = FASE_COMBATE; s.m.zumbisIniciados = true; s.m.focos = []
  s.m.jogadores[0].dinheiro = 99999
  return s
}
const parado = (s: Simulacao, x: number, y: number) => { const z = s.m.criarZumbi(x, y, -1); s.m.e.timer[z] = 30000; return z }
/** passo no meio da noite e no ultimo minuto do dia (ciclo: dia 600 s, entardecer 60, noite 420, amanhecer 60) */
const P_NOITE = Math.round(800 * PASSOS_POR_S)
const P_ANOITECER = Math.round(575 * PASSOS_POR_S)
/** um ciclo inteiro de dia e noite (1140 s) */
const P_CICLO = Math.round(1140 * PASSOS_POR_S)
/** refaz o que a memoria tira dos contadores (como a cada 16 s na partida) */
function refazer(s: Simulacao, luz: number) {
  const m = s.m
  m.passo += ESQUECE
  m.mem!.atualizar(m, luz)
}

describe('memoria: quem aprende e o que ela guarda', () => {
  it('liga para a horda sem jogador zumbi humano e para o exercito da IA; nunca humano x humano', () => {
    const mp = mapa()
    const solo = new Simulacao(mp, { semente: 1, populacao: 0, jogadores: [{ time: TIME_EXERCITO, humano: true }] })
    expect(solo.m.mem?.horda).toBe(true)
    expect(solo.m.mem?.exercito).toBe(false)
    const contraIA = new Simulacao(mp, { semente: 1, populacao: 0, jogadores: [{ time: TIME_EXERCITO, humano: false }, { time: TIME_ZUMBI, humano: true }] })
    expect(contraIA.m.mem?.horda).toBe(false)
    expect(contraIA.m.mem?.exercito).toBe(true)
    const pvp = new Simulacao(mp, { semente: 1, populacao: 0, jogadores: [{ time: TIME_EXERCITO, humano: true }, { time: TIME_ZUMBI, humano: true }] })
    expect(pvp.m.mem).toBeNull()
    const desligado = new Simulacao(mp, { semente: 1, populacao: 0, jogadores: [{ time: TIME_EXERCITO, humano: false }], aprender: false })
    expect(desligado.m.mem).toBeNull()
  })

  it('abate, mordida e perda caem no bloco e na fase; a memoria da noite atravessa o dia', () => {
    const s = sim(mapa()), m = s.m, mem = m.mem!
    const z = m.criarZumbi(100, 100, -1)
    m.matar(z, 0)
    expect(mem.mortesZ[DIA][mem.bloco(100, 100)]).toBe(UM)
    expect(mem.mortesPor[DIA][M_COMUM]).toBe(UM)
    m.passo = P_NOITE; mem.atualizar(m, 0)
    const c = m.e.criar(T_CIVIL, 300, 300)
    m.infectar(c, -1)
    expect(mem.mordidas[NOITE][mem.bloco(300, 300)]).toBe(UM)
    // um dia inteiro esquecendo: a noite fica como estava
    m.passo = P_CICLO + 100 * PASSOS_POR_S
    for (let k = 0; k < 30; k++) refazer(s, 1)
    expect(mem.mordidas[NOITE][mem.bloco(300, 300)]).toBe(UM)
    expect(mem.mortesZ[DIA][mem.bloco(100, 100)]).toBe(0)
    // de noite ela esquece
    m.passo = P_CICLO + P_NOITE
    for (let k = 0; k < 30; k++) refazer(s, 0)
    expect(mem.mordidas[NOITE][mem.bloco(300, 300)]).toBe(0)
  })
})

describe('horda aprende o exercito', () => {
  /** tropa atirando num baiacu (barulho em 200,200) e horda a ~105 m, fora da vista */
  function moedor(aprender: boolean, noite: boolean) {
    const s = sim(mapa(), aprender), m = s.m
    s.aplicar({ j: 0, k: 'tropa', a: [200, 200] })
    m.guarnicoes[0].origem = 1
    const alvo = parado(s, 225, 200); m.e.sub[alvo] = M_BAIACU; m.e.hp[alvo] = 1200
    // a tropa ja matou 20 zumbis ali de dia sem perder ninguem
    if (m.mem) {
      m.mem.mortesZ[DIA][m.mem.bloco(215, 200)] = 20 * UM; m.mem.mortesPor[DIA][M_COMUM] = 20 * UM
      refazer(s, 1)
      expect(m.mem.nLetal[DIA]).toBeGreaterThan(0)
    }
    if (noite) { m.passo = P_NOITE; if (m.mem) refazer(s, 0) }
    const zs: number[] = []
    for (let k = 0; k < 6; k++) zs.push(m.criarZumbi(305 + k, 200 + k, -1))
    m.e.criar(T_CIVIL, 580, 580)
    m.contarPopulacao()
    for (let t = 0; t < 50; t++) s.passoMundo()
    return zs.reduce((a, z) => a + (m.e.tipo[z] === T_ZUMBI ? Math.hypot(m.e.x[z] - 200, m.e.y[z] - 200) : 0), 0) / zs.length
  }

  it('de dia nao corre mais para o barulho de onde a tropa mata', () => {
    expect(moedor(false, false)).toBeLessThan(70)
    expect(moedor(true, false)).toBeGreaterThan(90)
  })

  it('a zona que so mata de dia volta a chamar a noite: a horda vem no escuro', () => {
    expect(moedor(true, true)).toBeLessThan(70)
  })

  it('a cota de corredor sobe a partir do entardecer quando o corredor rende a noite', () => {
    const conta = (aprender: boolean) => {
      const s = sim(mapa(), aprender), m = s.m
      m.passoSurto = 0
      m.passo = P_ANOITECER
      for (let k = 0; k < 300; k++) parado(s, 20 + (k % 20) * 25, 300 + Math.floor(k / 20) * 15)
      m.e.criar(T_CIVIL, 580, 580)
      if (m.mem) {
        // noites passadas: corredor mordeu 40 e caiu 2; comum mordeu 40 e caiu 40
        m.mem.infPor[NOITE][M_CORREDOR] = 40 * UM; m.mem.mortesPor[NOITE][M_CORREDOR] = 2 * UM
        m.mem.infPor[NOITE][M_COMUM] = 40 * UM; m.mem.mortesPor[NOITE][M_COMUM] = 40 * UM
        const p = m.passo; m.passo = P_NOITE; refazer(s, 0); m.passo = p
        expect(m.mem.fatorMut[NOITE][M_CORREDOR]).toBeGreaterThan(96)
        expect(m.mem.fatorMut[DIA][M_CORREDOR]).toBe(64)
      }
      m.contarPopulacao()
      for (let t = 0; t < 200; t++) s.passoMundo()
      let n = 0
      for (let i = 0; i < m.e.hi; i++) if (m.e.tipo[i] === T_ZUMBI && m.e.sub[i] === M_CORREDOR) n++
      return n
    }
    const sem = conta(false), com = conta(true)
    expect(sem).toBe(36) // 12% de 300
    expect(com).toBeGreaterThan(sem + 20)
  })

  it('a noite o estalador da o bote de mais longe quando a emboscada noturna rende', () => {
    const bote = (aprender: boolean) => {
      const s = sim(mapa([predio(300, 300, 4, 20)]), aprender), m = s.m
      m.passo = P_NOITE
      if (m.mem) {
        m.mem.infPor[NOITE][M_ESTALADOR] = 40 * UM; m.mem.mortesPor[NOITE][M_ESTALADOR] = 0
        m.mem.infPor[NOITE][M_COMUM] = 20 * UM; m.mem.mortesPor[NOITE][M_COMUM] = 20 * UM
        refazer(s, 0)
        expect(m.mem.raioBote()).toBe(2 * BOTE)
      }
      const z = esconderEstalador(m, 0, -1)
      // civil a 18 m da porta (6 celulas): fora do bote de 12 m, dentro do de 24 m
      const g = m.grade, porta = g.predios[0].portas[0], px = g.centroX(porta), py = g.centroY(porta)
      let civ = -1
      for (const [dx, dy] of [[0, 18], [0, -18], [18, 0], [-18, 0]]) {
        const c = g.cel(px + dx, py + dy)
        if (g.tipo[c] === 0 && Math.abs(g.centroX(c) - px) <= 20 && Math.abs(g.centroY(c) - py) <= 20) { civ = m.e.criar(T_CIVIL, g.centroX(c), g.centroY(c)); break }
      }
      expect(civ).toBeGreaterThanOrEqual(0)
      m.e.timer[civ] = 30000
      m.contarPopulacao()
      // o bote: sai da colonia cacando (sem ninguem a vista depois, volta para a emboscada)
      let saiu = false
      for (let t = 0; t < 8; t++) { s.passoMundo(); if (m.e.estado[z] === Z_CACANDO && m.e.camada[z] < 0) saiu = true }
      return saiu
    }
    expect(bote(false)).toBe(false)
    expect(bote(true)).toBe(true)
  })
})

describe('exercito da IA aprende o adversario e a noite', () => {
  it('sem horda a vista, patrulha onde o surto costuma abrir', () => {
    const destino = (aprender: boolean) => {
      const s = sim(mapa(), aprender, false), m = s.m
      s.aplicar({ j: 0, k: 'tropa', a: [200, 200] })
      // horda grande demais longe (a patrulha nao a ataca) so para a partida seguir
      for (let k = 0; k < 40; k++) parado(s, 560 + (k % 4) * 0.5, 560 + Math.floor(k / 4) * 0.4)
      m.e.criar(T_CIVIL, 20, 580)
      if (m.mem) { m.mem.focos[DIA][m.mem.bloco(400, 210)] = 6 * UM; refazer(s, 1) }
      m.contarPopulacao()
      const gu = m.guarnicoes[0]
      for (let t = 0; t < 30; t++) s.passoMundo()
      return Math.hypot(gu.dx - 400, gu.dy - 210)
    }
    expect(destino(true)).toBeLessThan(25)
    expect(destino(false)).toBeGreaterThan(40)
  })

  it('sobe o nivel do posto que combate o tipo que mais morde (corredor -> torreta)', () => {
    const niveis = (aprender: boolean) => {
      const s = sim(mapa([predio(110, 110, 9), predio(150, 110, 8), predio(110, 150, 7), predio(150, 150, 6)]), aprender, false), m = s.m
      s.aplicar({ j: 0, k: 'zona', a: [100, 100, 180, 100, 180, 180, 100, 180] })
      s.aplicar({ j: 0, k: 'guarnicao', a: [0, G_ATIRADOR, 9] })
      s.aplicar({ j: 0, k: 'guarnicao', a: [1, G_METRALHADORA, 8] })
      m.jogadores[0].dinheiro = 40000
      if (m.mem) {
        m.mem.infPor[DIA][M_CORREDOR] = 30 * UM; m.mem.mortesPor[DIA][M_CORREDOR] = UM
        m.mem.infPor[DIA][M_COMUM] = 10 * UM; m.mem.mortesPor[DIA][M_COMUM] = 30 * UM
        refazer(s, 1)
        expect(m.mem.postoPreferido).toBe(G_METRALHADORA)
      }
      parado(s, 500, 500)
      m.e.criar(T_CIVIL, 580, 580)
      m.contarPopulacao()
      for (let t = 0; t < 200; t++) s.passoMundo()
      const at = m.guarnicoes.find((g) => g.tipo === G_ATIRADOR)!, mt = m.guarnicoes.find((g) => g.tipo === G_METRALHADORA)!
      return mt.nivel - at.nivel
    }
    expect(niveis(false)).toBeLessThanOrEqual(0)
    expect(niveis(true)).toBeGreaterThan(0)
  })

  it('antes da noite poe holofote onde a noite passada mordeu', () => {
    const holofotes = (aprender: boolean) => {
      const s = sim(mapa(), aprender, false), m = s.m
      s.aplicar({ j: 0, k: 'zona', a: [100, 100, 180, 100, 180, 180, 100, 180] })
      parado(s, 560, 560)
      m.e.criar(T_CIVIL, 580, 580)
      m.passo = P_ANOITECER
      if (m.mem) { m.mem.mordidas[NOITE][m.mem.bloco(260, 140)] = 6 * UM; const p = m.passo; m.passo = P_NOITE; refazer(s, 0); m.passo = p }
      m.contarPopulacao()
      for (let t = 0; t < 20; t++) s.passoMundo()
      return m.armadilhas.filter((a) => a.ativa && a.tipo === A_HOLOFOTE && Math.hypot(a.x - 260, a.y - 140) < 20).length
    }
    expect(holofotes(false)).toBe(0)
    expect(holofotes(true)).toBe(1)
  })

  it('postura noturna segue a recompensa: cacar que custa soldado vira segurar no alto', () => {
    const s = sim(mapa([predio(215, 190, 6)]), true, false), m = s.m, mem = m.mem!
    for (let k = 0; k < 6; k++) { mem.recompensa(m, CACAR, -6); mem.recompensa(m, SEGURAR, 3) }
    let seg = 0
    for (let k = 0; k < 400; k++) if (mem.escolherPostura() === SEGURAR) seg++
    expect(seg).toBeGreaterThan(320) // ~15/16 (explora 1/8, metade disso cai em segurar)
    expect(seg).toBeLessThan(400)
    s.aplicar({ j: 0, k: 'tropa', a: [200, 200] })
    const gu = m.guarnicoes[0]
    m.passo = P_NOITE
    for (let k = 0; k < 40; k++) parado(s, 560 + (k % 4) * 0.5, 560 + Math.floor(k / 4) * 0.4)
    m.e.criar(T_CIVIL, 20, 580)
    m.contarPopulacao()
    let segurou = false
    for (let t = 0; t < 30 && !segurou; t++) { s.passoMundo(); segurou = gu.posturaAte > 0 && gu.postura === SEGURAR }
    expect(segurou).toBe(true)
    expect(gu.modo === Q_ABRIGANDO || gu.predio === 0).toBe(true)
    // a tentativa fecha com a recompensa depois de 30 s
    const n = mem.tentativas[SEGURAR]
    for (let t = 0; t < 80; t++) s.passoMundo()
    expect(mem.tentativas[SEGURAR] + mem.tentativas[CACAR]).toBeGreaterThan(n + 0)
  })
})

describe('partida longa', () => {
  it('dura 60 min: aos 30 min com surto ainda segue, aos 60 termina por tempo', () => {
    expect(DURACAO_MAX_S).toBe(3600)
    const s = sim(mapa()), m = s.m
    for (let k = 0; k < 50; k++) parado(s, 300 + k, 300)
    m.e.criar(T_CIVIL, 580, 580)
    m.contarPopulacao()
    m.passo = 1800 * PASSOS_POR_S
    s.checarFim()
    expect(m.fase).toBe(FASE_COMBATE)
    m.passo = 3600 * PASSOS_POR_S
    s.checarFim()
    expect(m.fase).toBe(FASE_FIM)
    expect(m.resultado?.motivo).toContain('Tempo esgotado')
  })
})
