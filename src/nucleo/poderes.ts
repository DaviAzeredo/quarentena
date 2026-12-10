import { CEL, C_SALVO, G_MURO, G_PORTAO, PODERES, T_CIVIL, T_SOLDADO, T_ZUMBI, M_ESTALADOR, Z_CACANDO, Z_EMBOSCADA } from './constantes.ts'
import { danificarSegmento } from './estruturas.ts'
import { ARV_H, H_ACIDO, H_ESPOROS, H_FRENESI, H_INSTINTO, H_NEVOA, H_NINHADA, temNoH } from './arvore.ts'
import { sairPredio } from './predios.ts'
import { TIME_EXERCITO, TIME_ZUMBI, type AreaHorda, type Mundo } from './mundo.ts'

/*
 * PODERES DA HORDA (jogador zumbi humano). Cada um e um comando do lockstep: valida, cobra biomassa,
 * marca a recarga e age. Numeros em PODERES (constantes.ts).
 */

function daHorda(m: Mundo, j: number): boolean {
  if (m.timeDe(j) !== TIME_ZUMBI) { m.msg(j, 'So o comandante da horda'); return false }
  return true
}
/** cobra e marca a recarga juntos (nada gasto se recusar) */
function pagar(m: Mundo, j: number, nome: string, custo: number, recarga: number): boolean {
  const jog = m.jogadores[j], livre = jog.recargas[nome] ?? 0
  if (m.passo < livre) { m.msg(j, 'Recarregando: ' + Math.ceil((livre - m.passo) / 10) + ' s'); return false }
  if (jog.biomassa < custo) { m.msg(j, 'Biomassa insuficiente (' + custo + ')'); return false }
  jog.biomassa -= custo
  if (recarga > 0) jog.recargas[nome] = m.passo + m.emPassos(recarga * (temNoH(m, j, H_INSTINTO) ? ARV_H.instinto : 1))
  return true
}
/** fator [a, b] do no da arvore, ou [1, 1] sem ele */
const forca = (m: Mundo, j: number, no: number, f: number[]) => (temNoH(m, j, no) ? f : [1, 1])
const dentro = (a: AreaHorda, x: number, y: number) => { const dx = x - a.x, dy = y - a.y; return dx * dx + dy * dy <= a.r * a.r }

/** frenesi: seus zumbis da rua no raio correm PODERES.frenesi.fator mais rapido por `dur` s */
export function frenesi(m: Mundo, j: number, x: number, y: number): boolean {
  const P = PODERES.frenesi
  if (!daHorda(m, j) || !pagar(m, j, 'frenesi', P.custo, P.recarga)) return false
  const [fr, fd] = forca(m, j, H_FRENESI, ARV_H.frenesi)
  m.frenesis.push({ x, y, r: P.raio * fr, dono: j, ate: m.passo + m.emPassos(P.dur * fd) })
  if (m.eventos.length < 6000) m.eventos.push(5, x, y, P.raio * fr)
  return true
}

/** fator de velocidade do zumbi i (frenesi do dono dele sobre ele) */
export function fatorFrenesi(m: Mundo, i: number): number {
  const e = m.e
  for (const f of m.frenesis) if (f.dono === e.dono[i] && dentro(f, e.x[i], e.y[i])) return PODERES.frenesi.fator
  return 1
}

/** despertar: zumbis seus dentro de predios com porta no raio saem para a rua e vao ao ponto */
export function despertar(m: Mundo, j: number, x: number, y: number): boolean {
  const P = PODERES.despertar
  if (!daHorda(m, j)) return false
  const e = m.e, g = m.grade, r2 = P.raio * P.raio
  const lista: number[] = []
  for (let i = 0; i < e.hi && lista.length < P.max; i++) {
    if (e.tipo[i] !== T_ZUMBI || e.camada[i] < 0 || e.dono[i] !== j) continue
    // estalador na colonia e a emboscada: fica
    if (e.sub[i] === M_ESTALADOR && e.estado[i] === Z_EMBOSCADA) continue
    const p = g.predios[e.camada[i]]
    if (!p.portas.length) continue
    const dx = p.cx - x, dy = p.cy - y
    if (dx * dx + dy * dy <= r2) lista.push(i)
  }
  if (!lista.length) { m.msg(j, 'Nenhum zumbi seu dentro de predio a ' + P.raio + ' m'); return false }
  if (!pagar(m, j, 'despertar', P.custo, P.recarga)) return false
  for (const i of lista) { const b = e.camada[i]; sairPredio(m, i, b, 0); e.estado[i] = Z_CACANDO; e.alvo[i] = -1 }
  m.marcas.push({ x, y, dono: j, ate: m.passo + m.emPassos(30) })
  m.msg(j, lista.length + ' zumbis sairam dos predios')
  m.versaoEstruturas++
  return true
}

