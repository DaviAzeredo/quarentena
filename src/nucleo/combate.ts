import { destruirArmadilhasH } from './armadilhasHorda.ts'
import { alcanceDe } from './alcance.ts'
import { ferirPredio } from './desabamento.ts'
import { ARV, R1A1, R2, temNo } from './arvore.ts'
import { CEL, DT, PODERES, FOGO_MORTEIRO, G_OBUS, LANTERNA, G_ATIRADOR, G_METRALHADORA, G_MORTEIRO, G_MURO, G_PORTAO, GUARNICOES, M_BAIACU, M_ESTALADOR, NIVEL, S_POSTO, T_CIVIL, T_SOLDADO, T_VAZIO, T_ZUMBI, U_DANO, Z_EMBOSCADA } from './constantes.ts'
import type { Mundo } from './mundo.ts'
import { danificarSegmento } from './estruturas.ts'
import { danificarPontes, iluminado, visaoSemLuz } from './armadilhas.ts'
import { Q_ABRIGANDO, Q_RECUANDO } from './esquadroes.ts'
import { naNevoa } from './poderes.ts'

/** Evento para o render (nao entra na assinatura): 1 tiro, 2 explosao, 3 infeccao, 4 rompimento */
export function eventoTiro(m: Mundo, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void {
  if (m.eventos.length < 6000) m.eventos.push(1, x0, y0, z0, x1, y1, z1)
}

/**
 * Explosao na rua: tudo no raio morre ou sofre dano (civis inclusive: dano colateral).
 * estrutura > 0: dano em muro, portao, barricada de porta e em quem esta no teto.
 */
export function explosao(m: Mundo, x: number, y: number, raio: number, dano: number, dono: number, estrutura: number, desaba = false): void {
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
  // vida dos predios atingidos (com Demolicao ou no ataque pesado, desabam a zero)
  for (const p of predios) ferirPredio(m, p, estrutura, dono, desaba)
  // casulo e bolsa da horda no raio: destruidos
  if (m.armadilhasH.length) destruirArmadilhasH(m, x, y, raio)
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
  const vis2 = rVis * rVis, temNevoa = m.nevoas.length > 0, nev2 = PODERES.nevoa.tiro * PODERES.nevoa.tiro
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
          if (e.tipo[i] !== T_ZUMBI || escondido(m, i)) continue
          const ddx = e.x[i] - x, ddy = e.y[i] - y, d2 = ddx * ddx + ddy * ddy
          if (temNevoa && d2 > nev2 && naNevoa(m, e.x[i], e.y[i])) continue
          if (d2 < dm && d2 <= max2 && d2 >= min2 && (d2 <= vis2 || iluminado(m, e.x[i], e.y[i]))) { dm = d2; melhor = i }
        }
      }
    }
    if (melhor >= 0 && (r * CEL) * (r * CEL) > dm) break
  }
  return melhor
}

/** estalador na emboscada que ninguem achou ainda: invisivel para a tropa (nao se atira no que nao se ve) */
export function escondido(m: Mundo, i: number): boolean {
  return m.e.sub[i] === M_ESTALADOR && m.e.estado[i] === Z_EMBOSCADA && m.e.folego[i] === 0
}

/** peso do sniper por mutacao: o tiro caro (400) vale mais no tanque e no emboscador que no comum */
export const PESO_SNIPER = [1, 25, 4, 9] // comum, baiacu, corredor, estalador revelado

/**
 * Escolha de alvo dos postos fixos (varre o alcance inteiro, nao so o mais perto):
 * - sniper: menor distancia^2 / peso -> baiacu, estalador revelado e corredor antes do comum
 * - morteiro: o zumbi no bloco de 12 m mais cheio, sem civil nem soldado no raio da granada
 */
/**
 * Obus: o bloco de 12 m mais cheio de zumbis na rua do mapa inteiro (fora da zona cega), sem civil
 * nem soldado no raio. De dia o teto e a rua sao vistos do alto; a noite so o que esta iluminado.
 */
