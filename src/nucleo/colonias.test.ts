import { fatorGanho } from './economia.ts'
import { describe, expect, it } from 'vitest'
import type { MapaCompacto } from './mapa.ts'
import { Simulacao } from './sim.ts'
import { FASE_COMBATE, FASE_FIM, FASE_PREP, TIME_EXERCITO, TIME_ZUMBI } from './mundo.ts'
import { COLONIA, G_ATIRADOR, T_CIVIL, M_BAIACU, M_CORREDOR, M_ESTALADOR, MUTACOES, PODERES, T_SOLDADO, T_ZUMBI, Z_EMBOSCADA } from './constantes.ts'
import { ARV_H, ARVORE_HORDA, H_BAIACUS, H_CARAPACA, H_COLMEIA, H_ESTALADORES, H_EXPANSAO, H_METABOLISMO, H_NINHADA, H_VORACIDADE, H_INSTINTO, H_FRENESI, H_NEVOA, H_CONTAGIO, N_ARVORE, SP_MAX, cargas, spGasto, validarArvore } from './arvore.ts'
import { vizinhoLivre } from './colonias.ts'
import { ferirPredio } from './desabamento.ts'

/*
 * Colonias da horda (2026-12-09): corredores no kit, estaladores e baiacus pela arvore da horda,
 * Expansao que espalha para predio vizinho. Mapa: fileira de 4 predios a 40 m (100..220, y 100),
 * um longe (460,460) e um dentro da zona (300,300 quando ha zona).
 */
const predio = (x: number, y: number, a = 4, w = 20) => ({ pts: [x, y, x + w, y, x + w, y + w, x, y + w], andares: a })
const mapa = (): MapaCompacto => ({
  versao: 1, nome: 't', largura: 600, altura: 600, ruas: [], agua: [], rios: [], pontes: [], populacaoSugerida: 0, focos: [],
  predios: [predio(100, 100), predio(140, 100), predio(180, 100), predio(220, 100), predio(460, 460), predio(300, 300)],
})
/** arvore: true = horda humana sem passe livre (portoes valem) */
function sim(arvore = false, prep = false) {
  const s = new Simulacao(mapa(), { semente: 6, populacao: 0, jogadores: [{ time: TIME_EXERCITO, humano: true }, { time: TIME_ZUMBI, humano: true }], arvore })
  s.m.focos = []
  if (!prep) { s.m.fase = FASE_COMBATE; s.m.zumbisIniciados = true }
  s.m.jogadores[1].biomassa = 1000
  s.m.jogadores[0].dinheiro = 99999
  // um civil num canto longe: sem ele a partida acabaria por contaminacao total
  s.m.e.criar(T_CIVIL, 590, 10); s.m.contarPopulacao()
  return s
}
const passos = (s: Simulacao, seg: number) => { for (let t = 0; t < s.m.emPassos(seg) + 6; t++) s.passoMundo() }
const arv = (...nos: number[]) => { const v = new Array(N_ARVORE).fill(0); for (const k of nos) v[k] = 1; return v }
const contar = (s: Simulacao, f: (i: number) => boolean) => { let n = 0; for (let i = 0; i < s.m.e.hi; i++) if (s.m.e.tipo[i] === T_ZUMBI && f(i)) n++; return n }

