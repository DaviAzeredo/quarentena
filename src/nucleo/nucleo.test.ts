import { describe, expect, it } from 'vitest'
import { CalculadorCampo } from './campo.ts'
import { HashEspacial } from './hash.ts'
import { gerarCidade, type MapaCompacto } from './mapa.ts'
import { Simulacao } from './sim.ts'
import { TIME_EXERCITO, TIME_ZUMBI } from './mundo.ts'
import { C_SALVO, CEL, G_INFANTARIA, G_MURO, INF, T_CIVIL, T_ZUMBI } from './constantes.ts'

/** mapa vazio W x H metros, com predios opcionais */
function mapaVazio(largura = 300, altura = 300, predios: { pts: number[]; andares: number }[] = []): MapaCompacto {
  return { versao: 1, nome: 'teste', largura, altura, predios, ruas: [], agua: [], rios: [], pontes: [], populacaoSugerida: 0, focos: [] }
}
const solo = [{ time: TIME_EXERCITO, humano: true }]

describe('campo de fluxo (Dial)', () => {
  it('distancia octil num corredor sem obstaculo', () => {
    const W = 10, H = 10, c = new CalculadorCampo(W, H)
    const tipo = new Uint8Array(W * H), dist = new Uint16Array(W * H)
    c.calcular(dist, tipo, Uint8Array.from([1, 0]), Int32Array.of(0), null, 1, 60000)
    expect(dist[0]).toBe(0)
    expect(dist[9]).toBe(18) // 9 ortogonais
    expect(dist[9 * W + 9]).toBe(27) // 9 diagonais
    expect(dist[3 * W + 5]).toBe(3 * 3 + 2 * 2)
  })
  it('parede obriga a contornar e nao corta quina', () => {
    const W = 5, H = 5, c = new CalculadorCampo(W, H)
    const tipo = new Uint8Array(W * H), dist = new Uint16Array(W * H)
    for (let y = 0; y < 4; y++) tipo[y * W + 2] = 1 // parede em x=2, aberta so em y=4
    c.calcular(dist, tipo, Uint8Array.from([1, 0]), Int32Array.of(0), null, 1, 60000)
    expect(dist[2]).toBe(INF)
    expect(dist[4]).toBeGreaterThan(8 * 2) // tem que descer ate y=4 e voltar
  })
  it('limite e fontes com valor inicial diferente', () => {
    const W = 20, H = 1, c = new CalculadorCampo(W, H)
    const tipo = new Uint8Array(W), dist = new Uint16Array(W)
    c.calcular(dist, tipo, Uint8Array.from([1]), Int32Array.of(0, 19), Uint16Array.of(10, 0), 2, 14)
    expect(dist[0]).toBe(10)
    expect(dist[19]).toBe(0)
    expect(dist[12]).toBe(14)
    expect(dist[11]).toBe(INF) // a fonte de 0 para no limite; a de 10 so anda 2 celulas
  })
})

describe('hash espacial', () => {
  it('bate com forca bruta e reconstrui limpo', () => {
    const n = 2000, celulas = 400, celDe = new Int32Array(n)
    for (let i = 0; i < n; i++) celDe[i] = (i * 7919) % 5 === 0 ? -1 : (i * 104729) % celulas
    const h = new HashEspacial(celulas, n)
    h.construir(celDe.map((v) => (v + 7) % celulas), n) // passo anterior com outras celulas
    h.construir(celDe, n)
    for (let c = 0; c < celulas; c++) {
      const viaHash: number[] = []
      for (let i = h.cabeca[c]; i >= 0; i = h.prox[i]) viaHash.push(i)
      // ja vem em ordem crescente (determinismo)
      const bruto: number[] = []
      for (let i = 0; i < n; i++) if (celDe[i] === c) bruto.push(i)
      expect(viaHash).toEqual(bruto)
    }
  })
})

