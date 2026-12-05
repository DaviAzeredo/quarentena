import { describe, expect, it } from 'vitest'
import type { MapaCompacto } from './mapa.ts'
import { Simulacao } from './sim.ts'
import { FASE_COMBATE, TIME_EXERCITO } from './mundo.ts'
import { C_PANICO, C_SALVO, DEGRAUS, PASSOS_POR_S, T_CIVIL, T_ZUMBI, VEL } from './constantes.ts'
import { entrarPredio, interiorDe, posicionarNoNivel } from './predios.ts'

/** um predio de 18 x 18 m e 10 andares (teto = nivel 10) no meio de um mapa vazio */
function mapaPredio(andares = 10): MapaCompacto {
  return {
    versao: 1, nome: 'predio', largura: 240, altura: 240,
    predios: [{ pts: [111, 111, 129, 111, 129, 129, 111, 129], andares }, { pts: [20, 20, 30, 20, 30, 30, 20, 30], andares: 2 }],
    ruas: [], agua: [], rios: [], pontes: [], populacaoSugerida: 0, focos: [],
  }
}
function novaSim(andares = 10) {
  const s = new Simulacao(mapaPredio(andares), { semente: 1, populacao: 0, jogadores: [{ time: TIME_EXERCITO, humano: true }] })
  s.m.fase = FASE_COMBATE; s.m.zumbisIniciados = true
  return s
}
/** um zumbi trancado no predio pequeno (1), sem ninguem para cacar: a partida nao acaba por falta de zumbi */
function zumbiGuardado(s: Simulacao) {
  const m = s.m, c = m.grade.predios[1].portas[0]
  const z = m.criarZumbi(m.grade.centroX(c), m.grade.centroY(c), -1)
  m.celDe[z] = c; entrarPredio(m, z, 1); m.e.timer[z] = 30000
}
/** coloca a entidade na porta da rua do predio 0 e faz entrar */
function entrarPelaPorta(s: Simulacao, i: number) {
  const m = s.m, c = m.grade.predios[0].portas[0]
  m.e.x[i] = m.grade.centroX(c); m.e.y[i] = m.grade.centroY(c); m.celDe[i] = c
  entrarPredio(m, i, 0)
}

