import { NO_ARMADILHA, liberado } from './arvore.ts'
import {
  A_C4, A_ESPINHOS, ATRASO_ESPINHOS, DRONE, A_HOLOFOTE, A_MINAS, ARMADILHAS, C4, CEL, CICLO, DT, G_AGUA, G_LIVRE, HP_PONTE, MINA,
  SINALIZADOR, T_CIVIL, T_SOLDADO, T_VAZIO, T_ZUMBI, U_NOITE, VISAO_NOITE,
} from './constantes.ts'
import { FASE_COMBATE, TIME_EXERCITO, type Armadilha, type Mundo } from './mundo.ts'
import { explosao } from './combate.ts'

/*
 * ARMADILHAS, PONTES E LUZ
 *
 *   armadilha   fica em celulas da rua; m.armDe[celula] aponta para ela. O passo so
 *               olha as celulas das armadilhas e os zumbis do hash nelas (nunca
 *               armadilhas x zumbis).
 *   ponte       celulas marcadas na grade (grade.ponte); explosao com dano de
 *               estrutura tira vida dela; a zero volta a ser agua e quem esta em
 *               cima cai. Campos de fluxo e caminhos dos esquadroes se refazem pela
 *               versao da grade.
 *   luz         0 (noite) a 1 (dia), so do passo: deterministico. A noite a tropa
 *               ve VISAO_NOITE do alcance; holofote e sinalizador acendem circulos.
 */

function exercito(m: Mundo, j: number): boolean { return m.timeDe(j) === TIME_EXERCITO }

/** 1 = dia claro, 0 = noite fechada; rampas lineares no entardecer e no amanhecer */
export function luzDoDia(m: Mundo): number {
  const ciclo = CICLO.dia + CICLO.tarde + CICLO.noite + CICLO.manha
  const t = m.segundos() % ciclo
  if (t < CICLO.dia) return 1
  if (t < CICLO.dia + CICLO.tarde) return 1 - (t - CICLO.dia) / CICLO.tarde
  if (t < CICLO.dia + CICLO.tarde + CICLO.noite) return 0
  return (t - CICLO.dia - CICLO.tarde - CICLO.noite) / CICLO.manha
}

/** fracao do alcance que a tropa do jogador enxerga sem luz */
export function visaoSemLuz(m: Mundo, dono: number): number {
  const luz = luzDoDia(m)
  const otica = 1 + 0.2 * (m.jogadores[dono]?.melhorias[U_NOITE] ?? 0)
  return Math.min(1, (VISAO_NOITE + (1 - VISAO_NOITE) * luz) * otica)
}

/** o ponto esta dentro de um holofote ou sinalizador? (poucas luzes: laco direto) */
export function iluminado(m: Mundo, x: number, y: number): boolean {
  for (const l of m.luzes) {
    const dx = x - l.x, dy = y - l.y
    if (dx * dx + dy * dy <= l.r * l.r) return true
  }
  // drone no ar: a varredura tambem e luz
  for (const a of m.aeronaves) {
    if (a.tipo !== 'drone') continue
    const dx = x - a.x, dy = y - a.y
    if (dx * dx + dy * dy <= DRONE.raio * DRONE.raio) return true
  }
  return false
}

