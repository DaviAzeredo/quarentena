import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { CalculadorCampo } from './campo.ts'
import { CampoGrosso, GradeGrossa } from './grosso.ts'
import { G_LIVRE, G_MURO, G_PREDIO, INF, T_CIVIL, T_ZUMBI, Z_CACANDO } from './constantes.ts'
import { Simulacao } from './sim.ts'
import { Grade } from './grade.ts'
import { FASE_COMBATE, PASSA_ZUMBI, TIME_EXERCITO } from './mundo.ts'

/*
 * Grade grossa (6 m) do mapa muito grande: o campo pode errar alguns metros na distancia, mas nunca
 * na topologia. Viela de 3 m continua aberta, muro (inclusive diagonal) continua fechado, quina de
 * predio nao vira atalho; e na ilha real o que a grade fina alcanca e exatamente o que a grossa alcanca.
 */
function grade(W: number, H: number, livre: (x: number, y: number) => boolean, muro?: (x: number, y: number) => boolean): Uint8Array {
  const t = new Uint8Array(W * H)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) t[y * W + x] = muro?.(x, y) ? G_MURO : livre(x, y) ? G_LIVRE : G_PREDIO
  return t
}
function comparar(tipo: Uint8Array, W: number, H: number, fontes: number[], limite = 60000) {
  const F = Int32Array.from(fontes)
  const fino = new Uint16Array(W * H)
  new CalculadorCampo(W, H).calcular(fino, tipo, PASSA_ZUMBI, F, null, F.length, limite)
  const gg = new GradeGrossa(W, H)
  gg.construir(tipo, PASSA_ZUMBI, 0)
  const cg = new CampoGrosso(gg)
  cg.calcular(F, null, F.length, limite, null, null)
  let difTopo = 0, maxErro = 0, somaErro = 0, n = 0
  for (let c = 0; c < W * H; c++) {
    if (PASSA_ZUMBI[tipo[c]] !== 1) continue
    const a = fino[c], b = cg.valor(c)
    if ((a === INF) !== (b === INF)) { difTopo++; continue }
    if (a === INF) continue
    const e = Math.abs(a - b)
    maxErro = Math.max(maxErro, e); somaErro += e; n++
  }
  return { difTopo, maxErro, erroMedio: n ? somaErro / n : 0, fino, cg }
}
/** segue o campo grosso descendo da celula c ate a fonte; devolve as celulas visitadas */
function descerAte(cg: CampoGrosso, tipo: Uint8Array, c: number, max = 5000): number[] {
  const rota = [c]
  for (let k = 0; k < max; k++) {
    const n = cg.descer(tipo, PASSA_ZUMBI, c)
    if (n < 0) break
    c = n; rota.push(c)
  }
  return rota
}

describe('grade grossa: topologia exata', () => {
  it('viela de 3 m fora do alinhamento do bloco continua aberta, e o zumbi desce por ela ate a fonte', () => {
    // predio em tudo, menos uma viela de 1 celula (3 m) em x = 7 (impar: corta os blocos de 6 m) e duas pracas nas pontas
    const W = 40, H = 60
    const tipo = grade(W, H, (x, y) => x === 7 || y < 4 || y >= H - 4)
    const r = comparar(tipo, W, H, [2 * W + 20])
    expect(r.difTopo).toBe(0)
    const fundo = (H - 2) * W + 30
    expect(r.cg.valor(fundo)).not.toBe(INF)
    const rota = descerAte(r.cg, tipo, fundo)
    expect(rota[rota.length - 1]).toBe(2 * W + 20)
    // a rota passa pela viela (nunca entra em predio)
    for (const c of rota) expect(PASSA_ZUMBI[tipo[c]]).toBe(1)
  })

  it('muro diagonal de 3 m separa os dois lados mesmo partindo o bloco ao meio', () => {
    const W = 40, H = 40
    const tipo = grade(W, H, () => true, (x, y) => x === y)
    const r = comparar(tipo, W, H, [5 * W + 30]) // acima da diagonal (x > y)
    expect(r.difTopo).toBe(0)
    expect(r.cg.valor(30 * W + 5)).toBe(INF) // abaixo: nao alcanca
  })

  it('quina de predio nao vira atalho (diagonal so sem cortar quina)', () => {
    // dois predios encostados na quina: a passagem diagonal entre eles e fechada na grade fina
    const W = 20, H = 20
    const tipo = grade(W, H, (x, y) => !((x >= 4 && x <= 9 && y >= 4 && y <= 9) || (x >= 10 && x <= 15 && y >= 10 && y <= 15)) && !(x === 10 && y < 10) && !(y === 10 && x < 10))
    const r = comparar(tipo, W, H, [2 * W + 2])
    expect(r.difTopo).toBe(0)
  })

  it('na ilha real (Mare, Fundao, Governador) alcanca exatamente o que a fina alcanca, com erro de poucos metros', () => {
    const g = new Grade(JSON.parse(readFileSync(new URL('../../public/mapas/ilhas.json', import.meta.url), 'utf8')))
    // fonte numa rua da Mare (canto sudoeste do mapa) e outra no Galeao
    const fontes: number[] = []
    for (const [x, y] of [[600, 1200], [2500, 5500]]) fontes.push(g.cel(x, y) >= 0 && g.tipo[g.cel(x, y)] === G_LIVRE ? g.cel(x, y) : -1)
    const ok = fontes.filter((c) => c >= 0)
    expect(ok.length).toBeGreaterThan(0)
    const r = comparar(g.tipo, g.W, g.H, ok)
    expect(r.difTopo).toBe(0)
    // vielas de 3 m (celula livre entre duas de predio, nos dois sentidos) na regiao da Mare: todas iguais na grossa
    let vielas = 0, vielasDif = 0
    for (let y = 1; y < Math.floor(2000 / 3); y++) for (let x = 1; x < Math.floor(1500 / 3); x++) {
      const c = y * g.W + x
      if (g.tipo[c] !== G_LIVRE) continue
      const lados = (g.tipo[c - 1] !== G_LIVRE && g.tipo[c + 1] !== G_LIVRE) || (g.tipo[c - g.W] !== G_LIVRE && g.tipo[c + g.W] !== G_LIVRE)
      if (!lados) continue
      vielas++
      if ((r.fino[c] === INF) !== (r.cg.valor(c) === INF)) vielasDif++
    }
    expect(vielas).toBeGreaterThan(100)
    expect(vielasDif).toBe(0)
    expect(r.erroMedio).toBeLessThan(12)
  })
})

