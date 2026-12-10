/*
 * ARMADILHAS DA HORDA (jogador zumbi): o espelho das armadilhas do exercito. Numeros em ARMADILHAS_H.
 *   casulo   escondido; soldado a `gatilho` m: soltam `leva` zumbis e o casulo some
 *   bolsa    escondida; soldado a `gatilho` m ou o comando detonar: estouro (fila de mutantes.ts)
 *   Casulo e bolsa so armam ARMADILHA_H.arma s depois de postos, longe da tropa (ARMADILHA_H.longeTropa);
 *   casulo e bolsa no surto tem recarga (a bile nao: ja tem teto e dura pouco). Armada ou nao, nao segura o fim da partida.
 *   bile     visivel; marca as celulas do raio em m.bileDe: civil em panico e soldado da rua andam
 *            a `lento` (civis.ts, esquadroes.ts leem lentoEm so quando ha bile)
 * Escondidas aparecem para o exercito com drone por cima ou soldado a VE_ARMADILHA_H m; explosao do
 * exercito no raio destroi (combate.ts chama destruirArmadilhasH).
 * Custo: a cada 2 passos, por armadilha, so as celulas do hash em volta (nunca varre as entidades).
 */
import { AH_BILE, AH_BOLSA, AH_CASULO, ARMADILHA_H, ARMADILHAS_H, CEL, DRONE, G_LIVRE, T_CIVIL, T_SOLDADO, VE_ARMADILHA_H, Z_CACANDO } from './constantes.ts'
import { ARV_H, H_CARAPACA, temNoH } from './arvore.ts'
import { estouro } from './mutantes.ts'
import { FASE_COMBATE, FASE_FIM, TIME_EXERCITO, TIME_ZUMBI, type ArmadilhaH, type Mundo } from './mundo.ts'

/** comando `armadilhaH [tipo, x, y]` */
export function criarArmadilhaH(m: Mundo, j: number, tipo: number, x: number, y: number): boolean {
  const jog = m.jogadores[j]
  if (!jog || jog.time !== TIME_ZUMBI) { if (jog) m.msg(j, 'So o comandante da horda'); return false }
  const st = ARMADILHAS_H[tipo]
  if (!st || m.fase === FASE_FIM) return false
  if (tipo === AH_BILE && m.fase !== FASE_COMBATE) { m.msg(j, 'Bile: só no surto'); return false }
  if (m.armadilhasH.filter((a) => a.dono === j && a.tipo === tipo).length >= st.max) { m.msg(j, st.nome + ': limite de ' + st.max); return false }
  const g = m.grade
  const c = m.celulaLivrePerto(x, y, (cc) => g.tipo[cc] === G_LIVRE && g.zona[cc] === 0, 3)
  if (c < 0) { m.msg(j, st.nome + ': toque na rua, fora de zona'); return false }
  const ax = g.centroX(c), ay = g.centroY(c)
  for (const a of m.armadilhasH) { const dx = a.x - ax, dy = a.y - ay; if (dx * dx + dy * dy < 16) { m.msg(j, 'Já há armadilha aí'); return false } }
  if (tipo !== AH_BILE && tropaPerto(m, ax, ay, ARMADILHA_H.longeTropa)) { m.msg(j, st.nome + ': tropa a menos de ' + ARMADILHA_H.longeTropa + ' m'); return false }
  const comb = m.fase === FASE_COMBATE, rec = comb && tipo !== AH_BILE
  if (rec && m.passo < (jog.recargas.armadilhaH ?? 0)) { m.msg(j, 'Recarregando: ' + Math.ceil(((jog.recargas.armadilhaH ?? 0) - m.passo) / 2.5) + ' s'); return false }
  if (jog.biomassa < st.custo) { m.msg(j, 'Biomassa insuficiente (' + st.custo + ')'); return false }
  jog.biomassa -= st.custo
  if (rec) jog.recargas.armadilhaH = m.passo + m.emPassos(ARMADILHA_H.recarga)
  const a: ArmadilhaH = {
    id: m.novoId(), tipo, dono: j, x: ax, y: ay, ate: tipo === AH_BILE ? m.passo + m.emPassos(ARMADILHAS_H[AH_BILE].dur as number) : 0, vista: tipo === AH_BILE, pago: st.custo,
    arma: tipo === AH_BILE ? 0 : comb ? m.passo + m.emPassos(ARMADILHA_H.arma) : -1,
  }
  m.armadilhasH.push(a)
  if (tipo === AH_BILE) marcarBile(m)
  m.versaoEstruturas++
  return true
}

