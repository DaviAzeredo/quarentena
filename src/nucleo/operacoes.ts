/*
 * OPERACOES ESPECIAIS (Ramo 3 da arvore): cinco habilidades com cargas compradas na arvore, so no
 * combate. Comando `ops [h, ...]` (h = 0..4 na ordem de HABILIDADES, teclas 1..5 da aba OPS):
 *   0 paraquedistas [x, y]          esquadrao de 8 no ponto, ja em patrulha (nao reembolsa)
 *   1 incendiario   [ax, ay, bx, by] linha de fogo: ninguem atravessa por OPS.fogo.dur s
 *   2 ataque pesado [ax, ay, bx, by] linha de explosoes que derruba todo predio que pegar
 *   3 blindado      [x, y]          veiculo com a metralhadora da torreta, patrulha a rua sozinho
 *   4 a cura        [x, y]          exige a pesquisa do hospital; zumbi no raio vira civil e passa a
 *                                   cura por contato (chance por s, ate OPS.cura.geracoes)
 * A carga so e gasta depois de toda validacao. A conversao de zumbi em civil acontece num ponto
 * fixo do passo (passoOperacoes), nunca no laco dos zumbis: hash e LOD contam com tipo estavel.
 */
import { C_ABRIGADO, C_PANICO, CEL, DT, G_FOGO, G_LIVRE, GUARNICOES, G_METRALHADORA, HP, NIVEL, OPS, S_POSTO, T_CIVIL, T_SOLDADO, T_ZUMBI, T_VAZIO } from './constantes.ts'
import { FASE_COMBATE, TIME_EXERCITO, type Mundo } from './mundo.ts'
import { ARVORE, HABILIDADES, cargas, gastarCarga } from './arvore.ts'
import { esquadraoNaRua, novoEsquadrao } from './esquadroes.ts'

/** comando `ops`: devolve true se a habilidade saiu (e a carga foi gasta) */
export function usarHabilidade(m: Mundo, j: number, h: number, a: number[]): boolean {
  const jog = m.jogadores[j]
  if (!jog || jog.time !== TIME_EXERCITO || h < 0 || h > 4) return false
  const nome = ARVORE[HABILIDADES[h]].nome
  if (m.fase !== FASE_COMBATE) { m.msg(j, nome + ': só no combate'); return false }
  if (cargas(m, j, h) <= 0) { m.msg(j, nome + ': sem cargas'); return false }
  let ok = false
  if (h === 0) ok = paraquedistas(m, j, a[0], a[1])
  else if (h === 1) ok = incendiario(m, j, a[0], a[1], a[2], a[3])
  else if (h === 2) ok = ataquePesado(m, j, a[0], a[1], a[2], a[3])
  else if (h === 3) ok = blindado(m, j, a[0], a[1])
  else ok = cura(m, j, a[0], a[1])
  if (ok) gastarCarga(m, j, h)
  return ok
}

function paraquedistas(m: Mundo, j: number, x: number, y: number): boolean {
  if (!(Number.isFinite(x) && Number.isFinite(y))) return false
  const gu = esquadraoNaRua(m, j, x, y, 0, true)
  if (!gu) return false
  // elite: nao e a tropa de 800 de graca. Nivel cheio, colete (vida em dobro), mais pentes, e a
  // tatica conta cada um por OPS.para.peso (encara horda maior, so caca)
  const P = OPS.para
  gu.investido = 0
  gu.elite = true
  gu.nivel = P.nivel
  gu.municao = Math.round(GUARNICOES[0].pente * NIVEL.pente[P.nivel - 1])
  gu.pentes += P.pentes
  for (const i of gu.soldados) m.e.hp[i] = HP.soldado * P.vida
  return true
}

/** pontos de uma linha cortada em `comp` m: [ax, ay, bx, by] ou null se curta demais */
function linha(ax: number, ay: number, bx: number, by: number, comp: number): [number, number, number, number] | null {
  if (![ax, ay, bx, by].every(Number.isFinite)) return null
  const dx = bx - ax, dy = by - ay, l = Math.sqrt(dx * dx + dy * dy)
  if (l < 10) return null
  if (l > comp) { bx = ax + (dx / l) * comp; by = ay + (dy / l) * comp }
  return [ax, ay, bx, by]
}

