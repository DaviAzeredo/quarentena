import { describe, expect, it } from 'vitest'
import type { MapaCompacto } from './mapa.ts'
import { ARVORE_ESPERA_S, Simulacao } from './sim.ts'
import { FASE_COMBATE, FASE_PREP, TIME_EXERCITO, TIME_ZUMBI, type ConfigPartida } from './mundo.ts'
import { CICLO, T_CIVIL, TICKS_POR_S } from './constantes.ts'
import { luzDoDia } from './armadilhas.ts'
import { acharSetor, noSetor } from './setor.ts'
import { NIVEIS, SURTOS, SURTO_DURACAO_S, configDe, salaDoSurto } from '../niveis.ts'

const predio = (x: number, y: number, a = 4, w = 20) => ({ pts: [x, y, x + w, y, x + w, y + w, x, y + w], andares: a })
/** bairro denso no canto (1300..1600) e casas soltas espalhadas */
const mapa = (): MapaCompacto => {
  const predios = []
  for (let x = 1300; x < 1600; x += 40) for (let y = 1300; y < 1600; y += 40) predios.push(predio(x, y, 6))
  for (let k = 0; k < 8; k++) predios.push(predio(150 + k * 120, 200, 1))
  return { versao: 1, nome: 't', largura: 2000, altura: 2000, ruas: [], agua: [], rios: [], pontes: [], populacaoSugerida: 0, focos: [200, 260, 1460, 1290], predios }
}
const cfgSurto = (extra: Partial<ConfigPartida> = {}): ConfigPartida => ({
  semente: 5, populacao: 2000, arvore: true, zumbisPorFoco: 2,
  jogadores: [{ time: TIME_EXERCITO, humano: true }, { time: TIME_ZUMBI, humano: false }],
  setor: 300, prepS: 5, ciclo: 0.5, renda: 1.5, dinheiro: 15000, ...extra,
})

describe('Surto Curto: setor', () => {
  it('acharSetor cai no bairro denso e e deterministico', () => {
    const s1 = new Simulacao(mapa(), cfgSurto()).m.setor!, s2 = new Simulacao(mapa(), cfgSurto()).m.setor!
    expect(s1).toEqual(s2)
    expect(Math.hypot(s1.x - 1450, s1.y - 1450)).toBeLessThan(200)
    expect(s1.r).toBe(300)
    expect(acharSetor([], 100, 100, 3, 200, 1)).toEqual({ x: 150, y: 150, r: 200 })
    expect(noSetor(null, 0, 0)).toBe(true)
  })

  it('civis e focos so dentro do setor; o resto do mapa fica vazio', () => {
    const m = new Simulacao(mapa(), cfgSurto()).m, s = m.setor!
    const e = m.e
    let naRua = 0
    for (let i = 0; i < e.tipo.length; i++) if (e.tipo[i] === T_CIVIL) { naRua++; expect(noSetor(s, e.x[i], e.y[i], 3)).toBe(true) }
    expect(naRua).toBeGreaterThan(0)
    let emCasa = 0
    for (const p of m.grade.predios) { if (m.moradores[p.id] > 0) { emCasa += m.moradores[p.id]; expect(noSetor(s, p.cx, p.cy)).toBe(true) } }
    expect(emCasa).toBeGreaterThan(0)
    expect(m.civisIniciais).toBeGreaterThan(1900)
    // o foco do mapa fora do setor sai; os do anel completam ate 3, todos dentro
    expect(m.focos.length).toBeGreaterThanOrEqual(3)
    for (const f of m.focos) expect(noSetor(s, f.x, f.y)).toBe(true)
    // a horda humana tambem so marca foco no setor
    const h = new Simulacao(mapa(), { ...cfgSurto(), jogadores: [{ time: TIME_EXERCITO, humano: false }, { time: TIME_ZUMBI, humano: true }] })
    h.m.focos = []
    h.aplicar({ j: 1, k: 'foco', a: [100, 100] })
    expect(h.m.focos.length).toBe(0)
    expect(h.m.mensagens.some((x) => x.txt === 'Foco precisa estar no setor')).toBe(true)
  })

  it('sem setor (campanha) o mapa inteiro recebe gente, como antes', () => {
    const m = new Simulacao(mapa(), { ...cfgSurto(), setor: undefined }).m
    expect(m.setor).toBeNull()
    expect(m.grade.predios.some((p) => m.moradores[p.id] > 0 && p.cx < 1000)).toBe(true)
  })
})

