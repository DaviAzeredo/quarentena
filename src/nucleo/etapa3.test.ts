import { describe, expect, it } from 'vitest'
import type { MapaCompacto } from './mapa.ts'
import { Simulacao } from './sim.ts'
import { FASE_COMBATE, TIME_EXERCITO, TIME_ZUMBI } from './mundo.ts'
import { C_PANICO, CICLO, T_CIVIL, T_SOLDADO, T_ZUMBI, Z_CACANDO } from './constantes.ts'
import { D_CONTENCAO, D_MURALHA, D_RESGATE, DOUTRINA, DOUTRINAS, doutrinaDe, escolherDoutrina, notasDoutrinas, passoDoutrina } from './doutrina.ts'
import { FAIXAS, GANHO_FINAL, PISO, faixa, fatorGanho, fatorPassiva } from './economia.ts'
import { ARV, ARVORE, ARVORE_HORDA, ARV_H, H_EXPANSAO, H_NINHADA, R1A1, R3, R3B2 } from './arvore.ts'

const predio = (x: number, y: number, a = 4, w = 20) => ({ pts: [x, y, x + w, y, x + w, y + w, x, y + w], andares: a })
const mapa = (): MapaCompacto => ({ versao: 1, nome: 't', largura: 900, altura: 600, ruas: [], agua: [], rios: [], pontes: [], populacaoSugerida: 0, focos: [], predios: [predio(100, 100), predio(600, 400)] })
/** exercito da IA (0) contra horda humana (1), em combate, sem o planejador */
function sim(duracaoS?: number) {
  const s = new Simulacao(mapa(), { semente: 3, populacao: 0, comandante: false, duracaoS, jogadores: [{ time: TIME_EXERCITO, humano: false }, { time: TIME_ZUMBI, humano: true }] })
  s.m.fase = FASE_COMBATE; s.m.zumbisIniciados = true; s.m.focos = []
  s.m.jogadores[0].dinheiro = 99999
  return s
}
const tropas = (s: Simulacao, n: number) => { for (let k = 0; k < n; k++) s.aplicar({ j: 0, k: 'tropa', a: [300 + k * 30, 300] }) }
const horda = (s: Simulacao, n: number) => { for (let k = 0; k < n; k++) { const z = s.m.criarZumbi(700 + (k % 20) * 2, 100 + Math.floor(k / 20) * 2, 1); s.m.e.estado[z] = Z_CACANDO } }
const noite = (s: Simulacao) => { s.m.passo = s.m.emPassos(CICLO.dia + CICLO.tarde + 60) }
/** um passo do mundo poe cada zumbi novo na grade (a densidade le celDe); a doutrina criada nele sai */
const assentar = (s: Simulacao) => { s.passoMundo(); s.m.doutrinas = [] }

