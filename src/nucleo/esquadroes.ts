import { CEL, G_LIVRE, GUARNICOES, HP, INF, S_POSTO, S_SUBINDO, T_SOLDADO, T_ZUMBI, VEL, U_PENTES } from './constantes.ts'
import { descer } from './campo.ts'
import { FASE_COMBATE, TIME_EXERCITO, type Guarnicao, type Mundo } from './mundo.ts'

/** soldado atravessa muro e portao da zona (escada de servico): [livre, predio, agua, muro, portao] */
const PASSA_SOLDADO = Uint8Array.from([1, 0, 0, 1, 1])
import { entrarPredio } from './predios.ts'
import { cosseno, seno } from './trig.ts'

/**
 * Esquadroes moveis (infantaria). Andam pela rua como os zumbis, mas com cabeca:
 * - vantagem numerica: horda grande demais para o tamanho do esquadrao -> recua para perto de amigos
 * - vantagem de altura: pressao alta e predio com porta perto -> entra e sobe 2-3 andares; sai quando acalma
 * - flanco: dois esquadroes no mesmo grupo de zumbis -> o segundo abre para o lado
 * - kiting: soldado com zumbi a menos de 6 m da um passo para tras
 * Sniper, morteiro e torreta continuam fixos no predio.
 */
export const Q_PARADO = 0
export const Q_MOVENDO = 1
export const Q_COMBATE = 2
export const Q_RECUANDO = 3
export const Q_ABRIGANDO = 4
export const Q_ABRIGADO = 5
export const Q_SAINDO = 6
export const Q_FLANQUEANDO = 7
export const NOMES_MODO = ['Parado', 'Movendo', 'Em combate', 'Recuando', 'Indo para o alto', 'No alto', 'Descendo', 'Flanqueando']

const RAIO_AMEACA = 36
const SOLDADOS_ESQUADRAO = 8
const RAIO_CAMPO = 2 * 60 // custo: ~180 m de caminho

const d2 = (x: number, y: number) => x * x + y * y

export function ehMovel(tipo: number): boolean { return tipo === 0 }

/** novo esquadrao na rua (preparacao: aparece; combate: desembarca de paraquedas no ponto) */
export function criarEsquadrao(m: Mundo, j: number, x: number, y: number): boolean {
  if (m.timeDe(j) !== TIME_EXERCITO) return false
  const st = GUARNICOES[0], g = m.grade
  const c = m.celulaLivrePerto(x, y, (cc) => g.tipo[cc] === G_LIVRE, 6)
  if (c < 0) { m.msg(j, 'Toque na rua para desembarcar a tropa'); return false }
  const jog = m.jogadores[j]
  if (jog.dinheiro < st.custo) { m.msg(j, 'Orcamento insuficiente (' + st.custo + ')'); return false }
  jog.dinheiro -= st.custo
  const gu = novoEsquadrao(m, j, -1, 0)
  gu.ax = gu.dx = g.centroX(c); gu.ay = gu.dy = g.centroY(c)
  for (let k = 0; k < SOLDADOS_ESQUADRAO; k++) {
    const i = m.e.criar(T_SOLDADO, gu.ax + seno(k * 0.785) * 2.5, gu.ay + cosseno(k * 0.785) * 2.5)
    if (i < 0) break
    m.e.sub[i] = 0; m.e.dono[i] = j; m.e.hp[i] = HP.soldado; m.e.alvo[i] = gu.id; m.e.estado[i] = S_POSTO
    gu.soldados.push(i); m.nSoldados++
  }
  gu.cheio = gu.soldados.length
  m.versaoEstruturas++
  return true
}

export function novoEsquadrao(m: Mundo, j: number, predio: number, andar: number): Guarnicao {
  const st = GUARNICOES[0]
  const gu: Guarnicao = {
    id: m.novoId(), predio, andar, tipo: 0, dono: j, pentes: st.pentes + 2 * (m.jogadores[j]?.melhorias[U_PENTES] ?? 0), municao: st.pente, recarga: 0, soldados: [], ativa: true,
    movel: true, modo: predio >= 0 ? Q_ABRIGADO : Q_PARADO, dx: 0, dy: 0, ax: 0, ay: 0, campo: null, campoCel: -1, calmo: 0, ameaca: 0, zx: 0, zy: 0,
    nivel: 1, investido: st.custo, fogo: 0, fx: 0, fy: 0, campoVer: -1, cheio: 0, origem: predio >= 0 ? 1 : 0, proxPatrulha: 0,
  }
  m.guarnicoes.push(gu)
  return gu
}