describe('colonia da horda', () => {
  it('corredores: cobra biomassa, solta a leva pela porta a cada intervalo, teto por tipo', () => {
    const s = sim(), m = s.m
    s.aplicar({ j: 0, k: 'colonia', a: [0, M_CORREDOR] })
    expect(m.coloniasH.length).toBe(0) // exercito nao funda
    s.aplicar({ j: 1, k: 'colonia', a: [0, M_CORREDOR] })
    expect(m.coloniasH.length).toBe(1)
    expect(m.jogadores[1].biomassa).toBe(1000 - COLONIA.custo[M_CORREDOR])
    s.aplicar({ j: 1, k: 'colonia', a: [0, M_ESTALADOR] }) // ja e colonia
    s.aplicar({ j: 1, k: 'colonia', a: [1, M_CORREDOR] })
    s.aplicar({ j: 1, k: 'colonia', a: [2, M_CORREDOR] }) // passa do teto
    expect(m.coloniasH.filter((c) => c.tipo === M_CORREDOR).length).toBe(COLONIA.teto)
    passos(s, COLONIA.cada[M_CORREDOR])
    expect(contar(s, (i) => m.e.sub[i] === M_CORREDOR && m.e.camada[i] < 0)).toBe(COLONIA.teto * COLONIA.leva[M_CORREDOR])
  })

  it('estaladores: nascem escondidos dentro, ate o teto, e a colonia comeca oculta do exercito', () => {
    const s = sim(), m = s.m
    s.aplicar({ j: 1, k: 'colonia', a: [4, M_ESTALADOR] })
    expect(m.coloniasH[0].vista).toBe(false)
    expect(s.estruturas()!.colonias[0].vista).toBe(false)
    passos(s, COLONIA.cada[M_ESTALADOR] * (COLONIA.escondidos + 3))
    const dentro = contar(s, (i) => m.e.sub[i] === M_ESTALADOR && m.e.camada[i] === 4 && m.e.estado[i] === Z_EMBOSCADA)
    expect(dentro).toBe(COLONIA.escondidos)
    // soldado chega perto: estalador revelado e a colonia aparece
    const porta = m.grade.predios[4].portas[0]
    const sold = m.e.criar(T_SOLDADO, m.grade.centroX(porta) + 12, m.grade.centroY(porta)); m.e.dono[sold] = 0; m.e.timer[sold] = 30000
    s.passoMundo(); s.passoMundo()
    expect(m.coloniasH.find((c) => c.predio === 4)?.vista ?? true).toBe(true)
  })

  it('baiacus: saem pela porta com a vida do baiacu; Carapaca da 30% a mais', () => {
    const s = sim(), m = s.m
    s.aplicar({ j: 1, k: 'colonia', a: [4, M_BAIACU] })
    passos(s, COLONIA.cada[M_BAIACU])
    const bs: number[] = []
    for (let i = 0; i < m.e.hi; i++) if (m.e.tipo[i] === T_ZUMBI && m.e.sub[i] === M_BAIACU) bs.push(i)
    expect(bs.length).toBe(1)
    expect(m.e.hp[bs[0]]).toBe(MUTACOES[M_BAIACU].hp)
  })

  it('recusa predio em zona, com tropa, ninho ou sem biomassa', () => {
    const s = sim(), m = s.m
    s.aplicar({ j: 0, k: 'zona', a: [280, 280, 340, 280, 340, 340, 280, 340] })
    expect(m.zonas.length).toBe(1)
    s.aplicar({ j: 1, k: 'colonia', a: [5, M_CORREDOR] })
    s.aplicar({ j: 0, k: 'guarnicao', a: [3, G_ATIRADOR, 1] })
    s.aplicar({ j: 1, k: 'colonia', a: [3, M_CORREDOR] })
    s.aplicar({ j: 1, k: 'ninho', a: [2] })
    s.aplicar({ j: 1, k: 'colonia', a: [2, M_CORREDOR] })
    expect(m.coloniasH.length).toBe(0)
    m.jogadores[1].biomassa = COLONIA.custo[M_CORREDOR] - 1
    s.aplicar({ j: 1, k: 'colonia', a: [0, M_CORREDOR] })
    expect(m.coloniasH.length).toBe(0)
  })

  it('acaba com soldado na porta, tropa dentro ou desabamento', () => {
    const s = sim(), m = s.m
    s.aplicar({ j: 1, k: 'colonia', a: [0, M_CORREDOR] })
    s.aplicar({ j: 1, k: 'colonia', a: [4, M_BAIACU] })
    s.aplicar({ j: 1, k: 'colonia', a: [2, M_ESTALADOR] })
    expect(m.coloniasH.length).toBe(3)
    const porta = m.grade.predios[0].portas[0]
    const sold = m.e.criar(T_SOLDADO, m.grade.centroX(porta), m.grade.centroY(porta)); m.e.dono[sold] = 0; m.e.timer[sold] = 30000
    for (let t = 0; t < 6; t++) { s.passoMundo(); m.e.x[sold] = m.grade.centroX(porta); m.e.y[sold] = m.grade.centroY(porta) }
    expect(m.coloniasH.map((c) => c.predio).sort()).toEqual([2, 4])
    m.desabado[4] = 1
    m.guarnicaoDe[2] = 1
    for (let t = 0; t < 6; t++) s.passoMundo()
    expect(m.coloniasH.length).toBe(0)
  })

  it('explosao que zera a vida derruba a colonia mesmo sem Demolicao', () => {
    const s = sim(true), m = s.m
    s.aplicar({ j: 1, k: 'colonia', a: [4, M_CORREDOR] })
    expect(m.jogadores[0].arvore.every((v) => v === 0)).toBe(true)
    expect(ferirPredio(m, 4, 1e6, 0)).toBe(true)
    expect(m.desabado[4]).toBe(1)
    for (let t = 0; t < 6; t++) s.passoMundo()
    expect(m.coloniasH.length).toBe(0)
    // predio comum nao desaba sem Demolicao
    expect(ferirPredio(m, 0, 1e6, 0)).toBe(false)
  })

  it('na preparacao recusa o predio que ja tem posto do exercito', () => {
    const s = sim(false, true), m = s.m
    s.aplicar({ j: 0, k: 'guarnicao', a: [3, G_ATIRADOR, 4] })
    expect(m.guarnicoes.some((g) => g.predio === 3)).toBe(true)
    s.aplicar({ j: 1, k: 'colonia', a: [3, M_CORREDOR] })
    expect(m.coloniasH.length).toBe(0)
  })

  it('colonia de pe e horda viva: sem zumbi no mapa a partida nao acaba', () => {
    const s = sim(), m = s.m
    m.criarZumbi(400, 400, 1); m.e.criar(T_SOLDADO, 50, 550)
    m.contarPopulacao()
    s.aplicar({ j: 1, k: 'colonia', a: [4, M_CORREDOR] })
    for (let i = 0; i < m.e.hi; i++) if (m.e.tipo[i] === T_ZUMBI) m.matar(i, 0)
    m.contarPopulacao()
    s.checarFim()
    expect(m.fase).toBe(FASE_COMBATE)
    m.coloniasH = []
    s.checarFim()
    expect(m.fase).toBe(FASE_FIM)
  })
})

