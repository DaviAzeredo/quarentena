import {
  C_SALVO, CEL, CUSTO, G_LIVRE, G_MURO, G_PORTAO, GUARNICOES, HP, LIMITE, S_POSTO, S_SUBINDO, T_CIVIL, T_SOLDADO, T_ZUMBI,
} from './constantes.ts'
import { areaPoligono, perimetro, poligonoSimples, pontoNoPoligono } from './geom.ts'
import { FASE_PREP, TIME_EXERCITO, type Mundo, type Segmento, type Zona } from './mundo.ts'
import { interiorDe, posicionarNoNivel, soldadoEntra } from './predios.ts'

function cobrar(m: Mundo, j: number, valor: number): boolean {
  const jog = m.jogadores[j]
  if (!jog) return false
  if (jog.dinheiro < valor) { m.msg(j, 'Orcamento insuficiente (' + Math.ceil(valor) + ')'); return false }
  jog.dinheiro -= valor
  return true
}

function exercito(m: Mundo, j: number): boolean {
  if (m.timeDe(j) !== TIME_EXERCITO) { m.msg(j, 'So o exercito constroi'); return false }
  return true
}

/** linha 4-conectada entre duas celulas (sem furo diagonal) */
function linha4(x0: number, y0: number, x1: number, y1: number, f: (x: number, y: number) => void): void {
  let x = x0, y = y0
  const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1
  let err = dx - dy
  f(x, y)
  let guarda = dx + dy + 2
  while ((x !== x1 || y !== y1) && guarda-- > 0) {
    const e2 = 2 * err
    let px: boolean
    if (x === x1) px = false
    else if (y === y1) px = true
    else if (e2 > -dy && e2 < dx) px = Math.abs(err - dy) <= Math.abs(err + dx)
    else px = e2 > -dy
    if (px) { err -= dy; x += sx } else { err += dx; y += sy }
    f(x, y)
  }
}

/** zona segura: poligono -> interior + muro no perimetro em segmentos de 6 celulas */
export function criarZona(m: Mundo, j: number, pts: number[]): boolean {
  if (!exercito(m, j)) return false
  const g = m.grade, W = g.W
  if (pts.length < 6 || pts.length / 2 > LIMITE.verticesZona) { m.msg(j, 'Zona precisa de 3 a ' + LIMITE.verticesZona + ' pontos'); return false }
  if (m.zonas.filter((z) => z.dono === j).length >= LIMITE.zonasPorJogador) { m.msg(j, 'Limite de ' + LIMITE.zonasPorJogador + ' zonas'); return false }
  if (!poligonoSimples(pts)) { m.msg(j, 'Zona nao pode se cruzar'); return false }
  const area = areaPoligono(pts)
  if (area > LIMITE.areaZona) { m.msg(j, 'Zona grande demais (' + Math.round(area) + ' m2, max ' + LIMITE.areaZona + ')'); return false }
  if (area < 400) { m.msg(j, 'Zona pequena demais'); return false }

  // perimetro
  const per: number[] = []
  const n = pts.length >> 1
  for (let k = 0; k < n; k++) {
    const a = k, b = (k + 1) % n
    const x0 = Math.floor(pts[a * 2] / CEL), y0 = Math.floor(pts[a * 2 + 1] / CEL)
    const x1 = Math.floor(pts[b * 2] / CEL), y1 = Math.floor(pts[b * 2 + 1] / CEL)
    linha4(x0, y0, x1, y1, (x, y) => {
      if (x < 0 || y < 0 || x >= W || y >= g.H) return
      const c = y * W + x
      if (per[per.length - 1] !== c && per[0] !== c) per.push(c)
    })
  }
  const naBorda = new Set(per)
  // interior
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (let k = 0; k < pts.length; k += 2) { x0 = Math.min(x0, pts[k]); x1 = Math.max(x1, pts[k]); y0 = Math.min(y0, pts[k + 1]); y1 = Math.max(y1, pts[k + 1]) }
  const interior: number[] = []
  for (let cy = Math.max(0, Math.floor(y0 / CEL)); cy <= Math.min(g.H - 1, Math.floor(y1 / CEL)); cy++)
    for (let cx = Math.max(0, Math.floor(x0 / CEL)); cx <= Math.min(W - 1, Math.floor(x1 / CEL)); cx++) {
      const c = cy * W + cx
      if (naBorda.has(c)) continue
      if (pontoNoPoligono((cx + 0.5) * CEL, (cy + 0.5) * CEL, pts)) interior.push(c)
    }
  for (const c of per) if (g.zona[c] > 0 || g.tipo[c] === G_MURO || g.tipo[c] === G_PORTAO) { m.msg(j, 'Zona encosta em outra'); return false }
  for (const c of interior) if (g.zona[c] > 0 || g.tipo[c] === G_MURO || g.tipo[c] === G_PORTAO) { m.msg(j, 'Zona sobre outra'); return false }
  // nenhum zumbi dentro
  const dentro = new Uint8Array(g.tipo.length)
  for (const c of interior) dentro[c] = 1
  for (const c of per) dentro[c] = 1
  const e = m.e
  for (let i = 0; i < e.hi; i++) if (e.tipo[i] === T_ZUMBI && e.camada[i] < 0 && dentro[g.cel(e.x[i], e.y[i])]) { m.msg(j, 'Ha zumbis dentro da area'); return false }

  const custo = CUSTO.zonaBase + perimetro(pts) * CUSTO.muroPorM
  if (!cobrar(m, j, custo)) return false

  const zid = m.zonas.length
  const z: Zona = { id: zid, dono: j, pts: pts.slice(), segmentos: [], portoes: 0, rompida: false, caida: false, zumbisDentro: 0, area }
  m.zonas.push(z)
  for (const c of interior) g.zona[c] = zid + 1
  // muro: so em celula livre; predio e agua ja bloqueiam
  let atual: Segmento | null = null
  for (const c of per) {
    if (g.tipo[c] !== G_LIVRE) { atual = null; continue }
    if (!atual || atual.celulas.length >= 6) {
      atual = { id: m.segmentos.length, zona: zid, celulas: [], hp: HP.muroSegmento, hpMax: HP.muroSegmento, portao: false, rompido: false }
      m.segmentos.push(atual); z.segmentos.push(atual.id)
    }
    atual.celulas.push(c)
    g.tipo[c] = G_MURO; g.seg[c] = atual.id
  }
  // civis no muro vao para dentro; civis dentro ficam salvos
  for (let i = 0; i < e.hi; i++) {
    if (e.tipo[i] !== T_CIVIL || e.camada[i] >= 0) continue
    const c = g.cel(e.x[i], e.y[i])
    if (g.tipo[c] === G_MURO) {
      const d = m.celulaLivrePerto(e.x[i], e.y[i], (cc) => g.zona[cc] === zid + 1 && g.tipo[cc] === G_LIVRE, 4)
      if (d >= 0) { e.x[i] = g.centroX(d); e.y[i] = g.centroY(d) }
    }
    if (g.zona[g.cel(e.x[i], e.y[i])] === zid + 1) e.estado[i] = C_SALVO
  }
  g.versao++; m.versaoEstruturas++
  return true
}

