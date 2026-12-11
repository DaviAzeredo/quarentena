import { describe, expect, it } from 'vitest'
import type { MapaCompacto } from './mapa.ts'
import { Simulacao } from './sim.ts'
import { FASE_COMBATE, FASE_FIM, TIME_EXERCITO, TIME_ZUMBI } from './mundo.ts'
import { C_HOLD, C_PANICO, T_CIVIL, T_SOLDADO, T_ZUMBI, Z_CACANDO } from './constantes.ts'
import { EXTRACAO, P_BLOQUEADO, P_LENTO, P_LIVRE, abrirExtracao, deveAbrir, escolherPontos, passoExtracao } from './extracao.ts'
import { NIVEIS, configDe } from '../niveis.ts'

const predio = (x: number, y: number, a = 3, w = 20) => ({ pts: [x, y, x + w, y, x + w, y + w, x, y + w], andares: a })
const mapa = (): MapaCompacto => ({ versao: 1, nome: 't', largura: 1200, altura: 600, ruas: [], agua: [], rios: [], pontes: [], populacaoSugerida: 0, focos: [], predios: [predio(100, 100), predio(560, 300), predio(1000, 450)] })
/** exercito e horda humanos, em combate, com a extracao ligada e um nivel de 25 min */
function sim(duracaoS = 1500) {
  const s = new Simulacao(mapa(), { semente: 5, populacao: 0, comandante: false, aprender: false, duracaoS, metaVivos: EXTRACAO.emergencia, extracao: true, jogadores: [{ time: TIME_EXERCITO, humano: true }, { time: TIME_ZUMBI, humano: true }] })
  s.m.fase = FASE_COMBATE; s.m.zumbisIniciados = true; s.m.focos = []
  // um zumbi parado num canto: sem ele a partida acaba (surto contido)
  const z = s.m.criarZumbi(1180, 580, 1); s.m.e.timer[z] = 1e6
  return s
}
/** n civis parados em bloco em (x, y) e a contagem inicial */
function civis(s: Simulacao, x: number, y: number, n: number, ini = n) {
  const r: number[] = []
  for (let k = 0; k < n; k++) r.push(s.m.e.criar(T_CIVIL, x + (k % 10) * 2, y + Math.floor(k / 10) * 2))
  s.m.contarPopulacao(); s.m.civisIniciais = ini
  return r
}
const rodar = (s: Simulacao, passos: number, ate = () => false) => { for (let t = 0; t < passos && !ate(); t++) s.passoMundo() }

describe('Operacao Extracao: quando abre', () => {
  it('abre aos 20 min restantes, com 15% de vivos ou com menos de 2.000 fora de abrigo; antes disso nao', () => {
    const s = sim(3600), m = s.m
    civis(s, 300, 300, 100, 100)
    m.passo = m.emPassos(600)
    expect(deveAbrir(m, 5000)).toBe('')
    m.passo = m.emPassos(3600 - EXTRACAO.restanteS)
    expect(deveAbrir(m, 5000)).toContain('20 minutos')
    m.passo = m.emPassos(600)
    m.civisIniciais = 1000 // 100 vivos de 1000: 10%
    expect(deveAbrir(m, 5000)).toContain('15%')
    m.civisIniciais = 200
    expect(deveAbrir(m, 1999)).toContain('2.000')
    expect(deveAbrir(m, 2000)).toBe('')
  })

  it('so com a config (nivel 5) e so no combate; o nivel 5 liga, os outros nao', () => {
    const s = new Simulacao(mapa(), { semente: 5, populacao: 0, duracaoS: 60, jogadores: [{ time: TIME_EXERCITO, humano: true }] }), m = s.m
    m.fase = FASE_COMBATE; m.zumbisIniciados = true
    m.passo = m.emPassos(59)
    passoExtracao(m, 0)
    expect(m.extracao).toBeNull()
    const ex = configDe([{ id: 1, nome: 'Ana', time: TIME_EXERCITO }], { mapa: 'ilhas', populacao: 200000, semente: 7, nivel: 5 })
    expect(ex.extracao).toBe(true)
    for (const nv of NIVEIS.slice(0, 4)) expect(configDe([{ id: 1, nome: 'Ana', time: TIME_EXERCITO }], { mapa: nv.mapa, populacao: nv.populacao, semente: nv.semente, nivel: nv.n }).extracao).toBeUndefined()
  })

  it('tres pontos de 35 m na rua, separados e sempre os mesmos; aviso no radio dos dois lados', () => {
    const a = sim(), b = sim()
    civis(a, 300, 300, 50); civis(b, 300, 300, 50)
    const pa = escolherPontos(a.m), pb = escolherPontos(b.m)
    expect(pa.length).toBe(3)
    expect(pa).toEqual(pb)
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) expect(Math.hypot(pa[i][0] - pa[j][0], pa[i][1] - pa[j][1])).toBeGreaterThanOrEqual(100)
    const ext = abrirExtracao(a.m, 'teste')
    expect(ext.pontos.length).toBe(3)
    expect(a.m.holds.filter((h) => h.dono === -1).every((h) => h.rInt === EXTRACAO.raio)).toBe(true)
    expect(a.estruturas()!.holds).toEqual([]) // o ponto nao aparece como ponto de contencao do jogador
    expect(a.m.mensagens.some((x) => x.j === 0 && x.txt.startsWith('Operação Extração'))).toBe(true)
    expect(a.m.mensagens.some((x) => x.j === 1 && x.txt.includes('Matriz'))).toBe(true)
  })
})

