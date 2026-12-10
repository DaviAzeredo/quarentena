import { CAMPO, G_LIVRE, G_MURO, G_PORTAO, INF, M_ESTALADOR, MAPA_MUITO_GRANDE, T_CIVIL, T_SOLDADO, T_ZUMBI } from './constantes.ts'
import { PASSA_CIVIL, PASSA_ZUMBI, type Mundo } from './mundo.ts'
import { descer, subir } from './campo.ts'

/**
 * Agenda dos campos por passo do mundo (nunca por relogio: lockstep).
 * Cada campo roda em passos diferentes, para dividir o custo.
 */
export function atualizarCampos(m: Mundo, forcar = false): void {
  // passo = 0,4 s. Perigo e alvo a cada 2 s; no mapa grande (mais de 1 milhao de celulas: os
  // campos varrem o mapa todo no surto) a cada 3,2 s. Atrator so quando estrutura muda, ou a cada
  // 16 s (as portas ocupadas mudam devagar); mudanca espera ate 6 s (soldado caindo muda a versao toda hora).
  const nCel = m.grade.W * m.grade.H
  // mapa muito grande: perigo e alvo a cada 4,8 s (a perseguicao de perto usa o hash, nao o campo)
  const P = nCel > MAPA_MUITO_GRANDE ? 12 : nCel > 1000000 ? 8 : 5
  const f = m.passo % P
  if (m.cgPerigo) {
    if (forcar) { atualizarGrossa(m); campoPerigo(m); m.cgPerigo.avancar(Infinity); campoAlvo(m); m.cgAlvo!.avancar(Infinity) }
    else fatiasPerigoAlvo(m, f)
  } else {
    if (forcar || f === 0) campoPerigo(m)
    if (forcar || f === 2) campoAlvo(m)
  }
  // atrator nunca no mesmo passo do perigo (f 0) ou do alvo (f 2): os picos nao se somam.
  // Mapa muito grande (ilhas, 6,7 milhoes de celulas): o atrator varria o mapa todo (160 ms) a cada
  // 3,2 s porque a versao muda o tempo todo; ali espera 16 s e so expande perto da horda.
  const desde = m.passo - m.passoAtrator, espera = nCel > MAPA_MUITO_GRANDE ? 40 : P
  if (forcar || (f === (P === 5 ? 4 : 5) && !m.cgAtrator?.calculando && (desde >= 40 || (desde >= espera && m.versaoAtrator !== m.versaoEstruturas)))) { if (m.grossa) atualizarGrossa(m); campoAtrator(m); m.passoAtrator = m.passo }
  // atrator grosso (mapa muito grande): 24 passos (com 12 a fatia passava de 15 ms), por cima do perigo
  // e do alvo; troca quando acaba (recomeca so 40 passos depois do inicio)
  const ca = m.cgAtrator
  if (ca && ca.calculando) ca.avancar(forcar || m.passo - m.passoAtrator >= JANELA_ATRATOR - 1 ? Infinity : ca.orcamentoPara(JANELA_ATRATOR - 1, ORCAMENTO_FATIA))
  if (forcar || (f === 3 && m.versaoSeguranca !== m.grade.versao)) campoSeguranca(m)
  // barulho de tiro: so quando houve tiro (passo 1 da agenda); some 6 s depois do ultimo
  if (f === 1 && m.ruidoFontes.length) campoRuido(m)
  else if (m.temRuido && m.passo > m.ruidoAte) m.temRuido = false
  // colonias mudam devagar: a cada 16 s, num passo sem outro campo grande
  if (forcar || (f === 3 && m.passo - m.passoColonias >= 40)) campoColonias(m)
}

/**
 * nos processados por passo em cada campo grosso, no minimo (contados, nunca medidos em ms:
 * lockstep). O orcamento real divide o tamanho do ultimo calculo pelos passos da janela.
 */
export const ORCAMENTO_FATIA = 30000
/** passos do calculo fatiado do atrator grosso */
const JANELA_ATRATOR = 24

/**
 * Mapa muito grande: perigo, alvo e atrator na grade grossa (6 m), cada um calculado atras em fatias.
 * O perigo comeca no passo 0 da agenda e acaba ate o 5; o alvo (mascara: o perigo novo) comeca no 6
 * e acaba ate o 11. Quem le enxerga o campo anterior ate a troca.
 */
function fatiasPerigoAlvo(m: Mundo, f: number): void {
  const fp = m.cgPerigo!, fa = m.cgAlvo!
  if (f === 0 || f === 6) atualizarGrossa(m)
  if (f === 0) campoPerigo(m)
  if (fp.calculando) fp.avancar(f >= 5 ? Infinity : fp.orcamentoPara(5, ORCAMENTO_FATIA))
  if (f === 6) campoAlvo(m)
  if (fa.calculando) fa.avancar(f >= 11 ? Infinity : fa.orcamentoPara(5, ORCAMENTO_FATIA))
}

