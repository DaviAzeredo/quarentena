import { describe, expect, it } from 'vitest'
import { Comentarista, FALAS_NIVEL, briefing, roteiroDe, roteiroOnline, type Ctx, type InfoSala } from './roteiros.ts'
import type { Hud } from '../nucleo/sim.ts'
import { FASE_COMBATE, FASE_PREP } from '../nucleo/mundo.ts'
import { NIVEIS } from '../niveis.ts'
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

describe('campanha: briefings e falas por nivel (Etapa 4)', () => {
  it('cada nivel tem briefing dos dois guias com a linha do objetivo (meta e tempo do nivel)', () => {
    for (const nv of NIVEIS) {
      const pct = `${Math.round(nv.metaVivos * 100)}%`
      const ex = textos(briefing(nv.n, true)), hz = textos(briefing(nv.n, false))
      expect(ex).toContain('Objetivo'); expect(ex).toContain(pct); expect(ex).toContain('Câmbio')
      expect(hz).toContain('Nosso objetivo'); expect(hz).toContain(pct)
      // a Matriz fala no plural em todo nivel
      expect(/\b(nós|nos|nosso|nossa|nossas|nossos|somos|voltamos|sentimos|cercamos)\b/i.test(hz)).toBe(true)
    }
    expect(textos(briefing(5, true))).toContain('Operação Extração')
    expect(textos(briefing(5, false))).toContain('pontos de extração')
  })

  /** guia de mentira que aceita toda fala e guarda o texto */
  function comentar(nivel: number | undefined, lado: 'exercito' | 'horda') {
    const ditas: string[] = []
    const c = ctx(lado)
    c.nivel = nivel
    c.guia = { comentar: (_id: string, f: string) => { ditas.push(f); return true } } as unknown as Ctx['guia']
    const base = { fase: FASE_PREP, infectados: 0, soldados: 0, luz: 1, civisIniciais: 1000, seguros: 0, duracaoS: 600, segundos: 0, especiais: [], colonias: [], extracao: null }
    const hud = (o: Partial<Hud>) => ({ ...base, ...o }) as unknown as Hud
    return { ditas, cm: new Comentarista(c), hud }
  }

  it('o inicio, a metade do tempo e um quarto infectado tem fala propria de cada mapa', () => {
    for (let n = 1; n <= 5; n++) for (const lado of ['exercito', 'horda'] as const) {
      const { ditas, cm, hud } = comentar(n, lado), k = lado === 'exercito' ? 0 : 1
      cm.atualizar(hud({})); cm.atualizar(hud({ fase: FASE_COMBATE, segundos: 1 }))
      cm.atualizar(hud({ fase: FASE_COMBATE, segundos: 300, infectados: 260 }))
      expect(ditas).toContain(FALAS_NIVEL[n].inicio[k])
      expect(ditas).toContain(FALAS_NIVEL[n].meio[k])
      expect(ditas).toContain(FALAS_NIVEL[n].quarto[k])
    }
    // sem nivel (Surto Curto): a fala geral
    const { ditas, cm, hud } = comentar(undefined, 'exercito')
    cm.atualizar(hud({})); cm.atualizar(hud({ fase: FASE_COMBATE }))
    expect(ditas[0]).toContain('Surto em andamento')
  })

  it('extracao: avisa a abertura, o ponto bloqueado e as duas estrelas', () => {
    const ext = (estado: number, ev: number) => ({ pontos: [{ x: 0, y: 0, r: 35, estado, evacuados: ev }], evacuados: ev, meta: 100, duas: 48, desdeS: 0, motivo: '' })
    const { ditas, cm, hud } = comentar(5, 'exercito')
    cm.atualizar(hud({ fase: FASE_COMBATE }))
    cm.atualizar(hud({ fase: FASE_COMBATE, extracao: ext(0, 0) }))
    cm.atualizar(hud({ fase: FASE_COMBATE, extracao: ext(2, 10) }))
    cm.atualizar(hud({ fase: FASE_COMBATE, extracao: ext(0, 50) }))
    const t = ditas.join(' | ')
    expect(t).toContain('Operação Extração aberta'); expect(t).toContain('bloqueado'); expect(t).toContain('duas estrelas')
    const h = comentar(5, 'horda')
    h.cm.atualizar(h.hud({ fase: FASE_COMBATE })); h.cm.atualizar(h.hud({ fase: FASE_COMBATE, extracao: ext(0, 0) }))
    expect(h.ditas.join(' ')).toContain('dobro')
  })
})