describe('contagio', () => {
  it('zumbi encostado converte civil 1:1', () => {
    const s = new Simulacao(mapaVazio(), { semente: 1, populacao: 0, jogadores: solo })
    const m = s.m
    const c = m.e.criar(T_CIVIL, 150, 150)
    m.criarZumbi(150.3, 150, -1)
    m.contarPopulacao()
    m.fase = 1; m.zumbisIniciados = true
    s.passoMundo(); s.passoMundo(); s.passoMundo(); s.passoMundo()
    expect(m.e.tipo[c]).toBe(T_ZUMBI)
    expect(m.infectados).toBe(1)
    expect(m.nZumbis + m.nCivis).toBe(2)
  })
})

describe('determinismo', () => {
  const rodar = (semente: number) => {
    const s = new Simulacao(gerarCidade(7), { semente, populacao: 4000, jogadores: solo })
    s.tick([{ j: 0, k: 'zona', a: [500, 600, 640, 600, 640, 720, 500, 720] }])
    s.tick([{ j: 0, k: 'portao', a: [570, 600] }, { j: 0, k: 'pronto', a: [] }])
    const sig: number[] = []
    for (let t = 0; t < 300; t++) { s.tick([]); if (t % 100 === 99) sig.push(s.assinatura()) }
    return sig
  }
  it('mesma semente, mesma assinatura; outra semente, outra', () => {
    const a = rodar(42), b = rodar(42), c = rodar(43)
    expect(a).toEqual(b)
    expect(a).not.toEqual(c)
  })
})

describe('zona segura e muro', () => {
  it('muro barra zumbi e civil atravessa o muro', () => {
    const s = new Simulacao(mapaVazio(300, 300), { semente: 3, populacao: 0, jogadores: solo })
    const m = s.m
    expect(s.m.jogadores[0].dinheiro).toBe(12000)
    s.tick([{ j: 0, k: 'zona', a: [120, 120, 200, 120, 200, 200, 120, 200] }])
    expect(m.zonas.length).toBe(1)
    expect(m.grade.tipo[m.grade.cel(120, 160)]).toBe(G_MURO)
    // civil em panico do lado de fora atravessa o muro; zumbi do lado de fora nao entra
    const civ = m.e.criar(T_CIVIL, 60, 160)
    m.e.estado[civ] = 1; m.e.folego[civ] = 255
    const z = m.criarZumbi(20, 160, -1)
    s.tick([{ j: 0, k: 'pronto', a: [] }])
    m.focos = []
    // 300 passos (2 min): o zumbi comum (2,9 m/s) chega cedo e um muro de 500 de vida aguenta ~2 min de pancada
    for (let t = 0; t < 300; t++) s.passoMundo()
    expect(m.e.tipo[civ]).toBe(T_CIVIL)
    expect(m.e.estado[civ]).toBe(C_SALVO)
    // zumbi encostou mas nao entrou: muro inteiro e ele do lado de fora
    expect(m.e.tipo[z]).toBe(T_ZUMBI)
    expect(m.zonas[0].rompida).toBe(false)
    expect(m.grade.zona[m.grade.cel(m.e.x[z], m.e.y[z])]).toBe(0)
  })

  it('area maxima e cruzamento sao recusados', () => {
    const s = new Simulacao(mapaVazio(1000, 1000), { semente: 3, populacao: 0, jogadores: solo })
    s.tick([{ j: 0, k: 'zona', a: [0, 0, 400, 0, 400, 400, 0, 400] }])
    expect(s.m.zonas.length).toBe(0)
    s.tick([{ j: 0, k: 'zona', a: [100, 100, 200, 200, 200, 100, 100, 200] }])
    expect(s.m.zonas.length).toBe(0)
  })

  it('muro rompe com dano acumulado', () => {
    const s = new Simulacao(mapaVazio(300, 300), { semente: 5, populacao: 0, jogadores: solo })
    const m = s.m
    s.tick([{ j: 0, k: 'zona', a: [120, 120, 200, 120, 200, 200, 120, 200] }])
    for (let k = 0; k < 4; k++) m.e.criar(T_CIVIL, 160 + k, 160)
    for (let k = 0; k < 40; k++) m.criarZumbi(90 + (k % 5), 150 + Math.floor(k / 5), -1, k < 10 ? 1 : 0)
    m.focos = []
    s.tick([{ j: 0, k: 'pronto', a: [] }])
    for (let t = 0; t < 1500 && !m.zonas[0].rompida; t++) s.passoMundo()
    expect(m.zonas[0].rompida).toBe(true)
  })
})