/** portao: 2 celulas de muro da zona do jogador perto do ponto */
export function criarPortao(m: Mundo, j: number, x: number, y: number): boolean {
  if (!exercito(m, j)) return false
  const g = m.grade
  const c = m.celulaLivrePerto(x, y, (cc) => g.tipo[cc] === G_MURO && m.zonas[m.segmentos[g.seg[cc]].zona].dono === j, 3)
  if (c < 0) { m.msg(j, 'Toque perto do seu muro'); return false }
  const s = m.segmentos[g.seg[c]]
  const z = m.zonas[s.zona]
  if (z.portoes >= LIMITE.portoesPorZona) { m.msg(j, 'Limite de portoes na zona'); return false }
  if (!cobrar(m, j, CUSTO.portao)) return false
  const k = s.celulas.indexOf(c)
  const vizinha = s.celulas[k + 1] ?? s.celulas[k - 1]
  const cels = vizinha !== undefined ? [c, vizinha] : [c]
  s.celulas = s.celulas.filter((cc) => !cels.includes(cc))
  const p: Segmento = { id: m.segmentos.length, zona: s.zona, celulas: cels, hp: HP.portao, hpMax: HP.portao, portao: true, rompido: false }
  m.segmentos.push(p); z.segmentos.push(p.id); z.portoes++
  for (const cc of cels) { g.tipo[cc] = G_PORTAO; g.seg[cc] = p.id }
  g.versao++; m.versaoEstruturas++
  return true
}

export function danificarSegmento(m: Mundo, sid: number, dano: number): void {
  const s = m.segmentos[sid]
  if (!s || s.rompido) return
  s.hp -= dano
  if (s.hp <= 0) romper(m, s)
}

export function romper(m: Mundo, s: Segmento): void {
  const g = m.grade
  s.hp = 0; s.rompido = true
  for (const c of s.celulas) { g.tipo[c] = G_LIVRE; g.seg[c] = -1 }
  m.zonas[s.zona].rompida = true
  if (s.celulas.length) m.eventos.push(4, g.centroX(s.celulas[0]), g.centroY(s.celulas[0]), 0)
  g.versao++; m.versaoEstruturas++
}

export function criarHold(m: Mundo, j: number, x: number, y: number): boolean {
  if (!exercito(m, j)) return false
  if (m.holds.filter((h) => h.dono === j).length >= LIMITE.holdsPorJogador) { m.msg(j, 'Limite de pontos de contencao'); return false }
  if (m.grade.tipo[m.grade.cel(x, y)] !== G_LIVRE) { m.msg(j, 'Ponto precisa estar na rua'); return false }
  if (!cobrar(m, j, CUSTO.hold)) return false
  m.holds.push({ id: m.novoId(), dono: j, x, y, rExt: 28, rInt: 9 })
  m.versaoEstruturas++
  return true
}

