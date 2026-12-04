import { describe, expect, it } from 'vitest'
import type { MapaCompacto } from './mapa.ts'
import { Simulacao } from './sim.ts'
import { FASE_COMBATE, TIME_EXERCITO, TIME_ZUMBI } from './mundo.ts'
import { M_BAIACU, M_CORREDOR, T_CIVIL, T_ZUMBI, Z_CONVOCADO } from './constantes.ts'

const vazio = (l = 400, a = 400): MapaCompacto => ({ versao: 1, nome: 't', largura: l, altura: a, predios: [], ruas: [], agua: [], rios: [], pontes: [], populacaoSugerida: 0, focos: [] })
function sim(jogadores = [{ time: TIME_EXERCITO, humano: true }, { time: TIME_ZUMBI, humano: true }], l = 400, a = 400) {
  const s = new Simulacao(vazio(l, a), { semente: 4, populacao: 0, jogadores })
  s.m.fase = FASE_COMBATE; s.m.zumbisIniciados = true
  return s
}
const grupo = (s: Simulacao, x: number, y: number, n: number, tipo: 'z' | 'c', dono = -1, sub = 0) => {
  const ids: number[] = []
  for (let k = 0; k < n; k++) {
    const px = x + (k % 6) * 1.2 - 3, py = y + Math.floor(k / 6) * 1.2 - 3
    ids.push(tipo === 'z' ? s.m.criarZumbi(px, py, dono, sub) : s.m.e.criar(T_CIVIL, px, py))
  }
  s.m.contarPopulacao()
  return ids
}

describe('apoio aereo', () => {
  it('bombardeio mata zumbis e civis na linha (dano colateral) e poupa quem esta longe', () => {
    const s = sim(), m = s.m
    const zs = grupo(s, 200, 200, 20, 'z')
    const cs = grupo(s, 215, 200, 10, 'c')
    const longe = grupo(s, 200, 330, 10, 'c')
    s.aplicar({ j: 0, k: 'bomba', a: [180, 200, 240, 200] })
    for (let t = 0; t < 45; t++) s.passoMundo()
    // zumbis e civis andam ate o impacto: conta quem estava no corredor da linha
    expect(m.zumbisMortos).toBeGreaterThan(10)
    expect(m.mortosColateral).toBeGreaterThan(3)
    for (const i of longe) expect(m.e.tipo[i]).toBe(T_CIVIL)
    void zs; void cs
  })

  it('bombardeio derruba muro no raio', () => {
    const s = sim(), m = s.m
    s.aplicar({ j: 0, k: 'zona', a: [100, 100, 200, 100, 200, 200, 100, 200] })
    const hpAntes = m.segmentos.reduce((a, b) => a + b.hp, 0)
    s.aplicar({ j: 0, k: 'bomba', a: [150, 90, 150, 110] })
    for (let t = 0; t < 45; t++) s.passoMundo()
    expect(m.segmentos.reduce((a, b) => a + b.hp, 0)).toBeLessThan(hpAntes)
  })

  it('helicoptero mira o grupo mais denso ao alcance', () => {
    const s = sim(), m = s.m
    const denso = grupo(s, 200, 200, 30, 'z')
    const ralo = grupo(s, 300, 60, 3, 'z')
    s.aplicar({ j: 0, k: 'heli', a: [200, 200] })
    const impactos: [number, number][] = []
    for (let t = 0; t < 400 && m.zumbisMortos < 10; t++) {
      m.eventos.length = 0
      s.passoMundo()
      for (let k = 0; k < m.eventos.length;) { const tp = m.eventos[k]; if (tp === 2) impactos.push([m.eventos[k + 1], m.eventos[k + 2]]); k += tp === 1 ? 7 : 4 }
    }
    expect(impactos.length).toBeGreaterThan(0)
    for (const [x, y] of impactos) expect(Math.hypot(x - 200, y - 200)).toBeLessThan(25)
    expect(denso.filter((i) => m.e.tipo[i] !== T_ZUMBI).length).toBeGreaterThan(5)
    for (const i of ralo) expect(m.e.tipo[i]).toBe(T_ZUMBI)
  })
})

describe('horda', () => {
  const tempoParaRomper = (sub: number) => {
    const s = sim([{ time: TIME_EXERCITO, humano: true }]), m = s.m
    s.aplicar({ j: 0, k: 'zona', a: [150, 150, 250, 150, 250, 250, 150, 250] })
    grupo(s, 200, 200, 3, 'c')
    grupo(s, 143, 200, 10, 'z', -1, sub) // encostados no muro: mede o dano, nao a caminhada
    for (let t = 1; t < 6000; t++) { s.passoMundo(); if (m.zonas[0].rompida) return t }
    return Infinity
  }
  it('brutamonte rompe o muro bem mais rapido que zumbi comum', () => {
    const comum = tempoParaRomper(0), bruto = tempoParaRomper(M_BAIACU)
    expect(bruto).toBeLessThan(comum / 2) // decisao de cerco a cada 4 passos arredonda o tempo
  })

  it('marca de horda puxa zumbis sem alvo', () => {
    const rodar = (comMarca: boolean) => {
      const s = sim(undefined, 600, 400), m = s.m
      const zs = grupo(s, 100, 200, 20, 'z', 1)
      m.jogadores[1].biomassa = 100
      if (comMarca) s.aplicar({ j: 1, k: 'marca', a: [450, 200] })
      for (let t = 0; t < 400; t++) s.passoMundo()
      return zs.reduce((a, i) => a + Math.hypot(m.e.x[i] - 450, m.e.y[i] - 200), 0) / zs.length
    }
    const sem = rodar(false), com = rodar(true)
    // marca dura 30 s: a 2,6 m/s cabe ~70 m de avanco medio
    expect(com).toBeLessThan(sem - 50)
  })

  it('grito convoca, mutacao troca o tipo e novo foco infecta civil isolado', () => {
    const s = sim(), m = s.m
    const zs = grupo(s, 100, 100, 6, 'z', 1)
    const civ = m.e.criar(T_CIVIL, 320, 320)
    m.contarPopulacao()
    m.jogadores[1].biomassa = 200
    s.aplicar({ j: 1, k: 'grito', a: [130, 100] })
    expect(zs.every((i) => m.e.estado[i] === Z_CONVOCADO)).toBe(true)
    s.aplicar({ j: 1, k: 'mutar', a: [100, 100, M_CORREDOR] })
    expect(zs.filter((i) => m.e.sub[i] === M_CORREDOR).length).toBe(1)
    s.aplicar({ j: 1, k: 'novoFoco', a: [320, 320] })
    expect(m.e.tipo[civ]).toBe(T_ZUMBI)
    expect(m.e.dono[civ]).toBe(1)
    // exercito nao usa habilidade da horda
    s.aplicar({ j: 0, k: 'grito', a: [130, 100] })
    expect(m.jogadores[0].recargas.grito).toBeUndefined()
  })
})

describe('velocidade em multijogador', () => {
  it('so o host muda a velocidade quando ha mais de um humano', () => {
    const s = sim()
    s.aplicar({ j: 1, k: 'vel', a: [0] })
    expect(s.m.velocidade).toBe(2)
    s.aplicar({ j: 0, k: 'vel', a: [8] })
    expect(s.m.velocidade).toBe(8)
  })
})