describe('doutrinas do comandante do exercito', () => {
  it('histerese: 120 s minimos, candidata >= atual x 1,25 e >= 55, a melhor das que passam', () => {
    expect(DOUTRINA).toEqual({ avaliarS: 60, minimoS: 120, margem: 1.25, piso: 55 })
    expect(escolherDoutrina(D_CONTENCAO, [40, 90, 0], 119)).toBe(D_CONTENCAO) // cedo demais
    expect(escolherDoutrina(D_CONTENCAO, [50, 62, 0], 120)).toBe(D_CONTENCAO) // 62 < 62,5
    expect(escolherDoutrina(D_CONTENCAO, [50, 63, 0], 120)).toBe(D_MURALHA)
    expect(escolherDoutrina(D_CONTENCAO, [30, 54, 0], 300)).toBe(D_CONTENCAO) // abaixo de 55
    expect(escolherDoutrina(D_CONTENCAO, [40, 70, 80], 300)).toBe(D_RESGATE) // a melhor
    expect(escolherDoutrina(D_MURALHA, [0, 0, 0], 300)).toBe(D_MURALHA)
  })

  it('as notas leem o que o exercito ve: forca folgada -> Contencao; horda enorme a noite -> Muralha; panico -> Resgate', () => {
    const a = sim(); tropas(a, 3); horda(a, 10); assentar(a)
    const na = notasDoutrinas(a.m, 0)
    expect(na[D_CONTENCAO]).toBeGreaterThan(Math.max(na[D_MURALHA], na[D_RESGATE]))
    const b = sim(); tropas(b, 1); horda(b, 300); noite(b); assentar(b)
    const nb = notasDoutrinas(b.m, 0)
    expect(nb[D_MURALHA]).toBeGreaterThan(Math.max(nb[D_CONTENCAO], nb[D_RESGATE]))
    const c = sim(); tropas(c, 3); horda(c, 10)
    for (let k = 0; k < 200; k++) { const i = c.m.e.criar(T_CIVIL, 200 + (k % 20) * 2, 450 + Math.floor(k / 20) * 2); c.m.e.estado[i] = C_PANICO }
    assentar(c)
    const nc = notasDoutrinas(c.m, 0)
    expect(nc[D_RESGATE]).toBeGreaterThan(Math.max(nc[D_CONTENCAO], nc[D_MURALHA]))
    for (const n of [...na, ...nb, ...nc]) expect(n >= 0 && n <= 100 && Number.isInteger(n)).toBe(true)
  })

  it('avalia a cada 60 s, troca so depois de 120 s e avisa a horda humana pelo radio interceptado', () => {
    const s = sim(), m = s.m
    tropas(s, 1); horda(s, 300); assentar(s)
    const t0 = m.emPassos(CICLO.dia + CICLO.tarde + 30) // noite
    m.passo = t0
    passoDoutrina(m, 0)
    expect(m.doutrinas[0]!.atual).toBe(D_CONTENCAO)
    m.passo = t0 + m.emPassos(60); passoDoutrina(m, 0)
    expect(m.doutrinas[0]!.atual).toBe(D_CONTENCAO) // 60 s: avaliou, mas nao troca antes de 120 s
    expect(m.doutrinas[0]!.notas[D_MURALHA]).toBeGreaterThanOrEqual(55)
    m.passo = t0 + m.emPassos(90); passoDoutrina(m, 0)
    expect(m.doutrinas[0]!.notas).toEqual(notasDoutrinas(m, 0)) // nao reavalia fora do relogio de 60 s
    m.passo = t0 + m.emPassos(120); passoDoutrina(m, 0)
    expect(m.doutrinas[0]!.atual).toBe(D_MURALHA)
    expect(doutrinaDe(m, 0)).toBe(DOUTRINAS[D_MURALHA])
    expect(m.mensagens.some((x) => x.j === 1 && x.txt === 'Rádio interceptado: o exército muda para Muralha e Altura.')).toBe(true)
    expect(s.hud().doutrinas).toEqual([D_MURALHA, -1])
    // humano nao tem doutrina (a padrao so pesa a IA)
    passoDoutrina(m, 1)
    expect(m.doutrinas[1]).toBeUndefined()
  })

  it('as doutrinas pesam compra e posicao de jeitos diferentes', () => {
    const [c, mu, r] = DOUTRINAS
    expect(mu.predio).toBeGreaterThan(c.predio); expect(mu.rua).toBeLessThan(c.rua)
    expect(r.rua).toBeGreaterThan(c.rua)
    expect(r.escoltaMin).toBeLessThan(c.escoltaMin); expect(r.escoltaMax).toBeGreaterThan(c.escoltaMax)
    expect(r.resgateMin).toBeLessThan(c.resgateMin)
    // Contencao e a regra calibrada de antes (sem vies); Muralha evita a frente e prefere abrigar
    expect(Object.keys(c.vies)).toEqual([]); expect(mu.vies.frente).toBeLessThan(0); expect(mu.vies.abrigar).toBeGreaterThan(0)
  })

  it('deterministico: a mesma partida com doutrinas da a mesma assinatura', () => {
    const rodar = () => { const s = sim(); tropas(s, 1); horda(s, 120); noite(s); for (let t = 0; t < 900; t++) s.passoMundo(); return [s.assinatura(), s.m.doutrinas[0]?.atual] }
    expect(rodar()).toEqual(rodar())
  })
})

