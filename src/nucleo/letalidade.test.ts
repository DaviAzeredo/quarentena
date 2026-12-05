import { describe, expect, it } from 'vitest'
import type { MapaCompacto } from './mapa.ts'
import { Simulacao } from './sim.ts'
import { FASE_COMBATE, TIME_EXERCITO } from './mundo.ts'
import { DT, M_COMUM, M_CORREDOR, MUTACOES, PASSOS_POR_S, T_CIVIL, T_SOLDADO, T_ZUMBI, VEL, Z_CACANDO } from './constantes.ts'
import { Q_RECUANDO } from './esquadroes.ts'

/*
 * A horda mata soldado (pedido do David: "se nao, nao tem jogo"). Antes, o esquadrao na rua
 * recuava atirando na velocidade do comum e matava tudo antes do contato: 0-1 perda contra 4x.
 * Agora anda atirando (1,3 m/s) e corre sem atirar (3,6 m/s); o comum da o bote a 8 m; a noite,
 * fora da luz, a mira erra mais. Medido em mapa real com ferramentas/letalidade.ts.
 */
const aberto = (L = 600): MapaCompacto => ({ versao: 1, nome: 't', largura: L, altura: L, predios: [], ruas: [], agua: [], rios: [], pontes: [], populacaoSugerida: 0, focos: [] })
const P_NOITE = Math.round(800 * PASSOS_POR_S)

function cena(n: number, opts: { noite?: boolean; sinais?: number; sub?: number; semente?: number } = {}) {
  const s = new Simulacao(aberto(), { semente: opts.semente ?? 3, populacao: 0, jogadores: [{ time: TIME_EXERCITO, humano: true }], aprender: false })
  const m = s.m
  m.fase = FASE_COMBATE; m.zumbisIniciados = true; m.focos = []
  m.jogadores[0].dinheiro = 99999
  if (opts.noite) m.passo = P_NOITE
  s.aplicar({ j: 0, k: 'tropa', a: [300, 300] })
  const gu = m.guarnicoes[0]
  gu.origem = 1
  if (opts.sinais !== undefined) gu.sinais = opts.sinais
  const sub = opts.sub ?? M_COMUM
  for (let k = 0; k < n; k++) {
    const z = m.criarZumbi(340 + (k % 4) * 3, 296 + ((k >> 2) % 4) * 2.5 + (k >> 4) * 0.6, -1, sub)
    m.e.estado[z] = Z_CACANDO; m.e.hp[z] = MUTACOES[sub].hp
  }
  m.e.criar(T_CIVIL, 5, 5)
  m.contarPopulacao()
  return { s, m, gu }
}
function perdas(n: number, opts: Parameters<typeof cena>[1] = {}): { perdidos: number; zumbis: number } {
  const { s, m, gu } = cena(n, opts)
  const n0 = gu.soldados.length
  for (let t = 0; t < Math.round(90 * PASSOS_POR_S) && m.fase === FASE_COMBATE; t++) s.passoMundo()
  let z = 0
  for (let i = 0; i < m.e.hi; i++) if (m.e.tipo[i] === T_ZUMBI) z++
  return { perdidos: n0 - gu.soldados.length, zumbis: z }
}

describe('esquadrao: anda atirando, corre sem atirar', () => {
  it('quem mira anda na marcha de quem atira; sem alvo corre mais que o comum', () => {
    expect(VEL.soldadoAtirando).toBeLessThan(MUTACOES[M_COMUM].vel)
    expect(VEL.soldadoCorrendo).toBeGreaterThan(MUTACOES[M_COMUM].vel)
    expect(VEL.soldadoCorrendo).toBeLessThan(MUTACOES[M_CORREDOR].vel)
    // ordem de mover longe, sem zumbi: o esquadrao corre
    const { s, m, gu } = cena(0)
    m.criarZumbi(590, 590, -1)
    s.aplicar({ j: 0, k: 'mover', a: [gu.id, 450, 300] })
    const i = gu.soldados[0], x0 = m.e.x[i]
    for (let t = 0; t < 10; t++) s.passoMundo()
    expect((m.e.x[i] - x0) / (10 * DT)).toBeGreaterThan(MUTACOES[M_COMUM].vel)
  })

  it('recuando o esquadrao para de atirar e escapa do comum, mas nao do corredor', () => {
    const fuga = (sub: number) => {
      const { s, gu } = cena(40, { sub })
      let recuou = false, tirosNoRecuo = 0
      for (let t = 0; t < 60; t++) {
        const antes = gu.tiros
        s.passoMundo()
        if (gu.modo === Q_RECUANDO) { recuou = true; tirosNoRecuo += gu.tiros - antes }
        if (!gu.ativa) break
      }
      return { recuou, tirosNoRecuo, perdidos: 8 - gu.soldados.length }
    }
    const comum = fuga(M_COMUM)
    expect(comum.recuou).toBe(true)
    expect(comum.tirosNoRecuo).toBe(0)
    expect(comum.perdidos).toBeLessThanOrEqual(2)
    expect(fuga(M_CORREDOR).perdidos).toBeGreaterThanOrEqual(3)
  })
})

describe('esquadrao isolado na rua cai', () => {
  it('de dia contra 4x (32 comuns) perde a maioria; contra 1x vence sem quase perder', () => {
    const quatro = [1, 2, 3].map((semente) => perdas(32, { semente }).perdidos)
    expect(quatro.reduce((a, b) => a + b, 0) / quatro.length).toBeGreaterThanOrEqual(5)
    const um = perdas(8)
    expect(um.perdidos).toBeLessThanOrEqual(2)
    expect(um.zumbis).toBe(0)
  })

  it('a noite sem luz perde a maioria contra 2x; com o sinalizador do kit, a luz salva', () => {
    const escuro = [1, 2, 3].map((semente) => perdas(16, { noite: true, sinais: 0, semente }).perdidos)
    expect(escuro.reduce((a, b) => a + b, 0) / escuro.length).toBeGreaterThanOrEqual(5)
    expect(perdas(16, { noite: true }).perdidos).toBeLessThanOrEqual(2)
  })
})

void T_SOLDADO