describe('Operacao Extracao: embarque', () => {
  it('a chamada poe o civil calmo para correr; ele chega, espera no ponto e embarca', () => {
    const s = sim(1500), m = s.m
    civis(s, 300, 300, 40, 1000) // 4% vivos: base 40, meta 10
    m.passo = m.emPassos(1500 - EXTRACAO.restanteS)
    s.passoMundo(); rodar(s, 5)
    const ext = m.extracao!
    expect(ext).not.toBeNull()
    const n0 = m.nCivis
    rodar(s, 1500, () => ext.evacuados >= 10)
    expect(ext.evacuados).toBeGreaterThanOrEqual(10)
    expect(m.nCivis).toBeLessThan(n0)
    expect(s.hud().extracao!.evacuados).toBe(ext.evacuados)
  })

  it('zumbi no ponto sem tropa bloqueia; com soldado a 50 m, metade do ritmo', () => {
    const s = sim(), m = s.m
    civis(s, 300, 300, 30)
    const ext = abrirExtracao(m, 'teste'), p = ext.pontos[0]
    // fila parada no ponto
    for (let k = 0; k < 20; k++) { const i = m.e.criar(T_CIVIL, p.x + (k % 5), p.y + Math.floor(k / 5)); m.e.estado[i] = C_HOLD; m.e.alvo[i] = p.hold }
    m.contarPopulacao()
    const z = m.criarZumbi(p.x + 10, p.y, 1); m.e.estado[z] = Z_CACANDO; m.e.timer[z] = 30000
    m.passo += 5; passoExtracao(m, 9999)
    expect(p.estado).toBe(P_BLOQUEADO); expect(p.evacuados).toBe(0)
    expect(m.mensagens.some((x) => x.j === 0 && x.txt.includes('bloqueado'))).toBe(true)
    const sd = m.e.criar(T_SOLDADO, p.x + 30, p.y); m.e.dono[sd] = 0
    passoExtracao(m, 9999)
    expect(p.estado).toBe(P_LENTO)
    expect(p.evacuados).toBe(Math.floor(EXTRACAO.embarquePorS * 2 * EXTRACAO.lento))
    m.e.remover(z)
    const antes = p.evacuados
    passoExtracao(m, 9999)
    expect(p.estado).toBe(P_LIVRE)
    expect(p.evacuados - antes).toBe(EXTRACAO.embarquePorS * 2)
  })

  it('morador em casa no alcance so sai com tropa guardando o ponto; ai corre para ele', () => {
    const s = sim(), m = s.m
    const b = m.grade.predios[0].id
    m.moradores[b] = 30
    civis(s, 300, 300, 10, 40)
    const ext = abrirExtracao(m, 'teste')
    expect(ext.predios).toContain(b)
    m.passo += 5; passoExtracao(m, 9999)
    expect(m.moradores[b]).toBe(30) // sem soldado no ponto: fica em casa
    const p = ext.pontos[ext.pontoDo[ext.predios.indexOf(b)]]
    const sd = m.e.criar(T_SOLDADO, p.x + 10, p.y); m.e.dono[sd] = 0
    m.passo += 5; passoExtracao(m, 9999)
    expect(m.moradores[b]).toBeLessThan(30)
    let correndo = 0
    for (let i = 0; i < m.e.hi; i++) if (m.e.tipo[i] === T_CIVIL && m.e.estado[i] === C_PANICO) correndo++
    expect(correndo).toBeGreaterThan(0)
  })
})

describe('Operacao Extracao: IA do exercito', () => {
  it('manda (ou compra) um esquadrao para cada ponto aberto', () => {
    const s = new Simulacao(mapa(), { semente: 5, populacao: 0, comandante: false, aprender: false, duracaoS: 1500, extracao: true, jogadores: [{ time: TIME_EXERCITO, humano: false }, { time: TIME_ZUMBI, humano: true }] }), m = s.m
    m.fase = FASE_COMBATE; m.zumbisIniciados = true; m.focos = []
    const z = m.criarZumbi(1180, 580, 1); m.e.timer[z] = 1e6
    m.jogadores[0].dinheiro = 99999
    civis(s, 300, 300, 30)
    const ext = abrirExtracao(m, 'teste')
    rodar(s, 16)
    for (const p of ext.pontos) expect(m.guarnicoes.some((g) => g.ativa && g.dono === 0 && g.movel && Math.hypot(g.dx - p.x, g.dy - p.y) < 40)).toBe(true)
  })
})

