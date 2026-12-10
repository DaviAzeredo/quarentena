import { describe, expect, it } from 'vitest'
import { roteiroDe, roteiroOnline, type Ctx, type InfoSala } from './roteiros.ts'
import type { Batida } from './guia.ts'

/** jogo de mentira: so o que os roteiros leem ao montar (limites do mapa, predios, HUD) */
function ctx(lado: 'exercito' | 'horda', sala?: InfoSala): Ctx {
  const jogo = { cena: { limites: { x0: 0, x1: 100, y0: 0, y1: 100 } }, grade: { predios: [], W: 10 }, hud: null, snapshot: null }
  return { jogo: jogo as unknown as Ctx['jogo'], olho: { arvoreAberta: false, selecionado: false }, eu: 1, guia: {} as Ctx['guia'], lado, sala }
}
const textos = (bs: Batida[]): string => bs.map((b) => (typeof b.fala === 'function' ? b.fala() : typeof b.fala === 'string' ? b.fala : b.fala.toque)).join(' | ')
const seletores = (bs: Batida[]): string[] => bs.map((b) => (typeof b.alvo?.sel === 'string' ? b.alvo.sel : '')).filter(Boolean)
const pergunta = (bs: Batida[]) => bs[bs.length - 1].pergunta!

describe('guia na partida com amigos', () => {
  const juntos: InfoSala = { modo: 'juntos', aliados: ['Ana'], rivais: [], host: 'Ana', souHost: false }
  const contra: InfoSala = { modo: 'contra', aliados: [], rivais: ['Rafa'], host: 'Rafa', souHost: false }

  it('explica o modo, o PRONTO de todos e quem muda a velocidade', () => {
    const t = textos(roteiroOnline(ctx('exercito', juntos), 3))
    expect(t).toContain('<b>Ana</b> defendem juntos')
    expect(t).toContain('PRONTO')
    expect(t).toContain('só <b>Ana</b>, que criou a sala')
    const h = textos(roteiroOnline(ctx('horda', contra), 1))
    expect(h).toContain('<b>Rafa</b>')
    expect(h).toContain('O exército não é a máquina hoje')
  })

  it('sempre pergunta; nao da uma fala e o briefing, sem roteiro de botoes', () => {
    for (const lado of ['exercito', 'horda'] as const) {
      const bs = roteiroOnline(ctx(lado, juntos), 4)
      expect(pergunta(bs)).toBeTruthy()
      expect(bs.filter((b) => b.espera)).toHaveLength(0)
      const nao = pergunta(bs).responder(false)
      expect(nao.some((b) => b.espera)).toBe(false)
      expect(textos(nao)).toContain('Zona Sul')
    }
  })

  it('sim: tutorial inteiro com PRONTO e espera dos outros, sem INICIAR nem velocidade', () => {
    for (const lado of ['exercito', 'horda'] as const) {
      const bs = pergunta(roteiroOnline(ctx(lado, juntos), 4)).responder(true)
      const sel = seletores(bs)
      expect(sel).toContain('.acoes .pronto')
      expect(sel).toContain('.acoes .esperando')
      expect(sel).not.toContain('.topo .vel')
      expect(textos(bs)).not.toContain('INICIAR')
      expect(bs.filter((b) => b.espera).length).toBeGreaterThan(5)
    }
  })
})

describe('guia sozinho', () => {
  it('pergunta em todo nivel; sim da o tutorial com INICIAR, nao da o briefing do nivel', () => {
    for (let n = 1; n <= 5; n++) {
      const bs = roteiroDe(ctx('exercito'), n)
      expect(bs).toHaveLength(2)
      const sim = pergunta(bs).responder(true)
      expect(sim.filter((b) => b.espera).length).toBeGreaterThan(5)
      expect(seletores(sim)).toContain('.topo .vel')
      const nao = textos(pergunta(bs).responder(false))
      if (n > 1) expect(nao).toContain(`Nível ${n}`)
    }
    expect(textos(roteiroDe(ctx('exercito'), 1))).toContain('Ilha do Fundão')
    expect(textos(roteiroDe(ctx('exercito'), 3))).not.toContain('Ilha do Fundão')
  })

  it('botao "com guia": o tutorial direto, sem perguntar', () => {
    const bs = roteiroDe(ctx('horda'), 1, true)
    expect(bs.some((b) => b.pergunta)).toBe(false)
    expect(bs.filter((b) => b.espera).length).toBeGreaterThan(5)
  })
})