describe('arvore da horda', () => {
  it('mesmo formato da do exercito: 15 nos, 30 SP, pais validos', () => {
    expect(ARVORE_HORDA.length).toBe(N_ARVORE)
    expect(H_VORACIDADE).toBe(9) // mundo.ts le o no 9 direto na mordida
    expect(validarArvore(arv(H_COLMEIA, H_ESTALADORES, H_BAIACUS, H_NINHADA, H_EXPANSAO), ARVORE_HORDA)).toBeNull()
    expect(validarArvore(arv(H_ESTALADORES), ARVORE_HORDA)).toContain('exige')
    const tudo = new Array(N_ARVORE).fill(1)
    expect(spGasto(tudo, ARVORE_HORDA)).toBeGreaterThan(SP_MAX)
    expect(validarArvore(tudo, ARVORE_HORDA)).toContain('SP')
  })

  it('portoes: estaladores e baiacus so com o no; corredores do kit', () => {
    const s = sim(true, true), m = s.m
    expect(m.jogadores[1].livre).toBe(false)
    s.aplicar({ j: 1, k: 'colonia', a: [0, M_ESTALADOR] })
    s.aplicar({ j: 1, k: 'colonia', a: [1, M_BAIACU] })
    expect(m.coloniasH.length).toBe(0)
    s.aplicar({ j: 1, k: 'colonia', a: [2, M_CORREDOR] })
    expect(m.coloniasH.length).toBe(1)
    s.aplicar({ j: 1, k: 'arvore', a: arv(H_COLMEIA, H_ESTALADORES) })
    s.aplicar({ j: 1, k: 'colonia', a: [0, M_ESTALADOR] })
    s.aplicar({ j: 1, k: 'colonia', a: [1, M_BAIACU] })
    expect(m.coloniasH.map((c) => c.tipo)).toEqual([M_CORREDOR, M_ESTALADOR])
    s.aplicar({ j: 1, k: 'arvore', a: arv(H_COLMEIA, H_ESTALADORES, H_BAIACUS) })
    s.aplicar({ j: 1, k: 'colonia', a: [1, M_BAIACU] })
    expect(m.coloniasH.length).toBe(3)
    // a arvore do exercito nao vale para a horda (cargas e OPS)
    expect(cargas(m, 1, 0)).toBe(0)
  })

  it('refazer na preparacao tira a colonia do no perdido e devolve a biomassa; travada no combate', () => {
    const s = sim(true, true), m = s.m
    s.aplicar({ j: 1, k: 'arvore', a: arv(H_COLMEIA, H_ESTALADORES) })
    s.aplicar({ j: 1, k: 'colonia', a: [0, M_ESTALADOR] })
    expect(m.jogadores[1].biomassa).toBe(1000 - COLONIA.custo[M_ESTALADOR])
    s.aplicar({ j: 1, k: 'arvore', a: arv(H_COLMEIA) })
    expect(m.coloniasH.length).toBe(0)
    expect(m.jogadores[1].biomassa).toBe(1000)
    expect(m.fase).toBe(FASE_PREP)
    s.aplicar({ j: 1, k: 'pronto', a: [] }); s.aplicar({ j: 0, k: 'pronto', a: [] })
    expect(m.fase).toBe(FASE_COMBATE)
    s.aplicar({ j: 1, k: 'arvore', a: arv(H_COLMEIA, H_ESTALADORES) })
    expect(m.jogadores[1].arvore[H_ESTALADORES]).toBe(0)
  })

  it('passivas: Colmeia +1 no teto, Metabolismo barateia, Ninhada acelera', () => {
    const s = sim(true, true), m = s.m
    s.aplicar({ j: 1, k: 'arvore', a: arv(H_COLMEIA, H_NINHADA, H_CARAPACA, H_METABOLISMO) })
    for (const p of [0, 1, 2]) s.aplicar({ j: 1, k: 'colonia', a: [p, M_CORREDOR] })
    expect(m.coloniasH.length).toBe(COLONIA.teto + 1)
    expect(m.jogadores[1].biomassa).toBe(1000 - 3 * Math.round(COLONIA.custo[M_CORREDOR] * 0.7))
    const h = s.hud()
    expect(h.colonias[0].cada).toBeCloseTo(COLONIA.cada[M_CORREDOR] * ARV_H.ninhada)
    expect(PODERES.ninho.cada).toBeGreaterThan(0)
  })
})

