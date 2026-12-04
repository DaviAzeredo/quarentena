import { CAMPO, DT, G_MURO, G_PORTAO, INF, MUTACOES, T_CIVIL, T_SOLDADO, T_ZUMBI, Z_CACANDO, Z_CERCO, Z_CONVOCADO, Z_VAGANDO } from './constantes.ts'
import { descer } from './campo.ts'
import { PASSA_ZUMBI, type Mundo } from './mundo.ts'
import { entrarPredio } from './predios.ts'
import { danificarSegmento } from './estruturas.ts'

const DANO_SOLDADO = 25

/** zumbis na rua */
export function passoZumbis(m: Mundo): void {
  const e = m.e, g = m.grade, W = g.W, H = g.H, rng = m.rng
  const ini = m.hashAlvo.inicio, itens = m.hashAlvo.itens
  for (const z of m.zonas) z.zumbisDentro = 0
  for (let i = 0; i < e.hi; i++) {
    if (e.tipo[i] !== T_ZUMBI || e.camada[i] >= 0) continue
    const c = m.celDe[i]
    const zn = g.zona[c]
    if (zn > 0) m.zonas[zn - 1].zumbisDentro++
    if (e.timer[i] > 0) { e.timer[i]--; continue }
    const st = MUTACOES[e.sub[i]]
    const vel = st.vel

    if (e.estado[i] === Z_CONVOCADO) {
      const gr = m.gritos.find((gg) => gg.ate > m.passo && gg.dono === e.alvo[i])
      if (!gr || gr.campo[c] === INF || gr.campo[c] === 0) e.estado[i] = Z_CACANDO
      else {
        const n = descer(gr.campo, W, H, g.tipo, PASSA_ZUMBI, c)
        if (n >= 0) { m.moverParaCelula(i, n, vel * 1.5, PASSA_ZUMBI); continue }
        e.estado[i] = Z_CACANDO
      }
    }

    const a = m.alvoZ[c]
    // LOD: quem esta longe de tudo so decide de vez em quando e segue a velocidade guardada
    const fase = (i + m.passo)
    if (a > 8) {
      const est = e.estado[i]
      const cada = a <= CAMPO.visao ? 1 : est === Z_CERCO ? 7 : 3
      if ((fase & cada) !== 0) { if (est !== Z_CERCO && (e.vx[i] !== 0 || e.vy[i] !== 0)) m.integrar(i, PASSA_ZUMBI); continue }
    }
    if (a <= CAMPO.visao) {
      e.estado[i] = Z_CACANDO
      const pd = g.portaDe[c]
      if (pd >= 0 && m.ocCiv[pd] + m.ocSold[pd] > 0 && a <= 2) {
        if (m.portaHp[pd] > 0) { atacarPorta(m, i, pd, st.danoMuro); continue }
        entrarPredio(m, i, pd)
        continue
      }
      if (a <= 8) {
        // alvo perto: procura no hash 3x3
        const cx = c % W, cy = (c - cx) / W
        let melhor = -1, dm = 1e9
        for (let dy = -1; dy <= 1; dy++) {
          const ny = cy + dy
          if (ny < 0 || ny >= H) continue
          for (let dx = -1; dx <= 1; dx++) {
            const nx = cx + dx
            if (nx < 0 || nx >= W) continue
            const n = ny * W + nx
            for (let k = ini[n]; k < ini[n + 1]; k++) {
              const j = itens[k], t = e.tipo[j]
              if (t !== T_CIVIL && t !== T_SOLDADO) continue
              const ddx = e.x[j] - e.x[i], ddy = e.y[j] - e.y[i], d2 = ddx * ddx + ddy * ddy
              if (d2 < dm) { dm = d2; melhor = j }
            }
          }
        }
        if (melhor >= 0) {
          if (dm < 0.81) {
            if (e.tipo[melhor] === T_CIVIL) m.infectar(melhor, e.dono[i])
            else { const hp = e.hp[melhor] - DANO_SOLDADO; if (hp <= 0) m.infectar(melhor, e.dono[i]); else e.hp[melhor] = hp; e.timer[i] = 8 }
            continue
          }
          m.mover(i, e.x[melhor] - e.x[i], e.y[melhor] - e.y[i], vel, PASSA_ZUMBI)
          continue
        }
      }
      const n = descer(m.alvoZ, W, H, g.tipo, PASSA_ZUMBI, c)
      if (n >= 0) { m.moverParaCelula(i, n, vel, PASSA_ZUMBI); continue }
    }

    if (m.temAtrator && m.atrator[c] !== INF) {
      if (m.atrator[c] === 0) {
        // cerco: so decide a cada 4 passos, com dano x4
        // cerco: decide a cada 8 passos (LOD acima), dano x8
        e.estado[i] = Z_CERCO
        e.vx[i] = 0; e.vy[i] = 0
        const pd = g.portaDe[c]
        if (pd >= 0 && m.ocCiv[pd] + m.ocSold[pd] > 0) {
          if (m.portaHp[pd] > 0) atacarPorta(m, i, pd, st.danoMuro * 8)
          else entrarPredio(m, i, pd)
          continue
        }
        const cx = c % W, cy = (c - cx) / W
        let bateu = false
        for (let dy = -1; dy <= 1 && !bateu; dy++) for (let dx = -1; dx <= 1; dx++) {
          const nx = cx + dx, ny = cy + dy
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue
          const n = ny * W + nx, t = g.tipo[n]
          if (t === G_MURO || t === G_PORTAO) { danificarSegmento(m, g.seg[n], st.danoMuro * DT * 8); bateu = true; break }
        }
        if (!bateu) {
          // marca de horda ou muro ja rompido: anda em volta
          const ax = rng.f() - 0.5, ay = rng.f() - 0.5
          m.mover(i, ax, ay, vel * 0.4, PASSA_ZUMBI)
        }
        continue
      }
      e.estado[i] = Z_CACANDO
      const n = descer(m.atrator, W, H, g.tipo, PASSA_ZUMBI, c)
      if (n >= 0) { m.moverParaCelula(i, n, vel, PASSA_ZUMBI); continue }
    }

    // vaga (ja passou pelo LOD de 4 passos)
    e.estado[i] = Z_VAGANDO
    if ((fase & 7) === 0) {
      if (rng.f() < 0.4) {
        const ax = rng.f() - 0.5, ay = rng.f() - 0.5, l = Math.sqrt(ax * ax + ay * ay) + 1e-6
        e.vx[i] = (ax / l) * vel * 0.35; e.vy[i] = (ay / l) * vel * 0.35
      } else { e.vx[i] = 0; e.vy[i] = 0 }
    }
    if (e.vx[i] !== 0 || e.vy[i] !== 0) m.integrar(i, PASSA_ZUMBI)
  }
}

export function atacarPorta(m: Mundo, i: number, p: number, dano: number): void {
  const hp = m.portaHp[p] - Math.ceil(dano)
  m.portaHp[p] = hp < 0 ? 0 : hp
  if (hp <= 0) { m.versaoEstruturas++; m.eventos.push(4, m.e.x[i], m.e.y[i], 0) }
  m.e.estado[i] = Z_CERCO
  m.e.vx[i] = 0; m.e.vy[i] = 0
}