export function criarCorredor(m: Mundo, j: number, pts: number[]): boolean {
  if (!exercito(m, j)) return false
  if (pts.length < 4) return false
  if (m.corredores.filter((c) => c.dono === j).length >= LIMITE.corredoresPorJogador) { m.msg(j, 'Limite de corredores'); return false }
  let comp = 0
  for (let k = 0; k + 3 < pts.length; k += 2) { const dx = pts[k + 2] - pts[k], dy = pts[k + 3] - pts[k + 1]; comp += Math.sqrt(dx * dx + dy * dy) }
  if (comp < 6) return false
  if (!cobrar(m, j, Math.ceil(comp / 10) * CUSTO.corredorPor10m)) return false
  const g = m.grade
  for (let k = 0; k + 3 < pts.length; k += 2) {
    const dx = pts[k + 2] - pts[k], dy = pts[k + 3] - pts[k + 1], l = Math.sqrt(dx * dx + dy * dy)
    if (l < 1e-3) continue
    const ux = Math.round((dx / l) * 100), uy = Math.round((dy / l) * 100)
    g.linha([pts[k], pts[k + 1], pts[k + 2], pts[k + 3]], 7, (c) => { if (g.tipo[c] === G_LIVRE) { g.corrX[c] = ux; g.corrY[c] = uy } })
  }
  m.corredores.push({ id: m.novoId(), dono: j, pts: pts.slice() })
  m.versaoEstruturas++
  return true
}

export function criarBarricada(m: Mundo, j: number, p: number, nivel: number): boolean {
  if (!exercito(m, j)) return false
  const pr = m.grade.predios[p]
  if (!pr) return false
  if (nivel < 0) {
    if (!pr.portas.length) { m.msg(j, 'Predio sem porta'); return false }
    if (!cobrar(m, j, CUSTO.barricadaPorta)) return false
    m.portaHp[p] = HP.barricadaPorta
  } else {
    if (nivel < 1 || nivel > pr.andares) { m.msg(j, 'Andar invalido'); return false }
    if (!cobrar(m, j, CUSTO.barricadaPatamar)) return false
    let bar = m.patamar.get(p)
    if (!bar) { bar = new Int16Array(pr.andares + 1); m.patamar.set(p, bar) }
    bar[nivel] = HP.barricadaPatamar
  }
  m.versaoEstruturas++
  return true
}

/**
 * Guarnicao: na preparacao a tropa ja esta no andar. No combate ela desce do caminhao
 * na porta e sobe a escada ao vivo; so atira quando chega.
 */
export function criarGuarnicao(m: Mundo, j: number, p: number, tipo: number, nivel: number): boolean {
  if (!exercito(m, j)) return false
  const pr = m.grade.predios[p], st = GUARNICOES[tipo]
  if (!pr || !st) return false
  if (nivel < 0 || nivel > pr.andares) { m.msg(j, 'Andar invalido'); return false }
  if (m.guarnicaoDe[p] + st.soldados > 12) { m.msg(j, 'Predio lotado'); return false }
  const emPrep = m.fase === FASE_PREP
  if (!emPrep && !pr.portas.length) { m.msg(j, 'Predio sem porta: so na preparacao'); return false }
  if (!emPrep) {
    // porta tomada por zumbis: nao desembarca
    const e = m.e, c0 = pr.portas[0]
    for (let i = 0; i < e.hi; i++) if (e.tipo[i] === T_ZUMBI && e.camada[i] < 0 && m.celDe[i] === c0) { m.msg(j, 'Porta tomada por zumbis'); return false }
  }
  if (!cobrar(m, j, st.custo)) return false
  interiorDe(m, p)
  const gu = { id: m.novoId(), predio: p, andar: nivel, tipo, dono: j, pentes: st.pentes, municao: st.pente, recarga: 0, soldados: [] as number[], ativa: true }
  m.guarnicoes.push(gu)
  const g = m.grade
  for (let k = 0; k < st.soldados; k++) {
    const c = pr.portas[0] ?? g.cel(pr.cx, pr.cy)
    const i = m.e.criar(T_SOLDADO, g.centroX(c), g.centroY(c))
    if (i < 0) break
    m.e.sub[i] = tipo; m.e.dono[i] = j; m.e.hp[i] = HP.soldado; m.e.alvo[i] = gu.id
    gu.soldados.push(i)
    if (emPrep) { posicionarNoNivel(m, i, p, nivel, gu.soldados.length - 1 + m.guarnicaoDe[p]); m.e.estado[i] = S_POSTO }
    else { m.celDe[i] = c; soldadoEntra(m, i, p); m.e.estado[i] = S_SUBINDO }
    m.nSoldados++
  }
  m.guarnicaoDe[p] += gu.soldados.length
  m.versaoEstruturas++
  return true
}
