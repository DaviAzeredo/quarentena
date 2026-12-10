import { describe, expect, it } from 'vitest'
import type { MapaCompacto } from './mapa.ts'
import { Simulacao } from './sim.ts'
import { TIME_EXERCITO, TIME_ZUMBI } from './mundo.ts'
import { T_CIVIL, T_ZUMBI } from './constantes.ts'
import { ORDEM, ordenarZumbis } from './ordem.ts'

const mapa = (): MapaCompacto => ({
  versao: 1, nome: 't', largura: 900, altura: 900, ruas: [], agua: [], rios: [], pontes: [], populacaoSugerida: 0, focos: [],
  predios: [{ pts: [400, 400, 440, 400, 440, 440, 400, 440], andares: 4 }],
})
function sim(semente = 3) {
  const s = new Simulacao(mapa(), { semente, populacao: 400, jogadores: [{ time: TIME_EXERCITO, humano: true }, { time: TIME_ZUMBI, humano: true }] })
  s.m.focos = []
  return s
}
/** zumbis espalhados ao contrario da ordem espacial (slot baixo = canto de baixo) */
function espalhar(s: Simulacao, n: number): number[] {
  const m = s.m, z: number[] = []
  for (let k = 0; k < n; k++) z.push(m.criarZumbi(880 - (k * 37) % 860, 880 - (k * 53) % 860, 1))
  m.contarPopulacao()
  return z
}

describe('ordem espacial dos zumbis', () => {
  it('troca so slots de zumbi da rua, guarda cada zumbi inteiro e remapeia a mira', () => {
    const s = sim(), m = s.m, e = m.e
    const z = espalhar(s, 300)
    // outra entidade mirando um zumbi; zumbi mirando outro (seguidor do baiacu)
    const outro = e.criar(T_CIVIL, 5, 5)
    const alvo = z[250], seguidor = z[10]
    const xa = e.x[alvo], ya = e.y[alvo], hpA = (e.hp[alvo] = 77)
    e.mira[seguidor] = alvo; e.mira[outro] = alvo
    const xs = e.x[seguidor], ys = e.y[seguidor]
    m.curando.push(alvo); e.curaAte[alvo] = 999
    const slots = z.map((i) => i).sort((a, b) => a - b)
    const posAntes = z.map((i) => `${e.x[i]},${e.y[i]}`).sort()
    ordenarZumbis(m)
    // mesmos slots, mesmo conjunto de zumbis
    const agora: number[] = []
    for (let i = 0; i < e.hi; i++) if (e.tipo[i] === T_ZUMBI && e.camada[i] < 0) agora.push(i)
    expect(agora).toEqual(slots)
    expect(slots.map((i) => `${e.x[i]},${e.y[i]}`).sort()).toEqual(posAntes)
    // o alvo foi para outro slot com tudo junto, e quem mirava nele segue mirando nele
    const novoAlvo = m.curando[0]
    expect(e.x[novoAlvo]).toBe(xa); expect(e.y[novoAlvo]).toBe(ya); expect(e.hp[novoAlvo]).toBe(hpA); expect(e.curaAte[novoAlvo]).toBe(999)
    const novoSeg = slots.find((i) => e.x[i] === xs && e.y[i] === ys)!
    expect(e.mira[novoSeg]).toBe(novoAlvo)
    expect(e.mira[outro]).toBe(novoAlvo); expect(e.x[outro]).toBe(5)
    // o render sabe de onde veio cada um
    expect(m.origem![novoAlvo]).toBe(alvo)
    // ficou em ordem de bloco: o primeiro slot e do canto de cima-esquerda
    const lado = 3 * ORDEM.bloco
    const bloco = (i: number) => Math.floor(e.y[i] / lado) * 1000 + Math.floor(e.x[i] / lado)
    for (let k = 1; k < slots.length; k++) expect(bloco(slots[k])).toBeGreaterThanOrEqual(bloco(slots[k - 1]))
  })

  it('a partida segue deterministica com a ordem ligada', () => {
    const roda = () => {
      const s = sim(9)
      espalhar(s, 300)
      const min = ORDEM.minimo, cada = ORDEM.cada
      ORDEM.minimo = 1; ORDEM.cada = 5
      try { for (let k = 0; k < 60; k++) s.passoMundo() } finally { ORDEM.minimo = min; ORDEM.cada = cada }
      return s.assinatura()
    }
    expect(roda()).toBe(roda())
  })
})