export function criarArmadilha(m: Mundo, j: number, tipo: number, x: number, y: number): boolean {
  if (!exercito(m, j)) return false
  const st = ARMADILHAS[tipo]
  if (!st) return false
  if (!liberado(m, j, NO_ARMADILHA[tipo] ?? -1)) { m.msg(j, st.nome + ': libere na árvore'); return false }
  const g = m.grade
  const c0 = m.celulaLivrePerto(x, y, (cc) => g.tipo[cc] === G_LIVRE && m.armDe[cc] < 0, 3)
  if (c0 < 0) { m.msg(j, st.nome + ': toque na rua livre'); return false }
  const cx = g.centroX(c0), cy = g.centroY(c0)
  // o que a armadilha ocupa: espinhos e minas cobrem o raio; C4 e holofote, uma celula
  const celulas: number[] = []
  if (tipo === A_ESPINHOS || tipo === A_MINAS) {
    const rc = Math.ceil(st.raio / CEL), W = g.W
    const x0 = c0 % W, y0 = (c0 - x0) / W
    for (let dy = -rc; dy <= rc; dy++) for (let dx = -rc; dx <= rc; dx++) {
      const nx = x0 + dx, ny = y0 + dy
      if (nx < 0 || ny < 0 || nx >= W || ny >= g.H) continue
      const c = ny * W + nx
      const ex = (dx * CEL), ey = (dy * CEL)
      if (ex * ex + ey * ey > st.raio * st.raio || g.tipo[c] !== G_LIVRE || m.armDe[c] >= 0) continue
      celulas.push(c)
    }
  } else celulas.push(c0)
  if (!celulas.length) return false
  const jog = m.jogadores[j]
  if (jog.dinheiro < st.custo) { m.msg(j, 'Orcamento insuficiente (' + st.custo + ')'); return false }
  jog.dinheiro -= st.custo
  // minas: sete celulas espalhadas de forma fixa pela lista (deterministico, sem rng)
  const minas: number[] = []
  if (tipo === A_MINAS) for (let k = 0; k < st.durabilidade; k++) { const c = celulas[Math.floor((k * celulas.length) / st.durabilidade)]; if (minas.indexOf(c) < 0) minas.push(c) }
  // campo apertado tem menos minas: a carga e o que de fato foi plantado (senao nunca se esgota)
  const a: Armadilha = { id: m.novoId(), tipo, dono: j, x: cx, y: cy, celulas, cargas: tipo === A_MINAS ? minas.length : st.durabilidade, minas, ativa: true }
  // armDe e Int16: indice ate 32 mil armadilhas por partida
  if (m.armadilhas.length >= 32767) { jog.dinheiro += st.custo; return false }
  const idx = m.armadilhas.length
  m.armadilhas.push(a)
  for (const c of celulas) m.armDe[c] = idx
  if (tipo === A_HOLOFOTE) m.luzes.push({ x: cx, y: cy, r: st.raio, ate: -1, dono: j })
  m.versaoEstruturas++
  return true
}

function desativar(m: Mundo, a: Armadilha): void {
  a.ativa = false
  for (const c of a.celulas) if (m.armadilhas[m.armDe[c]] === a) m.armDe[c] = -1
  if (a.tipo === A_HOLOFOTE) m.luzes = m.luzes.filter((l) => !(l.ate < 0 && l.x === a.x && l.y === a.y))
  m.versaoEstruturas++
}

/** C4: explode quando o dono manda (so no surto) */
export function detonar(m: Mundo, j: number, id: number): boolean {
  const a = m.armadilhas.find((k) => k.id === id && k.ativa)
  if (!a || a.dono !== j || a.tipo !== A_C4) return false
  if (m.fase !== FASE_COMBATE) { m.msg(j, 'Detonar so no surto'); return false }
  desativar(m, a)
  const st = ARMADILHAS[A_C4]
  explosao(m, a.x, a.y, st.raio, st.dano, j, C4.estrutura)
  return true
}

/** desmonta armadilha (sem reembolso no surto; metade na preparacao) */
export function desmontar(m: Mundo, j: number, id: number): boolean {
  const a = m.armadilhas.find((k) => k.id === id && k.ativa)
  if (!a || a.dono !== j) return false
  desativar(m, a)
  if (m.fase !== FASE_COMBATE) m.jogadores[j].dinheiro += ARMADILHAS[a.tipo].custo
  return true
}

/** sinalizador: luz no ceu por um tempo */
export function sinalizador(m: Mundo, j: number, x: number, y: number): boolean {
  if (!exercito(m, j)) return false
  const jog = m.jogadores[j]
  if (jog.dinheiro < SINALIZADOR.custo) { m.msg(j, 'Orcamento insuficiente (' + SINALIZADOR.custo + ')'); return false }
  jog.dinheiro -= SINALIZADOR.custo
  m.luzes.push({ x, y, r: SINALIZADOR.raio, ate: m.passo + m.emPassos(SINALIZADOR.duracao), dono: j })
  m.versaoEstruturas++
  return true
}

