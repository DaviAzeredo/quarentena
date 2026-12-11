import { describe, expect, it } from 'vitest'
import { CHAVE, Perfis, normalizar, type Armazem, type Resultado } from './perfil.ts'
import { NIVEIS, configDe, nivel, salaDoNivel } from './niveis.ts'
import { TIME_EXERCITO, TIME_ZUMBI } from './nucleo/mundo.ts'

class Memoria implements Armazem {
  m = new Map<string, string>()
  getItem(k: string) { return this.m.get(k) ?? null }
  setItem(k: string, v: string) { this.m.set(k, v) }
  removeItem(k: string) { this.m.delete(k) }
}
class Quebrado implements Armazem {
  getItem(): string | null { throw new Error('bloqueado') }
  setItem(): void { throw new Error('bloqueado') }
  removeItem(): void { throw new Error('bloqueado') }
}
const fim = (r: Partial<Resultado>): Resultado => ({ lado: 'exercito', nivel: 1, venceu: true, estrelas: 2, segundos: 600, salvos: 100, infectados: 20, abatidos: 50, ...r })

describe('perfil do aparelho', () => {
  it('novo: so o nivel 1 liberado dos dois lados, guia por apresentar', () => {
    const p = new Perfis(new Memoria()).p
    expect(p.liberado).toEqual({ exercito: 1, horda: 1 })
    expect(p.apresentado).toBe(false)
    expect(p.niveis.exercito.length).toBe(NIVEIS.length)
  })

  it('Surto Curto tem registro proprio: nao mexe na campanha nem libera nivel, e volta igual do armazem', () => {
    const a = new Memoria(), pf = new Perfis(a)
    pf.registrar(fim({ nivel: 1, venceu: true, curto: true }))
    pf.registrar(fim({ nivel: 1, venceu: false, curto: true }))
    expect(pf.p.niveis.exercito[0]).toMatchObject({ jogadas: 0, vitorias: 0 })
    expect(pf.p.totais.exercito.partidas).toBe(0)
    expect(pf.p.liberado.exercito).toBe(1)
    expect(pf.p.curto.niveis.exercito[0]).toMatchObject({ jogadas: 2, vitorias: 1, derrotas: 1 })
    expect(pf.p.curto.totais.exercito).toMatchObject({ partidas: 2, vitorias: 1 })
    pf.registrar(fim({ nivel: 1, venceu: true }))
    expect(pf.p.niveis.exercito[0].jogadas).toBe(1)
    expect(pf.p.curto.niveis.exercito[0].jogadas).toBe(2)
    const de = new Perfis(a).p
    expect(de.curto.niveis.exercito[0]).toMatchObject({ jogadas: 2, vitorias: 1 })
    expect(de.niveis.exercito[0].jogadas).toBe(1)
    expect(de.ultimas.map((u) => !!u.curto)).toEqual([false, true, true])
  })

  it('perfil gravado antes do Surto Curto ter registro carrega com o registro dele zerado', () => {
    const p = normalizar({ niveis: { exercito: [{ jogadas: 3, vitorias: 2 }] }, totais: { exercito: { partidas: 3 } } })
    expect(p.niveis.exercito[0].jogadas).toBe(3)
    expect(p.curto.niveis.exercito[0].jogadas).toBe(0)
    expect(p.curto.totais.exercito.partidas).toBe(0)
  })

  it('migra a chave velha do tutorial: quem ja viu pula a apresentacao e o roteiro completo', () => {
    const a = new Memoria()
    a.setItem('quarentena.tutorial', 'visto')
    const p = new Perfis(a).p
    expect(p.apresentado).toBe(true)
    expect(p.guia.exercito.roteiro1 && p.guia.horda.roteiro1).toBe(true)
    expect(p.liberado.exercito).toBe(1)
  })

  it('vitoria libera o proximo nivel so daquele lado; derrota nao libera', () => {
    const a = new Memoria(), pf = new Perfis(a)
    expect(pf.registrar(fim({ venceu: false })).liberou).toBe(0)
    expect(pf.p.liberado.exercito).toBe(1)
    expect(pf.registrar(fim({})).liberou).toBe(2)
    expect(pf.p.liberado).toEqual({ exercito: 2, horda: 1 })
    // rejogar o 1 nao "libera" de novo
    expect(pf.registrar(fim({})).liberou).toBe(0)
    // o ultimo nivel nao passa do 5
    for (const n of [2, 3, 4]) pf.registrar(fim({ nivel: n }))
    expect(pf.p.liberado.exercito).toBe(5)
    expect(pf.registrar(fim({ nivel: 5 })).liberou).toBe(0)
    expect(pf.p.liberado.exercito).toBe(5)
    // gravou no armazem e recarrega igual
    expect(new Perfis(a).p.liberado.exercito).toBe(5)
    expect(new Perfis(a).p.niveis.exercito[0]).toMatchObject({ jogadas: 3, vitorias: 2, derrotas: 1 })
  })

  it('guarda a melhor estrela e o menor tempo de vitoria; soma os totais', () => {
    const pf = new Perfis(new Memoria())
    pf.registrar(fim({ lado: 'horda', estrelas: 1, segundos: 900 }))
    pf.registrar(fim({ lado: 'horda', estrelas: 3, segundos: 1200 }))
    pf.registrar(fim({ lado: 'horda', estrelas: 0, segundos: 700, venceu: false }))
    const r = pf.p.niveis.horda[0]
    expect(r.estrelas).toBe(3)
    expect(r.melhorS).toBe(900)
    expect(pf.p.totais.horda).toMatchObject({ partidas: 3, vitorias: 2, segundos: 2800 })
    expect(pf.p.ultimas[0]).toMatchObject({ lado: 'horda', venceu: false })
  })

  it('codigo exportado volta igual em outro aparelho; lixo e recusado', () => {
    const pf = new Perfis(new Memoria())
    pf.registrar(fim({ nivel: 2 }))
    pf.dizer('exercito', 'primeira-mordida')
    const cod = pf.exportar()
    const outro = new Perfis(new Memoria())
    expect(outro.importar(cod)).toBe(true)
    expect(outro.p).toEqual(pf.p)
    expect(outro.importar('lixo')).toBe(false)
    expect(outro.importar('QRT1.@@@')).toBe(false)
  })

  it('armazem bloqueado (modo privado) nao quebra: perfil so da sessao', () => {
    const pf = new Perfis(new Quebrado())
    expect(pf.registrar(fim({})).liberou).toBe(2)
    expect(pf.salvar()).toBe(false)
    expect(new Perfis(null).p.liberado.exercito).toBe(1)
  })

  it('perfil corrompido ou adulterado vira valores validos', () => {
    const a = new Memoria()
    a.setItem(CHAVE, '{nao e json')
    expect(new Perfis(a).p.liberado.exercito).toBe(1)
    const p = normalizar({ v: 1, liberado: { exercito: 99, horda: -3 }, niveis: { exercito: [{ estrelas: 9 }] } })
    expect(p.liberado).toEqual({ exercito: NIVEIS.length, horda: 1 })
    expect(p.niveis.exercito[0].estrelas).toBe(3)
  })

  it('dizer: fala de primeira vez so uma vez', () => {
    const pf = new Perfis(new Memoria())
    expect(pf.dizer('horda', 'x')).toBe(true)
    expect(pf.dizer('horda', 'x')).toBe(false)
  })
})

