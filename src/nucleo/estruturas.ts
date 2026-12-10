import { G_METRALHADORA } from "./constantes.ts"
import { ARV, NO_GUARNICAO, R1, liberado, temNo } from './arvore.ts'
import { VALIDADE_INFO_S } from './reconhecimento.ts'
import {
  C_SALVO, CEL, CUSTO, G_AGUA, HOLD, MELHORIAS, MURO_AVULSO, NIVEL, PRECO_PENTE, REEMBOLSO, U_ENGENHARIA, U_LOGISTICA, U_PENTES, G_LIVRE, G_MURO, G_PORTAO, G_PREDIO, GUARNICOES, HP, LIMITE, S_POSTO, S_SUBINDO, T_CIVIL, T_SOLDADO, T_ZUMBI,
} from './constantes.ts'
import { poligonoSimples, pontoNoPoligono } from './geom.ts'
import { FASE_COMBATE, FASE_PREP, TIME_EXERCITO, type Guarnicao, type Mundo, type Segmento, type Zona } from './mundo.ts'
import { Q_ABRIGANDO, andarDaVez, ehMovel, novoEsquadrao } from './esquadroes.ts'
import { interiorDe, posicionarNoNivel, soldadoEntra } from './predios.ts'
import { escolherBorda, lugarNoPosto } from './postos.ts'