/** ordem do jogador: ir para um ponto (sai do predio se estiver nele) */
export function moverEsquadrao(m: Mundo, j: number, id: number, x: number, y: number): boolean {
  const gu = m.guarnicoes.find((g) => g.id === id && g.ativa)
  if (!gu || gu.dono !== j || !gu.movel) return false
  gu.dx = x; gu.dy = y
  gu.modo = gu.predio >= 0 ? Q_SAINDO : Q_MOVENDO
  gu.calmo = 0
  gu.origem = 0
  gu.proxPatrulha = m.passo + m.emPassos(30)
  return true
}

function centro(m: Mundo, gu: Guarnicao): [number, number, number] {
  const e = m.e
  let sx = 0, sy = 0, n = 0
  for (const i of gu.soldados) if (e.camada[i] < 0) { sx += e.x[i]; sy += e.y[i]; n++ }
  return n ? [sx / n, sy / n, n] : [gu.ax, gu.ay, 0]
}

/** zumbis na rua num raio do ponto: quantidade e centroide */
function ameaca(m: Mundo, x: number, y: number, raio: number): [number, number, number] {
  const g = m.grade, W = g.W, H = g.H, e = m.e, cab = m.hash.cabeca, prox = m.hash.prox
  const c0x = Math.floor(x / CEL), c0y = Math.floor(y / CEL), rc = Math.ceil(raio / CEL), r2 = raio * raio
  let n = 0, sx = 0, sy = 0
  for (let cy = Math.max(0, c0y - rc); cy <= Math.min(H - 1, c0y + rc); cy++)
    for (let cx = Math.max(0, c0x - rc); cx <= Math.min(W - 1, c0x + rc); cx++) {
      const c = cy * W + cx
      for (let i = cab[c]; i >= 0; i = prox[i]) {
        
        if (e.tipo[i] !== T_ZUMBI) continue
        const dx = e.x[i] - x, dy = e.y[i] - y
        if (dx * dx + dy * dy <= r2) { n++; sx += e.x[i]; sy += e.y[i] }
      }
    }
  return n ? [n, sx / n, sy / n] : [0, x, y]
}

/** campo de caminho ate a ancora (recalculado so quando a ancora muda de celula) */
function campoAte(m: Mundo, gu: Guarnicao, x: number, y: number, limite = RAIO_CAMPO): Uint16Array {
  const g = m.grade, c = m.celulaLivrePerto(x, y, (cc) => PASSA_SOLDADO[g.tipo[cc]] === 1, 4)
  if (!gu.campo) gu.campo = new Uint16Array(g.tipo.length)
  // grade mudou (muro novo, ponte caida): o caminho guardado pode passar por onde nao da mais
  if (c >= 0 && (c !== gu.campoCel || gu.campoVer !== g.versao)) {
    m.fontes[0] = c
    m.calc.calcular(gu.campo, g.tipo, PASSA_SOLDADO, m.fontes, null, 1, limite)
    gu.campoCel = c; gu.campoVer = g.versao
  }
  return gu.campo
}

