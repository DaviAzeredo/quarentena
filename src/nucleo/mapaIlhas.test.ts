import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { Grade } from './grade.ts'
import { Simulacao } from './sim.ts'
import { TIME_EXERCITO } from './mundo.ts'
import { A_C4, G_AGUA, G_LIVRE, G_PREDIO } from './constantes.ts'
import { FASE_COMBATE } from './mundo.ts'
import { MAPA_MUITO_GRANDE } from './campos.ts'

/*
 * Mapa grande (pedido do David: area jogavel 3x maior, com pontes): Ilhas do Fundao e do Governador,
 * do OSM (ferramentas/cidades.mjs + baixarOsm + converterOsm).
 */
const ler = (n: string) => JSON.parse(readFileSync(new URL(`../../public/mapas/${n}.json`, import.meta.url), 'utf8'))
function terra(g: Grade): number { let n = 0; for (let c = 0; c < g.tipo.length; c++) if (g.tipo[c] === G_LIVRE || g.tipo[c] === G_PREDIO) n++; return n }

describe('mapa das ilhas', () => {
  it('tem 3x a terra da Zona Sul, pontes e agua entre as ilhas', () => {
    const ilhas = new Grade(ler('ilhas')), zs = new Grade(ler('zonasul'))
    expect(terra(ilhas)).toBeGreaterThanOrEqual(3 * terra(zs))
    expect(ilhas.nPontes).toBeGreaterThanOrEqual(10)
    let agua = 0
    for (let c = 0; c < ilhas.tipo.length; c++) if (ilhas.tipo[c] === G_AGUA) agua++
    expect(agua / ilhas.tipo.length).toBeGreaterThan(0.3)
    expect(ilhas.W * ilhas.H).toBeGreaterThan(MAPA_MUITO_GRANDE)
  })

  it('nenhum mapa passa de 20 pontes (o OSM tem um trecho por pista e por vao: 231 nas ilhas)', () => {
    const indice = ler('indice') as { id: string }[]
    for (const { id } of indice) {
      const mp = ler(id)
      expect(mp.pontes.length, id).toBeLessThanOrEqual(20)
    }
    // as travessias que nao sao ponte de jogo continuam passaveis (aterro): nenhum bairro ilhado
    const g = new Grade(ler('ilhas'))
    let aterro = 0
    for (const l of ler('ilhas').aterros ?? []) g.linha(l.pts, l.largura, (c: number) => { if (g.tipo[c] === G_LIVRE && g.ponte[c] < 0) aterro++ })
    expect(aterro).toBeGreaterThan(0)
  })

  it('dois pares rodam igual (lockstep) no mapa grande', () => {
    const mapa = ler('ilhas')
    const pares = [0, 1].map(() => new Simulacao(mapa, { semente: 5, populacao: 3000, jogadores: [{ time: TIME_EXERCITO, humano: false }], zumbisPorFoco: 20 }))
    const ass: number[][] = [[], []]
    pares.forEach((s, k) => {
      s.aplicar({ j: 0, k: 'pronto', a: [] })
      for (let t = 0; t < 120; t++) { s.passoMundo(); if (t % 40 === 39) ass[k].push(s.assinatura()) }
    })
    expect(ass[1]).toEqual(ass[0])
    expect(pares[0].m.nZumbis).toBeGreaterThan(0)
  })

  it('C4 derruba uma ponte de verdade das ilhas: vira agua e a ligacao cai', () => {
    const s = new Simulacao(ler('ilhas'), { semente: 2, populacao: 0, jogadores: [{ time: TIME_EXERCITO, humano: true }] })
    const m = s.m, g = m.grade
    m.fase = FASE_COMBATE; m.zumbisIniciados = true; m.jogadores[0].dinheiro = 99999
    // a celula de ponte mais no meio da ponte mais comprida (cercada de agua)
    const cont = new Int32Array(g.nPontes)
    for (let c = 0; c < g.ponte.length; c++) if (g.ponte[c] >= 0 && g.tipo[c] === G_LIVRE) cont[g.ponte[c]]++
    let k = 0
    for (let p = 1; p < g.nPontes; p++) if (cont[p] > cont[k]) k = p
    const cels: number[] = []
    for (let c = 0; c < g.ponte.length; c++) if (g.ponte[c] === k && g.tipo[c] === G_LIVRE) cels.push(c)
    const c = cels[cels.length >> 1]
    expect(cont[k]).toBeGreaterThan(50)
    s.aplicar({ j: 0, k: 'armadilha', a: [A_C4, g.centroX(c), g.centroY(c)] })
    s.passoMundo()
    s.aplicar({ j: 0, k: 'detonar', a: [m.armadilhas[0].id] })
    expect(m.ponteHp[k]).toBe(0)
    let agua = 0
    for (const cc of cels) if (g.tipo[cc] === G_AGUA) agua++
    expect(agua).toBe(cels.length)
  })
})
