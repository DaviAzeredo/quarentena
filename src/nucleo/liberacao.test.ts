import { describe, expect, it } from 'vitest'
import type { MapaCompacto } from './mapa.ts'
import { Simulacao } from './sim.ts'
import { FASE_COMBATE, TIME_EXERCITO, TIME_ZUMBI, type ConfigPartida } from './mundo.ts'
import { ARVORE, ARVORE_HORDA, H_NINHADA, N_ARVORE, R1, R1A1, R1A2, R2, R2A1, R2B1, R3, validarArvore } from './arvore.ts'
import { NIVEL_FERRAMENTA, NIVEL_NO_EXERCITO, NIVEL_NO_HORDA, nivelDaFerramenta, nivelDoComando, nivelLiberado } from './liberacao.ts'
import { configDe } from '../niveis.ts'
import { libLimpa } from '../rede/sala.ts'

const predio = (x: number, y: number, a = 6, w = 20) => ({ pts: [x, y, x + w, y, x + w, y + w, x, y + w], andares: a })
const mapa = (): MapaCompacto => ({
  versao: 1, nome: 't', largura: 600, altura: 600, ruas: [], agua: [], rios: [], pontes: [], populacaoSugerida: 0, focos: [],
  predios: [predio(100, 100), predio(200, 100, 8, 40), predio(300, 300)],
})
const vetor = (nos: Record<number, number>) => { const v = new Array(N_ARVORE).fill(0); for (const k in nos) v[Number(k)] = nos[k]; return v }
function sim(lib: (number | undefined)[]) {
  const cfg: ConfigPartida = { semente: 3, populacao: 300, arvore: true, jogadores: lib.map((l, i) => ({ time: i === 2 ? TIME_ZUMBI : TIME_EXERCITO, humano: true, ...(l ? { liberado: l } : {}) })) }
  const s = new Simulacao(mapa(), cfg)
  s.m.focos = []
  for (const j of s.m.jogadores) j.dinheiro = 99999
  return s
}