/** decisao tatica do esquadrao: a cada 2 passos (0,8 s) */
function decidir(m: Mundo, gu: Guarnicao): void {
  const g = m.grade
  const [cx, cy, nRua] = centro(m, gu)
  const nTotal = gu.soldados.length
  if (gu.modo === Q_ABRIGADO) {
    const pr = g.predios[gu.predio]
    const [z] = ameaca(m, pr.cx, pr.cy, RAIO_AMEACA * 1.5)
    gu.ameaca = z
    gu.calmo = z === 0 && m.ocZumb[gu.predio] === 0 ? gu.calmo + 2 : 0
    // posta no predio pelo jogador: fica e defende; abrigada por tatica: volta para a rua quando acalma
    if (gu.origem === 0 && gu.calmo > m.emPassos(20)) { gu.modo = Q_SAINDO; gu.dx = pr.cx; gu.dy = pr.cy }
    return
  }
  if (gu.modo === Q_ABRIGANDO || gu.modo === Q_SAINDO || nRua === 0) return
  const [z, zx, zy] = ameaca(m, cx, cy, RAIO_AMEACA)
  gu.ameaca = z; gu.zx = zx; gu.zy = zy
  const ordem = gu.modo === Q_MOVENDO
  if (z === 0) {
    gu.calmo += 2
    if (gu.modo === Q_COMBATE || gu.modo === Q_FLANQUEANDO || (gu.modo === Q_RECUANDO && gu.calmo > m.emPassos(6))) { gu.modo = Q_PARADO; gu.ax = cx; gu.ay = cy }
    if (ordem) { gu.ax = gu.dx; gu.ay = gu.dy; if (d2(cx - gu.dx, cy - gu.dy) < 36) gu.modo = Q_PARADO }
    // tropa de rua parada e calma: patrulha (caca a horda perto dos civis, passa nos predios com gente)
    if (gu.modo === Q_PARADO && gu.origem === 0 && m.fase === FASE_COMBATE && m.passo >= gu.proxPatrulha && gu.calmo > m.emPassos(3)) patrulhar(m, gu, cx, cy)
    return
  }
  gu.calmo = 0
  // 1) vantagem numerica: horda muito maior que o esquadrao -> recua para perto de amigos
  if (z > nTotal * 4) {
    // pressao alta: tenta altura antes de fugir
    const p = predioAlto(m, cx, cy, 35)
    if (p >= 0) { gu.modo = Q_ABRIGANDO; gu.predio = p; gu.andar = Math.min(3, g.predios[p].andares); return }
    const [rx, ry] = refugio(m, gu, cx, cy, zx, zy)
    gu.modo = Q_RECUANDO; gu.ax = rx; gu.ay = ry
    return
  }
  if (z > nTotal * 2) {
    const p = predioAlto(m, cx, cy, 25)
    if (p >= 0) { gu.modo = Q_ABRIGANDO; gu.predio = p; gu.andar = Math.min(3, g.predios[p].andares); return }
  }
  // 2) flanco: outro esquadrao (id menor) no mesmo grupo -> abre 30 m para o lado
  for (const o of m.guarnicoes) {
    if (o === gu || !o.ativa || !o.movel || o.id > gu.id || o.ameaca === 0 || o.predio >= 0) continue
    if (d2(o.zx - zx, o.zy - zy) > 45 * 45) continue
    const [ox, oy] = centro(m, o)
    let vx = zx - ox, vy = zy - oy
    const l = Math.sqrt(vx * vx + vy * vy) || 1
    vx /= l; vy /= l
    // lado escolhido pelo lado em que ja estamos
    const lado = (cx - zx) * -vy + (cy - zy) * vx >= 0 ? 1 : -1
    gu.modo = Q_FLANQUEANDO; gu.ax = zx - vy * 30 * lado - vx * 8; gu.ay = zy + vx * 30 * lado - vy * 8
    return
  }
  // 3) combate: segura posicao (ou segue a ordem atirando)
  if (!ordem) { if (gu.modo !== Q_COMBATE) { gu.ax = cx; gu.ay = cy } gu.modo = Q_COMBATE }
  else { gu.ax = gu.dx; gu.ay = gu.dy }
}

/**
 * Patrulha: o melhor bloco de 12 m com zumbis num raio de 220 m (mais peso onde ha civil e
 * mais perto), sem atacar horda maior que 3x o esquadrao; sem horda, o predio com mais gente em
 * casa perto (a tropa passando faz o predio evacuar para a zona); sem isso, um ponto a 80-140 m.
 */
