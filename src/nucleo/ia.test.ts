import { describe, expect, it } from 'vitest'
import type { MapaCompacto } from './mapa.ts'
import { Simulacao } from './sim.ts'
import { FASE_COMBATE, TIME_EXERCITO } from './mundo.ts'
import { C_PANICO, C_SALVO, G_ATIRADOR, G_METRALHADORA, G_MORTEIRO, M_BAIACU, M_CORREDOR, M_ESTALADOR, T_CIVIL, T_SOLDADO, T_ZUMBI, Z_EMBOSCADA } from './constantes.ts'
import { Q_MOVENDO, SINAIS_KIT } from './esquadroes.ts'
import { IA_PREDIO, IA_RUA } from './iaDefesa.ts'
import { entrarPredio } from './predios.ts'

/*
 * IA tatica (rodada 9): cada caso reproduz um defeito visto em Copacabana / Zona Sul com 50-60 mil
 * (ferramentas/cenario.ts) e falha no codigo de antes.
 */
type P = { pts: number[]; andares: number }
const mapa = (predios: P[] = [], agua: number[][] = [], L = 600): MapaCompacto => ({ versao: 1, nome: 't', largura: L, altura: L, predios, ruas: [], agua, rios: [], pontes: [], populacaoSugerida: 0, focos: [] })
const predio = (x: number, y: number, a = 5, w = 16): P => ({ pts: [x, y, x + w, y, x + w, y + w, x, y + w], andares: a })
function sim(mp: MapaCompacto, humano = true) {
  const s = new Simulacao(mp, { semente: 3, populacao: 0, jogadores: [{ time: TIME_EXERCITO, humano }] })
  s.m.fase = FASE_COMBATE; s.m.zumbisIniciados = true; s.m.focos = []
  s.m.jogadores[0].dinheiro = 99999
  return s
}
const parado = (s: Simulacao, x: number, y: number) => { const z = s.m.criarZumbi(x, y, -1); s.m.e.timer[z] = 30000; return z }
const centro = (s: Simulacao, id: number): [number, number] => {
  const gu = s.m.guarnicoes.find((g) => g.id === id)!
  let x = 0, y = 0
  for (const i of gu.soldados) { x += s.m.e.x[i]; y += s.m.e.y[i] }
  return [x / gu.soldados.length, y / gu.soldados.length]
}
const NOITE = 700 * 2.5 // passo no meio da noite (dia 600 s + entardecer 60 s)

/** um drone por cima do ponto durante um passo: o exercito so sabe o que ha dentro do predio assim (ou entrando) */
function dronePassa(s: Simulacao, x: number, y: number): void {
  const m = s.m
  m.aeronaves.push({ id: m.novoId(), tipo: 'drone', dono: 0, x, y, z: 28, ang: 0, alvoX: x, alvoY: y, predio: -1, fase: 1, t: 0, municao: 0, cargas: 0, embarcados: 0 })
  s.passoMundo()
  m.aeronaves = m.aeronaves.filter((a) => a.tipo !== 'drone')
}

