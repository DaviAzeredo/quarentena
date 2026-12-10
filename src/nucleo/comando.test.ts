import { describe, expect, it } from 'vitest'
import type { MapaCompacto } from './mapa.ts'
import { Simulacao } from './sim.ts'
import { FASE_COMBATE, TIME_EXERCITO, TIME_ZUMBI } from './mundo.ts'
import { E_HOSPITAL, G_METRALHADORA, PASSOS_POR_S, T_CIVIL, T_ZUMBI, Z_CACANDO } from './constantes.ts'
import { distSetores, rolar } from './guerra.ts'
import { Influencia, medirInfluencia } from './setores.ts'

/*
 * Comandantes que planejam no jogo de guerra (setores de 96 m): cada caso so existe com o comandante
 * (antes nao havia plano nenhum: cada zumbi e cada esquadrao decidia sozinho).
 */
type P = { pts: number[]; andares: number }
const mapa = (o: { predios?: P[]; agua?: number[][]; pontes?: { pts: number[]; largura: number }[]; L?: number; H?: number } = {}): MapaCompacto =>
  ({ versao: 1, nome: 't', largura: o.L ?? 900, altura: o.H ?? 300, predios: o.predios ?? [], ruas: [], agua: o.agua ?? [], rios: [], pontes: o.pontes ?? [], populacaoSugerida: 0, focos: [] })
const predio = (x: number, y: number, a = 6, w = 16): P => ({ pts: [x, y, x + w, y, x + w, y + w, x, y + w], andares: a })

function sim(mp: MapaCompacto, jogadores: { time: number; humano: boolean }[], comandante: boolean | 'horda' | 'exercito' = true) {
  const s = new Simulacao(mp, { semente: 3, populacao: 0, jogadores, comandante })
  s.m.fase = FASE_COMBATE; s.m.zumbisIniciados = true; s.m.focos = []
  // sem bombardeio, helicoptero e resgate da regra da IA: o teste olha so o comandante
  for (const j of s.m.jogadores) if (j.time === TIME_EXERCITO) { j.dinheiro = 99999; j.recargas.bombardeio = j.recargas.helicoptero = j.recargas.resgate = 1e9 }
  return s
}
const civis = (s: Simulacao, x: number, y: number, n: number) => { for (let k = 0; k < n; k++) { const i = s.m.e.criar(T_CIVIL, x + (k % 6) * 2, y + Math.floor(k / 6) * 2); s.m.e.timer[i] = 30000 } }
const horda = (s: Simulacao, x: number, y: number, n: number, parada = true) => { for (let k = 0; k < n; k++) { const z = s.m.criarZumbi(x + (k % 8) * 1.5, y + Math.floor(k / 8) * 1.5, -1); s.m.e.estado[z] = Z_CACANDO; if (parada) s.m.e.timer[z] = 30000 } }
/** roda ate o comandante da horda escolher um plano (ou o tempo acabar) */
function ateEscolher(s: Simulacao, max = 200): void { for (let t = 0; t < max && !s.m.cmdHorda!.plano; t++) s.passoMundo() }

