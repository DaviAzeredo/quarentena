import { describe, expect, it } from 'vitest'
import { gerarCidade, type MapaCompacto } from './mapa.ts'
import { Simulacao } from './sim.ts'
import { FASE_COMBATE, TIME_EXERCITO, TIME_ZUMBI } from './mundo.ts'
import { A_C4, A_ESPINHOS, ATRASO_ESPINHOS, A_HOLOFOTE, A_MINAS, ARMADILHAS, CICLO, CUSTO, MURO_AVULSO, G_AGUA, G_LIVRE, G_MURO, GUARNICOES, HOLD, MELHORIAS, NIVEL, T_ZUMBI } from './constantes.ts'
import { atrasoNaCelula, luzDoDia } from './armadilhas.ts'

const base = (extra: Partial<MapaCompacto> = {}): MapaCompacto => ({ versao: 1, nome: 't', largura: 400, altura: 400, predios: [], ruas: [], agua: [], rios: [], pontes: [], populacaoSugerida: 0, focos: [], ...extra })
const predio = (x: number, y: number, a = 6) => ({ pts: [x, y, x + 16, y, x + 16, y + 16, x, y + 16], andares: a })
function sim(m: MapaCompacto) {
  const s = new Simulacao(m, { semente: 8, populacao: 0, jogadores: [{ time: TIME_EXERCITO, humano: true }, { time: TIME_ZUMBI, humano: true }] })
  s.m.jogadores[0].dinheiro = 99999
  return s
}
const combate = (s: Simulacao) => { s.m.fase = FASE_COMBATE; s.m.zumbisIniciados = true }
/** zumbi parado (timer alto: nao decide nem anda) */
function zumbiParado(s: Simulacao, x: number, y: number): number {
  const z = s.m.criarZumbi(x, y, 1)
  s.m.e.timer[z] = 30000
  s.m.contarPopulacao()
  return z
}

describe('nivel, reembolso e reabastecer', () => {
  it('subir nivel cobra o preco e aumenta o dano; para no 4', () => {
    const s = sim(base({ predios: [predio(100, 100)] })), m = s.m
    s.aplicar({ j: 0, k: 'guarnicao', a: [0, 1, 6] })
    const gu = m.guarnicoes[0], id = gu.id
    const d0 = s.unidade(id, false).dano
    const din = m.jogadores[0].dinheiro
    s.aplicar({ j: 0, k: 'nivel', a: [id] })
    expect(gu.nivel).toBe(2)
    expect(din - m.jogadores[0].dinheiro).toBe(Math.round(GUARNICOES[1].custo * NIVEL.preco[0]))
    expect(s.unidade(id, false).dano).toBeGreaterThan(d0)
    s.aplicar({ j: 0, k: 'nivel', a: [id] }); s.aplicar({ j: 0, k: 'nivel', a: [id] }); s.aplicar({ j: 0, k: 'nivel', a: [id] })
    expect(gu.nivel).toBe(4)
    // so o dono sobe
    s.aplicar({ j: 1, k: 'nivel', a: [id] })
    expect(gu.nivel).toBe(4)
  })

  it('reembolso: inteiro na preparacao, metade no surto; os soldados saem', () => {
    const s = sim(base({ predios: [predio(100, 100), predio(200, 200)] })), m = s.m
    s.aplicar({ j: 0, k: 'guarnicao', a: [0, 2, 3] })
    s.aplicar({ j: 0, k: 'guarnicao', a: [1, 2, 3] })
    const [a, b] = m.guarnicoes
    let din = m.jogadores[0].dinheiro
    s.aplicar({ j: 0, k: 'reembolso', a: [a.id] })
    expect(m.jogadores[0].dinheiro - din).toBe(GUARNICOES[2].custo)
    expect(a.ativa).toBe(false)
    expect(m.guarnicaoDe[0]).toBe(0)
    combate(s)
    din = m.jogadores[0].dinheiro
    s.aplicar({ j: 0, k: 'reembolso', a: [b.id] })
    expect(m.jogadores[0].dinheiro - din).toBe(Math.floor(GUARNICOES[2].custo / 2))
    m.contarPopulacao()
    expect(m.nSoldados).toBe(0)
  })

  it('fora da zona os pentes acabam; reabastecer devolve e cobra por pente', () => {
    const s = sim(base({ predios: [predio(100, 100)] })), m = s.m
    s.aplicar({ j: 0, k: 'guarnicao', a: [0, 3, 6] })
    const gu = m.guarnicoes[0]
    gu.pentes = 1
    const din = m.jogadores[0].dinheiro
    s.aplicar({ j: 0, k: 'reabastecer', a: [gu.id] })
    expect(gu.pentes).toBe(GUARNICOES[3].pentes)
    expect(din - m.jogadores[0].dinheiro).toBe((GUARNICOES[3].pentes - 1) * Math.round(GUARNICOES[3].custo * 0.05))
  })
})