describe('exercito: esquadroes', () => {
  it('dois esquadroes patrulhando nao vao ao mesmo grupo de zumbis', () => {
    const s = sim(mapa()), m = s.m
    s.aplicar({ j: 0, k: 'tropa', a: [100, 100] })
    s.aplicar({ j: 0, k: 'tropa', a: [112, 100] })
    for (let k = 0; k < 5; k++) { parado(s, 260 + k, 100); parado(s, 100 + k, 260) }
    m.e.criar(T_CIVIL, 580, 580)
    m.contarPopulacao()
    for (let t = 0; t < 150; t++) s.passoMundo()
    const [a, b] = m.guarnicoes.map((g) => centro(s, g.id))
    // um foi para leste, o outro para o norte
    const leste = (p: [number, number]) => p[0] > 170 && p[1] < 170, norte = (p: [number, number]) => p[1] > 170 && p[0] < 170
    expect((leste(a) && norte(b)) || (norte(a) && leste(b))).toBe(true)
  })

  it('patrulha escolhe pelo caminho a pe, nao pela reta (predio do outro lado da agua)', () => {
    // A: 40 m em linha reta, mas atras de um canal (volta de ~250 m); B: 130 m do mesmo lado
    const s = sim(mapa([predio(192, 228), predio(330, 160)], [[100, 205, 560, 205, 560, 215, 100, 215]])), m = s.m
    s.aplicar({ j: 0, k: 'tropa', a: [200, 185] })
    const gu = m.guarnicoes[0]
    for (const b of [0, 1]) for (let k = 0; k < 4; k++) {
      const p = m.grade.predios[b], z = m.criarZumbi(m.grade.centroX(p.portas[0]), m.grade.centroY(p.portas[0]), -1)
      m.celDe[z] = p.portas[0]; entrarPredio(m, z, b); m.e.timer[z] = 30000
    }
    m.e.criar(T_CIVIL, 580, 580)
    m.contarPopulacao()
    dronePassa(s, 200, 236); dronePassa(s, 338, 168) // o exercito so sabe dos zumbis la dentro pelo drone
    for (let t = 0; t < 30 && !gu.limpar; t++) s.passoMundo()
    expect(gu.limpar).toBe(1)
    expect(gu.predio).toBe(1)
  })

  it('sem municao e sem pente: volta a zona, repoe e nao entra em predio para limpar', () => {
    const s = sim(mapa()), m = s.m
    s.aplicar({ j: 0, k: 'zona', a: [100, 100, 200, 100, 200, 200, 100, 200] })
    s.aplicar({ j: 0, k: 'tropa', a: [380, 150] })
    const gu = m.guarnicoes[0]
    gu.municao = 0; gu.pentes = 0
    m.e.criar(T_CIVIL, 580, 580)
    parado(s, 590, 20) // sem zumbi a partida acaba
    m.contarPopulacao()
    let naZona = false
    for (let t = 0; t < 300 && !naZona; t++) { s.passoMundo(); const [x, y] = centro(s, gu.id); naZona = m.grade.zona[m.grade.cel(x, y)] > 0 }
    expect(naZona).toBe(true)
    for (let t = 0; t < 10; t++) s.passoMundo()
    expect(gu.pentes).toBeGreaterThan(0)
  })

  it('a noite usa sinalizador do kit sobre a horda que vem no escuro e atira nela', () => {
    const s = sim(mapa()), m = s.m
    s.aplicar({ j: 0, k: 'tropa', a: [200, 200] })
    const gu = m.guarnicoes[0]
    m.passo = NOITE
    const z = parado(s, 231, 200) // 31 m: fora da lanterna (24 m), dentro do alcance
    m.e.criar(T_CIVIL, 580, 580)
    m.contarPopulacao()
    for (let t = 0; t < 12; t++) s.passoMundo()
    expect(m.luzes.length).toBe(1)
    expect(gu.sinais).toBe(SINAIS_KIT - 1)
    expect(m.e.tipo[z] !== T_ZUMBI || m.e.hp[z] < 100).toBe(true)
  })

  it('civis em panico em volta: o esquadrao escolta ate a zona e eles entram', () => {
    const s = sim(mapa()), m = s.m
    s.aplicar({ j: 0, k: 'zona', a: [150, 150, 250, 150, 250, 250, 150, 250] })
    s.aplicar({ j: 0, k: 'tropa', a: [530, 200] })
    const gu = m.guarnicoes[0]
    const civis: number[] = []
    for (let k = 0; k < 7; k++) { const c = m.e.criar(T_CIVIL, 524 + (k % 4) * 3, 192 + Math.floor(k / 4) * 6); m.e.estado[c] = C_PANICO; m.e.folego[c] = 255; civis.push(c) }
    m.contarPopulacao()
    let escoltou = false
    for (let t = 0; t < 500; t++) { s.passoMundo(); escoltou ||= gu.escolta === 1 && gu.modo === Q_MOVENDO }
    expect(escoltou).toBe(true)
    expect(civis.filter((c) => m.e.tipo[c] === T_CIVIL && m.e.estado[c] === C_SALVO).length).toBeGreaterThanOrEqual(5)
  })
})