const RAIO_PATRULHA = 220
function patrulhar(m: Mundo, gu: Guarnicao, cx: number, cy: number): void {
  const g = m.grade, d = m.densidadeZumbis(), bw = Math.ceil(g.W / 4), B = 4 * CEL
  const n = gu.soldados.length
  let melhor = -1, nota = 0
  const r = Math.ceil(RAIO_PATRULHA / B), bx0 = Math.floor(cx / B), by0 = Math.floor(cy / B), bh = Math.ceil(g.H / 4)
  for (let by = Math.max(0, by0 - r); by <= Math.min(bh - 1, by0 + r); by++) for (let bx = Math.max(0, bx0 - r); bx <= Math.min(bw - 1, bx0 + r); bx++) {
    const k = by * bw + bx, z = d[k]
    if (z === 0 || z > n * 3) continue
    const x = (bx + 0.5) * B, y = (by + 0.5) * B, dist = Math.sqrt(d2(x - cx, y - cy))
    if (dist > RAIO_PATRULHA) continue
    const c = g.cel(x, y)
    const civ = m.hashAlvo.cabeca[c] >= 0 ? 2 : 1
    const v = (z * civ) / (1 + dist / 60)
    if (v > nota) { nota = v; melhor = k }
  }
  let tx: number, ty: number
  if (melhor >= 0) { tx = ((melhor % bw) + 0.5) * B; ty = (Math.floor(melhor / bw) + 0.5) * B }
  else {
    let pb = -1, pn = 0
    for (const p of g.predios) {
      if (m.moradores[p.id] <= 0 || !p.portas.length || m.evacuando[p.id]) continue
      const dist = Math.sqrt(d2(p.cx - cx, p.cy - cy))
      if (dist > RAIO_PATRULHA) continue
      const v = m.moradores[p.id] / (1 + dist / 60)
      if (v > pn) { pn = v; pb = p.id }
    }
    if (pb >= 0) { const c = g.predios[pb].portas[0]; tx = g.centroX(c); ty = g.centroY(c) }
    else { const a = m.rng.f() * 6.283185307179586, l = 80 + m.rng.f() * 60; tx = cx + l * cosseno(a); ty = cy + l * seno(a) }
  }
  tx = Math.min(g.W * CEL - 2, Math.max(2, tx)); ty = Math.min(g.H * CEL - 2, Math.max(2, ty))
  gu.dx = tx; gu.dy = ty; gu.modo = Q_MOVENDO
  gu.proxPatrulha = m.passo + m.emPassos(12)
}

/** andar de cada soldado de uma guarnicao posta no predio: a maioria no terreo e no teto */
export function andarDaVez(k: number, F: number): number {
  if (F <= 0) return 0
  const ordem = [0, F, 0, F, Math.round(F / 2), 0, F, Math.max(1, Math.round(F / 3))]
  return Math.min(F, ordem[k % ordem.length])
}

function predioAlto(m: Mundo, x: number, y: number, raio: number): number {
  let melhor = -1, dm = raio * raio
  for (const p of m.grade.predios) {
    if (!p.portas.length || p.andares < 2) continue
    const c = p.portas[0], dx = m.grade.centroX(c) - x, dy = m.grade.centroY(c) - y, d = dx * dx + dy * dy
    if (d < dm && m.ocZumb[p.id] === 0) { dm = d; melhor = p.id }
  }
  return melhor
}

/** amigo mais perto que fica do lado oposto a horda; senao 40 m na direcao contraria */
function refugio(m: Mundo, gu: Guarnicao, cx: number, cy: number, zx: number, zy: number): [number, number] {
  let ux = cx - zx, uy = cy - zy
  const l = Math.sqrt(ux * ux + uy * uy) || 1
  ux /= l; uy /= l
  let melhor: [number, number] | null = null, dm = 250 * 250
  const pontos: [number, number][] = []
  for (const z of m.zonas) if (z.dono === gu.dono && !z.caida) { let sx = 0, sy = 0; for (let k = 0; k < z.pts.length; k += 2) { sx += z.pts[k]; sy += z.pts[k + 1] } pontos.push([sx / (z.pts.length / 2), sy / (z.pts.length / 2)]) }
  for (const o of m.guarnicoes) if (o !== gu && o.ativa && o.dono === gu.dono) {
    if (o.movel && o.predio < 0) { const [ox, oy] = centro(m, o); pontos.push([ox, oy]) } else if (o.predio >= 0) pontos.push([m.grade.predios[o.predio].cx, m.grade.predios[o.predio].cy])
  }
  for (const [px, py] of pontos) {
    const dx = px - cx, dy = py - cy, d = dx * dx + dy * dy
    if (d < dm && dx * ux + dy * uy > 0) { dm = d; melhor = [px, py] }
  }
  return melhor ?? [cx + ux * 40, cy + uy * 40]
}