describe('comandante da horda', () => {
  it('escolhe a frente sem defesa, nao a que esta debaixo da torreta', () => {
    const s = sim(mapa({ predios: [predio(140, 120)] }), [{ time: TIME_EXERCITO, humano: true }], 'horda'), m = s.m
    s.aplicar({ j: 0, k: 'guarnicao', a: [0, G_METRALHADORA, 6] })
    civis(s, 120, 160, 40) // A: debaixo da torreta
    civis(s, 760, 160, 40) // B: sem ninguem
    horda(s, 440, 150, 160)
    m.contarPopulacao()
    ateEscolher(s)
    const p = m.cmdHorda!.plano!
    expect(p).not.toBeNull()
    expect(m.setores!.cx[p.principal]).toBeGreaterThan(600)
  })

  it('vai atras do hospital do exercito, mesmo com civis do outro lado', () => {
    const s = sim(mapa({ predios: [predio(760, 140)] }), [{ time: TIME_EXERCITO, humano: true }], 'horda'), m = s.m
    m.fase = 0
    s.aplicar({ j: 0, k: 'especial', a: [0, E_HOSPITAL] })
    m.fase = FASE_COMBATE
    expect(m.especiais.length).toBe(1)
    civis(s, 120, 160, 40) // civis a oeste
    horda(s, 440, 150, 160)
    m.contarPopulacao()
    ateEscolher(s)
    const p = m.cmdHorda!.plano!
    expect(p).not.toBeNull()
    expect(m.setores!.cx[p.principal]).toBeGreaterThan(600)
  })

  it('reune a horda fora da vista e, com massa, ataca com uivo e aviso ao jogador do exercito', () => {
    const s = sim(mapa({ L: 1500 }), [{ time: TIME_EXERCITO, humano: true }], 'horda'), m = s.m
    civis(s, 1350, 160, 40)
    horda(s, 150, 150, 160, false)
    m.contarPopulacao()
    ateEscolher(s)
    const ch = m.cmdHorda!
    expect(ch.plano).not.toBeNull()
    const fases = new Set<string>()
    let uivo = false, aviso = ''
    for (let t = 0; t < 400 && !uivo; t++) {
      s.passoMundo(); fases.add(ch.fase)
      for (let k = 0; k < m.eventos.length; k++) if (m.eventos[k] === 5 && m.eventos[k + 3] >= 100) uivo = true
      for (const mm of m.mensagens) if (/Uivos/.test(mm.txt)) aviso = mm.txt
      m.eventos.length = 0; m.mensagens.length = 0
    }
    expect(fases.has('reunir')).toBe(true)
    expect(uivo).toBe(true)
    expect(aviso).toMatch(/a leste|a oeste|ao norte|ao sul/)
    expect(ch.ondas).toBeGreaterThan(0)
  })

  it('espera a noite quando o fogo de dia e forte e a noite e escura', () => {
    const s = sim(mapa({ predios: [predio(700, 120, 12)] }), [{ time: TIME_EXERCITO, humano: true }], 'horda'), m = s.m
    s.aplicar({ j: 0, k: 'guarnicao', a: [0, G_METRALHADORA, 12] })
    civis(s, 720, 160, 50)
    horda(s, 500, 150, 160) // a ~220 m: a luta cai dentro dos 90 s do jogo de guerra
    m.passo = Math.round(560 * PASSOS_POR_S) // ultimo minuto do dia
    m.contarPopulacao()
    ateEscolher(s)
    const p = m.cmdHorda!.plano
    expect(p?.nome).toBe('noite0')
    expect(m.cmdHorda!.fase).toBe('esperarNoite')
  })
})

describe('comandante do exercito', () => {
  /** rio horizontal com uma ponte: horda e civis em margens opostas */
  const comPonte = () => mapa({ L: 600, H: 600, agua: [[0, 280, 600, 280, 600, 330, 0, 330]], pontes: [{ pts: [300, 270, 300, 340], largura: 10 }] })

  it('derruba a ponte quando a horda vem por ela para os civis do outro lado, e avisa pelo radio', () => {
    const s = sim(comPonte(), [{ time: TIME_EXERCITO, humano: false }, { time: TIME_ZUMBI, humano: true }], 'exercito'), m = s.m
    m.jogadores[0].dinheiro = 400 // da para o C4 (350), nao para esquadrao: so o comandante age
    civis(s, 280, 440, 40)
    horda(s, 290, 205, 60) // a ~220 m dos civis, do outro lado do rio (parada: o atrator da zona da IA nao a leva embora)
    m.contarPopulacao()
    let radio = ''
    for (let t = 0; t < 120 && m.ponteHp[0] > 0; t++) { s.passoMundo(); for (const mm of m.mensagens) if (/Radio/.test(mm.txt)) radio = mm.txt; m.mensagens.length = 0 }
    expect(m.ponteHp[0]).toBe(0)
    expect(m.cmdExercito!.pontesDerrubadas).toBe(1)
    expect(radio).toMatch(/ponte/)
  })

  it('manda o esquadrao para onde o jogo de guerra preve a mordida', () => {
    const s = sim(mapa(), [{ time: TIME_EXERCITO, humano: false }, { time: TIME_ZUMBI, humano: true }], 'exercito'), m = s.m
    s.aplicar({ j: 0, k: 'tropa', a: [100, 150] })
    m.jogadores[0].dinheiro = 0 // sem reforco da regra: so este esquadrao
    const gu = m.guarnicoes.find((g) => g.movel)!
    civis(s, 640, 160, 40)
    horda(s, 760, 150, 30, false)
    m.contarPopulacao()
    for (let t = 0; t < 120 && !m.cmdExercito!.planosEscolhidos.length; t++) s.passoMundo()
    expect(m.cmdExercito!.planosEscolhidos[0]).toBe('frente')
    expect(gu.dx).toBeGreaterThan(500)
  })
})