describe('escolta com civis cansados', () => {
  it('civis que ja vinham fugindo (sem folego) acompanham a escolta ate a zona', () => {
    const s = sim(mapa()), m = s.m
    s.aplicar({ j: 0, k: 'zona', a: [150, 150, 250, 150, 250, 250, 150, 250] })
    s.aplicar({ j: 0, k: 'tropa', a: [530, 200] })
    const civis: number[] = []
    for (let k = 0; k < 8; k++) { const c = m.e.criar(T_CIVIL, 522 + (k % 4) * 3, 192 + Math.floor(k / 4) * 6); m.e.estado[c] = C_PANICO; m.e.folego[c] = 0; civis.push(c) }
    m.contarPopulacao()
    for (let t = 0; t < 700; t++) s.passoMundo()
    expect(civis.filter((c) => m.e.tipo[c] === T_CIVIL && m.e.estado[c] === C_SALVO).length).toBeGreaterThanOrEqual(6)
  })
})

describe('exercito: reforco da IA', () => {
  it('nao empilha esquadrao no mesmo predio: tropa de rua, predios diferentes e nivel', () => {
    const s = sim(mapa([predio(110, 110, 9), predio(150, 110, 8), predio(110, 150, 7), predio(150, 150, 6)]), false), m = s.m
    s.aplicar({ j: 0, k: 'zona', a: [100, 100, 180, 100, 180, 180, 100, 180] })
    m.jogadores[0].dinheiro = 30000
    parado(s, 500, 500)
    m.e.criar(T_CIVIL, 580, 580)
    m.contarPopulacao()
    for (let t = 0; t < 400; t++) s.passoMundo()
    const gs = m.guarnicoes.filter((g) => g.ativa)
    const porPredio = new Map<number, number>()
    for (const g of gs) if (g.movel && g.predio >= 0 && g.origem === 1) porPredio.set(g.predio, (porPredio.get(g.predio) ?? 0) + 1)
    for (const n of porPredio.values()) expect(n).toBe(1)
    expect(gs.filter((g) => g.movel && g.origem === 1).length).toBeLessThanOrEqual(IA_PREDIO)
    expect(gs.filter((g) => g.movel && g.origem === 0).length).toBeGreaterThanOrEqual(IA_RUA)
    expect(gs.filter((g) => g.movel).length).toBeLessThanOrEqual(2 * IA_RUA + IA_PREDIO)
  })
})

describe('civis', () => {
  it('em panico sem zona por perto: segue o soldado mais perto', () => {
    const s = sim(mapa()), m = s.m
    s.aplicar({ j: 0, k: 'tropa', a: [300, 300] })
    const c = m.e.criar(T_CIVIL, 300, 315)
    m.e.estado[c] = C_PANICO; m.e.folego[c] = 255
    m.contarPopulacao()
    let longe = 0
    for (let t = 0; t < 120; t++) {
      s.passoMundo()
      let dm = Infinity
      for (let i = 0; i < m.e.hi; i++) if (m.e.tipo[i] === T_SOLDADO) dm = Math.min(dm, Math.hypot(m.e.x[i] - m.e.x[c], m.e.y[i] - m.e.y[c]))
      if (t > 40 && dm > 10) longe++
    }
    expect(longe).toBe(0)
  })

  it('rumo a zona nao passa por dentro da horda', () => {
    const s = sim(mapa()), m = s.m
    s.aplicar({ j: 0, k: 'zona', a: [100, 100, 200, 100, 200, 200, 100, 200] })
    const z = parado(s, 245, 150)
    const c = m.e.criar(T_CIVIL, 262, 150)
    m.e.estado[c] = C_PANICO; m.e.folego[c] = 255
    m.contarPopulacao()
    let dmin = Infinity
    for (let t = 0; t < 30; t++) { s.passoMundo(); dmin = Math.min(dmin, Math.hypot(m.e.x[z] - m.e.x[c], m.e.y[z] - m.e.y[c])) }
    expect(dmin).toBeGreaterThan(9)
  })
})