describe('niveis', () => {
  it('cinco mapas, SP de 10 a 30 subindo, duracao nunca desce', () => {
    expect(NIVEIS.map((n) => n.n)).toEqual([1, 2, 3, 4, 5])
    expect(NIVEIS.map((n) => n.sp)).toEqual([10, 15, 20, 25, 30])
    for (let i = 1; i < NIVEIS.length; i++) expect(NIVEIS[i].duracaoS).toBeGreaterThanOrEqual(NIVEIS[i - 1].duracaoS)
    // semente fixa por nivel: a meta de vivos foi medida nela
    for (const n of NIVEIS) expect(salaDoNivel(n.n).semente).toBe(n.semente)
    expect(nivel(99).n).toBe(5)
  })

  it('config do nivel leva SP e duracao; nivel 1 e manso e tem semente fixa', () => {
    const ex = [{ id: 0, time: TIME_EXERCITO, nome: 'v' }], hz = [{ id: 0, time: TIME_ZUMBI, nome: 'v' }]
    const s1 = salaDoNivel(1)
    expect(s1.semente).toBe(salaDoNivel(1).semente)
    const c1 = configDe(ex, s1)
    expect(c1).toMatchObject({ sp: 10, duracaoS: 1200, comandante: false, aprender: false, zumbisPorFoco: 1, metaVivos: 0.08 })
    expect(configDe(hz, s1)).toMatchObject({ sp: 10, biomassa: 300, tutorial: true })
    const c4 = configDe(ex, salaDoNivel(4))
    expect(c4).toMatchObject({ sp: 25, duracaoS: 1800, populacao: 100000, metaVivos: 0.2, semente: 11 })
    expect(c4.jogadores.some((j) => j.time === TIME_ZUMBI && !j.humano)).toBe(true)
    // sala sem nivel (atalho de teste): sem teto novo
    expect(configDe(ex, { mapa: 'fundao', populacao: 100, semente: 1 }).sp).toBeUndefined()
  })
})

describe('nivel 1 online e meta de vivos', () => {
  it('nivel 1 com dois jogadores nao e o manso: sem IA extra, sem renascer, sem pular a extincao', () => {
    const sala = salaDoNivel(1)
    const c = configDe([{ id: 0, time: TIME_ZUMBI, nome: 'a' }, { id: 1, time: TIME_EXERCITO, nome: 'b' }], sala)
    expect(c.tutorial).toBeUndefined()
    expect(c.jogadores.filter((j) => !j.humano).length).toBe(0)
    expect(c).toMatchObject({ sp: 10, duracaoS: 1200, metaVivos: 0.2 })
  })
  it('todo nivel tem meta de vivos entre 0 e 1', () => {
    for (const n of NIVEIS) expect(n.metaVivos > 0 && n.metaVivos < 1).toBe(true)
  })
})