function alvoObus(m: Mundo, x: number, y: number, rMin: number, area: number, noite: boolean): number {
  const g = m.grade, W = g.W, e = m.e, cab = m.hash.cabeca, prox = m.hash.prox
  const dens = m.densidadeZumbis(), bw = Math.ceil(W / 4), bh = Math.ceil(g.H / 4), min2 = rMin * rMin
  let melhor = -1, nota = 2
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    const d = dens[by * bw + bx]
    if (d < nota) continue
    const px = (bx * 4 + 2) * CEL - x, py = (by * 4 + 2) * CEL - y
    if (px * px + py * py < min2) continue
    // um zumbi visivel do bloco
    let z = -1
    for (let cy = by * 4; cy < by * 4 + 4 && z < 0; cy++) for (let cx = bx * 4; cx < bx * 4 + 4 && z < 0; cx++) {
      if (cx >= W || cy >= g.H) continue
      for (let i = cab[cy * W + cx]; i >= 0; i = prox[i]) if (e.tipo[i] === T_ZUMBI && !escondido(m, i) && !(m.nevoas.length && naNevoa(m, e.x[i], e.y[i]))) { z = i; break }
    }
    if (z < 0 || (noite && !iluminado(m, e.x[z], e.y[z])) || gentePerto(m, e.x[z], e.y[z], area)) continue
    nota = d + 1; melhor = z
  }
  return melhor
}

function alvoDoPosto(m: Mundo, tipo: number, x: number, y: number, rMin: number, rMax: number, rVis: number, area: number): number {
  if (tipo === G_OBUS) return alvoObus(m, x, y, rMin, area, rVis < rMax)
  if (rVis < rMax && !m.luzes.length && !m.aeronaves.some((a) => a.tipo === 'drone')) rMax = rVis
  const g = m.grade, W = g.W, H = g.H, e = m.e, cab = m.hash.cabeca, prox = m.hash.prox
  const c0x = Math.floor(x / CEL), c0y = Math.floor(y / CEL), rc = Math.ceil(rMax / CEL)
  const max2 = rMax * rMax, min2 = rMin * rMin, vis2 = rVis * rVis
  const temNevoa = m.nevoas.length > 0, nev2 = PODERES.nevoa.tiro * PODERES.nevoa.tiro
  const dens = tipo === G_MORTEIRO ? m.densidadeZumbis() : null, bw = Math.ceil(W / 4)
  let melhor = -1, nota = Infinity
  for (let cy = Math.max(0, c0y - rc); cy <= Math.min(H - 1, c0y + rc); cy++)
    for (let cx = Math.max(0, c0x - rc); cx <= Math.min(W - 1, c0x + rc); cx++) {
      const c = cy * W + cx
      if (cab[c] < 0) continue
      for (let i = cab[c]; i >= 0; i = prox[i]) {
        if (e.tipo[i] !== T_ZUMBI || escondido(m, i)) continue
        const dx = e.x[i] - x, dy = e.y[i] - y, d2 = dx * dx + dy * dy
        if (d2 > max2 || d2 < min2) continue
        if (temNevoa && d2 > nev2 && naNevoa(m, e.x[i], e.y[i])) continue
        // nota menor e melhor
        const v = dens ? -dens[(cy >> 2) * bw + (cx >> 2)] * 1e7 + d2 : d2 / PESO_SNIPER[e.sub[i]]
        if (v >= nota) continue
        if (d2 > vis2 && !iluminado(m, e.x[i], e.y[i])) continue
        if (dens && gentePerto(m, e.x[i], e.y[i], area)) continue
        nota = v; melhor = i
      }
    }
  return melhor
}