export function cobrar(m: Mundo, j: number, valor: number): boolean {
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

/**
 * Zona segura moldada pelas ruas. O poligono desenhado so escolhe a area:
 * - predio com metade ou mais das celulas dentro entra inteiro; o resto sai inteiro
 * - o muro corre pela calcada, nas celulas livres da regiao que encostam na rua de fora
 * - porta que liga o lado de fora ao de dentro vira muro (senao a horda atravessa o predio)
 */
export function criarZona(m: Mundo, j: number, pts: number[]): boolean {
  if (!exercito(m, j)) return false
  const g = m.grade, W = g.W, H = g.H
  if (pts.length < 6 || pts.length / 2 > LIMITE.verticesZona) { m.msg(j, 'Zona precisa de 3 a ' + LIMITE.verticesZona + ' pontos'); return false }
  const limZ = LIMITE.zonasPorJogador + (temNo(m, j, R1) ? ARV.zonasExtra : 0)
  if (m.zonas.filter((z) => z.dono === j).length >= limZ) { m.msg(j, 'Limite de ' + limZ + ' zonas'); return false }
  if (!poligonoSimples(pts)) { m.msg(j, 'Zona nao pode se cruzar'); return false }
  // 1) celulas cujo centro cai no poligono
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (let k = 0; k < pts.length; k += 2) { x0 = Math.min(x0, pts[k]); x1 = Math.max(x1, pts[k]); y0 = Math.min(y0, pts[k + 1]); y1 = Math.max(y1, pts[k + 1]) }
  const dentro = new Uint8Array(W * H)
  const porPredio = new Map<number, number>()
  for (let cy = Math.max(0, Math.floor(y0 / CEL)); cy <= Math.min(H - 1, Math.floor(y1 / CEL)); cy++)
    for (let cx = Math.max(0, Math.floor(x0 / CEL)); cx <= Math.min(W - 1, Math.floor(x1 / CEL)); cx++) {
      const c = cy * W + cx
      if (!pontoNoPoligono((cx + 0.5) * CEL, (cy + 0.5) * CEL, pts) || g.tipo[c] === G_AGUA) continue
      dentro[c] = 1
      if (g.tipo[c] === G_PREDIO) porPredio.set(g.predio[c], (porPredio.get(g.predio[c]) ?? 0) + 1)
    }
  // 2) predio entra inteiro ou sai inteiro
  const incluidos: number[] = []
  for (const [b, n] of porPredio) {
    if (n * 2 >= g.predios[b].celulas) incluidos.push(b)
  }
  const incl = new Set(incluidos)
  for (let c = 0; c < W * H; c++) {
    if (g.tipo[c] !== G_PREDIO) continue
    const b = g.predio[c]
    if (incl.has(b)) dentro[c] = 1
    else if (dentro[c]) dentro[c] = 0
  }
  // 3) muro: celula livre da regiao que encosta (4-viz) em celula livre de fora;
  //    porta de predio de fora que cai dentro, e porta de predio de dentro que cai fora
  const ehMuro = new Uint8Array(W * H)
  const muro: number[] = []
  const marcar = (c: number) => { if (!ehMuro[c] && g.tipo[c] === G_LIVRE) { ehMuro[c] = 1; muro.push(c) } }
  for (let c = 0; c < W * H; c++) {
    if (!dentro[c] || g.tipo[c] !== G_LIVRE) continue
    const x = c % W, y = (c - x) / W
    if (x === 0 || y === 0 || x === W - 1 || y === H - 1) { marcar(c); continue }
    for (const n of [c - 1, c + 1, c - W, c + W]) if (!dentro[n] && (g.tipo[n] === G_LIVRE || g.tipo[n] === G_PORTAO)) { marcar(c); break }
  }
  for (const p of g.predios) for (const c of p.portas) {
    if (incl.has(p.id) && !dentro[c]) marcar(c) // porta de dentro abrindo para fora: lacrada
    else if (!incl.has(p.id) && dentro[c]) marcar(c) // predio de fora com porta para dentro: lacrada
  }
  let area = 0
  for (let c = 0; c < W * H; c++) if (dentro[c]) area++
  area *= CEL * CEL
  if (area > LIMITE.areaZona) { m.msg(j, 'Zona grande demais (' + Math.round(area) + ' m2, max ' + LIMITE.areaZona + ')'); return false }
  if (area < 400 || !muro.length) { m.msg(j, 'Zona pequena demais'); return false }
  for (let c = 0; c < W * H; c++) if (dentro[c] && (g.zona[c] > 0 || g.tipo[c] === G_MURO || g.tipo[c] === G_PORTAO)) { m.msg(j, 'Zona encosta em outra'); return false }
  for (const c of muro) if (g.zona[c] > 0) { m.msg(j, 'Zona encosta em outra'); return false }
  const e = m.e
  for (let i = 0; i < e.hi; i++) if (e.tipo[i] === T_ZUMBI && e.camada[i] < 0 && dentro[g.cel(e.x[i], e.y[i])]) { m.msg(j, 'Ha zumbis dentro da area'); return false }
  // dentro dos predios so vale o que o exercito sabe (soldado no andar ou drone): o desconhecido e risco
  for (const b of incluidos) if (m.rec.conhecidos(b, m.passo - m.emPassos(VALIDADE_INFO_S)) > 0) { m.msg(j, 'Ha zumbis dentro de um predio da area'); return false }

  const custo = CUSTO.zonaBase + Math.round(muro.length * CEL * CUSTO.muroPorM * fatorMuro(m, j))
  if (!cobrar(m, j, custo)) return false

  const zid = m.zonas.length
  const z: Zona = { id: zid, dono: j, pts: pts.slice(), celulas: [], segmentos: [], portoes: 0, rompida: false, caida: false, zumbisDentro: 0, area }
  m.zonas.push(z)
  for (let c = 0; c < W * H; c++) if (dentro[c] && !ehMuro[c]) { g.zona[c] = zid + 1; z.celulas.push(c) }
  // segmentos: percorre cada trecho de muro conectado (8-viz) e corta a cada 6 celulas
  const visto = new Uint8Array(W * H)
  for (const c0 of muro) {
    if (visto[c0]) continue
    const fila = [c0]
    visto[c0] = 1
    let atual: Segmento | null = null
    for (let k = 0; k < fila.length; k++) {
      const c = fila[k]
      if (!atual || atual.celulas.length >= 6) {
        const hp = HP.muroSegmento * engenharia(m, j)
        const novo: Segmento = { id: m.segmentos.length, zona: zid, dono: j, celulas: [], hp, hpMax: hp, portao: false, rompido: false }
        atual = novo
        m.segmentos.push(novo); z.segmentos.push(novo.id)
      }
      atual.celulas.push(c)
      g.tipo[c] = G_MURO; g.seg[c] = atual.id; g.mudou(c)
      const x = c % W, y = (c - x) / W
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue
        const n = ny * W + nx
        if (ehMuro[n] && !visto[n]) { visto[n] = 1; fila.push(n) }
      }
    }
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
  const c = m.celulaLivrePerto(x, y, (cc) => g.tipo[cc] === G_MURO && m.segmentos[g.seg[cc]].dono === j && m.segmentos[g.seg[cc]].zona >= 0, 3)
  if (c < 0) { m.msg(j, 'Toque perto do muro da sua zona'); return false }
  const s = m.segmentos[g.seg[c]]
  const z = m.zonas[s.zona]
  if (z.portoes >= LIMITE.portoesPorZona) { m.msg(j, 'Limite de portoes na zona'); return false }
  if (!cobrar(m, j, CUSTO.portao)) return false
  const k = s.celulas.indexOf(c)
  const vizinha = s.celulas[k + 1] ?? s.celulas[k - 1]
  const cels = vizinha !== undefined ? [c, vizinha] : [c]
  s.celulas = s.celulas.filter((cc) => !cels.includes(cc))
  const hpP = HP.portao * engenharia(m, j)
  const p: Segmento = { id: m.segmentos.length, zona: s.zona, dono: j, celulas: cels, hp: hpP, hpMax: hpP, portao: true, rompido: false }
  m.segmentos.push(p); z.segmentos.push(p.id); z.portoes++
  for (const cc of cels) { g.tipo[cc] = G_PORTAO; g.seg[cc] = p.id; g.mudou(cc) }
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
  for (const c of s.celulas) { g.tipo[c] = G_LIVRE; g.seg[c] = -1; g.mudou(c) }
  if (s.zona >= 0) m.zonas[s.zona].rompida = true
  if (s.celulas.length) m.eventos.push(4, g.centroX(s.celulas[0]), g.centroY(s.celulas[0]), 0)
  g.versao++; m.versaoEstruturas++
}

/** ponto de contencao com raio escolhido (custo proporcional ao raio externo) */
export function criarHold(m: Mundo, j: number, x: number, y: number, raio: number = HOLD.padrao): boolean {
  if (!exercito(m, j)) return false
  if (m.holds.filter((h) => h.dono === j).length >= LIMITE.holdsPorJogador) { m.msg(j, 'Limite de pontos de contencao'); return false }
  if (m.grade.tipo[m.grade.cel(x, y)] !== G_LIVRE) { m.msg(j, 'Ponto precisa estar na rua'); return false }
  const r = Math.max(HOLD.min, Math.min(HOLD.max, Math.round(raio || HOLD.padrao)))
  if (!cobrar(m, j, precoHold(r))) return false
  m.holds.push({ id: m.novoId(), dono: j, x, y, rExt: r, rInt: Math.max(5, Math.round((r * 9) / 28)) })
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
  if (!pr || m.desabado[p]) return false
  if (nivel < 0) {
    if (!pr.portas.length) { m.msg(j, 'Predio sem porta'); return false }
    const max = Math.round(HP.barricadaPorta * engenharia(m, j))
    const falta = max - m.portaHp[p]
    if (falta <= 0) { m.msg(j, 'Barricada da porta ja esta inteira'); return false }
    if (!cobrar(m, j, Math.ceil((CUSTO.barricadaPorta * Math.min(falta, HP.barricadaPorta)) / HP.barricadaPorta))) return false
    m.portaHp[p] = max
    m.msg(j, m.portaHp[p] === falta ? 'Porta barricada: zumbi tem que derrubar antes de entrar' : 'Barricada da porta consertada')
  } else {
    if (nivel < 1 || nivel > pr.andares) { m.msg(j, 'Andar invalido'); return false }
    let bar = m.patamar.get(p)
    const falta = HP.barricadaPatamar - (bar ? bar[nivel] : 0)
    if (falta <= 0) { m.msg(j, 'Patamar do andar ' + nivel + ' ja esta barricado'); return false }
    if (!cobrar(m, j, Math.ceil((CUSTO.barricadaPatamar * falta) / HP.barricadaPatamar))) return false
    if (!bar) { bar = new Int16Array(pr.andares + 1); m.patamar.set(p, bar) }
    bar[nivel] = HP.barricadaPatamar
    m.msg(j, 'Patamar do andar ' + nivel + ' barricado: a horda para na escada ate quebrar')
  }
  m.versaoEstruturas++
  return true
}

/**
 * Guarnicao: na preparacao a tropa ja esta no andar. No combate ela desce do caminhao
 * na porta e sobe a escada ao vivo; so atira quando chega.
 */
/** Engenharia de Campo (arvore R1): muro 15% mais barato */
export function fatorMuro(m: Mundo, j: number): number { return temNo(m, j, R1) ? ARV.muroFator : 1 }

export function criarGuarnicao(m: Mundo, j: number, p: number, tipo: number, nivel: number): boolean {
  if (!exercito(m, j)) return false
  const pr = m.grade.predios[p], st = GUARNICOES[tipo]
  if (!pr || !st) return false
  if (m.desabado[p]) { m.msg(j, 'Prédio desabado'); return false }
  if (!liberado(m, j, NO_GUARNICAO[tipo] ?? -1)) { m.msg(j, st.nome + ': libere na árvore'); return false }
  // sniper, morteiro e torreta sao postos fixos: sempre no teto
  if (!ehMovel(tipo)) nivel = pr.andares
  if (nivel < 0 || nivel > pr.andares) { m.msg(j, 'Andar invalido'); return false }
  if (m.guarnicaoDe[p] + st.soldados > m.lotacao(p)) { m.msg(j, 'Predio lotado (' + m.lotacao(p) + ' soldados)'); return false }
  const emPrep = m.fase === FASE_PREP
  if (!emPrep && !pr.portas.length) { m.msg(j, 'Predio sem porta: so na preparacao'); return false }
  if (!emPrep) {
    // porta tomada por zumbis: nao desembarca
    const e = m.e, c0 = pr.portas[0]
    for (let i = 0; i < e.hi; i++) if (e.tipo[i] === T_ZUMBI && e.camada[i] < 0 && m.celDe[i] === c0) { m.msg(j, 'Porta tomada por zumbis'); return false }
  }
  if (!cobrar(m, j, st.custo)) return false
  interiorDe(m, p)
  const gu: Guarnicao = ehMovel(tipo) ? novoEsquadrao(m, j, p, nivel) : {
    id: m.novoId(), predio: p, andar: nivel, tipo, dono: j, pentes: st.pentes + 2 * (m.jogadores[j]?.melhorias[U_PENTES] ?? 0), municao: st.pente, recarga: 0, soldados: [], ativa: true,
    movel: false, modo: 0, dx: 0, dy: 0, ax: pr.cx, ay: pr.cy, campo: null, campoCel: -1, calmo: 0, ameaca: 0, zx: 0, zy: 0,
    nivel: 1, investido: st.custo, fogo: 0, fx: 0, fy: 0, campoVer: -1, cheio: 0, origem: 1, proxPatrulha: 0, limpar: 0, limpaDesde: 0, abortos: 0, limpezas: 0, patrulha: 0, dMelhor: Infinity, tMelhor: 0, tiros: 0, abates: 0, sinais: 0, reabastecer: 0, escolta: 0, postura: 0, posturaAte: 0, posturaAbates: 0, posturaN: 0,
  }
  if (!gu.movel) m.guarnicoes.push(gu)
  if (!gu.movel) gu.borda = escolherBorda(m, p, gu)
  else if (!emPrep) gu.modo = Q_ABRIGANDO
  const g = m.grade
  for (let k = 0; k < st.soldados; k++) {
    const c = pr.portas[0] ?? g.cel(pr.cx, pr.cy)
    const i = m.e.criar(T_SOLDADO, g.centroX(c), g.centroY(c))
    if (i < 0) break
    m.e.sub[i] = tipo; m.e.dono[i] = j; m.e.hp[i] = HP.soldado; m.e.alvo[i] = gu.id
    gu.soldados.push(i)
    // esquadrao posto no predio se espalha (terreo e teto); torreta, sniper e morteiro ficam no andar escolhido
    const meu = gu.movel ? andarDaVez(k, pr.andares) : nivel
    m.e.folego[i] = meu
    if (emPrep) { posicionarNoNivel(m, i, p, meu, gu.soldados.length - 1 + m.guarnicaoDe[p]); m.e.estado[i] = S_POSTO }
    else { m.celDe[i] = c; soldadoEntra(m, i, p); m.e.estado[i] = S_SUBINDO }
    // posto fixo: a tripulacao ja comeca no ponto da borda do teto
    if (emPrep && gu.borda) [m.e.x[i], m.e.y[i]] = lugarNoPosto(m, gu, k)
    m.nSoldados++
  }
  gu.cheio = gu.soldados.length
  if (!gu.movel) m.guarnicaoDe[p] += gu.soldados.length
  m.versaoEstruturas++
  return true
}

/** vida extra das melhorias de engenharia */
function engenharia(m: Mundo, j: number): number { return 1 + 0.25 * (m.jogadores[j]?.melhorias[U_ENGENHARIA] ?? 0) }
/** desconto da logistica (reabastecer e subir nivel) */
function logistica(m: Mundo, j: number): number { return 1 - 0.25 * (m.jogadores[j]?.melhorias[U_LOGISTICA] ?? 0) }

export function precoHold(r: number): number { return Math.round((CUSTO.hold * r) / HOLD.padrao) }
export function precoNivel(m: Mundo, gu: Guarnicao): number {
  if (gu.nivel >= NIVEL.max) return 0
  return Math.round(GUARNICOES[gu.tipo].custo * NIVEL.preco[gu.nivel - 1] * logistica(m, gu.dono))
}
export function precoPente(m: Mundo, gu: Guarnicao): number { return Math.max(1, Math.round(GUARNICOES[gu.tipo].custo * PRECO_PENTE * logistica(m, gu.dono))) }
export function pentesMax(m: Mundo, gu: Guarnicao): number { return GUARNICOES[gu.tipo].pentes + 2 * (m.jogadores[gu.dono]?.melhorias[U_PENTES] ?? 0) }
/** reembolso: fracao da fase vezes a tropa que ainda esta viva (esquadrao quase morto vale pouco) */
export function valorReembolso(m: Mundo, gu: Guarnicao): number {
  const cheio = gu.cheio || (gu.movel ? 8 : GUARNICOES[gu.tipo].soldados)
  const vivos = Math.min(1, gu.soldados.length / cheio)
  return Math.floor(gu.investido * (m.fase === FASE_PREP ? REEMBOLSO.preparacao : REEMBOLSO.combate) * vivos)
}

function minha(m: Mundo, j: number, id: number): Guarnicao | null {
  const gu = m.guarnicoes.find((g) => g.id === id && g.ativa)
  if (!gu || gu.dono !== j) return null
  return gu
}

/** sobe a guarnicao (ou esquadrao) um nivel: mais dano, cadencia, alcance e pente */
export function subirNivel(m: Mundo, j: number, id: number): boolean {
  const gu = minha(m, j, id)
  if (!gu) return false
  if (gu.nivel >= NIVEL.max) { m.msg(j, 'Ja esta no nivel maximo'); return false }
  const preco = precoNivel(m, gu)
  if (!cobrar(m, j, preco)) return false
  gu.nivel++; gu.investido += preco
  m.msg(j, GUARNICOES[gu.tipo].nome + ' no nivel ' + gu.nivel)
  m.versaoEstruturas++
  return true
}

/** desfaz a guarnicao: devolve o investido (inteiro na preparacao, metade no surto); os soldados vao embora */
export function reembolsar(m: Mundo, j: number, id: number): boolean {
  const gu = minha(m, j, id)
  if (!gu) return false
  const valor = valorReembolso(m, gu)
  const e = m.e
  for (const i of gu.soldados.slice()) {
    if (e.tipo[i] !== T_SOLDADO) continue
    if (e.camada[i] >= 0 && e.degrau[i] > 0) m.interiores[e.camada[i]]?.liberarDegrau(e.andar[i], e.degrau[i])
    e.remover(i); m.nSoldados--
  }
  if (!gu.movel && gu.predio >= 0) m.guarnicaoDe[gu.predio] = Math.max(0, m.guarnicaoDe[gu.predio] - gu.soldados.length)
  gu.soldados = []; gu.ativa = false
  m.jogadores[j].dinheiro += valor
  m.msg(j, 'Reembolso: $' + valor)
  m.versaoEstruturas++
  return true
}

/** pentes de volta ao maximo (so faz sentido fora da zona: dentro a recarga e infinita) */
export function reabastecer(m: Mundo, j: number, id: number): boolean {
  const gu = minha(m, j, id)
  if (!gu) return false
  // Torreta da arvore: municao finita, sem recarga
  if (gu.tipo === G_METRALHADORA && !m.jogadores[j].livre) { m.msg(j, 'Torreta automatizada não recarrega'); return false }
  const falta = pentesMax(m, gu) - gu.pentes
  if (falta <= 0) { m.msg(j, 'Pentes cheios'); return false }
  if (!cobrar(m, j, falta * precoPente(m, gu))) return false
  gu.pentes += falta
  if (gu.municao <= 0 && gu.recarga === 0) gu.recarga = 1
  m.msg(j, 'Reabastecido: ' + gu.pentes + ' pentes')
  return true
}

/** ordem de fogo: o morteiro bate o ponto (ponte, barricada, muro) em vez de procurar zumbi */
export function ordemDeFogo(m: Mundo, j: number, id: number, x: number, y: number): boolean {
  const gu = minha(m, j, id)
  if (!gu || gu.tipo !== 2) return false
  if (m.fase !== FASE_COMBATE) { m.msg(j, 'Ordem de fogo so no surto'); return false }
  const st = GUARNICOES[2], pr = m.grade.predios[gu.predio]
  const z = gu.andar * 3 + 1.5, alc = (st.alcanceBase + st.alcancePorM * z) * NIVEL.alcance[gu.nivel - 1]
  const dx = x - pr.cx, dy = y - pr.cy, d2 = dx * dx + dy * dy
  if (d2 > alc * alc || d2 < st.alcanceMin * st.alcanceMin) { m.msg(j, 'Fora do alcance do morteiro (' + Math.round(alc) + ' m)'); return false }
  gu.fogo = 8; gu.fx = x; gu.fy = y
  m.msg(j, 'Morteiro: fogo no ponto')
  return true
}

/** muro avulso: barra uma rua sem precisar de zona (tambem e ponto destrutivel) */
export function criarMuro(m: Mundo, j: number, pts: number[]): boolean {
  if (!exercito(m, j)) return false
  if (pts.length < 4) return false
  const g = m.grade
  let comp = 0
  for (let k = 0; k + 3 < pts.length; k += 2) { const dx = pts[k + 2] - pts[k], dy = pts[k + 3] - pts[k + 1]; comp += Math.sqrt(dx * dx + dy * dy) }
  if (comp < 3) return false
  if (comp > MURO_AVULSO.maxM) { m.msg(j, 'Muro de ate ' + MURO_AVULSO.maxM + ' m'); return false }
  const cels: number[] = []
  g.linha(pts, CEL * 0.9, (c) => { if (g.tipo[c] === G_LIVRE && g.zona[c] === 0 && g.portaDe[c] < 0 && cels.indexOf(c) < 0) cels.push(c) })
  if (!cels.length) { m.msg(j, 'Muro so na rua, fora de zona'); return false }
  const e = m.e
  for (const c of cels) for (let i = m.hash.cabeca[c]; i >= 0; i = m.hash.prox[i]) if (e.tipo[i] === T_ZUMBI) { m.msg(j, 'Ha zumbis no caminho do muro'); return false }
  if (!cobrar(m, j, Math.ceil(Math.ceil(comp) * MURO_AVULSO.porM * fatorMuro(m, j)))) return false
  const hp = HP.muroSegmento * engenharia(m, j)
  m.murosAvulsos.push({ pts: pts.slice(), dono: j })
  for (let k = 0; k < cels.length; k += 6) {
    const s: Segmento = { id: m.segmentos.length, zona: -1, dono: j, celulas: cels.slice(k, k + 6), hp, hpMax: hp, portao: false, rompido: false }
    m.segmentos.push(s)
    for (const c of s.celulas) { g.tipo[c] = G_MURO; g.seg[c] = s.id; g.mudou(c) }
  }
  // quem ficou em cima do muro desce para o lado
  for (let i = 0; i < e.hi; i++) {
    if ((e.tipo[i] !== T_CIVIL && e.tipo[i] !== T_SOLDADO) || e.camada[i] >= 0) continue
    if (g.tipo[g.cel(e.x[i], e.y[i])] !== G_MURO) continue
    const d = m.celulaLivrePerto(e.x[i], e.y[i], (cc) => g.tipo[cc] === G_LIVRE, 3)
    if (d >= 0) { e.x[i] = g.centroX(d); e.y[i] = g.centroY(d) }
  }
  g.versao++; m.versaoEstruturas++
  return true
}

/** melhoria do exercito (tela de loadout): sobe um nivel da melhoria k */
export function comprarMelhoria(m: Mundo, j: number, k: number): boolean {
  if (!exercito(m, j)) return false
  const st = MELHORIAS[k], jog = m.jogadores[j]
  if (!st) return false
  const nv = jog.melhorias[k]
  if (nv >= st.precos.length) { m.msg(j, st.nome + ' ja no maximo'); return false }
  if (!cobrar(m, j, st.precos[nv])) return false
  jog.melhorias[k] = nv + 1
  m.msg(j, st.nome + ' nivel ' + (nv + 1))
  return true
}
