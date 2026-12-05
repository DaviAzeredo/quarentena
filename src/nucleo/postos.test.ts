import { describe, expect, it } from 'vitest'
import { gerarCidade, type MapaCompacto } from './mapa.ts'
import { Simulacao } from './sim.ts'
import { FASE_COMBATE, TIME_EXERCITO, TIME_ZUMBI, type Guarnicao } from './mundo.ts'
import { G_ATIRADOR, G_METRALHADORA, G_MORTEIRO, S_POSTO, T_ZUMBI } from './constantes.ts'
import { dist2Segmento } from './geom.ts'

const base = (predios: { pts: number[]; andares: number }[]): MapaCompacto => ({ versao: 1, nome: 't', largura: 400, altura: 400, predios, ruas: [], agua: [], rios: [], pontes: [], populacaoSugerida: 0, focos: [] })
const predio = (x: number, y: number, w = 24, h = 24, a = 6) => ({ pts: [x, y, x + w, y, x + w, y + h, x, y + h], andares: a })
function sim(m: MapaCompacto) {
  const s = new Simulacao(m, { semente: 8, populacao: 0, jogadores: [{ time: TIME_EXERCITO, humano: true }, { time: TIME_ZUMBI, humano: true }] })
  s.m.jogadores[0].dinheiro = 99999
  return s
}
/** distancia do ponto a aresta mais perto do footprint */
function dBorda(pts: number[], x: number, y: number): number {
  const n = pts.length >> 1
  let d = Infinity
  for (let i = 0, j = n - 1; i < n; j = i++) d = Math.min(d, dist2Segmento(x, y, pts[j * 2], pts[j * 2 + 1], pts[i * 2], pts[i * 2 + 1]))
  return Math.sqrt(d)
}