/** comando `detonarH [id]`: a bolsa do jogador estoura agora (so no surto) */
export function detonarH(m: Mundo, j: number, id: number): boolean {
  const k = m.armadilhasH.findIndex((a) => a.id === id && a.dono === j && a.tipo === AH_BOLSA)
  if (k < 0 || m.fase !== FASE_COMBATE) return false
  const a = m.armadilhasH[k]
  if (a.arma < 0 || m.passo < a.arma) { m.msg(j, 'Bolsa ainda armando'); return false }
  estourar(m, m.armadilhasH[k])
  m.armadilhasH.splice(k, 1)
  m.versaoEstruturas++
  return true
}

/** soldado da rua ou posto ativo a menos de r m */
function tropaPerto(m: Mundo, x: number, y: number, r: number): boolean {
  const e = m.e, g = m.grade, r2 = r * r
  for (const gu of m.guarnicoes) {
    if (!gu.ativa) continue
    if (gu.predio >= 0 && !gu.movel) { const p = g.predios[gu.predio], dx = p.cx - x, dy = p.cy - y; if (dx * dx + dy * dy < r2) return true; continue }
    for (const s of gu.soldados) { const dx = e.x[s] - x, dy = e.y[s] - y; if (dx * dx + dy * dy < r2) return true }
  }
  return false
}

function estourar(m: Mundo, a: ArmadilhaH): void {
  const st = ARMADILHAS_H[AH_BOLSA]
  estouro(m, a.x, a.y, a.dono, st.raio, st.dano as number, st.infecta as number, st.estrutura as number)
}

/** fator de velocidade de civil e soldado na celula (bile) */
export function lentoEm(m: Mundo, c: number): number { return m.bileDe && m.bileDe[c] ? (ARMADILHAS_H[AH_BILE].lento as number) : 1 }

/** refaz o mapa da bile (criar e expirar: raro) */
function marcarBile(m: Mundo): void {
  const g = m.grade, W = g.W, H = g.H
  const biles = m.armadilhasH.filter((a) => a.tipo === AH_BILE)
  m.nBile = biles.length
  if (!biles.length) { if (m.bileDe) m.bileDe.fill(0); return }
  if (!m.bileDe) m.bileDe = new Uint8Array(g.tipo.length)
  else m.bileDe.fill(0)
  const r = ARMADILHAS_H[AH_BILE].raio, r2 = r * r, rc = Math.ceil(r / CEL)
  for (const b of biles) {
    const cx0 = Math.floor(b.x / CEL), cy0 = Math.floor(b.y / CEL)
    for (let cy = Math.max(0, cy0 - rc); cy <= Math.min(H - 1, cy0 + rc); cy++) for (let cx = Math.max(0, cx0 - rc); cx <= Math.min(W - 1, cx0 + rc); cx++) {
      const dx = (cx + 0.5) * CEL - b.x, dy = (cy + 0.5) * CEL - b.y
      if (dx * dx + dy * dy <= r2) m.bileDe[cy * W + cx] = 1
    }
  }
}