describe('Surto Curto: relogio, ciclo e economia', () => {
  it('o relogio da preparacao espera quem esta na arvore e a pausa; no maximo ARVORE_ESPERA_S', () => {
    const s = new Simulacao(mapa(), cfgSurto())
    s.aplicar({ j: 0, k: 'naArvore', a: [1] })
    for (let t = 0; t < 30 * TICKS_POR_S; t++) s.tick([])
    expect(s.m.fase).toBe(FASE_PREP) // 30 s na arvore: nada correu
    expect(s.hud().prepRestS).toBe(5)
    expect(s.hud().prepEsperaArvore).toBe(true)
    s.aplicar({ j: 0, k: 'naArvore', a: [0] })
    s.aplicar({ j: 0, k: 'vel', a: [0] })
    for (let t = 0; t < 30 * TICKS_POR_S; t++) s.tick([])
    expect(s.m.fase).toBe(FASE_PREP) // pausado (fala do guia): nada correu
    s.aplicar({ j: 0, k: 'vel', a: [2] })
    for (let t = 0; t < 5 * TICKS_POR_S; t++) s.tick([])
    expect(s.m.fase).toBe(FASE_COMBATE)
    // arvore aberta para sempre (online): o relogio volta a andar depois de ARVORE_ESPERA_S
    const p = new Simulacao(mapa(), cfgSurto())
    p.aplicar({ j: 0, k: 'naArvore', a: [1] })
    for (let t = 0; t < (ARVORE_ESPERA_S + 5) * TICKS_POR_S; t++) p.tick([])
    expect(p.m.fase).toBe(FASE_COMBATE)
  })

  it('a preparacao tem relogio: o combate comeca sozinho em prepS, sem PRONTO', () => {
    const s = new Simulacao(mapa(), cfgSurto())
    for (let t = 0; t < 5 * TICKS_POR_S - 1; t++) s.tick([])
    expect(s.m.fase).toBe(FASE_PREP)
    s.tick([])
    expect(s.m.fase).toBe(FASE_COMBATE)
    expect(s.hud().prepS).toBe(5)
    expect(s.hud().setor).toEqual(s.m.setor)
    // o PRONTO de todos ainda adianta
    const p = new Simulacao(mapa(), cfgSurto())
    p.aplicar({ j: 0, k: 'pronto', a: [] })
    expect(p.m.fase).toBe(FASE_COMBATE)
  })

  it('dia e noite condensados pela escala; sem escala o ciclo e o de sempre', () => {
    const m = new Simulacao(mapa(), cfgSurto()).m
    expect(m.ciclo.dia).toBe(CICLO.dia * 0.5)
    m.passo = Math.round((CICLO.dia * 0.5 + 15) / 0.4)
    expect(luzDoDia(m)).toBeLessThan(1)
    m.passo = Math.round((CICLO.dia * 0.5 + 60) / 0.4)
    expect(luzDoDia(m)).toBe(0)
    const n = new Simulacao(mapa(), { ...cfgSurto(), ciclo: undefined }).m
    n.passo = m.passo
    expect(luzDoDia(n)).toBe(1)
  })

  it('renda x1,5 e caixa inicial da config', () => {
    const ganho = (renda?: number) => {
      const s = new Simulacao(mapa(), { ...cfgSurto({ renda }), zumbisPorFoco: 0 })
      s.m.focos = []
      s.aplicar({ j: 0, k: 'pronto', a: [] })
      const d0 = s.m.jogadores[0].dinheiro
      for (let t = 0; t < 100; t++) s.tick([])
      return s.m.jogadores[0].dinheiro - d0
    }
    expect(new Simulacao(mapa(), cfgSurto()).m.jogadores[0].dinheiro).toBe(15000)
    const g1 = ganho(1), g15 = ganho(1.5)
    expect(g1).toBeGreaterThan(0)
    expect(g15 / g1).toBeCloseTo(1.5, 5)
  })

  it('deterministico: dois Surtos iguais dao a mesma assinatura', () => {
    const rodar = () => { const s = new Simulacao(mapa(), cfgSurto()); for (let t = 0; t < 120; t++) s.tick([]); return s.assinatura() }
    expect(rodar()).toBe(rodar())
  })
})

describe('Surto Curto: tabela dos niveis', () => {
  it('3 a 15 mil civis, 60 a 90 s de preparacao, 12 min, um por nivel', () => {
    expect(SURTOS.length).toBe(NIVEIS.length)
    for (const s of SURTOS) {
      expect(s.populacao).toBeGreaterThanOrEqual(3000); expect(s.populacao).toBeLessThanOrEqual(15000)
      expect(s.prepS).toBeGreaterThanOrEqual(60); expect(s.prepS).toBeLessThanOrEqual(90)
      expect(s.metaVivos > 0 && s.metaVivos < 1).toBe(true)
    }
    expect(SURTO_DURACAO_S).toBe(720)
  })

  it('a config do Surto: SP do nivel, 12 min, setor, relogio; nunca o tutorial do nivel 1', () => {
    for (const nv of NIVEIS) {
      const sala = salaDoSurto(nv.n)
      expect(sala.curto).toBe(true)
      expect(sala.mapa).toBe(nv.mapa)
      const cfg = configDe([{ id: 0, time: TIME_EXERCITO, nome: 'Ana', lib: [nv.n, 1] }], sala)
      expect(cfg.sp).toBe(nv.sp)
      expect(cfg.duracaoS).toBe(720)
      expect(cfg.setor).toBe(SURTOS[nv.n - 1].setor)
      expect(cfg.prepS).toBe(SURTOS[nv.n - 1].prepS)
      expect(cfg.tutorial).toBeUndefined()
      expect(cfg.comandante).toBeUndefined()
      expect(cfg.jogadores.map((j) => j.time)).toEqual([TIME_EXERCITO, TIME_ZUMBI])
      expect(cfg.jogadores[0].liberado).toBe(nv.n)
    }
  })
})