describe('municao', () => {
  it('dentro da zona e infinita; fora acaba', () => {
    const predios = [
      { pts: [140, 140, 160, 140, 160, 160, 140, 160], andares: 3 },
      { pts: [40, 240, 60, 240, 60, 260, 40, 260], andares: 3 },
    ]
    const s = new Simulacao(mapaVazio(300, 300, predios), { semente: 9, populacao: 0, jogadores: solo })
    const m = s.m
    s.tick([{ j: 0, k: 'zona', a: [110, 110, 190, 110, 190, 190, 110, 190] }])
    s.tick([{ j: 0, k: 'guarnicao', a: [0, G_INFANTARIA, 3] }, { j: 0, k: 'guarnicao', a: [1, G_INFANTARIA, 3] }])
    expect(m.guarnicoes.length).toBe(2)
    // zumbis infinitos em volta dos dois predios (repostos)
    m.focos = []
    s.tick([{ j: 0, k: 'pronto', a: [] }])
    for (let t = 0; t < 3000; t++) {
      if (t % 5 === 0) { m.criarZumbi(150 + 30, 150, -1); m.criarZumbi(50 + 25, 250, -1) }
      s.passoMundo()
    }
    const [dentro, fora] = m.guarnicoes
    expect(fora.pentes).toBe(0)
    expect(dentro.pentes).toBe(6) // nunca gastou pente: recarga infinita
  })
})

describe('celula do mapa procedural', () => {
  it('tem predios, rio, pontes e portas', () => {
    const s = new Simulacao(gerarCidade(11), { semente: 1, populacao: 100, jogadores: solo })
    const g = s.m.grade
    expect(g.predios.length).toBeGreaterThan(300)
    expect(g.predios.filter((p) => p.portas.length).length / g.predios.length).toBeGreaterThan(0.8)
    let agua = 0
    for (const t of g.tipo) if (t === 2) agua++
    expect(agua).toBeGreaterThan(1000)
    expect(CEL).toBe(3)
  })
})

export { TIME_ZUMBI }

describe('fim de partida', () => {
  it('exercito vence com zero zumbis e ganha estrelas pela % viva', () => {
    const s = new Simulacao(mapaVazio(300, 300), { semente: 2, populacao: 0, jogadores: solo })
    const m = s.m
    for (let k = 0; k < 100; k++) m.e.criar(T_CIVIL, 20 + (k % 10) * 3, 20 + Math.floor(k / 10) * 3)
    m.civisIniciais = 100
    const z = m.criarZumbi(280, 280, -1)
    m.focos = []
    s.tick([{ j: 0, k: 'pronto', a: [] }])
    m.matar(z, 0)
    for (let t = 0; t < 20 && !m.resultado; t++) s.passoMundo()
    expect(m.resultado?.vencedor).toBe(TIME_EXERCITO)
    expect(m.resultado?.estrelas).toBe(3)
  })
  it('horda vence quando nao sobra civil', () => {
    const s = new Simulacao(mapaVazio(120, 120), { semente: 2, populacao: 0, jogadores: [{ time: TIME_ZUMBI, humano: true }, { time: TIME_EXERCITO, humano: false }] })
    const m = s.m
    m.e.criar(T_CIVIL, 60, 60); m.civisIniciais = 1
    m.focos = [{ x: 60, y: 61, dono: 0, oculto: false }]
    s.tick([{ j: 0, k: 'pronto', a: [] }])
    for (let t = 0; t < 400 && !m.resultado; t++) s.passoMundo()
    expect(m.resultado?.vencedor).toBe(TIME_ZUMBI)
    expect(m.resultado?.infectadosPct).toBe(1)
  })
})