describe('economia por faixas', () => {
  it('Inicio 0-35%, Meio 35-75%, Fim 75-100% do tempo do nivel', () => {
    const m = sim(1000).m
    const em = (f: number) => { m.passo = m.emPassos(1000 * f); return faixa(m) }
    expect([em(0), em(0.34), em(0.36), em(0.74), em(0.76), em(1)]).toEqual([0, 0, 1, 1, 2, 2])
    expect(FAIXAS.map((f) => f.ate)).toEqual([0.35, 0.75, 1])
  })

  it('ganho por abate e mordida cai suave no fim (x1 -> x0,7), sem degrau', () => {
    const m = sim(1000).m
    const g = (f: number) => { m.passo = m.emPassos(1000 * f); return fatorGanho(m) }
    expect(g(0.1)).toBeCloseTo(FAIXAS[0].ganho); expect(g(0.5)).toBe(1)
    expect(g(0.75)).toBeCloseTo(1, 2); expect(g(1)).toBeCloseTo(GANHO_FINAL)
    let antes = g(0.75)
    for (let f = 0.76; f <= 1; f += 0.01) { const v = g(f); expect(v).toBeLessThanOrEqual(antes + 1e-9); expect(antes - v).toBeLessThan(0.02); antes = v }
  })

  it('piso final anti-travamento: no Fim, quem esta sem saldo volta a passiva cheia', () => {
    const m = sim(1000).m, ex = m.jogadores[0], hz = m.jogadores[1]
    m.passo = m.emPassos(900) // Fim (x0,85)
    ex.dinheiro = 5000; hz.biomassa = 200
    expect(fatorPassiva(m, ex)).toBeCloseTo(FAIXAS[2].passiva); expect(fatorPassiva(m, hz)).toBeCloseTo(FAIXAS[2].passiva)
    ex.dinheiro = PISO.dinheiro - 1; hz.biomassa = PISO.biomassa - 1
    expect(fatorPassiva(m, ex)).toBe(PISO.passiva); expect(fatorPassiva(m, hz)).toBe(PISO.passiva)
    // no Meio nao ha piso; no Inicio so o exercito ganha o x1,1 (a horda da IA crescia demais com ele)
    m.passo = m.emPassos(500); expect(fatorPassiva(m, ex)).toBe(1)
    m.passo = m.emPassos(100); expect(fatorPassiva(m, ex)).toBe(FAIXAS[0].passiva); expect(fatorPassiva(m, hz)).toBe(1)
  })

  it('na partida: biomassa passiva no Fim rende menos que no Meio, e o abate rende menos no fim', () => {
    const passiva = (f: number) => { const s = sim(1000), m = s.m; m.passo = m.emPassos(1000 * f); m.jogadores[1].biomassa = 500; const b0 = 500; for (let t = 0; t < 25; t++) s.passoMundo(); return m.jogadores[1].biomassa - b0 }
    expect(passiva(0.8)).toBeLessThan(passiva(0.5))
    const abate = (f: number) => { const s = sim(1000), m = s.m; m.passo = m.emPassos(1000 * f); const z = m.criarZumbi(400, 300, 1); const d0 = m.jogadores[0].dinheiro; m.matar(z, 0); return m.jogadores[0].dinheiro - d0 }
    expect(abate(0.99)).toBeLessThan(abate(0.5))
  })
})

describe('arvores rebalanceadas', () => {
  it('Paraquedistas 2 SP ate 3 cargas; A Cura 4 SP; Arquitetura protege quem esta dentro', () => {
    expect(ARVORE[R3].custo).toBe(2); expect(ARVORE[R3].max).toBe(3)
    expect(ARVORE[R3B2].custo).toBe(4)
    expect(ARVORE[R3B2].desc).toContain('Hospital')
    expect(ARV.resistencia).toBe(0.75)
  })

  it('Arquitetura Defensiva: soldado dentro de predio leva 25% menos dano; na rua, ou sem o no, dano inteiro', () => {
    const s = new Simulacao(mapa(), { semente: 3, populacao: 0, arvore: true, jogadores: [{ time: TIME_EXERCITO, humano: true }, { time: TIME_ZUMBI, humano: true }] }), m = s.m
    const dentro = m.e.criar(T_SOLDADO, 110, 110), fora = m.e.criar(T_SOLDADO, 300, 300), z = m.criarZumbi(305, 300, 1)
    m.e.dono[dentro] = 0; m.e.dono[fora] = 0; m.e.camada[dentro] = 0
    expect(m.danoEm(dentro, 20)).toBe(20)
    m.jogadores[0].arvore[R1A1] = 1
    expect(m.danoEm(dentro, 20)).toBe(15)
    expect(m.danoEm(fora, 20)).toBe(20)
    expect(m.e.tipo[z]).toBe(T_ZUMBI); expect(m.danoEm(z, 20)).toBe(20)
  })

  it('horda: Ninhada 2 SP e 25%, Expansao 4 SP a cada 75 s, Voracidade x1,6, Instinto 20%, Nevoa Densa x1,4 / x1,75', () => {
    expect(ARVORE_HORDA[H_NINHADA].custo).toBe(2); expect(ARV_H.ninhada).toBe(0.75)
    expect(ARVORE_HORDA[H_EXPANSAO].custo).toBe(4)
    expect(ARV_H.voracidade).toBe(1.6); expect(ARV_H.instinto).toBe(0.8); expect(ARV_H.nevoa).toEqual([1.4, 1.75])
    // o kit do guia do nivel 1 ainda cabe nos 10 SP (Visao 2 + Sniper 3 + Paraquedistas 2)
    expect(ARVORE[5].custo + ARVORE[6].custo + ARVORE[R3].custo).toBeLessThanOrEqual(10)
  })
})