/** espinhos ferem e atrasam; mina explode no zumbi que pisa; luzes do ceu apagam */
export function passoArmadilhas(m: Mundo): void {
  if (m.luzes.length) {
    const antes = m.luzes.length
    m.luzes = m.luzes.filter((l) => l.ate < 0 || l.ate > m.passo)
    if (m.luzes.length !== antes) m.versaoEstruturas++
  }
  const e = m.e, cab = m.hash.cabeca, prox = m.hash.prox
  for (const a of m.armadilhas) {
    if (!a.ativa) continue
    if (a.tipo === A_ESPINHOS) {
      const st = ARMADILHAS[A_ESPINHOS], dano = Math.round(st.dano * DT)
      for (const c of a.celulas) for (let i = cab[c]; i >= 0; i = prox[i]) {
        if (e.tipo[i] !== T_ZUMBI) continue
        m.ferir(i, dano, a.dono)
        a.cargas -= dano
      }
      if (a.cargas <= 0) desativar(m, a)
    } else if (a.tipo === A_MINAS) {
      for (let k = 0; k < a.minas.length; k++) {
        const c = a.minas[k]
        if (c < 0) continue
        let pisou = false
        const mx = m.grade.centroX(c), my = m.grade.centroY(c), r2 = MINA.raioGatilho * MINA.raioGatilho
        for (let i = cab[c]; i >= 0 && !pisou; i = prox[i]) {
          if (e.tipo[i] !== T_ZUMBI) continue
          const dx = e.x[i] - mx, dy = e.y[i] - my
          if (dx * dx + dy * dy <= r2) pisou = true
        }
        if (!pisou) continue
        a.minas[k] = -1; a.cargas--
        explosao(m, mx, my, MINA.raioExplosao, ARMADILHAS[A_MINAS].dano, a.dono, 0)
      }
      if (a.cargas <= 0) desativar(m, a)
    }
  }
}

/** fator de velocidade do zumbi na celula (espinhos atrasam) */
export function atrasoNaCelula(m: Mundo, c: number): number {
  const k = m.armDe[c]
  return k >= 0 && m.armadilhas[k].tipo === A_ESPINHOS ? ATRASO_ESPINHOS : 1
}

/** dano de estrutura de uma explosao nas pontes do raio (uma vez por ponte) */
export function danificarPontes(m: Mundo, pontes: number[], dano: number): void {
  for (const p of pontes) {
    if (m.ponteHp[p] <= 0) continue
    m.ponteHp[p] = Math.max(0, m.ponteHp[p] - dano)
    if (m.ponteHp[p] <= 0) demolirPonte(m, p)
  }
}

/** a ponte cai: as celulas voltam a ser agua; quem esta em cima na rua morre */
export function demolirPonte(m: Mundo, p: number): void {
  const g = m.grade, e = m.e
  m.ponteHp[p] = 0
  for (let c = 0; c < g.ponte.length; c++) {
    if (g.ponte[c] !== p) continue
    if (g.tipo[c] === G_LIVRE) { g.tipo[c] = G_AGUA; g.mudou(c) }
    const k = m.armDe[c]
    if (k >= 0) desativar(m, m.armadilhas[k])
  }
  for (let i = 0; i < e.hi; i++) {
    const t = e.tipo[i]
    if (t === T_VAZIO || e.camada[i] >= 0) continue
    const c = g.cel(e.x[i], e.y[i])
    if (g.ponte[c] === p && g.tipo[c] === G_AGUA && (t === T_ZUMBI || t === T_CIVIL || t === T_SOLDADO)) m.matar(i, -1)
  }
  if (m.eventos.length < 6000) m.eventos.push(4, g.centroX(g.ponte.indexOf(p)), g.centroY(g.ponte.indexOf(p)), 0)
  for (const jg of m.jogadores) m.msg(jg.id, 'Ponte derrubada: a rota pela agua fechou')
  g.versao++; m.versaoEstruturas++
}

/** celulas das pontes caidas (para o render cobrir de agua) */
export function celulasPontesCaidas(m: Mundo): number[] {
  const g = m.grade, out: number[] = []
  for (let c = 0; c < g.ponte.length; c++) { const p = g.ponte[c]; if (p >= 0 && m.ponteHp[p] <= 0) out.push(c) }
  return out
}

export { HP_PONTE, A_HOLOFOTE }