/** civil ou soldado na rua no raio da explosao */
export function gentePerto(m: Mundo, x: number, y: number, r: number): boolean {
  const g = m.grade, W = g.W, H = g.H, e = m.e, cab = m.hashAlvo.cabeca, prox = m.hashAlvo.prox
  const c0x = Math.floor(x / CEL), c0y = Math.floor(y / CEL), rc = Math.ceil(r / CEL), r2 = r * r
  for (let cy = Math.max(0, c0y - rc); cy <= Math.min(H - 1, c0y + rc); cy++)
    for (let cx = Math.max(0, c0x - rc); cx <= Math.min(W - 1, c0x + rc); cx++)
      for (let i = cab[cy * W + cx]; i >= 0; i = prox[i]) {
        const t = e.tipo[i]
        if (t !== T_CIVIL && t !== T_SOLDADO) continue
        const dx = e.x[i] - x, dy = e.y[i] - y
        if (dx * dx + dy * dy <= r2) return true
      }
  return false
}

/** zumbi dentro do proprio predio, perto do andar do soldado (defesa da escada) */
function ameacaInterna(m: Mundo, i: number): number {
  const e = m.e, b = e.camada[i]
  const a = m.ocInicio[b], z = m.ocInicio[b + 1]
  let melhor = -1, dm = 256 // 16 m: pega o andar inteiro de um predio comum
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
    const st = gu.apc ? GUARNICOES[G_METRALHADORA] : GUARNICOES[gu.tipo]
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
    const tiros0 = gu.tiros
    // esquadrao correndo (recuo, indo para o predio) nao atira na rua: quem corre nao mira
    const correndo = gu.movel && (gu.modo === Q_RECUANDO || gu.modo === Q_ABRIGANDO)
    for (const i of gu.soldados) {
      if (e.tipo[i] !== T_SOLDADO) continue
      if (correndo && e.camada[i] < 0) { e.mira[i] = -1; continue }
      // postado (janela, teto, rua) atira em tudo; andando dentro do predio (recuando, retomando, na
      // escada) atira so no zumbi do proprio predio: segurar invasao e retomar exige atirar em movimento
      const postado = e.estado[i] === S_POSTO && e.degrau[i] === 0
      if (!postado && e.camada[i] < 0) continue
      // cadencia: acumula tiros por passo (metralhadora da varios tiros em 0,4 s)
      if (e.timer[i] > 0) { e.timer[i]--; continue }
      e.passo[i] += st.cadencia * NIVEL.cadencia[nv] * DT
      if (e.passo[i] < 1) continue
      if (gu.municao <= 0) break
      // 0) ordem de fogo do morteiro: bate o ponto mandado (ponte, barricada, muro)
      if (gu.fogo > 0 && pr && postado) {
        gu.fogo--; gu.municao--; e.passo[i] -= 1
        eventoTiro(m, e.x[i], e.y[i], e.z[i] + 1.2, gu.fx, gu.fy, 0)
        m.granadas.push({ x: gu.fx, y: gu.fy, t: m.passo + m.emPassos(2), dano, raio: st.area, dono: gu.dono, estrutura: FOGO_MORTEIRO.estrutura, de: gu })
        if (gu.municao <= 0) { gu.recarga = 0; break }
        continue
      }
      // 1) ameaca dentro do predio
      let alvo = ameacaInterna(m, i)
      let interno = alvo >= 0
      if (!interno && postado) {
        const alc = alcanceDe(gu.tipo, e.z[i], gu.nivel, gu.predio >= 0 && temNo(m, gu.dono, R1A1) ? m.grade.predios[gu.predio].area : 0)
        const mi = e.mira[i]
        // Visao Noturna (arvore R2): 40% mais longe no escuro
        const vis = visao < 1 ? Math.max(alc * visao * (temNo(m, gu.dono, R2) ? ARV.visaoNoturna : 1), LANTERNA) : Infinity
        // sniper e morteiro escolhem de novo a cada tiro (prioridade e aglomerado mudam; o sniper so
        // segura um baiacu); torreta e infantaria seguram a mira, mas a torreta revarre a cada 4 passos
        // (pega quem chegou mais perto)
        const posto = gu.tipo === G_ATIRADOR || gu.tipo === G_MORTEIRO || gu.tipo === G_OBUS
        const segura = gu.tipo === G_ATIRADOR && mi >= 0 && e.tipo[mi] === T_ZUMBI && e.sub[mi] === M_BAIACU && e.camada[mi] < 0
        let varreu = false
        if (posto && !segura) { alvo = alvoDoPosto(m, gu.tipo, e.x[i], e.y[i], st.alcanceMin, alc, vis, st.area); varreu = true }
        else if (mi >= 0 && e.tipo[mi] === T_ZUMBI && e.camada[mi] < 0 && !(gu.tipo === G_METRALHADORA && ((i + m.passo) & 3) === 0)) {
          const dx = e.x[mi] - e.x[i], dy = e.y[mi] - e.y[i], d2 = dx * dx + dy * dy
          const vis = visao < 1 ? Math.max(alc * visao, LANTERNA) : alc
          if (d2 <= alc * alc && d2 >= st.alcanceMin * st.alcanceMin && (d2 <= vis * vis || iluminado(m, e.x[mi], e.y[mi]))) alvo = mi
        }
        // a noite so enxerga parte do alcance, menos onde ha luz
        if (alvo < 0 && !varreu) alvo = posto ? alvoDoPosto(m, gu.tipo, e.x[i], e.y[i], st.alcanceMin, alc, vis, st.area) : procurarAlvo(m, e.x[i], e.y[i], st.alcanceMin, alc, vis)
      }
      // obus sem alvo: a busca varre o mapa inteiro (blocos de 12 m); espera 4 s para tentar de novo
      if (alvo < 0) { e.timer[i] = gu.tipo === G_OBUS ? 10 : 2; e.mira[i] = -1; e.passo[i] = 1; continue }
      e.mira[i] = alvo
      let tiros = Math.min(Math.floor(e.passo[i]), gu.municao)
      e.passo[i] -= tiros
      while (tiros-- > 0 && e.tipo[alvo] === T_ZUMBI) {
      gu.municao--; gu.tiros++
      eventoTiro(m, e.x[i], e.y[i], e.z[i] + 1.2, e.x[alvo], e.y[alvo], e.z[alvo] + 0.8)
      if (st.area > 0 && !interno) {
        m.granadas.push({ x: e.x[alvo], y: e.y[alvo], t: m.passo + m.emPassos(gu.tipo === G_OBUS ? 4 : 2), dano, raio: st.area, dono: gu.dono, estrutura: 0, de: gu })
      } else if (rng.f() < (interno ? Math.min(0.95, st.acerto + 0.3) : visao < 1 && !iluminado(m, e.x[alvo], e.y[alvo]) ? st.acerto * visao : st.acerto)) {
        // a noite, fora da luz (holofote, sinalizador, drone), so a lanterna: a mira erra mais
        m.ferir(alvo, dano, gu.dono)
        if (e.tipo[alvo] !== T_ZUMBI) { e.mira[i] = -1; gu.abates++ }
      }
      }
      if (gu.municao <= 0) { gu.recarga = 0; break }
    }
    // barulho: a horda por perto ouve o tiro (porta do predio do posto, ou onde o esquadrao esta)
    if (gu.tiros > tiros0 && m.ruidoFontes.length < 256) {
      let c = pr && pr.portas.length ? pr.portas[0] : -1
      if (c < 0) for (const i of gu.soldados) if (e.camada[i] < 0 && m.celDe[i] >= 0) { c = m.celDe[i]; break }
      if (c >= 0) m.ruidoFontes.push(c)
    }
  }
  // granadas de morteiro
  if (m.granadas.length) {
    const resto = []
    for (const gr of m.granadas) {
      if (gr.t <= m.passo) {
        const antes = m.zumbisMortos
        explosao(m, gr.x, gr.y, gr.raio, gr.dano, gr.dono, gr.estrutura)
        if (gr.de) gr.de.abates += m.zumbisMortos - antes
      }
      else resto.push(gr)
    }
    m.granadas = resto
  }
}
