import { C_ABRIGADO, C_PANICO, CAMPO, CEL, T_CIVIL, T_SOLDADO } from './constantes.ts'
import type { PredioInfo } from './grade.ts'
import type { Mundo } from './mundo.ts'
import { interiorDe, posicionarNoNivel } from './predios.ts'
import { perigoEm } from './campos.ts'
import { mistura } from './rng.ts'

/*
 * MORADORES: a maior parte da cidade comeca em casa, como na vida real.
 *
 *   contagem    cada predio guarda quantos moradores tem (m.moradores). Nao sao entidades:
 *               nao custam nada por passo enquanto nada acontece.
 *   zumbi perto a porta cai no perigo: parte foge para a rua (em panico, uns por vez); o resto
 *               fica trancado em casa. Zumbi que chega na porta e entra encontra quem ficou
 *               (eles viram gente dentro do predio e a caca pelos andares segue como sempre).
 *   exercito    soldado perto da porta e uma zona segura para onde ir: o predio evacua aos
 *               poucos, rumo a zona (o civil atravessa o muro).
 *   na zona     predio dentro de zona segura: quem esta em casa conta como seguro.
 */

/** vida da porta trancada pelos moradores (zumbi comum arromba sozinho em ~50 s) */
export const TRANCA_HP = 200
/** fracao da populacao que comeca em casa */
export const EM_CASA = 0.75
/** quantos saem pela porta a cada verificacao (2 s) */
const POR_VEZ = 4
/** raio (celulas) em volta do soldado que faz o predio evacuar */
const RAIO_EVACUA = 8

/**
 * Comida em casa (s): 25 min mais 4 min por andar mais ate 40 min sorteados por predio. Acabou, os
 * moradores saem em levas atras da zona segura (fora dela). Sem isso a horda nunca chegava a 100%:
 * quem ficava trancado em casa esperava a partida acabar.
 */
export const ESTOQUE = { base: 25 * 60, porAndar: 4 * 60, sorteio: 40 * 60 }

/** distribui `n` moradores pelos predios com porta, proporcional a area x andares (deterministico) */
/** dentro: so os predios que passam recebem moradores (Surto Curto: o setor) */
export function povoarPredios(m: Mundo, n: number, dentro?: (p: PredioInfo) => boolean): void {
  const ps = m.grade.predios
  let soma = 0
  const peso = new Float64Array(ps.length)
  for (const p of ps) if (p.portas.length && (!dentro || dentro(p))) { peso[p.id] = p.area * (p.andares + 1); soma += peso[p.id] }
  if (soma <= 0) return
  let dados = 0
  for (const p of ps) { const k = Math.floor((n * peso[p.id]) / soma); m.moradores[p.id] = k; dados += k }
  // o resto, sorteado pelo peso
  const comPorta = ps.filter((p) => p.portas.length && (!dentro || dentro(p)))
  for (let r = dados; r < n && comPorta.length; r++) m.moradores[comPorta[m.rng.i(comPorta.length)].id]++
  for (const p of ps) m.estoqueAte[p.id] = m.emPassos(ESTOQUE.base + ESTOQUE.porAndar * p.andares + (mistura(p.id * 7919 + 13) % ESTOQUE.sorteio))
}

export function totalMoradores(m: Mundo): number {
  let t = 0
  for (let b = 0; b < m.moradores.length; b++) t += m.moradores[b]
  return t
}

/** moradores em predios dentro de zona segura (contam como salvos) */
export function moradoresNaZona(m: Mundo): number {
  const g = m.grade
  let t = 0
  for (const p of g.predios) if (m.moradores[p.id] > 0 && g.zona[g.cel(p.cx, p.cy)] > 0) t += m.moradores[p.id]
  return t
}

/** quem ficou em casa vira gente dentro do predio (zumbi entrou, ou o predio foi aberto) */
export function acordarDentro(m: Mundo, b: number): void {
  const n = m.moradores[b]
  if (n <= 0) return
  const it = interiorDe(m, b), e = m.e
  m.moradores[b] = 0
  for (let k = 0; k < n; k++) {
    const i = e.criar(T_CIVIL, 0, 0)
    if (i < 0) break
    const nivel = it.F > 0 ? k % it.F : 0 // espalhados pelos andares (o teto fica para a fuga)
    posicionarNoNivel(m, i, b, nivel, k)
    e.estado[i] = C_ABRIGADO; e.alvo[i] = nivel; e.folego[i] = 255
    m.ocCiv[b]++
  }
  // so a contagem do predio; a lista por predio (ocItens) pega os novos no proximo passo. A recontagem
  // inteira (200 mil entidades) a cada predio acordado era 20% do passo com a horda grande.
}