/** por passo do combate (trabalho a cada 2 passos) */
export function passoArmadilhasH(m: Mundo): void {
  if (m.fase !== FASE_COMBATE || !m.armadilhasH.length || (m.passo & 1) !== 1) return
  const e = m.e, g = m.grade, W = g.W, H = g.H, cab = m.hashAlvo.cabeca, prox = m.hashAlvo.prox
  // bile que secou
  if (m.armadilhasH.some((a) => a.tipo === AH_BILE && a.ate <= m.passo)) {
    m.armadilhasH = m.armadilhasH.filter((a) => a.tipo !== AH_BILE || a.ate > m.passo)
    marcarBile(m); m.versaoEstruturas++
  }
  const drones = m.aeronaves.filter((a) => a.tipo === 'drone')
  const ve2 = VE_ARMADILHA_H * VE_ARMADILHA_H, dr2 = DRONE.raio * DRONE.raio
  const sai: ArmadilhaH[] = []
  for (const a of m.armadilhasH) {
    if (a.tipo === AH_BILE) continue
    // posta na preparacao: arma contando do surto
    if (a.arma < 0) a.arma = m.passo + m.emPassos(ARMADILHA_H.arma)
    const armada = m.passo >= a.arma
    const st = ARMADILHAS_H[a.tipo], gat = st.gatilho as number, g2 = gat * gat
    const rc = Math.ceil(VE_ARMADILHA_H / CEL), cx0 = Math.floor(a.x / CEL), cy0 = Math.floor(a.y / CEL)
    let dispara = false, ve = false
    for (let cy = Math.max(0, cy0 - rc); cy <= Math.min(H - 1, cy0 + rc) && !dispara; cy++) for (let cx = Math.max(0, cx0 - rc); cx <= Math.min(W - 1, cx0 + rc) && !dispara; cx++) {
      for (let i = cab[cy * W + cx]; i >= 0; i = prox[i]) {
        const t = e.tipo[i]
        if (t !== T_SOLDADO && t !== T_CIVIL) continue
        const dx = e.x[i] - a.x, dy = e.y[i] - a.y, d = dx * dx + dy * dy
        if (t === T_SOLDADO && d <= ve2) ve = true
        if (armada && t === T_SOLDADO && d <= g2) { dispara = true; break }
      }
    }
    if (!a.vista && !ve) for (const d of drones) { const dx = d.x - a.x, dy = d.y - a.y; if (dx * dx + dy * dy <= dr2) { ve = true; break } }
    if (!a.vista && ve) {
      a.vista = true; m.versaoEstruturas++
      for (const jog of m.jogadores) if (jog.time === TIME_EXERCITO) m.msg(jog.id, st.nome + ' da horda descoberto na rua')
    }
    if (!dispara) continue
    sai.push(a)
    if (a.tipo === AH_CASULO) {
      const vida = temNoH(m, a.dono, H_CARAPACA) ? ARV_H.carapaca : 1
      for (let k = 0; k < (st.leva as number); k++) {
        const i = m.criarZumbi(a.x + m.rng.entre(-2, 2), a.y + m.rng.entre(-2, 2), a.dono)
        if (i < 0) break
        e.hp[i] *= vida; e.estado[i] = Z_CACANDO
      }
      if (m.eventos.length < 6000) m.eventos.push(4, a.x, a.y, 0)
      m.msg(a.dono, 'Casulo rompeu')
    } else {
      estourar(m, a)
      m.msg(a.dono, 'Bolsa ácida estourou')
    }
  }
  if (sai.length) { m.armadilhasH = m.armadilhasH.filter((a) => !sai.includes(a)); m.versaoEstruturas++ }
}

/** explosao do exercito no raio destroi casulo e bolsa (sem estourar) */
export function destruirArmadilhasH(m: Mundo, x: number, y: number, raio: number): void {
  const r2 = raio * raio, antes = m.armadilhasH.length
  m.armadilhasH = m.armadilhasH.filter((a) => {
    if (a.tipo === AH_BILE) return true
    const dx = a.x - x, dy = a.y - y
    if (dx * dx + dy * dy > r2) return true
    m.msg(a.dono, ARMADILHAS_H[a.tipo].nome + ' destruído por explosão')
    return false
  })
  if (m.armadilhasH.length !== antes) m.versaoEstruturas++
}