describe('liberacao por nivel do perfil', () => {
  it('tabela: o que o tutorial do nivel 1 usa abre no 1; cada licao abre no nivel do briefing', () => {
    for (const f of ['tropa', 'sniper', 'op0', 'hospital', 'zona', 'muro', 'grito', 'frenesi', 'nevoa', 'esporos', 'corredorZ', 'colCorredor', 'colEstalador', 'foco']) expect(nivelDaFerramenta(f)).toBe(1)
    expect(nivelDaFerramenta('morteiro')).toBe(2); expect(nivelDaFerramenta('c4')).toBe(2)
    expect(nivelDaFerramenta('torreta')).toBe(3); expect(nivelDaFerramenta('escalador')).toBe(3)
    expect(nivelDaFerramenta('base')).toBe(4); expect(nivelDaFerramenta('obus')).toBe(4)
    expect(nivelDaFerramenta('navio')).toBe(5); expect(nivelDaFerramenta('op4')).toBe(5)
    for (const v of Object.values(NIVEL_FERRAMENTA)) expect(v >= 1 && v <= 5).toBe(true)
    // os nos do kit do guia (Visao, Sniper, Paraquedistas; Colmeia, Estaladores) abrem no 1
    for (const k of [R2, R2A1, R3]) expect(NIVEL_NO_EXERCITO[k]).toBe(1)
    expect(NIVEL_NO_HORDA[0]).toBe(1); expect(NIVEL_NO_HORDA[1]).toBe(1)
    expect(NIVEL_NO_EXERCITO.length).toBe(ARVORE.length); expect(NIVEL_NO_HORDA.length).toBe(ARVORE_HORDA.length)
    // o filho nunca abre antes do pai
    for (let k = 0; k < N_ARVORE; k++) {
      if (ARVORE[k].pai >= 0) expect(NIVEL_NO_EXERCITO[k]).toBeGreaterThanOrEqual(NIVEL_NO_EXERCITO[ARVORE[k].pai])
      if (ARVORE_HORDA[k].pai >= 0) expect(NIVEL_NO_HORDA[k]).toBeGreaterThanOrEqual(NIVEL_NO_HORDA[ARVORE_HORDA[k].pai])
    }
  })

  it('comando -> ferramenta: tipo de guarnicao, armadilha, especial, OPS, mutacao e colonia', () => {
    expect(nivelDoComando('guarnicao', [0, 1, 6])).toBe(1)
    expect(nivelDoComando('guarnicao', [0, 2, 6])).toBe(2)
    expect(nivelDoComando('guarnicao', [0, 3, 6])).toBe(3)
    expect(nivelDoComando('guarnicao', [0, 4, 6])).toBe(4)
    expect(nivelDoComando('armadilha', [2, 0, 0])).toBe(2)
    expect(nivelDoComando('especial', [0, 1])).toBe(4)
    expect(nivelDoComando('especial', [0, 2])).toBe(1)
    expect(nivelDoComando('ops', [4])).toBe(5)
    expect(nivelDoComando('mutar', [0, 0, 6])).toBe(5)
    expect(nivelDoComando('colonia', [0, 1])).toBe(2)
    expect(nivelDoComando('pronto', [])).toBe(1)
    expect(nivelLiberado(undefined)).toBe(5); expect(nivelLiberado(0)).toBe(1); expect(nivelLiberado(9)).toBe(5)
  })

  it('na mesma sala cada um usa o seu: o de nivel 2 nao monta torreta, o de nivel 5 monta', () => {
    const s = sim([2, 5]), m = s.m
    const arv = vetor({ [R1]: 1, [R1A1]: 1, [R1A2]: 1 })
    s.aplicar({ j: 1, k: 'arvore', a: arv })
    expect(m.mensagens.filter((x) => x.j === 1)).toEqual([]); expect(m.jogadores[1].arvore[R1A2]).toBe(1)
    // a arvore com no acima do nivel e recusada para o jogador 0
    s.aplicar({ j: 0, k: 'arvore', a: arv })
    expect(m.jogadores[0].arvore[R1A2]).toBe(0)
    expect(m.mensagens.some((x) => x.j === 0 && x.txt.includes('nível 3'))).toBe(true)
    m.jogadores[0].arvore[R1] = 1; m.jogadores[0].arvore[R1A2] = 1 // mesmo forçando a arvore, o comando trava
    s.aplicar({ j: 0, k: 'guarnicao', a: [0, 3, 6] })
    s.aplicar({ j: 1, k: 'guarnicao', a: [2, 3, 6] })
    expect(m.guarnicoes.filter((g) => g.dono === 0).length).toBe(0)
    expect(m.guarnicoes.filter((g) => g.dono === 1 && g.tipo === 3).length).toBe(1)
    expect(m.mensagens.some((x) => x.j === 0 && x.txt === 'Liberado no nível 3')).toBe(true)
    expect(s.hud().jogadores.map((j) => j.liberado).slice(0, 2)).toEqual([2, 5])
  })

  it('o PRONTO nunca trava: quem esta no nivel 1 comeca o surto', () => {
    const s = sim([1, 1]), m = s.m
    s.aplicar({ j: 0, k: 'pronto', a: [] }); s.aplicar({ j: 1, k: 'pronto', a: [] })
    expect(m.fase).toBe(FASE_COMBATE)
  })

  it('validarArvore: no acima do nivel e recusado com o nivel que libera', () => {
    expect(validarArvore(vetor({ [R2]: 1, [R2B1]: 1 }), ARVORE, 30, 1)).toContain('nível 2')
    expect(validarArvore(vetor({ [R2]: 1, [R2B1]: 1 }), ARVORE, 30, 2)).toBeNull()
    expect(validarArvore(vetor({ [H_NINHADA]: 1, 0: 1 }), ARVORE_HORDA, 30, 1)).toContain('nível 2')
  })

  it('a config e igual em todos os aparelhos: o nivel de cada membro vai pela sala, pelo lado em que ele esta', () => {
    const membros = [{ id: 0, time: TIME_EXERCITO, nome: 'Ana', lib: [3, 1] as [number, number] }, { id: 1, time: TIME_ZUMBI, nome: 'Bia', lib: [5, 2] as [number, number] }, { id: 2, time: TIME_EXERCITO, nome: 'Rafa' }]
    const cfg = configDe(membros, { mapa: 'fundao', populacao: 1000, semente: 1, nivel: 3 })
    expect(cfg.jogadores.slice(0, 3).map((j) => j.liberado)).toEqual([3, 2, undefined])
    expect(JSON.stringify(configDe(membros, { mapa: 'fundao', populacao: 1000, semente: 1, nivel: 3 }))).toBe(JSON.stringify(cfg))
    expect(libLimpa([2, 5])).toEqual([2, 5])
    for (const lixo of [[0, 2], [2], [2, 6], ['2', 3], [2.5, 1], null, 'x']) expect(libLimpa(lixo)).toBeUndefined()
  })

  it('deterministico: duas simulacoes com niveis diferentes por jogador dao a mesma assinatura', () => {
    const a = sim([2, 4]), b = sim([2, 4])
    for (const s of [a, b]) { s.aplicar({ j: 0, k: 'guarnicao', a: [0, 4, 6] }); s.aplicar({ j: 1, k: 'guarnicao', a: [2, 0, 0] }); s.aplicar({ j: 0, k: 'pronto', a: [] }); s.aplicar({ j: 1, k: 'pronto', a: [] }); for (let t = 0; t < 40; t++) s.tick([]) }
    expect(a.assinatura()).toBe(b.assinatura())
  })
})