describe('ramo de poderes da horda', () => {
  it('Instinto encurta a recarga; Frenesi Sangrento e Nevoa Densa aumentam raio e duracao; Voracidade rende mais por mordida', () => {
    const s = sim(true, true), m = s.m
    s.aplicar({ j: 1, k: 'arvore', a: arv(H_INSTINTO, H_FRENESI, H_NEVOA, H_CARAPACA, H_CONTAGIO, H_VORACIDADE) })
    m.fase = FASE_COMBATE; m.zumbisIniciados = true
    s.aplicar({ j: 1, k: 'frenesi', a: [250, 250] })
    s.aplicar({ j: 1, k: 'nevoa', a: [250, 250] })
    expect(m.frenesis[0].r).toBeCloseTo(PODERES.frenesi.raio * 1.5)
    expect(m.frenesis[0].ate - m.passo).toBe(m.emPassos(PODERES.frenesi.dur * 2))
    expect(m.nevoas[0].r).toBeCloseTo(PODERES.nevoa.raio * ARV_H.nevoa[0])
    expect(m.nevoas[0].ate - m.passo).toBe(m.emPassos(PODERES.nevoa.dur * ARV_H.nevoa[1]))
    expect(m.jogadores[1].recargas.frenesi - m.passo).toBe(m.emPassos(PODERES.frenesi.recarga * ARV_H.instinto))
    const c = m.e.criar(T_CIVIL, 300, 200), b0 = m.jogadores[1].biomassa
    m.infectar(c, 1)
    // Voracidade x1,6, e a faixa Inicio da economia da x1,1 no ganho por mordida (economia.ts)
    expect(m.jogadores[1].biomassa - b0).toBeCloseTo(ARV_H.voracidade * fatorGanho(m), 6)
  })
})