describe('armadilhas', () => {
  it('espinhos ferem, gastam e atrasam quem passa', () => {
    const s = sim(base()), m = s.m
    s.aplicar({ j: 0, k: 'armadilha', a: [A_ESPINHOS, 200, 200] })
    combate(s)
    const a = m.armadilhas[0]
    const z = zumbiParado(s, 200, 200)
    for (let t = 0; t < 3; t++) s.passoMundo()
    expect(m.e.hp[z]).toBeLessThan(100)
    expect(a.cargas).toBeLessThan(ARMADILHAS[A_ESPINHOS].durabilidade)
    expect(atrasoNaCelula(m, m.grade.cel(200, 200))).toBe(ATRASO_ESPINHOS)
    expect(atrasoNaCelula(m, m.grade.cel(300, 300))).toBe(1)
  })

  it('mina explode no zumbi que pisa e gasta uma carga', () => {
    const s = sim(base()), m = s.m
    s.aplicar({ j: 0, k: 'armadilha', a: [A_MINAS, 200, 200] })
    combate(s)
    const a = m.armadilhas[0]
    const c = a.minas[0]
    const z = zumbiParado(s, m.grade.centroX(c), m.grade.centroY(c))
    s.passoMundo()
    expect(m.e.tipo[z]).not.toBe(T_ZUMBI)
    expect(a.cargas).toBe(ARMADILHAS[A_MINAS].durabilidade - 1)
  })

  it('C4 so explode quando o dono manda, e no surto', () => {
    const s = sim(base()), m = s.m
    s.aplicar({ j: 0, k: 'armadilha', a: [A_C4, 200, 200] })
    const id = m.armadilhas[0].id
    s.aplicar({ j: 0, k: 'detonar', a: [id] })
    expect(m.armadilhas[0].ativa).toBe(true) // preparacao: nao
    combate(s)
    const z = zumbiParado(s, 204, 200)
    s.aplicar({ j: 1, k: 'detonar', a: [id] })
    expect(m.armadilhas[0].ativa).toBe(true) // nao e do jogador 1
    s.passoMundo()
    s.aplicar({ j: 0, k: 'detonar', a: [id] })
    expect(m.armadilhas[0].ativa).toBe(false)
    expect(m.e.tipo[z]).not.toBe(T_ZUMBI)
  })

  it('C4 na ponte derruba a ponte: vira agua, quem esta em cima cai, a rota fecha', () => {
    // rio horizontal de y=180 a 220, ponte vertical em x=200
    const s = sim(base({ agua: [[0, 180, 400, 180, 400, 220, 0, 220]], pontes: [{ pts: [200, 170, 200, 230], largura: 8 }] })), m = s.m, g = m.grade
    const meio = g.cel(200, 200)
    expect(g.tipo[meio]).toBe(G_LIVRE)
    expect(g.ponte[meio]).toBe(0)
    s.aplicar({ j: 0, k: 'armadilha', a: [A_C4, 200, 200] })
    combate(s)
    const z = zumbiParado(s, 200, 195)
    const versao = g.versao
    s.passoMundo()
    s.aplicar({ j: 0, k: 'detonar', a: [m.armadilhas[0].id] })
    expect(m.ponteHp[0]).toBe(0)
    expect(g.tipo[meio]).toBe(G_AGUA)
    expect(m.e.tipo[z]).not.toBe(T_ZUMBI)
    expect(g.versao).toBeGreaterThan(versao)
    expect(s.estruturas()!.pontesCaidas.length).toBeGreaterThan(0)
  })

  it('morteiro com ordem de fogo derruba a ponte aos poucos', () => {
    const s = sim(base({ agua: [[0, 180, 400, 180, 400, 220, 0, 220]], pontes: [{ pts: [200, 170, 200, 230], largura: 8 }], predios: [predio(150, 100, 4)] })), m = s.m
    s.aplicar({ j: 0, k: 'guarnicao', a: [0, 2, 4] })
    combate(s)
    const gu = m.guarnicoes[0]
    s.aplicar({ j: 0, k: 'fogo', a: [gu.id, 200, 200] })
    expect(gu.fogo).toBeGreaterThan(0)
    for (let t = 0; t < 400 && m.ponteHp[0] > 0; t++) { s.passoMundo(); if (gu.fogo === 0 && m.ponteHp[0] > 0) s.aplicar({ j: 0, k: 'fogo', a: [gu.id, 200, 200] }) }
    expect(m.ponteHp[0]).toBe(0)
  })
})