function incendiario(m: Mundo, j: number, ax: number, ay: number, bx: number, by: number): boolean {
  const l = linha(ax, ay, bx, by, OPS.fogo.comp)
  if (!l) { m.msg(j, 'Incendiário: arraste uma linha'); return false }
  const g = m.grade, W = g.W, H = g.H, r = OPS.fogo.meia
  const dx = l[2] - l[0], dy = l[3] - l[1], n = Math.ceil(Math.sqrt(dx * dx + dy * dy) / (CEL / 2))
  const celulas: number[] = []
  for (let k = 0; k <= n; k++) {
    const c0 = g.cel(l[0] + (dx * k) / n, l[1] + (dy * k) / n), x0 = c0 % W, y0 = (c0 - x0) / W
    for (let oy = -r; oy <= r; oy++) for (let ox = -r; ox <= r; ox++) {
      const x = x0 + ox, y = y0 + oy
      if (x < 0 || y < 0 || x >= W || y >= H) continue
      const c = y * W + x
      // so rua livre fora de zona segura (o fogo nao tranca a zona do proprio jogador)
      if (g.tipo[c] !== G_LIVRE || g.zona[c] > 0) continue
      g.tipo[c] = G_FOGO; g.mudou(c); celulas.push(c)
    }
  }
  if (!celulas.length) { m.msg(j, 'Incendiário: só pega na rua'); return false }
  g.versao++
  m.fogos.push({ dono: j, celulas, ate: m.passo + m.emPassos(OPS.fogo.dur) })
  // quem esta na linha: zumbi queima na hora; civil e soldado levam o dano do fogo a cada passo
  queimar(m, celulas, j, true)
  m.versaoEstruturas++
  return true
}

/** dano de fogo nas celulas: `acender` mata o zumbi que estava em cima */
function queimar(m: Mundo, celulas: number[], dono: number, acender: boolean): void {
  const e = m.e, dano = Math.max(1, Math.round(OPS.fogo.danoPorS * DT))
  for (const c of celulas) {
    for (let i = m.hash.cabeca[c]; i >= 0; i = m.hash.prox[i]) if (e.tipo[i] === T_ZUMBI && e.camada[i] < 0) { if (acender) m.matar(i, dono); else m.ferir(i, dano, dono) }
    for (let i = m.hashAlvo.cabeca[c]; i >= 0; i = m.hashAlvo.prox[i]) if (e.tipo[i] !== T_VAZIO && e.camada[i] < 0 && e.tipo[i] !== T_CIVIL) m.ferir(i, dano, dono)
  }
}

function ataquePesado(m: Mundo, j: number, ax: number, ay: number, bx: number, by: number): boolean {
  const l = linha(ax, ay, bx, by, OPS.pesado.comp)
  if (!l) { m.msg(j, 'Ataque pesado: arraste uma linha'); return false }
  m.bombardeios.push({ ax: l[0], ay: l[1], bx: l[2], by: l[3], t: m.passo + m.emPassos(3), dono: j, impactos: 0, pesado: true })
  return true
}

function blindado(m: Mundo, j: number, x: number, y: number): boolean {
  if (!(Number.isFinite(x) && Number.isFinite(y))) return false
  const g = m.grade
  const c = m.celulaLivrePerto(x, y, (cc) => g.tipo[cc] === G_LIVRE, 6)
  if (c < 0) { m.msg(j, 'Blindado: toque na rua'); return false }
  const gu = novoEsquadrao(m, j, -1, 0), st = GUARNICOES[G_METRALHADORA]
  gu.apc = true; gu.investido = 0; gu.pentes = st.pentes; gu.municao = st.pente
  gu.ax = gu.dx = g.centroX(c); gu.ay = gu.dy = g.centroY(c)
  const i = m.e.criar(T_SOLDADO, gu.ax, gu.ay)
  if (i < 0) { gu.ativa = false; return false }
  m.e.sub[i] = 0; m.e.dono[i] = j; m.e.hp[i] = OPS.apc.vida; m.e.alvo[i] = gu.id; m.e.estado[i] = S_POSTO
  gu.soldados.push(i); gu.cheio = 1; m.nSoldados++
  m.versaoEstruturas++
  return true
}