/** zumbi perto da porta: metade foge (sorteado uma vez), quem fica tranca a porta */
export function alarmar(m: Mundo, b: number): void {
  if (m.alarmado[b]) return
  m.alarmado[b] = 1
  let f = 0
  for (let k = 0; k < m.moradores[b]; k++) if (m.rng.f() < 0.5) f++
  m.fugindo[b] = f
  // quem fica tranca a porta: a horda tem que arrombar na rua, onde a tropa ve
  if (m.moradores[b] > f) m.trancaHp[b] = TRANCA_HP
}

/** Operacao Extracao: um morador atende a chamada e sai pela porta (em panico, rumo ao ponto) */
export function sairDeCasa(m: Mundo, b: number): boolean { return sair(m, b, true) }

/** um morador sai pela porta para a rua */
function sair(m: Mundo, b: number, panico: boolean): boolean {
  const g = m.grade, p = g.predios[b], e = m.e
  if (!p.portas.length) return false
  // sai pela porta mais longe do zumbi; com zumbi encostado em todas, espera em casa (porta trancada)
  let c = p.portas[0], pm = -1
  for (const q of p.portas) if (perigoEm(m, q) > pm) { pm = perigoEm(m, q); c = q }
  if (pm <= CAMPO.base + 4) return false
  const i = e.criar(T_CIVIL, g.centroX(c) + m.jitter(m.passo + b) * 0.8, g.centroY(c) + m.jitter(m.passo * 3 + b) * 0.8)
  if (i < 0) return false
  m.moradores[b]--
  e.estado[i] = C_PANICO
  e.folego[i] = panico ? 255 : 140
  e.timer[i] = 3
  m.celDe[i] = c
  return true
}

/**
 * Por passo: um quinto dos predios olha a propria porta (zumbi perto?), e cada soldado na rua
 * olha as portas em volta (evacuar?). Os que decidiram sair saem uns por vez.
 */
export function passoMoradores(m: Mundo): void {
  const g = m.grade, e = m.e, W = g.W, H = g.H, ps = g.predios
  const fase = m.passo % 5
  // 1) zumbi perto da porta: metade foge (decidido uma vez por predio), o resto se tranca
  for (let b = fase; b < ps.length; b += 5) {
    if (m.moradores[b] <= 0) continue
    const p = ps[b]
    let perigo = false
    for (const c of p.portas) if (perigoEm(m, c) <= CAMPO.panico) { perigo = true; break }
    if (perigo && m.fugindo[b] === 0 && !m.alarmado[b]) alarmar(m, b)
  }
  // 2) soldado na rua e zona para onde ir: os predios em volta evacuam
  if (m.zonas.some((z) => !z.caida) && (m.passo & 1) === 0) {
    for (let i = 0; i < e.hi; i++) {
      if (e.tipo[i] !== T_SOLDADO || e.camada[i] >= 0) continue
      const c0 = m.celDe[i]
      if (c0 < 0) continue
      const x0 = c0 % W, y0 = (c0 - x0) / W
      for (let dy = -RAIO_EVACUA; dy <= RAIO_EVACUA; dy++) {
        const y = y0 + dy
        if (y < 0 || y >= H) continue
        for (let dx = -RAIO_EVACUA; dx <= RAIO_EVACUA; dx++) {
          const x = x0 + dx
          if (x < 0 || x >= W) continue
          const b = g.portaDe[y * W + x]
          if (b >= 0 && m.moradores[b] > 0 && m.evacuando[b] === 0 && g.zona[g.cel(ps[b].cx, ps[b].cy)] === 0) m.evacuando[b] = 1
        }
      }
    }
  }
  // 3) comida acabou (fora da zona): o predio inteiro sai em levas atras da zona
  // 4) saida pela porta, uns por vez
  for (let b = fase; b < ps.length; b += 5) {
    if (m.moradores[b] <= 0) continue
    if (m.evacuando[b] === 0 && m.passo >= m.estoqueAte[b] && g.zona[g.cel(ps[b].cx, ps[b].cy)] === 0) m.evacuando[b] = 1
    let n = 0
    while (m.fugindo[b] > 0 && m.moradores[b] > 0 && n < POR_VEZ) { if (!sair(m, b, true)) break; m.fugindo[b]--; n++ }
    while (m.evacuando[b] && m.moradores[b] > 0 && n < POR_VEZ) { if (!sair(m, b, false)) break; n++ }
  }
}

export { CEL }