describe('dia e noite', () => {
  const ateNoite = (s: Simulacao) => { s.m.passo = s.m.emPassos(CICLO.dia + CICLO.tarde + 5) }
  it('o ciclo vem do passo: dia claro e depois noite', () => {
    const s = sim(base())
    expect(luzDoDia(s.m)).toBe(1)
    ateNoite(s)
    expect(luzDoDia(s.m)).toBe(0)
  })

  /** sniper no teto e zumbi a 80 m: de dia morre; de noite, so com luz */
  function tiro(noite: boolean, luz: '' | 'holofote' | 'sinalizador'): boolean {
    const s = sim(base({ predios: [predio(100, 100, 6)] })), m = s.m
    s.aplicar({ j: 0, k: 'guarnicao', a: [0, 1, 6] })
    if (luz === 'holofote') s.aplicar({ j: 0, k: 'armadilha', a: [A_HOLOFOTE, 188, 108] })
    combate(s)
    if (noite) ateNoite(s)
    if (luz === 'sinalizador') s.aplicar({ j: 0, k: 'sinalizador', a: [188, 108] })
    const z = zumbiParado(s, 188, 108)
    for (let t = 0; t < 40 && m.e.tipo[z] === T_ZUMBI; t++) s.passoMundo()
    return m.e.tipo[z] !== T_ZUMBI
  }
  it('de dia o sniper acerta a 80 m', () => expect(tiro(false, '')).toBe(true))
  it('de noite, sem luz, nao enxerga', () => expect(tiro(true, '')).toBe(false))
  it('de noite, com holofote, enxerga', () => expect(tiro(true, 'holofote')).toBe(true))
  it('de noite, com sinalizador, enxerga', () => expect(tiro(true, 'sinalizador')).toBe(true))
  it('de noite, com drone no ar, enxerga', () => {
    const s = sim(base({ predios: [predio(100, 100, 6)] })), m = s.m
    s.aplicar({ j: 0, k: 'guarnicao', a: [0, 1, 6] })
    combate(s); ateNoite(s)
    const z = zumbiParado(s, 188, 108)
    m.aeronaves.push({ id: m.novoId(), tipo: 'drone', dono: 0, x: 188, y: 108, z: 28, ang: 0, alvoX: 188, alvoY: 108, predio: -1, fase: 1, t: 0, municao: 0, cargas: 0, embarcados: 0 })
    for (let t = 0; t < 40 && m.e.tipo[z] === T_ZUMBI; t++) s.passoMundo()
    expect(m.e.tipo[z]).not.toBe(T_ZUMBI)
  })
  it('de noite a lanterna do esquadrao ve de perto (alem dos 35% do alcance)', () => {
    const s = sim(base()), m = s.m
    s.aplicar({ j: 0, k: 'tropa', a: [200, 200] })
    combate(s); ateNoite(s)
    const z = zumbiParado(s, 218, 200) // 18 m: fora de 35% de 32 m, dentro da lanterna
    for (let t = 0; t < 40 && m.e.tipo[z] === T_ZUMBI; t++) s.passoMundo()
    expect(m.e.tipo[z]).not.toBe(T_ZUMBI)
  })
})

