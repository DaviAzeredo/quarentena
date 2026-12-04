import { CEL, DT, FOGO_MORTEIRO, LANTERNA, G_MURO, G_PORTAO, GUARNICOES, NIVEL, S_POSTO, T_SOLDADO, T_VAZIO, T_ZUMBI, U_DANO } from './constantes.ts'
import type { Mundo } from './mundo.ts'
import { danificarSegmento } from './estruturas.ts'
import { danificarPontes, iluminado, visaoSemLuz } from './armadilhas.ts'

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
  const predios: number[] = [], pontes: number[] = []
  for (let cy = c0y - rc; cy <= c0y + rc; cy++) {
    if (cy < 0 || cy >= H) continue
    for (let cx = c0x - rc; cx <= c0x + rc; cx++) {
      if (cx < 0 || cx >= W) continue
      const c = cy * W + cx
      for (let lista = 0; lista < 2; lista++) for (let i = (lista ? m.hashAlvo : m.hash).cabeca[c], px = (lista ? m.hashAlvo : m.hash).prox; i >= 0; i = px[i]) {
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
        const pt = g.ponte[c]
        if (pt >= 0 && pontes.indexOf(pt) < 0) pontes.push(pt)
        const pd = g.portaDe[c]
        if (pd >= 0 && m.portaHp[pd] > 0) { m.portaHp[pd] = Math.max(0, m.portaHp[pd] - estrutura); m.versaoEstruturas++ }
      }
    }
  }
  if (pontes.length) danificarPontes(m, pontes, estrutura)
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

/**
 * zumbi mais proximo na rua dentro de [rMin, rMax] a partir de (x,y): espiral no hash.
 * rVis: alem disto (a noite) so vale alvo iluminado por holofote ou sinalizador.
 */
function procurarAlvo(m: Mundo, x: number, y: number, rMin: number, rMax: number, rVis = Infinity): number {
  // sem luz nenhuma (holofote, sinalizador ou drone) nao adianta procurar alem do que se ve
  if (rVis < rMax && !m.luzes.length && !m.aeronaves.some((a) => a.tipo === 'drone')) rMax = rVis
  const vis2 = rVis * rVis
  const g = m.grade, W = g.W, H = g.H, e = m.e, cab = m.hash.cabeca, prox = m.hash.prox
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
        for (let i = cab[c]; i >= 0; i = prox[i]) {
          
          if (e.tipo[i] !== T_ZUMBI) continue
          const ddx = e.x[i] - x, ddy = e.y[i] - y, d2 = ddx * ddx + ddy * ddy
          if (d2 < dm && d2 <= max2 && d2 >= min2 && (d2 <= vis2 || iluminado(m, e.x[i], e.y[i]))) { dm = d2; melhor = i }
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
    const pr = gu.predio >= 0 ? g.predios[gu.predio] : null
    // municao infinita: predio (ou o esquadrao, na rua) dentro de zona segura
    const emZona = pr ? g.zona[g.cel(pr.cx, pr.cy)] > 0 : g.zona[g.cel(gu.ax, gu.ay)] > 0
    // nivel e melhoria: o mesmo tiro, mais forte
    const nv = gu.nivel - 1
    const pente = Math.round(st.pente * NIVEL.pente[nv])
    const dano = Math.round(st.dano * NIVEL.dano[nv] * (1 + 0.12 * (m.jogadores[gu.dono]?.melhorias[U_DANO] ?? 0)))
    if (gu.municao <= 0) {
      if (gu.recarga > 0) { gu.recarga--; if (gu.recarga === 0) { if (emZona) gu.municao = pente; else if (gu.pentes > 0) { gu.pentes--; gu.municao = pente } } }
      else if (emZona || gu.pentes > 0) gu.recarga = m.emPassos(st.recarga)
      continue
    }
    const visao = visaoSemLuz(m, gu.dono)
    for (const i of gu.soldados) {
      if (e.tipo[i] !== T_SOLDADO || e.estado[i] !== S_POSTO || e.degrau[i] > 0) continue
      // cadencia: acumula tiros por passo (metralhadora da varios tiros em 0,4 s)
      if (e.timer[i] > 0) { e.timer[i]--; continue }
      e.passo[i] += st.cadencia * NIVEL.cadencia[nv] * DT
      if (e.passo[i] < 1) continue
      if (gu.municao <= 0) break
      // 0) ordem de fogo do morteiro: bate o ponto mandado (ponte, barricada, muro)
      if (gu.fogo > 0 && pr) {
        gu.fogo--; gu.municao--; e.passo[i] -= 1
        eventoTiro(m, e.x[i], e.y[i], e.z[i] + 1.2, gu.fx, gu.fy, 0)
        m.granadas.push({ x: gu.fx, y: gu.fy, t: m.passo + m.emPassos(2), dano, raio: st.area, dono: gu.dono, estrutura: FOGO_MORTEIRO.estrutura })
        if (gu.municao <= 0) { gu.recarga = 0; break }
        continue
      }
      // 1) ameaca dentro do predio
      let alvo = ameacaInterna(m, i)
      let interno = alvo >= 0
      if (!interno) {
        const z = e.z[i] + 1.5
        const alc = (st.alcanceBase + st.alcancePorM * z) * NIVEL.alcance[nv]
        const mi = e.mira[i]
        if (mi >= 0 && e.tipo[mi] === T_ZUMBI && e.camada[mi] < 0) {
          const dx = e.x[mi] - e.x[i], dy = e.y[mi] - e.y[i], d2 = dx * dx + dy * dy
          const vis = visao < 1 ? Math.max(alc * visao, LANTERNA) : alc
          if (d2 <= alc * alc && d2 >= st.alcanceMin * st.alcanceMin && (d2 <= vis * vis || iluminado(m, e.x[mi], e.y[mi]))) alvo = mi
        }
        // a noite so enxerga parte do alcance, menos onde ha luz
        if (alvo < 0) alvo = procurarAlvo(m, e.x[i], e.y[i], st.alcanceMin, alc, visao < 1 ? Math.max(alc * visao, LANTERNA) : Infinity)
      }
      if (alvo < 0) { e.timer[i] = 2; e.mira[i] = -1; e.passo[i] = 1; continue }
      e.mira[i] = alvo
      let tiros = Math.min(Math.floor(e.passo[i]), gu.municao)
      e.passo[i] -= tiros
      while (tiros-- > 0 && e.tipo[alvo] === T_ZUMBI) {
      gu.municao--
      eventoTiro(m, e.x[i], e.y[i], e.z[i] + 1.2, e.x[alvo], e.y[alvo], e.z[alvo] + 0.8)
      if (st.area > 0 && !interno) {
        m.granadas.push({ x: e.x[alvo], y: e.y[alvo], t: m.passo + m.emPassos(2), dano, raio: st.area, dono: gu.dono, estrutura: 0 })
      } else if (rng.f() < (interno ? Math.min(0.95, st.acerto + 0.3) : st.acerto)) {
        m.ferir(alvo, dano, gu.dono)
        if (e.tipo[alvo] !== T_ZUMBI) e.mira[i] = -1
      }
      }
      if (gu.municao <= 0) { gu.recarga = 0; break }
    }
  }
  // granadas de morteiro
  if (m.granadas.length) {
    const resto = []
    for (const gr of m.granadas) {
      if (gr.t <= m.passo) explosao(m, gr.x, gr.y, gr.raio, gr.dano, gr.dono, gr.estrutura)
      else resto.push(gr)
    }
    m.granadas = resto
  }
}