/** soldados de esquadroes moveis na rua */
export function passoEsquadroes(m: Mundo): void {
  const e = m.e, g = m.grade, W = g.W, H = g.H
  for (const gu of m.guarnicoes) {
    if (!gu.ativa || !gu.movel) continue
    if (((gu.id + m.passo) & 1) === 0) decidir(m, gu)
    // ancora do movimento
    let ancX = gu.ax, ancY = gu.ay, limite = RAIO_CAMPO
    if (gu.modo === Q_MOVENDO) { ancX = gu.dx; ancY = gu.dy; limite = 60000 }
    let portaAbrigo = -1
    if (gu.modo === Q_ABRIGANDO) {
      const pr = g.predios[gu.predio]
      portaAbrigo = pr.portas[0]
      ancX = g.centroX(portaAbrigo); ancY = g.centroY(portaAbrigo)
    }
    const campo = gu.modo === Q_COMBATE ? null : campoAte(m, gu, ancX, ancY, limite)
    const n = gu.soldados.length
    let naRua = 0, dentro = 0
    for (let k = 0; k < n; k++) {
      const i = gu.soldados[k]
      if (e.tipo[i] !== T_SOLDADO) continue
      if (e.camada[i] >= 0) { dentro++; continue }
      naRua++
      if (gu.modo === Q_SAINDO) continue
      const c = m.celDe[i] >= 0 ? m.celDe[i] : g.cel(e.x[i], e.y[i])
      // entrar no predio de abrigo
      if (portaAbrigo >= 0 && c === portaAbrigo) { entrarPredio(m, i, gu.predio); e.estado[i] = S_SUBINDO; m.celDe[i] = -1; continue }
      // kiting: zumbi encostado -> passo para tras
      const perto = zumbiMaisPerto(m, i, c, W, H)
      if (perto >= 0) {
        const dx = e.x[i] - e.x[perto], dy = e.y[i] - e.y[perto]
        if (dx * dx + dy * dy < 36) { m.mover(i, dx, dy, VEL.soldado, PASSA_SOLDADO); continue }
      }
      // posicao na formacao: anel em volta da ancora
      const ang = (k / n) * 6.283185307179586 + gu.id
      const r = k < 6 ? 2.6 : 5
      const tx = ancX + r * cosseno(ang), ty = ancY + r * seno(ang)
      const dx = tx - e.x[i], dy = ty - e.y[i], d2 = dx * dx + dy * dy
      if (d2 < 0.6) { e.vx[i] = 0; e.vy[i] = 0; continue }
      if (campo && campo[c] !== INF && campo[c] > 6) {
        const nx = descer(campo, W, H, g.tipo, PASSA_SOLDADO, c)
        if (nx >= 0) { m.moverParaCelula(i, nx, VEL.soldado, PASSA_SOLDADO); continue }
      }
      m.mover(i, dx, dy, Math.min(VEL.soldado, Math.sqrt(d2) / 0.4), PASSA_SOLDADO)
    }
    if (gu.modo === Q_ABRIGANDO && naRua === 0 && dentro > 0) gu.modo = Q_ABRIGADO
    if (gu.modo === Q_SAINDO && dentro === 0) {
      gu.predio = -1
      gu.origem = 0
      const [cx, cy] = centro(m, gu)
      const ordenado = d2(gu.dx - cx, gu.dy - cy) > 64
      gu.modo = ordenado ? Q_MOVENDO : Q_PARADO
      gu.ax = cx; gu.ay = cy; gu.campoCel = -1
    }
  }
}

function zumbiMaisPerto(m: Mundo, i: number, c: number, W: number, H: number): number {
  const e = m.e, cab = m.hash.cabeca, prox = m.hash.prox
  const cx = c % W, cy = (c - cx) / W
  let melhor = -1, dm = Infinity
  for (let dy = -2; dy <= 2; dy++) {
    const ny = cy + dy
    if (ny < 0 || ny >= H) continue
    for (let dx = -2; dx <= 2; dx++) {
      const nx = cx + dx
      if (nx < 0 || nx >= W) continue
      const n = ny * W + nx
      for (let j = cab[n]; j >= 0; j = prox[j]) {
        
        if (e.tipo[j] !== T_ZUMBI) continue
        const ddx = e.x[j] - e.x[i], ddy = e.y[j] - e.y[i], d = ddx * ddx + ddy * ddy
        if (d < dm) { dm = d; melhor = j }
      }
    }
  }
  return melhor
}