describe('exercito: postos fixos escolhem o alvo', () => {
  // posto no teto de um predio de 5 andares em (200,200)
  function posto(tipo: number) {
    const s = sim(mapa([predio(192, 192, 5)])), m = s.m
    m.fase = 0
    s.aplicar({ j: 0, k: 'guarnicao', a: [0, tipo, 5] })
    m.fase = FASE_COMBATE
    m.e.criar(T_CIVIL, 580, 580)
    return s
  }
  it('sniper atira no baiacu antes do comum mais perto', () => {
    const s = posto(G_ATIRADOR), m = s.m
    const comum = parado(s, 200, 228)
    const b = parado(s, 200, 265); m.e.sub[b] = M_BAIACU; m.e.hp[b] = 1200
    m.contarPopulacao()
    for (let t = 0; t < 8; t++) s.passoMundo()
    expect(m.e.hp[b]).toBeLessThan(1200)
    expect(m.e.tipo[comum]).toBe(T_ZUMBI)
  })
  it('ninguem atira no estalador escondido que ainda nao foi achado', () => {
    const s = posto(G_METRALHADORA), m = s.m
    const z = parado(s, 200, 231); m.e.sub[z] = M_ESTALADOR; m.e.hp[z] = 160; m.e.estado[z] = Z_EMBOSCADA; m.e.alvo[z] = 0
    m.contarPopulacao()
    for (let t = 0; t < 10; t++) s.passoMundo()
    expect(m.e.hp[z]).toBe(160)
  })
  it('morteiro bate o aglomerado sem civil, nao o zumbi sozinho mais perto nem a horda em cima de gente', () => {
    const s = posto(G_MORTEIRO), m = s.m
    parado(s, 200, 240) // sozinho, 40 m
    for (let k = 0; k < 8; k++) parado(s, 196 + (k % 4) * 2, 268 + Math.floor(k / 4) * 2) // 70 m, com civil
    const civ = m.e.criar(T_CIVIL, 199, 270); m.e.estado[civ] = 4 // parado (contencao)
    for (let k = 0; k < 5; k++) parado(s, 286 + (k % 3) * 2, 200 + Math.floor(k / 3) * 2) // 87 m, sem civil
    m.contarPopulacao()
    let gx = NaN, gy = NaN
    for (let t = 0; t < 20 && Number.isNaN(gx); t++) { s.passoMundo(); if (m.granadas.length) { gx = m.granadas[0].x; gy = m.granadas[0].y } }
    expect(gx).toBeGreaterThan(280)
    expect(Math.abs(gy - 201)).toBeLessThan(6)
  })
})