/** acido: corroi muro, portao e barricada (e a tranca dos moradores) no raio */
export function acido(m: Mundo, j: number, x: number, y: number): boolean {
  const P = PODERES.acido
  if (!daHorda(m, j)) return false
  const [fdano, fraio] = forca(m, j, H_ACIDO, ARV_H.acido), raio = P.raio * fraio, dano = P.dano * fdano
  const g = m.grade, W = g.W, H = g.H, cel = CEL
  const cx0 = Math.floor(x / cel), cy0 = Math.floor(y / cel), rc = Math.ceil(raio / cel), r2 = raio * raio
  const segs = new Set<number>(), portas = new Set<number>()
  for (let cy = Math.max(0, cy0 - rc); cy <= Math.min(H - 1, cy0 + rc); cy++) for (let cx = Math.max(0, cx0 - rc); cx <= Math.min(W - 1, cx0 + rc); cx++) {
    const dx = (cx + 0.5) * cel - x, dy = (cy + 0.5) * cel - y
    if (dx * dx + dy * dy > r2) continue
    const c = cy * W + cx, t = g.tipo[c]
    if ((t === G_MURO || t === G_PORTAO) && g.seg[c] >= 0) segs.add(g.seg[c])
    const pd = g.portaDe[c]
    if (pd >= 0 && (m.portaHp[pd] > 0 || m.trancaHp[pd] > 0)) portas.add(pd)
  }
  if (!segs.size && !portas.size) { m.msg(j, 'Nada para corroer: toque num muro, portao ou porta barricada'); return false }
  if (!pagar(m, j, 'acido', P.custo, P.recarga)) return false
  for (const s of [...segs].sort((a, b) => a - b)) danificarSegmento(m, s, dano)
  for (const p of [...portas].sort((a, b) => a - b)) { m.portaHp[p] = Math.max(0, m.portaHp[p] - dano); m.trancaHp[p] = Math.max(0, m.trancaHp[p] - dano) }
  if (m.eventos.length < 6000) m.eventos.push(2, x, y, raio)
  m.versaoEstruturas++
  return true
}

/** nevoa: zumbi dentro some da tela do exercito e so leva tiro a ate PODERES.nevoa.tiro m */
export function nevoa(m: Mundo, j: number, x: number, y: number): boolean {
  const P = PODERES.nevoa
  if (!daHorda(m, j) || !pagar(m, j, 'nevoa', P.custo, P.recarga)) return false
  const [fr, fd] = forca(m, j, H_NEVOA, ARV_H.nevoa)
  m.nevoas.push({ x, y, r: P.raio * fr, dono: j, ate: m.passo + m.emPassos(P.dur * fd) })
  m.versaoEstruturas++
  return true
}

/** o ponto esta numa nevoa? (poucas: laco direto) */
export function naNevoa(m: Mundo, x: number, y: number): boolean {
  for (const a of m.nevoas) if (dentro(a, x, y)) return true
  return false
}

/** ninho: predio com porta, fora de zona, sem tropa e sem especial do exercito */
export function ninho(m: Mundo, j: number, p: number): boolean {
  const P = PODERES.ninho, g = m.grade, pr = g.predios[p]
  if (!daHorda(m, j)) return false
  if (!pr || !pr.portas.length || m.desabado[p]) { m.msg(j, 'Ninho precisa de predio com porta'); return false }
  if (g.zona[pr.portas[0]] > 0) { m.msg(j, 'Ninho nao pode ficar dentro de zona segura'); return false }
  if (m.guarnicaoDe[p] > 0 || m.especiais.some((s) => s.predio === p)) { m.msg(j, 'Predio ocupado pelo exercito'); return false }
  if (m.ninhos.some((n) => n.predio === p)) { m.msg(j, 'Ja e ninho'); return false }
  if (m.ninhos.filter((n) => n.dono === j).length >= P.max) { m.msg(j, 'Limite de ' + P.max + ' ninhos'); return false }
  if (!pagar(m, j, 'ninho', P.custo, 0)) return false
  m.ninhos.push({ predio: p, dono: j, prox: m.passo + m.emPassos(cadaNinho(m, j)) })
  m.versaoEstruturas++
  return true
}

