import { CAMPO, G_LIVRE, G_MURO, G_PORTAO, INF, M_ESTALADOR, T_CIVIL, T_SOLDADO, T_ZUMBI } from './constantes.ts'
import { PASSA_CIVIL, PASSA_ZUMBI, type Mundo } from './mundo.ts'

/**
 * Agenda dos campos por passo do mundo (nunca por relogio: lockstep).
 * Cada campo roda em passos diferentes, para dividir o custo.
 */
export function atualizarCampos(m: Mundo, forcar = false): void {
  // passo = 0,4 s. Perigo e alvo a cada 2 s; no mapa grande (mais de 1 milhao de celulas: os
  // campos varrem o mapa todo no surto) a cada 3,2 s. Atrator so quando estrutura muda, ou a cada
  // 16 s (as portas ocupadas mudam devagar); mudanca espera ate 6 s (soldado caindo muda a versao toda hora).
  const P = m.grade.W * m.grade.H > 1000000 ? 8 : 5
  const f = m.passo % P
  if (forcar || f === 0) campoPerigo(m)
  if (forcar || f === 2) campoAlvo(m)
  // atrator nunca no mesmo passo do perigo (f 0) ou do alvo (f 2): os picos nao se somam
  const desde = m.passo - m.passoAtrator
  if (forcar || (f === (P === 5 ? 4 : 5) && (desde >= 40 || (desde >= P && m.versaoAtrator !== m.versaoEstruturas)))) { campoAtrator(m); m.passoAtrator = m.passo }
  if (forcar || (f === 3 && m.versaoSeguranca !== m.grade.versao)) campoSeguranca(m)
  // barulho de tiro: so quando houve tiro (passo 1 da agenda); some 6 s depois do ultimo
  if (f === 1 && m.ruidoFontes.length) campoRuido(m)
  else if (m.temRuido && m.passo > m.ruidoAte) m.temRuido = false
  // colonias mudam devagar: a cada 16 s, num passo sem outro campo grande
  if (forcar || (f === 3 && m.passo - m.passoColonias >= 40)) campoColonias(m)
}

/** alcance do barulho de tiro (custo: 2 por celula de 3 m) */
export const RUIDO_LIMITE = 2 * 40

/** barulho: campo curto (~120 m) a partir de onde a tropa atirou nos ultimos 2 s */
export function campoRuido(m: Mundo): void {
  const F = m.fontes
  let n = 0
  for (const c of m.ruidoFontes) F[n++] = c
  m.ruidoFontes.length = 0
  m.calc.calcular(m.ruido, m.grade.tipo, PASSA_ZUMBI, F, null, n, RUIDO_LIMITE)
  m.temRuido = n > 0
  m.ruidoAte = m.passo + m.emPassos(6)
}

/** portas das colonias (predios alvo de estalador), ate ~360 m de caminho */
export function campoColonias(m: Mundo): void {
  const e = m.e, g = m.grade, F = m.fontes, vistos = new Uint8Array(g.predios.length)
  m.passoColonias = m.passo
  // so os estaladores na rua indo para a colonia precisam do caminho; e so recalcula se as colonias mudaram
  let assinatura = 0, algum = false
  for (let i = 0; i < e.hi; i++) {
    if (e.tipo[i] !== T_ZUMBI || e.sub[i] !== M_ESTALADOR) continue
    const p = e.alvo[i]
    if (p < 0 || p >= vistos.length || vistos[p]) continue
    vistos[p] = 1
    assinatura = (assinatura + Math.imul(p + 1, 0x9e3779b1)) | 0
    if (e.camada[i] < 0) algum = true
  }
  if (!algum) { m.temColonias = false; return }
  if (m.temColonias && assinatura === m.assinaturaColonias) return
  let n = 0
  for (let p = 0; p < vistos.length; p++) if (vistos[p]) for (const c of g.predios[p].portas) F[n++] = c
  m.assinaturaColonias = assinatura
  m.temColonias = n > 0
  if (n) m.calc.calcular(m.colonias, g.tipo, PASSA_ZUMBI, F, null, n, 2 * 120)
}

/** perigo: distancia ate o zumbi de rua mais proximo */
export function campoPerigo(m: Mundo): void {
  const e = m.e, F = m.fontes, I = m.iniciais
  let n = 0
  for (let i = 0; i < e.hi; i++) {
    if (e.tipo[i] !== T_ZUMBI || e.camada[i] >= 0) continue
    const c = m.celDe[i]
    if (c < 0) continue
    F[n] = c; I[n] = CAMPO.base; n++
  }
  m.calc.calcular(m.perigo, m.grade.tipo, PASSA_ZUMBI, F, I, n, CAMPO.perigoLimite, mascaraPerigo(m))
}

/**
 * O perigo so serve a quem foge (civil) e de mascara ao alvo (que persegue civil e soldado).
 * No surto grande a horda cobre o mapa: sem mascara o campo varria tudo a cada recalculo.
 * Blocos de 8x8 celulas com civil, soldado ou porta de predio com morador, dilatados pelo alcance do perigo; so os blocos
 * que mudaram sao reescritos na mascara por celula.
 */