describe('infraestrutura e loadout', () => {
  it('muro avulso barra a rua e cobra por metro', () => {
    const s = sim(base()), m = s.m, g = m.grade
    const din = m.jogadores[0].dinheiro
    s.aplicar({ j: 0, k: 'muro', a: [100, 200, 160, 200] })
    expect(g.tipo[g.cel(130, 200)]).toBe(G_MURO)
    expect(din - m.jogadores[0].dinheiro).toBe(60 * MURO_AVULSO.porM)
    expect(s.estruturas()!.muros.length).toBeGreaterThan(0)
    // portao so em muro de zona
    s.aplicar({ j: 0, k: 'portao', a: [130, 200] })
    expect(g.tipo[g.cel(130, 200)]).toBe(G_MURO)
  })

  it('contencao: o raio escolhido define o preco', () => {
    const s = sim(base()), m = s.m
    let din = m.jogadores[0].dinheiro
    s.aplicar({ j: 0, k: 'hold', a: [100, 100] })
    expect(din - m.jogadores[0].dinheiro).toBe(CUSTO.hold)
    din = m.jogadores[0].dinheiro
    s.aplicar({ j: 0, k: 'hold', a: [300, 300, HOLD.max] })
    expect(m.holds[1].rExt).toBe(HOLD.max)
    expect(din - m.jogadores[0].dinheiro).toBe(Math.round((CUSTO.hold * HOLD.max) / HOLD.padrao))
  })

  it('melhoria sobe de nivel, cobra e vale no tiro', () => {
    const s = sim(base({ predios: [predio(100, 100)] })), m = s.m
    s.aplicar({ j: 0, k: 'guarnicao', a: [0, 1, 6] })
    const id = m.guarnicoes[0].id, d0 = s.unidade(id, false).dano
    const din = m.jogadores[0].dinheiro
    s.aplicar({ j: 0, k: 'melhoria', a: [0] })
    expect(m.jogadores[0].melhorias[0]).toBe(1)
    expect(din - m.jogadores[0].dinheiro).toBe(MELHORIAS[0].precos[0])
    expect(s.unidade(id, false).dano).toBeGreaterThan(d0)
    s.aplicar({ j: 1, k: 'melhoria', a: [0] }) // zumbi nao compra
    expect(m.jogadores[1].melhorias[0]).toBe(0)
  })

  it('mesmos comandos novos, mesma assinatura', () => {
    const rodar = () => {
      const s = sim(base({ predios: [predio(100, 100)], agua: [[0, 180, 400, 180, 400, 220, 0, 220]], pontes: [{ pts: [200, 170, 200, 230], largura: 8 }] }))
      s.aplicar({ j: 0, k: 'guarnicao', a: [0, 2, 6] })
      s.aplicar({ j: 0, k: 'armadilha', a: [A_MINAS, 250, 120] })
      s.aplicar({ j: 0, k: 'armadilha', a: [A_C4, 200, 200] })
      s.aplicar({ j: 0, k: 'muro', a: [40, 300, 90, 300] })
      combate(s)
      for (let k = 0; k < 12; k++) zumbiParado(s, 240 + k, 130)
      for (let t = 0; t < 60; t++) {
        if (t === 10) s.aplicar({ j: 0, k: 'nivel', a: [s.m.guarnicoes[0].id] })
        if (t === 20) s.aplicar({ j: 0, k: 'detonar', a: [s.m.armadilhas[1].id] })
        s.passoMundo()
      }
      return s.assinatura()
    }
    expect(rodar()).toBe(rodar())
  })
})

describe('ajustes: reembolso pela tropa viva e IA de noite', () => {
  it('reembolso no surto cai com os soldados perdidos', () => {
    const s = sim(base()), m = s.m
    s.aplicar({ j: 0, k: 'tropa', a: [200, 200] })
    const gu = m.guarnicoes[0]
    expect(gu.cheio).toBe(8)
    combate(s)
    for (const i of gu.soldados.slice(0, 4)) m.matar(i, 1)
    const din = m.jogadores[0].dinheiro
    s.aplicar({ j: 0, k: 'reembolso', a: [gu.id] })
    expect(m.jogadores[0].dinheiro - din).toBe(Math.floor(GUARNICOES[0].custo * 0.5 * 0.5))
  })

  it('IA de defesa poe holofote nos portoes e dispara sinalizador na horda a noite', () => {
    const s = new Simulacao(gerarCidade(3), { semente: 3, populacao: 6000, jogadores: [{ time: TIME_ZUMBI, humano: true }, { time: TIME_EXERCITO, humano: false }] })
    const m = s.m
    expect(m.zonas.length).toBe(1)
    expect(m.armadilhas.filter((a) => a.tipo === A_HOLOFOTE && a.dono === 1).length).toBeGreaterThan(0)
    combate(s)
    m.jogadores[1].dinheiro = 5000
    m.passo = m.emPassos(CICLO.dia + CICLO.tarde + 5)
    const z = m.zonas[0]
    let zx = 0, zy = 0
    for (let k = 0; k < z.pts.length; k += 2) { zx += z.pts[k]; zy += z.pts[k + 1] }
    zx /= z.pts.length / 2; zy /= z.pts.length / 2
    // horda parada a ~110 m do centro, longe dos holofotes dos portoes
    const g = m.grade
    const c = m.celulaLivrePerto(zx + 110, zy, (cc) => g.tipo[cc] === G_LIVRE && g.zona[cc] === 0, 20)
    for (let k = 0; k < 14; k++) zumbiParado(s, g.centroX(c) + (k % 4), g.centroY(c) + Math.floor(k / 4))
    for (let t = 0; t < 16; t++) s.passoMundo()
    expect(m.luzes.some((l) => l.dono === 1 && l.ate >= 0)).toBe(true)
  })
})