/** segundos entre levas do ninho (Ninhada: 30% mais rapido) */
export function cadaNinho(m: Mundo, j: number): number { return PODERES.ninho.cada * (temNoH(m, j, H_NINHADA) ? ARV_H.ninhada : 1) }

/** esporos: infecta ate `max` civis expostos (rua, fora de zona) no raio, sem tropa perto */
export function esporos(m: Mundo, j: number, x: number, y: number): boolean {
  const P = PODERES.esporos
  if (!daHorda(m, j)) return false
  const [fr, fmax] = forca(m, j, H_ESPOROS, ARV_H.esporos), raio = P.raio * fr, max = P.max * fmax
  const e = m.e, g = m.grade, r2 = raio * raio, t2 = P.tropa * P.tropa
  const civis: [number, number][] = []
  for (let i = 0; i < e.hi; i++) {
    const t = e.tipo[i]
    if (t !== T_CIVIL && t !== T_SOLDADO) continue
    const dx = e.x[i] - x, dy = e.y[i] - y, d = dx * dx + dy * dy
    if (t === T_SOLDADO) { if (d < t2) { m.msg(j, 'Tropa perto demais'); return false } continue }
    if (e.camada[i] >= 0 || e.estado[i] === C_SALVO || d > r2 || g.zona[g.cel(e.x[i], e.y[i])] > 0) continue
    civis.push([d, i])
  }
  if (!civis.length) { m.msg(j, 'Nenhum civil exposto a ' + raio + ' m'); return false }
  if (!pagar(m, j, 'esporos', P.custo, P.recarga)) return false
  civis.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  for (const [, i] of civis.slice(0, max)) m.infectar(i, j)
  return true
}

/** por passo: prazos das areas e as levas dos ninhos */
export function passoPoderes(m: Mundo): void {
  if (m.frenesis.length) m.frenesis = m.frenesis.filter((f) => f.ate > m.passo)
  if (m.nevoas.length && m.nevoas.some((f) => f.ate <= m.passo)) { m.nevoas = m.nevoas.filter((f) => f.ate > m.passo); m.versaoEstruturas++ }
  if (!m.ninhos.length) return
  const P = PODERES.ninho, e = m.e, g = m.grade
  const fica = m.ninhos.filter((n) => {
    const pr = g.predios[n.predio]
    if (m.desabado[n.predio]) { aviso(m, n.dono, 'Ninho destruido: o predio desabou'); return false }
    if (m.guarnicaoDe[n.predio] > 0) { aviso(m, n.dono, 'Ninho limpo: a tropa ocupou o predio'); return false }
    if (m.passo < n.prox) return true
    n.prox = m.passo + m.emPassos(cadaNinho(m, n.dono))
    const porta = pr.portas[0], px = g.centroX(porta), py = g.centroY(porta), l2 = P.limpa * P.limpa
    for (let i = 0; i < e.hi; i++) {
      if (e.tipo[i] !== T_SOLDADO || e.camada[i] >= 0) continue
      const dx = e.x[i] - px, dy = e.y[i] - py
      if (dx * dx + dy * dy < l2) { aviso(m, n.dono, 'Ninho limpo: soldado na porta'); return false }
    }
    for (let k = 0; k < P.leva; k++) m.criarZumbi(px + m.rng.entre(-2, 2), py + m.rng.entre(-2, 2), n.dono)
    return true
  })
  if (fica.length !== m.ninhos.length) { m.ninhos = fica; m.versaoEstruturas++ }
}

function aviso(m: Mundo, dono: number, txt: string): void {
  m.msg(dono, txt)
  for (const jog of m.jogadores) if (jog.time === TIME_EXERCITO) m.msg(jog.id, txt.replace('Ninho', 'Ninho da horda'))
}