describe('grade grossa no jogo (ilha real)', () => {
  const mapa = () => JSON.parse(readFileSync(new URL('../../public/mapas/ilhas.json', import.meta.url), 'utf8'))
  /** rua da Mare com um ponto a ~45-60 m de caminho (dentro da visao do zumbi) */
  function cena() {
    const s = new Simulacao(mapa(), { semente: 4, populacao: 0, jogadores: [{ time: TIME_EXERCITO, humano: true }] })
    const m = s.m, g = m.grade
    m.fase = FASE_COMBATE; m.zumbisIniciados = true; m.focos = []; m.moradores.fill(0)
    const a = g.cel(700, 1300)
    let ini = a
    for (let k = 0; k < 400 && g.tipo[ini] !== G_LIVRE; k++) ini += 1
    const campo = new Uint16Array(g.W * g.H)
    new CalculadorCampo(g.W, g.H).calcular(campo, g.tipo, PASSA_ZUMBI, Int32Array.from([ini]), null, 1, 80)
    let longe = -1
    for (let c = 0; c < campo.length && longe < 0; c++) if (campo[c] >= 30 && campo[c] <= 40) longe = c
    return { s, m, g, ini, longe }
  }

  it('o zumbi caca o civil pelo campo grosso e morde', () => {
    const { s, m, g, ini, longe } = cena()
    expect(m.cgAlvo).not.toBeNull()
    const civ = m.e.criar(T_CIVIL, g.centroX(ini), g.centroY(ini)); m.e.timer[civ] = 30000
    const z = m.criarZumbi(g.centroX(longe), g.centroY(longe), -1); m.e.estado[z] = Z_CACANDO
    m.criarZumbi(10, 10, -1) // outro zumbi longe: a partida nao acaba com a mordida
    m.contarPopulacao()
    let mordeu = false
    for (let t = 0; t < 150 && !mordeu; t++) { s.passoMundo(); mordeu = m.e.tipo[civ] === T_ZUMBI }
    expect(mordeu).toBe(true)
  })

  it('o civil foge do zumbi pelo perigo grosso', () => {
    const { s, m, g, ini } = cena()
    const civ = m.e.criar(T_CIVIL, g.centroX(ini), g.centroY(ini))
    const z = m.criarZumbi(g.centroX(ini) + 6, g.centroY(ini), -1); m.e.timer[z] = 30000
    m.criarZumbi(10, 10, -1)
    m.contarPopulacao()
    for (let t = 0; t < 40; t++) s.passoMundo()
    expect(m.e.tipo[civ]).toBe(T_CIVIL)
    const d = Math.sqrt((m.e.x[civ] - m.e.x[z]) ** 2 + (m.e.y[civ] - m.e.y[z]) ** 2)
    expect(d).toBeGreaterThan(20)
  })
})