const B = 8
function mascaraPerigo(m: Mundo): Uint16Array {
  const g = m.grade, e = m.e, W = g.W, H = g.H, bw = Math.ceil(W / B), bh = Math.ceil(H / B)
  const tem = new Uint8Array(bw * bh)
  for (let i = 0; i < e.hi; i++) {
    const t = e.tipo[i]
    if (t !== T_CIVIL && t !== T_SOLDADO) continue
    let c = m.celDe[i]
    if (c < 0) { const b = e.camada[i]; if (b < 0) continue; c = g.predios[b].portas[0] ?? -1; if (c < 0) continue }
    const x = c % W, y = (c - x) / W
    tem[((y / B) | 0) * bw + ((x / B) | 0)] = 1
  }
  // quem esta em casa so precisa sentir o perigo na porta (o alarme): raio de um bloco
  const casa = new Uint8Array(bw * bh)
  for (const p of g.predios) if (m.moradores[p.id] > 0) for (const c of p.portas) {
    const x = c % W, y = (c - x) / W, bx = (x / B) | 0, by = (y / B) | 0
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const qx = bx + dx, qy = by + dy; if (qx >= 0 && qy >= 0 && qx < bw && qy < bh) casa[qy * bw + qx] = 1 }
  }
  // dilatacao separavel (quadrado) pelo raio do perigo em blocos
  const R = Math.ceil(CAMPO.perigoLimite / 2 / B) + 1
  const lin = new Uint8Array(bw * bh)
  for (let by = 0; by < bh; by++) {
    let ult = -1e9
    for (let bx = 0; bx < bw; bx++) { if (tem[by * bw + bx]) ult = bx; if (bx - ult <= R) lin[by * bw + bx] = 1 }
    ult = 1e9
    for (let bx = bw - 1; bx >= 0; bx--) { if (tem[by * bw + bx]) ult = bx; if (ult - bx <= R) lin[by * bw + bx] = 1 }
  }
  const ant = m.blocosPerigo, mk = m.mascaraPerigo
  for (let bx = 0; bx < bw; bx++) {
    let ult = -1e9
    const col = new Uint8Array(bh)
    for (let by = 0; by < bh; by++) { if (lin[by * bw + bx]) ult = by; if (by - ult <= R) col[by] = 1 }
    ult = 1e9
    for (let by = bh - 1; by >= 0; by--) { if (lin[by * bw + bx]) ult = by; if (ult - by <= R) col[by] = 1 }
    for (let by = 0; by < bh; by++) {
      const k = by * bw + bx, v = col[by] | casa[k]
      if (ant[k] === v) continue
      ant[k] = v
      const val = v ? 0 : INF
      for (let y = by * B; y < Math.min(H, by * B + B); y++) mk.fill(val, y * W + bx * B, y * W + Math.min(W, bx * B + B))
    }
  }
  return mk
}

/** alvo dos zumbis: civis e soldados na rua + portas de predio ocupado. Limitado a visao. */
export function campoAlvo(m: Mundo): void {
  const e = m.e, F = m.fontes, g = m.grade
  let n = 0
  for (let i = 0; i < e.hi; i++) {
    const t = e.tipo[i]
    if ((t !== T_CIVIL && t !== T_SOLDADO) || e.camada[i] >= 0) continue
    const c = m.celDe[i]
    if (c >= 0 && g.tipo[c] === G_LIVRE) F[n++] = c
  }
  // porta de predio com gente dentro (inclusive quem ficou em casa) chama a horda que passa perto
  // casa quieta nao chama zumbi: so quando o predio ja foi alarmado (zumbi passou perto da porta)
  for (const p of g.predios) if (m.ocCiv[p.id] + m.ocSold[p.id] > 0 || (m.moradores[p.id] > 0 && m.alarmado[p.id])) for (const c of p.portas) F[n++] = c
  // so interessa onde ha zumbi por perto: o perigo (limite = visao) e a mascara
  m.calc.calcular(m.alvoZ, g.tipo, PASSA_ZUMBI, F, null, n, CAMPO.visao, m.perigo)
}

/** atrator: muros, portoes, portas ocupadas e marcas de horda. Sem limite. */
export function campoAtrator(m: Mundo): void {
  const g = m.grade, F = m.fontes, W = g.W
  let n = 0
  for (const s of m.segmentos) {
    if (s.rompido) continue
    for (const c of s.celulas) {
      const x = c % W
      const viz = [x > 0 ? c - 1 : -1, x < W - 1 ? c + 1 : -1, c - W, c + W]
      for (const v of viz) if (v >= 0 && v < g.tipo.length && g.tipo[v] === G_LIVRE && g.zona[v] === 0) F[n++] = v
    }
  }
  for (const p of g.predios) if (m.ocCiv[p.id] + m.ocSold[p.id] > 0) for (const c of p.portas) F[n++] = c
  for (const mk of m.marcas) F[n++] = g.cel(mk.x, mk.y)
  m.temAtrator = n > 0
  m.versaoAtrator = m.versaoEstruturas
  m.calc.calcular(m.atrator, g.tipo, PASSA_ZUMBI, F, null, n, 60000)
}

/** seguranca: distancia ate o muro de zona mais proximo, andando como civil (civil atravessa muro) */
export function campoSeguranca(m: Mundo): void {
  const g = m.grade, F = m.fontes
  let n = 0
  for (const s of m.segmentos) if (s.zona >= 0 && !s.rompido) for (const c of s.celulas) if (g.tipo[c] === G_MURO || g.tipo[c] === G_PORTAO) F[n++] = c
  // zona com muro rompido: as celulas da propria zona tambem puxam
  for (const z of m.zonas) if (z.rompida && !z.caida) for (let k = 0; k < z.celulas.length; k += 7) F[n++] = z.celulas[k]
  m.temSeguranca = n > 0
  m.calc.calcular(m.seguranca, g.tipo, PASSA_CIVIL, F, null, n, 60000)
  m.versaoSeguranca = g.versao
}