/** a grade fina mudou (muro, portao, ponte caida): refaz so os blocos grossos e os setores dessas celulas */
export function sincronizarGrossa(m: Mundo): void {
  const gg = m.grossa, g = m.grade
  if (!gg || gg.versao === g.versao) return
  gg.atualizar(g.tipo, PASSA_ZUMBI, g.mudancas!, g.versao)
  if (m.setores) m.setores.atualizar(g, g.mudancas!)
  g.mudancas!.length = 0
}
const atualizarGrossa = sincronizarGrossa

// ---------- leitura dos campos (fino ou grosso) ----------
export function perigoEm(m: Mundo, c: number): number { return m.cgPerigo ? m.cgPerigo.valor(c) : m.perigo[c] }
export function alvoEm(m: Mundo, c: number): number { return m.cgAlvo ? m.cgAlvo.valor(c) : m.alvoZ[c] }
export function atratorEm(m: Mundo, c: number): number { return m.cgAtrator ? m.cgAtrator.valor(c) : m.atrator[c] }
/** vizinho para descer o alvo (zumbi) */
export function descerAlvo(m: Mundo, c: number): number { const g = m.grade; return m.cgAlvo ? m.cgAlvo.descer(g.tipo, PASSA_ZUMBI, c, g.versao) : descer(m.alvoZ, g.W, g.H, g.tipo, PASSA_ZUMBI, c) }
/** vizinho para descer o atrator (zumbi) */
export function descerAtrator(m: Mundo, c: number): number { const g = m.grade; return m.cgAtrator ? m.cgAtrator.descer(g.tipo, PASSA_ZUMBI, c, g.versao) : descer(m.atrator, g.W, g.H, g.tipo, PASSA_ZUMBI, c) }
/** vizinho para fugir do perigo (civil: atravessa muro) */
export function subirPerigo(m: Mundo, c: number): number { const g = m.grade; return m.cgPerigo ? m.cgPerigo.subir(g.tipo, PASSA_CIVIL, c, g.versao) : subir(m.perigo, g.W, g.H, g.tipo, PASSA_CIVIL, c) }
/**
 * O zumbi esta na fonte do atrator (muro, portao, porta ocupada, marca)? Na grade fina e o valor 0;
 * na grossa o 0 vale para o bloco todo, entao confere a celula: so cerca quem encosta no alvo.
 */
export function naFonteDoAtrator(m: Mundo, c: number): boolean {
  const v = atratorEm(m, c)
  // porta de casa com morador (faro): a fonte comeca em FARO, nao em 0
  if (v <= FARO) { const pd = m.grade.portaDe[c]; if (pd >= 0 && m.moradores[pd] > 0) return true }
  if (v !== 0) return false
  if (!m.cgAtrator) return true
  const g = m.grade, W = g.W, H = g.H, pd = g.portaDe[c]
  if (pd >= 0) return true
  const x = c % W, y = (c - x) / W
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const nx = x + dx, ny = y + dy
    if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue
    const t = g.tipo[ny * W + nx]
    if (t === G_MURO || t === G_PORTAO) return true
  }
  for (const mk of m.marcas) if (g.cel(mk.x, mk.y) === c) return true
  return false
}

export { MAPA_MUITO_GRANDE }
/** no mapa muito grande, o atrator so chega a zumbi a ate 25 blocos (600 m) */
const R_ATRATOR = 25

/** blocos de 8x8 com zumbi na rua, dilatados por R_ATRATOR; so os blocos que mudaram sao reescritos */
function mascaraAtrator(m: Mundo): Uint16Array {
  const g = m.grade, e = m.e, W = g.W, H = g.H, bw = Math.ceil(W / B), bh = Math.ceil(H / B)
  if (!m.mascaraAtrator) { m.mascaraAtrator = new Uint16Array(W * H).fill(INF); m.blocosAtrator = new Uint8Array(bw * bh) }
  const tem = new Uint8Array(bw * bh)
  for (let i = 0; i < e.hi; i++) {
    if (e.tipo[i] !== T_ZUMBI || e.camada[i] >= 0) continue
    const c = m.celDe[i]
    if (c < 0) continue
    const x = c % W, y = (c - x) / W
    tem[((y / B) | 0) * bw + ((x / B) | 0)] = 1
  }
  return dilatarMascara(m, tem, R_ATRATOR, m.blocosAtrator!, m.mascaraAtrator, null)
}