describe('Operacao Extracao: fim e estrelas', () => {
  /** fecha a partida com `ev` evacuados de uma base de 1000, `vivos` na rua, no fim do relogio ou nao */
  function fim(ev: number, vivos: number, relogio: boolean) {
    const s = sim(1500), m = s.m
    civis(s, 300, 300, vivos, 10000)
    const ext = abrirExtracao(m, 'teste')
    ext.base = 1000; ext.evacuados = ev
    // horda acima de 1% dos iniciais (com menos o surto conta como contido)
    for (let k = 0; k < 150; k++) m.criarZumbi(900 + (k % 15) * 2, 100 + Math.floor(k / 15) * 2, 1)
    m.contarPopulacao()
    if (relogio) m.passo = m.emPassos(1500)
    s.checarFim()
    return m
  }
  it('25% evacuados da base: vitoria na hora, 3 estrelas', () => {
    const m = fim(250, 10, false)
    expect(m.fase).toBe(FASE_FIM)
    expect(m.resultado).toMatchObject({ vencedor: TIME_EXERCITO, estrelas: 3 })
    expect(m.resultado!.motivo).toContain('Extração concluída')
  })
  it('no fim do relogio: 4% vivos = emergencia (1 estrela); 12% evacuados = 2; abaixo de 4% a horda vence', () => {
    expect(fim(0, 400, false).fase).toBe(FASE_COMBATE) // sem meta e com tempo: segue
    expect(fim(50, 400, true).resultado).toMatchObject({ vencedor: TIME_EXERCITO, estrelas: 1 }) // 450/10000 = 4,5%
    expect(fim(120, 300, true).resultado).toMatchObject({ vencedor: TIME_EXERCITO, estrelas: 2 })
    const h = fim(100, 200, true).resultado! // 3%
    expect(h.vencedor).toBe(TIME_ZUMBI); expect(h.motivo).toContain('evacuação impedida')
  })
})

describe('Operacao Extracao: base das metas', () => {
  it('a base e quem esta vivo quando abre, no maximo 15% dos iniciais (aberta pelo relogio com a cidade cheia)', () => {
    const s = sim(), m = s.m
    civis(s, 300, 300, 100, 200) // 50% vivos
    expect(abrirExtracao(m, 'teste').base).toBe(Math.round(200 * EXTRACAO.vivosPct))
    const s2 = sim(), m2 = s2.m
    civis(s2, 300, 300, 20, 200) // 10% vivos
    expect(abrirExtracao(m2, 'teste').base).toBe(20)
  })
  it('nivel 5 com o surto contido (horda zerada): 3 estrelas mesmo sem janela', () => {
    const s = sim(), m = s.m
    civis(s, 300, 300, 50)
    for (let i = 0; i < m.e.hi; i++) if (m.e.tipo[i] === T_ZUMBI) m.e.remover(i)
    m.contarPopulacao(); s.checarFim()
    expect(m.extracao).toBeNull()
    expect(m.resultado).toMatchObject({ vencedor: TIME_EXERCITO, estrelas: 3 })
  })
})

describe('Operacao Extracao: horda', () => {
  it('mordida perto de um ponto aberto rende o dobro de biomassa', () => {
    const s = sim(), m = s.m
    civis(s, 300, 300, 5)
    const ext = abrirExtracao(m, 'teste'), p = ext.pontos[0]
    const perto = m.e.criar(T_CIVIL, p.x + 20, p.y), b0 = m.jogadores[1].biomassa
    m.infectar(perto, 1)
    const ganhoPerto = m.jogadores[1].biomassa - b0
    // o canto mais longe dos tres pontos
    let lx = 0, ly = 0, dm = 0
    for (const [x, y] of [[20, 20], [1180, 20], [20, 580], [1180, 580], [600, 580], [600, 20]]) {
      const d = Math.min(...ext.pontos.map((q) => Math.hypot(q.x - x, q.y - y)))
      if (d > dm) { dm = d; lx = x; ly = y }
    }
    const longe = m.e.criar(T_CIVIL, lx, ly)
    expect(dm).toBeGreaterThan(EXTRACAO.bonusRaio)
    const b1 = m.jogadores[1].biomassa
    m.infectar(longe, 1)
    expect(ganhoPerto).toBeCloseTo((m.jogadores[1].biomassa - b1) * EXTRACAO.bonusMordida, 6)
  })

  it('deterministico: a mesma partida com extracao da a mesma assinatura', () => {
    const rodada = () => {
      const s = sim(600), m = s.m
      civis(s, 300, 300, 60)
      for (let k = 0; k < 15; k++) { const z = m.criarZumbi(700 + k * 2, 300, 1); m.e.estado[z] = Z_CACANDO }
      rodar(s, 600)
      return [s.assinatura(), m.extracao?.evacuados, m.resultado?.estrelas]
    }
    expect(rodada()).toEqual(rodada())
  })
})
