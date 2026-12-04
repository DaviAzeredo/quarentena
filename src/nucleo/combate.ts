import { CEL, G_MURO, G_PORTAO, GUARNICOES, PE_DIREITO, S_POSTO, T_SOLDADO, T_VAZIO, T_ZUMBI } from './constantes.ts'
import type { Mundo } from './mundo.ts'
import { danificarSegmento } from './estruturas.ts'

/** Evento para o render (nao entra na assinatura): 1 tiro, 2 explosao, 3 infeccao, 4 rompimento */
export function eventoTiro(m: Mundo, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void {
  if (m.eventos.length < 6000) m.eventos.push(1, x0, y0, z0, x1, y1, z1)
}

/**
 * Explosao na rua: tudo no raio morre ou sofre dano (civis inclusive: dano colateral).
 * estrutura > 0: dano em muro, portao, barricada de porta e em quem esta no teto.
 */
export function explosao(m: Mundo, x: number, y: number, raio: number, dano: number, dono: number, estrutura: number): void {
  const g = m.grade, W = g.W, H = g.H, e = m.e
  const r2 = raio * raio
  const c0x = Math.floor(x / CEL), c0y = Math.floor(y / CEL), rc = Math.ceil(raio / CEL)
  const predios: number[] = []
  for (let cy = c0y - rc; cy <= c0y + rc; cy++) {
    if (cy < 0 || cy >= H) continue
    for (let cx = c0x - rc; cx <= c0x + rc; cx++) {
      if (cx < 0 || cx >= W) continue
      const c = cy * W + cx
      for (const h of [m.hash, m.hashAlvo]) for (let k = h.inicio[c]; k < h.inicio[c + 1]; k++) {
        const i = h.itens[k]
        if (e.tipo[i] === T_VAZIO || e.camada[i] >= 0) continue
        const dx = e.x[i] - x, dy = e.y[i] - y
        if (dx * dx + dy * dy <= r2) m.ferir(i, dano, dono)
      }
      if (estrutura > 0) {
        const ccx = (cx + 0.5) * CEL - x, ccy = (cy + 0.5) * CEL - y
        if (ccx * ccx + ccy * ccy > r2) continue
        const t = g.tipo[c]
        if (t === G_MURO || t === G_PORTAO) danificarSegmento(m, g.seg[c], estrutura / 6)
        const p = g.predio[c]
        if (p >= 0 && predios.indexOf(p) < 0) predios.push(p)
        const pd = g.portaDe[c]
        if (pd >= 0 && m.portaHp[pd] > 0) { m.portaHp[pd] = Math.max(0, m.portaHp[pd] - estrutura); m.versaoEstruturas++ }
      }
    }
  }
  // teto dos predios atingidos
  for (const p of predios) {
    const a = m.ocInicio[p], b = m.ocInicio[p + 1], F = g.predios[p].andares
    for (let k = a; k < b; k++) {
      const i = m.ocItens[k]
      if (e.tipo[i] !== T_VAZIO && e.camada[i] === p && e.andar[i] === F && e.degrau[i] === 0) m.ferir(i, dano, dono)
    }
  }
  if (m.eventos.length < 6000) m.eventos.push(2, x, y, raio)
}

/** zumbi mais proximo na rua dentro de [rMin, rMax] a partir de (x,y): espiral no hash */
function procurarAlvo(m: Mundo, x: number, y: number, rMin: number, rMax: number): number {
  const g = m.grade, W = g.W, H = g.H, e = m.e, ini = m.hash.inicio, itens = m.hash.itens
  const c0x = Math.floor(x / CEL), c0y = Math.floor(y / CEL), rc = Math.ceil(rMax / CEL)
  const max2 = rMax * rMax, min2 = rMin * rMin
  let melhor = -1, dm = Infinity
  for (let r = 0; r <= rc; r++) {
    for (let dy = -r; dy <= r; dy++) {
      const cy = c0y + dy
      if (cy < 0 || cy >= H) continue
      const passo = dy === -r || dy === r ? 1 : 2 * r
      for (let dx = -r; dx <= r; dx += passo || 1) {
        const cx = c0x + dx
        if (cx < 0 || cx >= W) continue
        const c = cy * W + cx
        for (let k = ini[c]; k < ini[c + 1]; k++) {
          const i = itens[k]
          if (e.tipo[i] !== T_ZUMBI) continue
          const ddx = e.x[i] - x, ddy = e.y[i] - y, d2 = ddx * ddx + ddy * ddy
          if (d2 < dm && d2 <= max2 && d2 >= min2) { dm = d2; melhor = i }
        }
      }
    }
    if (melhor >= 0 && (r * CEL) * (r * CEL) > dm) break
  }
  return melhor
}

/** zumbi dentro do proprio predio, perto do andar do soldado (defesa da escada) */
function ameacaInterna(m: Mundo, i: number): number {
  const e = m.e, b = e.camada[i]
  const a = m.ocInicio[b], z = m.ocInicio[b + 1]
  let melhor = -1, dm = 144
  for (let k = a; k < z; k++) {
    const j = m.ocItens[k]
    if (e.tipo[j] !== T_ZUMBI) continue
    const dx = e.x[j] - e.x[i], dy = e.y[j] - e.y[i], dz = e.z[j] - e.z[i]
    const d = dx * dx + dy * dy + dz * dz
    if (d < dm) { dm = d; melhor = j }
  }
  return melhor
}

export function passoCombate(m: Mundo): void {
  const e = m.e, g = m.grade, rng = m.rng
  for (const gu of m.guarnicoes) {
    if (!gu.ativa) continue
    const st = GUARNICOES[gu.tipo]
    const pr = g.predios[gu.predio]
    const emZona = g.zona[g.cel(pr.cx, pr.cy)] > 0
    if (gu.municao <= 0) {
      if (gu.recarga > 0) { gu.recarga--; if (gu.recarga === 0) { if (emZona) gu.municao = st.pente; else if (gu.pentes > 0) { gu.pentes--; gu.municao = st.pente } } }
      else if (emZona || gu.pentes > 0) gu.recarga = m.emPassos(st.recarga)
      continue
    }
    for (const i of gu.soldados) {
      if (e.tipo[i] !== T_SOLDADO || e.estado[i] !== S_POSTO) continue
      if (e.timer[i] > 0) { e.timer[i]--; continue }
      if (gu.municao <= 0) break
      // 1) ameaca dentro do predio
      let alvo = ameacaInterna(m, i)
      let interno = alvo >= 0
      if (!interno) {
        const z = gu.andar * PE_DIREITO + 1.5
        const alc = st.alcanceBase + st.alcancePorM * z
        const mi = e.mira[i]
        if (mi >= 0 && e.tipo[mi] === T_ZUMBI && e.camada[mi] < 0) {
          const dx = e.x[mi] - e.x[i], dy = e.y[mi] - e.y[i], d2 = dx * dx + dy * dy
          if (d2 <= alc * alc && d2 >= st.alcanceMin * st.alcanceMin) alvo = mi
        }
        if (alvo < 0) alvo = procurarAlvo(m, e.x[i], e.y[i], st.alcanceMin, alc)
      }
      if (alvo < 0) { e.timer[i] = 8; e.mira[i] = -1; continue }
      e.mira[i] = alvo
      gu.municao--
      e.timer[i] = Math.max(1, Math.round(10 / st.cadencia)) + (rng.f() < 0.3 ? 1 : 0)
      eventoTiro(m, e.x[i], e.y[i], e.z[i] + 1.2, e.x[alvo], e.y[alvo], e.z[alvo] + 0.8)
      if (st.area > 0 && !interno) {
        m.granadas.push({ x: e.x[alvo], y: e.y[alvo], t: m.passo + 18, dano: st.dano, raio: st.area, dono: gu.dono })
      } else if (rng.f() < (interno ? Math.min(0.95, st.acerto + 0.3) : st.acerto)) {
        m.ferir(alvo, st.dano, gu.dono)
        if (e.tipo[alvo] !== T_ZUMBI) e.mira[i] = -1
      }
      if (gu.municao <= 0) { gu.recarga = 0; break }
    }
  }
  // granadas de morteiro
  if (m.granadas.length) {
    const resto = []
    for (const gr of m.granadas) {
      if (gr.t <= m.passo) explosao(m, gr.x, gr.y, gr.raio, gr.dano, gr.dono, 0)
      else resto.push(gr)
    }
    m.granadas = resto
  }
}