describe('predio com andares reais', () => {
  it('predio vazio nao aloca interior', () => {
    const s = novaSim()
    for (let k = 0; k < 50; k++) s.passoMundo()
    expect(s.m.interiores[0]).toBeNull()
    expect(s.m.interiores[1]).toBeNull()
  })

  it('civil sobe degrau por degrau no tempo certo', () => {
    const s = novaSim(), m = s.m
    const i = m.e.criar(T_CIVIL, 0, 0)
    entrarPelaPorta(s, i)
    m.e.alvo[i] = 10
    let inicio = -1, fim = -1, ultimoDegrau = 0, ultimoAndar = 0, pulou = false
    for (let t = 0; t < 1200 && fim < 0; t++) {
      s.passoMundo()
      const k = m.e.degrau[i], f = m.e.andar[i]
      if (inicio < 0 && k > 0) inicio = t
      // passo de 0,4 s: no maximo ceil(5 * 0,4) = 2 degraus por passo, sempre para cima
      if (k > 0 && f === ultimoAndar && (k - ultimoDegrau > 2 || k < ultimoDegrau)) pulou = true
      if (f < ultimoAndar) pulou = true
      ultimoDegrau = k; ultimoAndar = f
      if (f === 10 && k === 0) fim = t
    }
    expect(pulou).toBe(false)
    expect(fim).toBeGreaterThan(0)
    // 10 andares x 18 degraus / 5 degraus/s = 36 s = 360 passos, mais 1 passo por patamar
    const esperado = ((10 * DEGRAUS) / VEL.degrausCivil) * PASSOS_POR_S
    expect(fim - inicio).toBeGreaterThanOrEqual(esperado - 1)
    expect(fim - inicio).toBeLessThanOrEqual(esperado + 10 + 1)
  })

  it('zumbi entra, sobe andar por andar e so pega o civil do teto la em cima', () => {
    const s = novaSim(), m = s.m
    const civ = m.e.criar(T_CIVIL, 0, 0)
    posicionarNoNivel(m, civ, 0, 10, 0)
    m.e.alvo[civ] = 10
    const z = m.criarZumbi(0, 0, -1)
    entrarPelaPorta(s, z)
    const visitados = new Set<number>()
    let andarQuandoPegou = -1
    for (let t = 0; t < 3000; t++) {
      s.passoMundo()
      if (m.e.tipo[z] === T_ZUMBI) visitados.add(m.e.andar[z] * 100 + m.e.degrau[z])
      if (m.e.tipo[civ] === T_ZUMBI) { andarQuandoPegou = m.e.andar[z]; break }
    }
    expect(andarQuandoPegou).toBe(10)
    // passou por todos os andares, de baixo para cima, e por degraus de cada lance
    for (let f = 0; f < 10; f++) {
      let degraus = 0
      for (let k = 1; k <= DEGRAUS; k++) if (visitados.has(f * 100 + k)) degraus++
      expect(degraus).toBeGreaterThanOrEqual(DEGRAUS / 3)
    }
  })

  it('barricada no patamar segura a horda ate o HP zerar', () => {
    const s = novaSim(), m = s.m
    const civ = m.e.criar(T_CIVIL, 0, 0)
    posicionarNoNivel(m, civ, 0, 8, 0)
    m.e.alvo[civ] = 8
    m.jogadores[0].dinheiro = 99999
    s.aplicar({ j: 0, k: 'barricada', a: [0, 6] })
    const bar = m.patamar.get(0)!
    expect(bar[6]).toBeGreaterThan(0)
    const z = m.criarZumbi(0, 0, -1)
    entrarPelaPorta(s, z)
    let maxAndarComBarricada = 0
    for (let t = 0; t < 4000 && m.e.tipo[civ] === T_CIVIL; t++) {
      s.passoMundo()
      if (bar[6] > 0 && m.e.tipo[z] === T_ZUMBI) maxAndarComBarricada = Math.max(maxAndarComBarricada, m.e.andar[z])
    }
    expect(maxAndarComBarricada).toBeLessThanOrEqual(5) // nunca passou do patamar 6 enquanto havia barricada
    expect(bar[6]).toBe(0)
    expect(m.e.tipo[civ]).toBe(T_ZUMBI)
  })

  it('resgate pousa no teto e leva civis e soldados direto para a zona segura', () => {
    const s = novaSim(), m = s.m
    m.jogadores[0].dinheiro = 99999
    s.aplicar({ j: 0, k: 'zona', a: [160, 160, 220, 160, 220, 220, 160, 220] })
    expect(m.zonas.length).toBe(1)
    const ids: number[] = []
    for (let k = 0; k < 5; k++) { const i = m.e.criar(T_CIVIL, 0, 0); posicionarNoNivel(m, i, 0, 10, k); m.e.alvo[i] = 10; m.e.estado[i] = C_PANICO; ids.push(i) }
    s.aplicar({ j: 0, k: 'guarnicao', a: [0, 0, 10] })
    const gu0 = m.guarnicoes[m.guarnicoes.length - 1]
    gu0.soldados.forEach((i, k) => posicionarNoNivel(m, i, 0, 10, 5 + k))
    const nSold = gu0.soldados.length
    zumbiGuardado(s) // sem zumbi a partida acaba
    m.contarPopulacao()
    s.aplicar({ j: 0, k: 'resgate', a: [0] })
    expect(m.aeronaves.length).toBe(1)
    for (let t = 0; t < 600 && m.aeronaves.length; t++) s.passoMundo()
    expect(m.resgatados).toBe(0) // nao somem pela borda: estao na zona
    const g = m.grade
    let salvos = 0
    for (let i = 0; i < m.e.hi; i++) if (m.e.tipo[i] === T_CIVIL && m.e.estado[i] === C_SALVO && g.zona[g.cel(m.e.x[i], m.e.y[i])] > 0) salvos++
    expect(salvos).toBe(5)
    // os soldados desceram na zona como um esquadrao de rua
    const novo = m.guarnicoes.find((gg) => gg.ativa && gg.movel && gg.id !== gu0.id)!
    // quem estava no teto quando pousou (os outros desceram ao andar deles); ninguem some
    expect(novo.soldados.length).toBeGreaterThan(0)
    expect(novo.soldados.length + gu0.soldados.length).toBe(nSold)
    for (const i of novo.soldados) expect(g.zona[g.cel(m.e.x[i], m.e.y[i])]).toBeGreaterThan(0)
  })

  it('sem zona segura nao ha resgate', () => {
    const s = novaSim(), m = s.m
    const i = m.e.criar(T_CIVIL, 0, 0); posicionarNoNivel(m, i, 0, 10, 0)
    m.contarPopulacao()
    s.aplicar({ j: 0, k: 'resgate', a: [0] })
    expect(m.aeronaves.length).toBe(0)
    expect(m.mensagens.some((mm) => /zona segura/.test(mm.txt))).toBe(true)
  })

  it('esquadrao no predio nao reage a zumbis num andar acima que ninguem viu', () => {
    const s = novaSim(8), m = s.m
    m.jogadores[0].dinheiro = 99999
    m.fase = 0
    s.aplicar({ j: 0, k: 'guarnicao', a: [0, 0, 2] }) // infantaria posta no andar 2 (espalha perto dele)
    m.fase = FASE_COMBATE
    const gu = m.guarnicoes[0]
    zumbiGuardado(s) // sem zumbi a partida acaba
    m.e.criar(T_CIVIL, 200, 30) // sem civil tambem
    for (let t = 0; t < 300; t++) s.passoMundo()
    const antes = gu.soldados.map((i) => m.e.andar[i])
    // um andar vazio com soldado abaixo dele: antes a tropa "sabia" dos zumbis ali e subia acima deles
    let f = -1
    for (let k = 1; k < 8 && f < 0; k++) if (!antes.includes(k) && antes.some((a) => a < k)) f = k
    expect(f).toBeGreaterThan(0)
    for (let k = 0; k < 30; k++) { const z = m.criarZumbi(0, 0, -1); posicionarNoNivel(m, z, 0, f, k % 8); m.e.timer[z] = 30000 }
    m.contarPopulacao()
    for (let t = 0; t < 40; t++) s.passoMundo()
    expect(m.rec.andar(0, f, 0)).toBe(-1)
    expect(gu.soldados.map((i) => m.e.andar[i])).toEqual(antes)
  })

  it('tropa da guarnicao sobe ao vivo e so atira depois de chegar', () => {
    const s = novaSim(), m = s.m
    s.aplicar({ j: 0, k: 'barricada', a: [0, -1] }) // porta barricada: zumbi nao sobe atras dele
    s.aplicar({ j: 0, k: 'guarnicao', a: [0, 1, 10] }) // atirador no teto, em combate
    const gu = m.guarnicoes[0]
    const sold = gu.soldados[0]
    expect(m.e.andar[sold]).toBe(0)
    // zumbis de alvo na rua
    // alvos parados (atordoados): o teste e sobre quando o atirador comeca a atirar
    for (let k = 0; k < 20; k++) { const z = m.criarZumbi(160 + k, 60, -1); m.e.timer[z] = 30000 }
    let tiroAntes = false
    for (let t = 0; t < 300; t++) {
      const antes = m.eventos.length
      s.passoMundo()
      const chegou = m.e.andar[sold] === 10 && m.e.estado[sold] === 1
      if (!chegou && m.eventos.length > antes && m.eventos.slice(antes).includes(1)) tiroAntes = true
      m.eventos.length = 0
    }
    expect(m.e.andar[sold]).toBe(10)
    expect(tiroAntes).toBe(false)
    expect(m.zumbisMortos).toBeGreaterThan(0)
    void interiorDe
  })
})