/** alcance do barulho de tiro (custo: 2 por celula de 3 m) */
export const RUIDO_LIMITE = 2 * 40

/** barulho: campo curto (~120 m) a partir de onde a tropa atirou nos ultimos 2 s */
export function campoRuido(m: Mundo): void {
  const F = m.fontes
  let n = 0
  // horda que aprende: o tiro de onde a tropa mata (nesta fase do dia) nao chama mais
  const mem = m.mem
  if (mem && mem.horda) { const W = m.grade.W; for (const c of m.ruidoFontes) if (!mem.evita(c, W)) F[n++] = c }
  else for (const c of m.ruidoFontes) F[n++] = c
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
  if (m.cgPerigo) { mascaraPerigo(m); m.cgPerigo.iniciar(F, I, n, CAMPO.perigoLimite, null, null, m.blocosPerigo, Math.ceil(m.grade.W / B)) }
  else m.calc.calcular(m.perigo, m.grade.tipo, PASSA_ZUMBI, F, I, n, CAMPO.perigoLimite, mascaraPerigo(m))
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
  return dilatarMascara(m, tem, Math.ceil(CAMPO.perigoLimite / 2 / B) + 1, m.blocosPerigo, m.mascaraPerigo, casa)
}

/** dilatacao separavel (quadrado) dos blocos marcados por R blocos (mais `extra`, sem dilatar); escreve so os blocos que mudaram */
function dilatarMascara(m: Mundo, tem: Uint8Array, R: number, ant: Uint8Array, mk: Uint16Array, extra: Uint8Array | null): Uint16Array {
  const g = m.grade, W = g.W, H = g.H, bw = Math.ceil(W / B), bh = Math.ceil(H / B)
  const lin = new Uint8Array(bw * bh)
  for (let by = 0; by < bh; by++) {
    let ult = -1e9
    for (let bx = 0; bx < bw; bx++) { if (tem[by * bw + bx]) ult = bx; if (bx - ult <= R) lin[by * bw + bx] = 1 }
    ult = 1e9
    for (let bx = bw - 1; bx >= 0; bx--) { if (tem[by * bw + bx]) ult = bx; if (ult - bx <= R) lin[by * bw + bx] = 1 }
  }
  for (let bx = 0; bx < bw; bx++) {
    let ult = -1e9
    const col = new Uint8Array(bh)
    for (let by = 0; by < bh; by++) { if (lin[by * bw + bx]) ult = by; if (by - ult <= R) col[by] = 1 }
    ult = 1e9
    for (let by = bh - 1; by >= 0; by--) { if (lin[by * bw + bx]) ult = by; if (ult - by <= R) col[by] = 1 }
    for (let by = 0; by < bh; by++) {
      const k = by * bw + bx, v = col[by] | (extra ? extra[k] : 0)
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
  if (m.cgAlvo) m.cgAlvo.iniciar(F, null, n, CAMPO.visao, null, m.cgPerigo!.dist)
  else m.calc.calcular(m.alvoZ, g.tipo, PASSA_ZUMBI, F, null, n, CAMPO.visao, m.perigo)
}

/** peso do faro: a porta de casa com morador vale como fonte a ~30 m a mais que muro, guarnicao e marca */
export const FARO = 20

/** atrator: muros, portoes, portas ocupadas, marcas de horda e (faro) casas com morador. Sem limite. */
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
  const I = m.iniciais
  for (const p of g.predios) if (m.ocCiv[p.id] + m.ocSold[p.id] > 0) for (const c of p.portas) { F[n] = c; I[n++] = 0 }
  for (const mk of m.marcas) { F[n] = g.cel(mk.x, mk.y); I[n++] = 0 }
  // predio especial (base, hospital): a porta chama a horda sempre, cheio ou vazio
  for (const s of m.especiais) for (const c of g.predios[s.predio].portas) F[n++] = c
  for (let k = 0; k < n; k++) I[k] = 0
  // faro: porta de casa com morador chama a horda sem alvo, com peso menor (FARO a mais que muro e marca)
  for (const p of g.predios) if (m.moradores[p.id] > 0 && m.ocCiv[p.id] + m.ocSold[p.id] === 0) for (const c of p.portas) { F[n] = c; I[n++] = FARO }
  m.temAtrator = n > 0
  m.versaoAtrator = m.versaoEstruturas
  if (m.cgAtrator) { mascaraAtrator(m); m.cgAtrator.iniciar(F, I, n, 60000, null, null, m.blocosAtrator, Math.ceil(W / B)) }
  else m.calc.calcular(m.atrator, g.tipo, PASSA_ZUMBI, F, I, n, 60000, null)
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