describe('comandante do exercito: abrigar', () => {
  it('esquadrao com horda de mais de 2x a forca dele por perto sobe no predio alto', () => {
    const s = sim(mapa({ predios: [predio(120, 160, 8)] }), [{ time: TIME_EXERCITO, humano: false }, { time: TIME_ZUMBI, humano: true }], 'exercito'), m = s.m
    s.aplicar({ j: 0, k: 'tropa', a: [110, 150] })
    m.jogadores[0].dinheiro = 0
    const gu = m.guarnicoes.find((g) => g.movel)!
    civis(s, 140, 110, 20) // no setor do esquadrao: a horda vem e fica ali mordendo
    horda(s, 200, 140, 60) // 7x o esquadrao, a ~90 m (no setor vizinho), parada
    m.contarPopulacao()
    let subiu = false
    for (let t = 0; t < 120 && !subiu; t++) { s.passoMundo(); subiu = m.cmdExercito!.planosEscolhidos.includes('abrigar') && gu.predio === 0 }
    expect(subiu).toBe(true)
  })
})

describe('base: setores e jogo de guerra', () => {
  it('ponte caida corta a aresta entre os setores das margens', () => {
    const s = sim(mapa({ L: 600, H: 600, agua: [[0, 280, 600, 280, 600, 330, 0, 330]], pontes: [{ pts: [300, 270, 300, 340], largura: 10 }] }), [{ time: TIME_EXERCITO, humano: true }], 'horda'), m = s.m
    const st = m.setores!, g = m.grade
    const norte = st.setorXY(g, 300, 450), sul = st.setorXY(g, 300, 150)
    const d = new Int32Array(st.n)
    distSetores(st, [sul], d)
    expect(d[norte]).toBeLessThan(0x3fffffff)
    s.aplicar({ j: 0, k: 'armadilha', a: [2, 300, 305] })
    s.passoMundo()
    s.aplicar({ j: 0, k: 'detonar', a: [m.armadilhas[0].id] })
    m.criarZumbi(10, 10, -1)
    s.passoMundo() // os comandantes sincronizam a grade grossa e os setores
    distSetores(st, [sul], d)
    expect(d[norte]).toBeGreaterThanOrEqual(0x3fffffff)
  })

  it('o jogo de guerra e deterministico e nao mexe no mundo', () => {
    const s = sim(mapa(), [{ time: TIME_EXERCITO, humano: true }], 'horda'), m = s.m
    civis(s, 640, 160, 40); horda(s, 200, 150, 50)
    m.contarPopulacao()
    s.passoMundo()
    const st = m.setores!, inf = new Influencia(st.n)
    medirInfluencia(m, st, inf)
    const distCiv = new Int32Array(st.n)
    distSetores(st, [st.setorXY(m.grade, 650, 165)], distCiv)
    const zAntes = Int32Array.from(inf.zum)
    const r1 = rolar({ st, inf, noite: false, ordens: [{ dist: distCiv, setores: Uint8Array.from(inf.zum, (z) => (z > 0 ? 1 : 0)) }], distCiv, semPonte: null, destinoEsq: null, rodadas: 30 })
    const r2 = rolar({ st, inf, noite: false, ordens: [{ dist: distCiv, setores: Uint8Array.from(inf.zum, (z) => (z > 0 ? 1 : 0)) }], distCiv, semPonte: null, destinoEsq: null, rodadas: 30 })
    expect(r1).toEqual(r2)
    expect(r1.mordidas).toBeGreaterThan(0)
    expect(inf.zum).toEqual(zAntes)
    void T_ZUMBI
  })
})