describe('zumbis por tipo', () => {
  it('estalador acha o caminho ate a colonia em volta do quarteirao (em reta empacava na quina)', () => {
    // colonia ao norte; um predio comprido no meio do caminho reto
    const s = sim(mapa([predio(200, 300, 4), { pts: [150, 220, 300, 220, 300, 236, 150, 236], andares: 3 }])), m = s.m
    const z = m.criarZumbi(220, 180, -1, M_ESTALADOR)
    m.e.estado[z] = Z_EMBOSCADA; m.e.alvo[z] = 0; m.e.folego[z] = 0
    m.e.criar(T_CIVIL, 580, 580)
    m.contarPopulacao()
    for (let t = 0; t < 300 && m.e.camada[z] < 0; t++) s.passoMundo()
    expect(m.e.camada[z]).toBe(0)
  })

  it('baiacu e o ariete: com muro por perto ignora o civil a 30 m e vai bater no muro', () => {
    const s = sim(mapa()), m = s.m
    s.aplicar({ j: 0, k: 'zona', a: [100, 100, 200, 100, 200, 200, 100, 200] })
    const b = m.criarZumbi(260, 150, -1, M_BAIACU)
    const civ = m.e.criar(T_CIVIL, 290, 150); m.e.timer[civ] = 30000
    m.contarPopulacao()
    let bateu = false
    for (let t = 0; t < 200 && !bateu; t++) { s.passoMundo(); bateu = m.segmentos.some((sg) => sg.hp < sg.hpMax) }
    expect(bateu).toBe(true)
    expect(m.e.x[b]).toBeLessThan(215)
  })

  it('a horda sem alvo segue o baiacu', () => {
    const s = sim(mapa()), m = s.m
    const b = m.criarZumbi(300, 300, -1, M_BAIACU); m.e.timer[b] = 30000
    const zs: number[] = []
    for (let k = 0; k < 6; k++) zs.push(m.criarZumbi(330 + k, 300, -1))
    m.e.criar(T_CIVIL, 580, 580)
    m.contarPopulacao()
    for (let t = 0; t < 40; t++) s.passoMundo()
    const media = zs.reduce((a, z) => a + Math.hypot(m.e.x[z] - 300, m.e.y[z] - 300), 0) / zs.length
    expect(media).toBeLessThan(12)
  })

  it('a horda fora da vista converge no barulho do tiro', () => {
    const s = sim(mapa()), m = s.m
    s.aplicar({ j: 0, k: 'tropa', a: [200, 200] })
    m.guarnicoes[0].origem = 1 // nao patrulha: fica atirando onde esta
    const alvo = parado(s, 225, 200); m.e.sub[alvo] = M_BAIACU; m.e.hp[alvo] = 1200 // alvo duro: a tropa atira o tempo todo
    const zs: number[] = []
    for (let k = 0; k < 6; k++) zs.push(m.criarZumbi(305 + k, 200 + k, -1)) // ~105 m: fora da vista (78 m)
    m.e.criar(T_CIVIL, 580, 580)
    m.contarPopulacao()
    for (let t = 0; t < 50; t++) s.passoMundo()
    const media = zs.reduce((a, z) => a + (m.e.tipo[z] === T_ZUMBI ? Math.hypot(m.e.x[z] - 200, m.e.y[z] - 200) : 0), 0) / zs.length
    expect(media).toBeLessThan(70)
  })

  it('corredor persegue quem foge, nao o soldado do lado', () => {
    const s = sim(mapa()), m = s.m
    const sold = m.e.criar(T_SOLDADO, 302.5, 300); m.e.hp[sold] = 100; m.e.timer[sold] = 30000
    const civ = m.e.criar(T_CIVIL, 296, 300); m.e.estado[civ] = C_PANICO; m.e.timer[civ] = 30000
    const z = m.criarZumbi(300, 300, -1, M_CORREDOR)
    m.contarPopulacao()
    for (let t = 0; t < 20 && m.e.tipo[civ] === T_CIVIL; t++) s.passoMundo()
    expect(m.e.tipo[civ]).toBe(T_ZUMBI)
    expect(m.e.hp[sold]).toBe(100)
    void z
  })
})

describe('moradores', () => {
  it('com zumbi encostado na porta, quem ia fugir espera em casa em vez de sair na boca da horda', () => {
    const s = sim(mapa([predio(300, 300, 4)])), m = s.m
    m.moradores[0] = 40
    const p = m.grade.predios[0]
    for (const c of p.portas) parado(s, m.grade.centroX(c), m.grade.centroY(c))
    m.e.criar(T_CIVIL, 580, 580)
    m.contarPopulacao()
    let sairam = 0
    for (let t = 0; t < 40; t++) { s.passoMundo(); sairam = Math.max(sairam, 40 - m.moradores[0]) }
    expect(m.alarmado[0]).toBe(1)
    expect(sairam).toBe(0)
  })
})