describe('posto fixo na borda do teto', () => {
  it('fica na borda, com a frente para fora, e a tripulacao toda nele', () => {
    const P = predio(100, 100)
    const s = sim(base([P])), m = s.m
    s.aplicar({ j: 0, k: 'guarnicao', a: [0, G_METRALHADORA, 6] })
    const gu = m.guarnicoes[0], bo = gu.borda!
    expect(bo).toBeTruthy()
    expect(dBorda(P.pts, bo.x, bo.y)).toBeLessThan(1.5) // centro de celula da borda (1,5 m)
    // frente aponta para fora: andar 4 m na normal sai do predio
    const cx = 112, cy = 112
    expect((bo.x - cx) * bo.nx + (bo.y - cy) * bo.ny).toBeGreaterThan(0)
    expect(Math.abs(Math.sqrt(bo.nx * bo.nx + bo.ny * bo.ny) - 1)).toBeLessThan(1e-9)
    for (const i of gu.soldados) {
      const dx = m.e.x[i] - bo.x, dy = m.e.y[i] - bo.y
      expect(dx * dx + dy * dy).toBeLessThan(1.0 * 1.0 + 1e-9)
    }
    const u = s.unidade(gu.id, false)
    expect(u.bordaX).toBe(bo.x); expect(u.frenteY).toBe(bo.ny)
  })

  it('tres postos no mesmo teto ficam em lados diferentes', () => {
    const s = sim(base([predio(100, 100, 40, 40, 8)])), m = s.m
    s.aplicar({ j: 0, k: 'guarnicao', a: [0, G_ATIRADOR, 8] })
    s.aplicar({ j: 0, k: 'guarnicao', a: [0, G_METRALHADORA, 8] })
    s.aplicar({ j: 0, k: 'guarnicao', a: [0, G_MORTEIRO, 8] })
    const b = m.guarnicoes.map((g) => g.borda!)
    expect(b.length).toBe(3)
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) {
      expect(b[i].nx * b[j].nx + b[i].ny * b[j].ny).toBeLessThanOrEqual(0.7)
      expect(Math.sqrt((b[i].x - b[j].x) ** 2 + (b[i].y - b[j].y) ** 2)).toBeGreaterThanOrEqual(8)
    }
  })

  it('nao encara a parede do vizinho colado', () => {
    // A (100..124) colado em B (124..148) a leste: o posto de A nao olha para leste
    const s = sim(base([predio(100, 100), predio(124, 100)])), m = s.m
    s.aplicar({ j: 0, k: 'guarnicao', a: [0, G_ATIRADOR, 6] })
    expect(m.guarnicoes[0].borda!.nx).toBeLessThan(0.5)
  })

  it('predio em L: os tres postos criados no combate chegam a borda andando', () => {
    const L = { pts: [100, 100, 140, 100, 140, 115, 115, 115, 115, 140, 100, 140], andares: 5 }
    const s = sim(base([L])), m = s.m
    m.fase = FASE_COMBATE; m.zumbisIniciados = true
    for (const t of [G_METRALHADORA, G_ATIRADOR, G_MORTEIRO]) s.aplicar({ j: 0, k: 'guarnicao', a: [0, t, 5] })
    expect(m.guarnicoes.length).toBe(3)
    const naBorda = () => m.guarnicoes.every((gu) => gu.soldados.every((i) => m.e.estado[i] === S_POSTO && m.e.andar[i] === 5 && m.e.degrau[i] === 0))
    for (let t = 0; t < 3000 && !naBorda(); t++) s.passoMundo()
    expect(naBorda()).toBe(true)
    for (const gu of m.guarnicoes) {
      const i = gu.soldados[0]
      expect(m.e.x[i]).toBeCloseTo(gu.borda!.x, 3); expect(m.e.y[i]).toBeCloseTo(gu.borda!.y, 3) // Float32 da entidade
      expect(dBorda(L.pts, gu.borda!.x, gu.borda!.y)).toBeLessThan(1.5)
    }
  })

  it('atira da borda: o tiro nasce no ponto do posto (preparacao e combate)', () => {
    for (const prep of [true, false]) {
      const P = predio(100, 100)
      const s = sim(base([P])), m = s.m
      if (!prep) { m.fase = FASE_COMBATE; m.zumbisIniciados = true }
      s.aplicar({ j: 0, k: 'guarnicao', a: [0, G_ATIRADOR, 6] })
      const gu: Guarnicao = m.guarnicoes[0]
      expect(gu).toBeTruthy()
      const bo = gu.borda!, i = gu.soldados[0]
      // combate: sobe a escada e anda ate a borda
      for (let t = 0; t < 2000 && !(m.e.estado[i] === S_POSTO && m.e.andar[i] === 6 && m.e.degrau[i] === 0); t++) s.passoMundo()
      expect(m.e.estado[i]).toBe(S_POSTO)
      expect(m.e.x[i]).toBeCloseTo(bo.x, 1); expect(m.e.y[i]).toBeCloseTo(bo.y, 1)
      m.fase = FASE_COMBATE; m.zumbisIniciados = true
      const z = m.criarZumbi(bo.x + bo.nx * 50, bo.y + bo.ny * 50, 1)
      m.e.timer[z] = 30000
      m.contarPopulacao()
      let origem: number[] | null = null
      for (let t = 0; t < 60 && !origem; t++) {
        m.eventos.length = 0
        s.passoMundo()
        for (let k = 0; k < m.eventos.length;) {
          if (m.eventos[k] === 1) { origem = m.eventos.slice(k + 1, k + 4); break }
          k += m.eventos[k] === 2 || m.eventos[k] === 5 || m.eventos[k] === 3 || m.eventos[k] === 4 || m.eventos[k] === 6 ? 4 : m.eventos.length
        }
      }
      expect(origem).not.toBeNull()
      expect(origem![0]).toBeCloseTo(bo.x, 1); expect(origem![1]).toBeCloseTo(bo.y, 1)
      expect(dBorda(P.pts, origem![0], origem![1])).toBeLessThan(1.5)
      for (let t = 0; t < 60 && m.e.tipo[z] === T_ZUMBI; t++) s.passoMundo()
      expect(m.e.tipo[z]).not.toBe(T_ZUMBI)
    }
  })
})

describe('determinismo com postos na borda', () => {
  const rodar = () => {
    const s = new Simulacao(gerarCidade(7), { semente: 42, populacao: 3000, jogadores: [{ time: TIME_EXERCITO, humano: true }] })
    s.m.jogadores[0].dinheiro = 99999
    const ps = s.m.grade.predios.map((p, k) => [k, p.andares] as const).filter(([, a]) => a >= 3).slice(0, 4)
    const cmds = ps.flatMap(([k, a], q) => [{ j: 0, k: 'guarnicao', a: [k, [G_ATIRADOR, G_METRALHADORA, G_MORTEIRO][q % 3], a] }, { j: 0, k: 'guarnicao', a: [k, G_METRALHADORA, a] }])
    s.tick(cmds)
    s.tick([{ j: 0, k: 'pronto', a: [] }])
    const sig: number[] = []
    for (let t = 0; t < 300; t++) { s.tick([]); if (t % 100 === 99) sig.push(s.assinatura()) }
    return { sig, bordas: JSON.stringify(s.m.guarnicoes.map((g) => g.borda)) }
  }
  it('mesma semente: mesmas bordas e mesma assinatura', () => {
    const a = rodar(), b = rodar()
    expect(a.bordas).not.toBe('[]')
    expect(a.bordas).toBe(b.bordas)
    expect(a.sig).toEqual(b.sig)
  })
})