function cura(m: Mundo, j: number, x: number, y: number): boolean {
  if (!m.jogadores[j].curaPronta) { m.msg(j, 'A Cura: falta a pesquisa de um hospital'); return false }
  if (!(Number.isFinite(x) && Number.isFinite(y))) return false
  const g = m.grade, e = m.e, R = OPS.cura.raio, r2 = R * R, rc = Math.ceil(R / CEL)
  const c0 = g.cel(x, y), x0 = c0 % g.W, y0 = (c0 - x0) / g.W
  for (let cy = y0 - rc; cy <= y0 + rc; cy++) for (let cx = x0 - rc; cx <= x0 + rc; cx++) {
    if (cx < 0 || cy < 0 || cx >= g.W || cy >= g.H) continue
    for (let i = m.hash.cabeca[cy * g.W + cx]; i >= 0; i = m.hash.prox[i]) {
      if (e.tipo[i] !== T_ZUMBI || e.curaAte[i] > 0) continue
      const dx = e.x[i] - x, dy = e.y[i] - y
      if (dx * dx + dy * dy <= r2) curar(m, i, 1)
    }
  }
  if (m.eventos.length < 6000) m.eventos.push(2, x, y, R)
  return true
}

/** marca o zumbi: vira civil em OPS.cura.tempo s */
function curar(m: Mundo, i: number, ger: number): void {
  m.e.curaAte[i] = m.passo + m.emPassos(OPS.cura.tempo)
  m.e.curaGer[i] = ger
  m.curando.push(i)
}

/** zumbi vira civil (sem abate: nao paga, nao conta morte) */
function virarCivil(m: Mundo, i: number): void {
  const e = m.e, dentro = e.camada[i] >= 0
  e.tipo[i] = T_CIVIL; e.sub[i] = 0; e.hp[i] = 1; e.dono[i] = -1
  e.estado[i] = dentro ? C_ABRIGADO : C_PANICO; e.alvo[i] = dentro ? e.andar[i] : -1
  e.folego[i] = 255; e.timer[i] = 3; e.mira[i] = -1; e.vx[i] = 0; e.vy[i] = 0
  e.curaAte[i] = 0; e.curaGer[i] = 0
  m.nZumbis--; m.nCivis++; m.curados++
}

/** por passo: fogo (dano e apagar) e cura (contagio e conversao) */
export function passoOperacoes(m: Mundo): void {
  if (m.fogos.length) {
    const g = m.grade
    for (let k = 0; k < m.fogos.length; k++) {
      const f = m.fogos[k]
      if (m.passo < f.ate) { queimar(m, f.celulas, f.dono, false); continue }
      for (const c of f.celulas) if (g.tipo[c] === G_FOGO) { g.tipo[c] = G_LIVRE; g.mudou(c) }
      g.versao++; m.versaoEstruturas++
      m.fogos.splice(k--, 1)
    }
  }
  if (!m.curando.length) return
  const e = m.e, C = OPS.cura, r2 = C.contato * C.contato, chance = C.chance * DT, W = m.grade.W
  const lista = m.curando
  m.curando = []
  for (const i of lista) {
    if (e.tipo[i] !== T_ZUMBI || e.curaAte[i] <= 0) continue // morreu (ou o slot foi reusado)
    if (m.passo >= e.curaAte[i]) { virarCivil(m, i); continue }
    m.curando.push(i)
    // contagio: so na rua, um vizinho por sorteio
    const ger = e.curaGer[i]
    if (ger >= C.geracoes || e.camada[i] >= 0 || m.rng.f() >= chance) continue
    const c = m.celDe[i]
    if (c < 0) continue
    const cx = c % W, cy = (c - cx) / W
    let achou = -1
    for (let dy = -1; dy <= 1 && achou < 0; dy++) for (let dx = -1; dx <= 1 && achou < 0; dx++) {
      const nx = cx + dx, ny = cy + dy
      if (nx < 0 || ny < 0 || nx >= W || ny >= m.grade.H) continue
      const n = ny * W + nx
      for (let q = m.hash.cabeca[n]; q >= 0; q = m.hash.prox[q]) {
        if (q === i || e.tipo[q] !== T_ZUMBI || e.curaAte[q] > 0) continue
        const ddx = e.x[q] - e.x[i], ddy = e.y[q] - e.y[i]
        if (ddx * ddx + ddy * ddy <= r2) { achou = q; break }
      }
    }
    if (achou >= 0) curar(m, achou, ger + 1)
  }
}