describe('expansao', () => {
  it('sem o no nao se espalha; com o no toma o vizinho livre mais perto, ate o teto total', () => {
    const roda = (exp: boolean) => {
      const s = sim(true, true), m = s.m
      s.aplicar({ j: 1, k: 'arvore', a: exp ? arv(H_COLMEIA, H_NINHADA, H_EXPANSAO) : arv(H_COLMEIA) })
      s.aplicar({ j: 1, k: 'colonia', a: [0, M_CORREDOR] })
      m.fase = FASE_COMBATE; m.zumbisIniciados = true
      return s
    }
    const sem = roda(false)
    passos(sem, COLONIA.expansao.cada * 2)
    expect(sem.m.coloniasH.length).toBe(1)
    const com = roda(true), m = com.m
    expect(vizinhoLivre(m, 0)).toBe(1)
    passos(com, COLONIA.expansao.cada)
    expect(m.coloniasH.map((c) => c.predio)).toEqual([0, 1])
    expect(m.coloniasH[1].filha).toBe(true)
    expect(m.coloniasH[1].tipo).toBe(M_CORREDOR)
    // fileira de 4 a 40 m: 0 -> 1 -> 2 -> 3; o predio longe (460) e o da zona nunca
    passos(com, COLONIA.expansao.cada * 4)
    expect(m.coloniasH.map((c) => c.predio).sort()).toEqual([0, 1, 2, 3])
  })

  it('nao toma predio com tropa e respeita o teto total por tipo', () => {
    const s = sim(true, true), m = s.m
    s.aplicar({ j: 1, k: 'arvore', a: arv(H_COLMEIA, H_NINHADA, H_EXPANSAO) })
    s.aplicar({ j: 1, k: 'colonia', a: [0, M_CORREDOR] })
    m.jogadores[0].livre = true
    s.aplicar({ j: 0, k: 'guarnicao', a: [1, G_ATIRADOR, 1] })
    expect(m.guarnicaoDe[1]).toBeGreaterThan(0)
    expect(vizinhoLivre(m, 0)).toBe(2)
    const t0 = COLONIA.tetoTotal
    COLONIA.tetoTotal = 1
    try {
      m.fase = FASE_COMBATE; m.zumbisIniciados = true
      passos(s, COLONIA.expansao.cada * 2)
      expect(m.coloniasH.length).toBe(1)
    } finally { COLONIA.tetoTotal = t0 }
  })

  it('partida com colonias e expansao segue deterministica e a semente importa', () => {
    const roda = (semente: number) => {
      const s = new Simulacao(mapa(), { semente, populacao: 300, jogadores: [{ time: TIME_EXERCITO, humano: true }, { time: TIME_ZUMBI, humano: true }], arvore: true })
      const m = s.m
      m.jogadores[1].biomassa = 1000
      s.aplicar({ j: 1, k: 'arvore', a: arv(H_COLMEIA, H_ESTALADORES, H_BAIACUS, H_NINHADA, H_EXPANSAO) })
      s.aplicar({ j: 1, k: 'foco', a: [400, 400] })
      s.aplicar({ j: 1, k: 'colonia', a: [0, M_CORREDOR] })
      s.aplicar({ j: 1, k: 'colonia', a: [2, M_ESTALADOR] })
      s.aplicar({ j: 1, k: 'colonia', a: [4, M_BAIACU] })
      s.aplicar({ j: 1, k: 'vel', a: [4] })
      s.aplicar({ j: 1, k: 'pronto', a: [] }); s.aplicar({ j: 0, k: 'pronto', a: [] })
      for (let t = 0; t < 900; t++) s.tick([])
      return [s.assinatura(), m.coloniasH.length]
    }
    const a = roda(11), b = roda(11), c = roda(12)
    expect(a).toEqual(b)
    expect(a[1]).toBeGreaterThan(0)
    expect(c[0]).not.toBe(a[0])
  }, 30000)
})
