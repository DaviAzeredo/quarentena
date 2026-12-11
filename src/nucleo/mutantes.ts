/*
 * MUTANTES NOVOS DA HORDA (comportamento fora do laco quente de passoZumbis)
 *   cuspidor    para e cospe acido no soldado: rua (hash da tropa) ate CUSPE.rua m; sem ninguem na
 *               rua, um soldado de posto no teto ate CUSPE.posto m. Soldado zerado vira zumbi.
 *   escalador   zumbis.ts so pula a barricada e a tranca da porta para ele (entra pela janela)
 *   pustulento  estoura ao morder ou ao morrer na rua. O estouro vai para a fila m.estouros e roda
 *               depois do combate (nada muda entidade no meio de um laco do hash).
 * Nada aqui varre as entidades: o cuspe olha so as celulas em volta e a lista de postos.
 */
import { CEL, CUSPE, ESTOURO, G_MURO, G_PORTAO, T_CIVIL, T_SOLDADO } from './constantes.ts'
import { danificarSegmento } from './estruturas.ts'
import type { Mundo } from './mundo.ts'

/** cuspidor i na celula c: true se cuspiu (o zumbi fica parado ate o proximo cuspe) */
export function cuspir(m: Mundo, i: number, c: number): boolean {
  const e = m.e, g = m.grade, W = g.W, H = g.H, cab = m.hashAlvo.cabeca, prox = m.hashAlvo.prox
  const x = e.x[i], y = e.y[i]
  let alvo = -1, dm = CUSPE.rua * CUSPE.rua
  const rc = Math.ceil(CUSPE.rua / CEL), cx0 = c % W, cy0 = (c - cx0) / W
  for (let cy = Math.max(0, cy0 - rc); cy <= Math.min(H - 1, cy0 + rc); cy++) for (let cx = Math.max(0, cx0 - rc); cx <= Math.min(W - 1, cx0 + rc); cx++) {
    for (let j = cab[cy * W + cx]; j >= 0; j = prox[j]) {
      if (e.tipo[j] !== T_SOLDADO) continue
      const dx = e.x[j] - x, dy = e.y[j] - y, d = dx * dx + dy * dy
      if (d < dm || (d === dm && j < alvo)) { dm = d; alvo = j }
    }
  }
  if (alvo < 0) alvo = soldadoDePosto(m, x, y)
  if (alvo < 0) return false
  if (m.eventos.length < 6000) m.eventos.push(1, x, y, 1.6, e.x[alvo], e.y[alvo], e.z[alvo])
  const hp = e.hp[alvo] - m.danoEm(alvo, CUSPE.dano)
  if (hp <= 0) m.infectar(alvo, e.dono[i]); else e.hp[alvo] = hp
  e.vx[i] = 0; e.vy[i] = 0
  e.timer[i] = m.emPassos(CUSPE.cada)
  return true
}

/** soldado vivo de um posto fixo (predio) a ate CUSPE.posto m; o posto mais perto, o primeiro soldado */
function soldadoDePosto(m: Mundo, x: number, y: number): number {
  const g = m.grade, e = m.e, r2 = CUSPE.posto * CUSPE.posto
  let melhor = -1, dm = r2
  for (const gu of m.guarnicoes) {
    if (!gu.ativa || gu.predio < 0 || gu.movel || !gu.soldados.length) continue
    const p = g.predios[gu.predio], dx = p.cx - x, dy = p.cy - y, d = dx * dx + dy * dy
    if (d > dm) continue
    for (const s of gu.soldados) if (e.tipo[s] === T_SOLDADO) { dm = d; melhor = s; break }
  }
  return melhor
}

/** poe um estouro na fila (pustulento, bolsa acida): roda em passoEstouros */
export function estouro(m: Mundo, x: number, y: number, dono: number, raio = ESTOURO.raio, dano = ESTOURO.dano, infecta = ESTOURO.infecta, estrutura = 0): void {
  m.estouros.push(x, y, dono, raio, dano, infecta, estrutura)
}

/** roda a fila: soldado da rua no raio leva dano (zerado vira zumbi do dono), civil a `infecta` m vira zumbi */
export function passoEstouros(m: Mundo): void {
  const q = m.estouros
  if (!q.length) return
  m.estouros = []
  const e = m.e, g = m.grade, W = g.W, H = g.H, cab = m.hashAlvo.cabeca, prox = m.hashAlvo.prox
  for (let k = 0; k < q.length; k += 7) {
    const x = q[k], y = q[k + 1], dono = q[k + 2], raio = q[k + 3], dano = q[k + 4], inf = q[k + 5], estr = q[k + 6]
    const r2 = raio * raio, i2 = inf * inf, rc = Math.ceil(raio / CEL)
    const cx0 = Math.floor(x / CEL), cy0 = Math.floor(y / CEL)
    const lista: number[] = []
    for (let cy = Math.max(0, cy0 - rc); cy <= Math.min(H - 1, cy0 + rc); cy++) for (let cx = Math.max(0, cx0 - rc); cx <= Math.min(W - 1, cx0 + rc); cx++) {
      for (let j = cab[cy * W + cx]; j >= 0; j = prox[j]) {
        const t = e.tipo[j]
        if ((t !== T_SOLDADO && t !== T_CIVIL) || e.camada[j] >= 0) continue
        const dx = e.x[j] - x, dy = e.y[j] - y, d = dx * dx + dy * dy
        if (t === T_SOLDADO ? d <= r2 : inf > 0 && d <= i2) lista.push(j)
      }
      if (estr > 0) {
        const c = cy * W + cx, ccx = (cx + 0.5) * CEL - x, ccy = (cy + 0.5) * CEL - y
        if (ccx * ccx + ccy * ccy > r2) continue
        const tp = g.tipo[c]
        if (tp === G_MURO || tp === G_PORTAO) danificarSegmento(m, g.seg[c], estr / 6)
        const pd = g.portaDe[c]
        if (pd >= 0 && m.portaHp[pd] > 0) { m.portaHp[pd] = Math.max(0, m.portaHp[pd] - estr); m.versaoEstruturas++ }
        if (pd >= 0 && m.trancaHp[pd] > 0) m.trancaHp[pd] = Math.max(0, m.trancaHp[pd] - estr)
      }
    }
    // o hash e do comeco do passo: a lista primeiro, depois muda (infectar troca o tipo)
    for (const j of lista) {
      if (e.tipo[j] === T_CIVIL) { m.infectar(j, dono); continue }
      if (e.tipo[j] !== T_SOLDADO) continue
      const hp = e.hp[j] - m.danoEm(j, dano)
      if (hp <= 0) m.infectar(j, dono); else e.hp[j] = hp
    }
    if (m.eventos.length < 6000) m.eventos.push(2, x, y, raio)
  }
}
