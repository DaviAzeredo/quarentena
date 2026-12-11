import { C_PANICO, CAMPO, DT, G_MURO, G_PORTAO, INF, M_BAIACU, M_COMUM, M_CORREDOR, M_CUSPIDOR, M_ESCALADOR, M_ESTALADOR, M_PUSTULENTO, MUTACOES, T_CIVIL, T_SOLDADO, T_ZUMBI, Z_CACANDO, Z_CERCO, Z_CONVOCADO, Z_EMBOSCADA, Z_ORDEM, Z_VAGANDO } from './constantes.ts'
import { descer } from './campo.ts'
import { PASSA_ZUMBI, type Mundo } from './mundo.ts'
import { entrarPredio } from './predios.ts'
import { danificarSegmento } from './estruturas.ts'
import { atrasoNaCelula } from './armadilhas.ts'
import { acordarDentro, alarmar } from './moradores.ts'
import { atratorEm, descerAlvo, descerAtrator, naFonteDoAtrator } from './campos.ts'
import { fatorFrenesi } from './poderes.ts'
import { cuspir } from './mutantes.ts'


/** a horda sem alvo segue o baiacu a ate esta distancia (m) */
export const SEGUE_BAIACU = 40
const MAX_BAIACUS = 64
/** zumbis na partida a partir dos quais o longe decide mais devagar */
export const MULTIDAO = 60000
/** rascunho do laco (so vale dentro de uma chamada); a lista que fica e a do mundo */
const coleta = new Int32Array(MAX_BAIACUS)

/** zumbis na rua */
export function passoZumbis(m: Mundo): void {
  const e = m.e, g = m.grade
  // zumbis dentro so importa para zona rompida (caida = rompida com zumbi dentro); sem nenhuma, nem le
  // a zona da celula (uma falta de cache por zumbi no mapa de 6,7 milhoes de celulas)
  let contaZona = false
  for (const z of m.zonas) { z.zumbisDentro = 0; if (z.rompida) contaZona = true }
  // baiacus na rua: a horda sem alvo vai atras do tanque. A cada 4 passos cada baiacu marca (na mira,
  // que na rua o zumbi nao usa) os zumbis em volta pelo hash; o zumbi so confere a marca
  // (a lista e do passo anterior: montada no proprio laco, sem varrer as entidades de novo)
  const nb = m.nBaiacus
  if ((m.passo & 3) === 0) marcarSeguidores(m)
  let nColeta = 0
  // So o laco quente (timer e LOD) fica aqui; a decisao mora em funcoes proprias. Ramo raro que roda
  // pela primeira vez (porta, grito, colonia) faz o V8 jogar fora o codigo otimizado da funcao: com
  // tudo num laco so, o resto das 50 mil entidades rodava lento (picos de 100-500 ms)
  const tp = e.tipo, cam = e.camada, sub = e.sub, celDe = m.celDe, zona = g.zona, timer = e.timer, estado = e.estado, armDe = m.armDe
  const cgA = m.cgAlvo, alvoZ = m.alvoZ
  // cache do valor do campo de alvo por zumbi: zera quando o campo troca ou a grade grossa muda
  const aCel = m.alvoCel, aVal = m.alvoVal
  if (cgA) { const chave = cgA.geracao + ':' + m.grossa!.versao; if (chave !== m.alvoChave) { m.alvoChave = chave; aCel.fill(-1) } }
  const temArm = m.armadilhas.length > 0
  // horda enorme (mais de 60 mil): quem esta longe de qualquer alvo decide a cada 4 passos, nao 2
  // (segue a velocidade guardada no meio; de perto nada muda)
  const multidao = m.nZumbis > MULTIDAO
  for (let i = 0; i < e.hi; i++) {
    if (tp[i] !== T_ZUMBI || cam[i] >= 0) continue
    const sb = sub[i]
    if (sb === M_BAIACU && nColeta < MAX_BAIACUS) coleta[nColeta++] = i
    const c = celDe[i]
    if (contaZona) { const zn = zona[c]; if (zn > 0) m.zonas[zn - 1].zumbisDentro++ }
    if (timer[i] > 0) { timer[i]--; continue }
    const st = MUTACOES[sb]
    const es = estado[i]
    if (es === Z_EMBOSCADA) { emboscadaRua(m, i, c, velDe(m, st.vel, c, temArm, armDe, i)); continue }
    if (es === Z_CONVOCADO && convocado(m, i, c, velDe(m, st.vel, c, temArm, armDe, i))) continue
    let a: number
    if (cgA !== null) { if (aCel[i] === c) a = aVal[i]; else { a = cgA.valor(c); aCel[i] = c; aVal[i] = a } }
    else a = alvoZ[c]
    // estalador nao vaga: sem alvo a vista volta para a colonia (e espera de novo na emboscada)
    if (st === MUTACOES[M_ESTALADOR] && e.estado[i] === Z_CACANDO && e.alvo[i] >= 0 && a > CAMPO.visao) { e.estado[i] = Z_EMBOSCADA; continue }
    // LOD: quem esta longe de tudo so decide de vez em quando e segue a velocidade guardada
    const fase = (i + m.passo)
    if (a > 8) {
      const est = e.estado[i]
      // multidao: a meia distancia (mais de 24 m) decide a cada 2 passos; o zumbi leva 2-3 passos por celula
      const cada = a <= CAMPO.visao ? (multidao && a > 16 ? 1 : 0) : est === Z_CERCO || est === Z_ORDEM || multidao ? 3 : 1
      if ((fase & cada) !== 0) { if (est !== Z_CERCO && (e.vx[i] !== 0 || e.vy[i] !== 0)) m.integrar(i, PASSA_ZUMBI); continue }
    }
    decidirZumbi(m, i, c, a, st, velDe(m, st.vel, c, temArm, armDe, i), fase, nb)
  }
  m.baiacus.set(coleta.subarray(0, nColeta)); m.nBaiacus = nColeta
}

/** velocidade na celula: armadilha de atraso so le o mapa se ha armadilha; frenesi do dono acelera */
function velDe(m: Mundo, v: number, c: number, temArm: boolean, armDe: Int16Array, i: number): number {
  const w = temArm && armDe[c] >= 0 ? v * atrasoNaCelula(m, c) : v
  return m.frenesis.length ? w * fatorFrenesi(m, i) : w
}

/** estalador indo para a porta do predio escolhido; entra para esperar */
function emboscadaRua(m: Mundo, i: number, c: number, vel: number): void {
  const e = m.e, g = m.grade, W = g.W, H = g.H
  // estalador vai para a porta do predio escolhido e entra para esperar
  const pr = g.predios[e.alvo[i]]
  const porta = pr?.portas[0]
  if (porta === undefined) { e.estado[i] = Z_CACANDO; return }
  if (c === porta) { entrarPredio(m, i, pr.id); e.estado[i] = Z_EMBOSCADA; e.alvo[i] = pr.id; return }
  // pelo caminho (em reta empacava na quina): chegou numa porta de colonia, entra nela
  if (m.temColonias && m.colonias[c] !== INF) {
    const pd = g.portaDe[c]
    if (m.colonias[c] === 0 && pd >= 0) { entrarPredio(m, i, pd); e.estado[i] = Z_EMBOSCADA; e.alvo[i] = pd; return }
    const n = descer(m.colonias, W, H, g.tipo, PASSA_ZUMBI, c)
    if (n >= 0) { m.moverParaCelula(i, n, vel * 0.6, PASSA_ZUMBI); return }
  }
  m.mover(i, g.centroX(porta) - e.x[i], g.centroY(porta) - e.y[i], vel * 0.6, PASSA_ZUMBI)
}

/** grito do jogador zumbi: corre pelo campo do grito; false = acabou, segue a decisao normal */
function convocado(m: Mundo, i: number, c: number, vel: number): boolean {
  const e = m.e, g = m.grade, W = g.W, H = g.H
  const gr = m.gritos.find((gg) => gg.ate > m.passo && gg.dono === e.alvo[i])
  if (!gr || gr.campo[c] === INF || gr.campo[c] === 0) e.estado[i] = Z_CACANDO
  else {
    const n = descer(gr.campo, W, H, g.tipo, PASSA_ZUMBI, c)
    if (n >= 0) { m.moverParaCelula(i, n, vel * 1.5, PASSA_ZUMBI); return true }
    e.estado[i] = Z_CACANDO
  }
  return false
}

/** decisao do zumbi da rua que passou pelo LOD: cacar, ouvir o tiro, seguir o baiacu, cercar ou vagar */
function decidirZumbi(m: Mundo, i: number, c: number, a: number, st: (typeof MUTACOES)[number], vel: number, fase: number, nb: number): void {
  const e = m.e, g = m.grade, W = g.W, H = g.H, rng = m.rng
  const cab = m.hashAlvo.cabeca, prox = m.hashAlvo.prox
  const sub = e.sub[i]
  // cuspidor: soldado a tiro de cuspe (rua ou posto no teto), para e cospe
  if (sub === M_CUSPIDOR && cuspir(m, i, c)) return
  // baiacu e o ariete: sem ninguem encostado (12 m) vai direto a muro, barricada e porta trancada
  const ariete = sub === M_BAIACU && a > 8 && m.temAtrator && atratorEm(m, c) !== INF
  if (a <= CAMPO.visao && !ariete) {
    e.estado[i] = Z_CACANDO
    const pd = g.portaDe[c]
    if (pd >= 0 && m.ocCiv[pd] + m.ocSold[pd] + m.moradores[pd] > 0 && a <= 2) {
      // barricada do exercito ou porta trancada pelos moradores: arromba na rua (a vista da tropa)
      // o escalador entra pela janela: barricada e tranca nao o seguram
      if (sub !== M_ESCALADOR && (m.portaHp[pd] > 0 || m.trancaHp[pd] > 0)) { atacarPorta(m, i, pd, st.danoMuro * DT); return }
      entrarPredio(m, i, pd)
      // quem ficou em casa agora tem zumbi dentro
      if (m.moradores[pd] > 0) acordarDentro(m, pd)
      return
    }
    if (a <= 8) {
      // alvo perto: procura no hash 3x3. O corredor olha 5x5 e prefere quem foge (civil em panico)
      // ao soldado: corta pelo lado da tropa e persegue a fuga
      const cx = c % W, cy = (c - cx) / W, R = sub === M_CORREDOR ? 2 : 1
      let melhor = -1, dm = 1e9, nm = 1e9
      for (let dy = -R; dy <= R; dy++) {
        const ny = cy + dy
        if (ny < 0 || ny >= H) continue
        for (let dx = -R; dx <= R; dx++) {
          const nx = cx + dx
          if (nx < 0 || nx >= W) continue
          const n = ny * W + nx
          for (let j = cab[n]; j >= 0; j = prox[j]) {
            const t = e.tipo[j]
            if (t !== T_CIVIL && t !== T_SOLDADO) continue
            const ddx = e.x[j] - e.x[i], ddy = e.y[j] - e.y[i], d2 = ddx * ddx + ddy * ddy
            const nota = sub !== M_CORREDOR || d2 < 0.81 ? d2 : t === T_SOLDADO ? d2 * 9 : e.estado[j] === C_PANICO ? d2 * 0.5 : d2
            if (nota < nm) { nm = nota; dm = d2; melhor = j }
          }
        }
      }
      if (melhor >= 0) {
        if (dm < 0.81) {
          m.mordeu(sub)
          if (e.tipo[melhor] === T_CIVIL) m.infectar(melhor, e.dono[i])
          else { const hp = e.hp[melhor] - m.danoEm(melhor, st.ataque); if (hp <= 0) m.infectar(melhor, e.dono[i]); else e.hp[melhor] = hp; e.timer[i] = 2 }
          // pustulento estoura na mordida (o estouro vai para a fila)
          if (sub === M_PUSTULENTO) m.estourarPustulento(i)
          return
        }
        // arrancada: a 8 m do alvo o zumbi da o bote (x1,3)
        m.mover(i, e.x[melhor] - e.x[i], e.y[melhor] - e.y[i], dm < 64 ? vel * 1.3 : vel, PASSA_ZUMBI)
        return
      }
    }
    const n = descerAlvo(m, c)
    if (n >= 0) { m.moverParaCelula(i, n, vel, PASSA_ZUMBI); return }
  }

  // barulho de tiro perto (~120 m): a horda converge para a luta (o estalador fica na colonia)
  if (m.temRuido && sub !== M_ESTALADOR && !ariete) {
    const r = m.ruido[c]
    if (r !== INF && r > 4) {
      const n = descer(m.ruido, W, H, g.tipo, PASSA_ZUMBI, c)
      if (n >= 0) { e.estado[i] = Z_CACANDO; m.moverParaCelula(i, n, vel, PASSA_ZUMBI); return }
    }
  }
  // ordem do comandante da horda (reunir, atacar, fingir): so o zumbi ocioso obedece
  const ch = m.cmdHorda
  if (ch && (ch.ativa[0] || ch.ativa[1]) && !ariete) {
    const o = ch.ordemDe(i, c, sub)
    if (o >= 0) {
      const n = ch.proximo(m, o, c)
      if (n >= 0) { e.estado[i] = Z_ORDEM; m.moverParaCelula(i, n, vel, PASSA_ZUMBI); return }
      if (n === -2) { e.estado[i] = Z_VAGANDO; e.vx[i] = 0; e.vy[i] = 0; return }
    }
  }
  // sem alvo: a horda segue o baiacu mais perto (ate 40 m) e cerca o que ele cerca
  const b = e.mira[i]
  if (b >= 0 && nb > 0 && (sub === M_COMUM || sub === M_CORREDOR)) {
    if (e.tipo[b] === T_ZUMBI && e.sub[b] === M_BAIACU && e.camada[b] < 0) {
      const dx = e.x[b] - e.x[i], dy = e.y[b] - e.y[i], db = dx * dx + dy * dy
      if (db <= SEGUE_BAIACU * SEGUE_BAIACU) {
        if (db > 36) { e.estado[i] = Z_CACANDO; m.mover(i, dx, dy, vel, PASSA_ZUMBI); return }
      } else e.mira[i] = -1
    } else e.mira[i] = -1
  }

  if (m.temAtrator && atratorEm(m, c) !== INF) {
    if (naFonteDoAtrator(m, c)) {
      // cerco: so decide a cada 4 passos, com dano x4
      // cerco: decide a cada 4 passos (LOD acima), dano x4
      e.estado[i] = Z_CERCO
      e.vx[i] = 0; e.vy[i] = 0
      const pd = g.portaDe[c]
      // porta com gente: barricada do exercito ou porta trancada pelos moradores, arromba; aberta, entra
      if (pd >= 0 && m.ocCiv[pd] + m.ocSold[pd] + m.moradores[pd] > 0) {
        // chegou pelo faro numa casa quieta: os moradores ouvem e trancam antes (ou fogem)
        if (m.moradores[pd] > 0 && !m.alarmado[pd]) alarmar(m, pd)
        if (sub !== M_ESCALADOR && (m.portaHp[pd] > 0 || m.trancaHp[pd] > 0)) atacarPorta(m, i, pd, st.danoMuro * DT * 4)
        else { entrarPredio(m, i, pd); if (m.moradores[pd] > 0) acordarDentro(m, pd) }
        return
      }
      const cx = c % W, cy = (c - cx) / W
      let bateu = false
      for (let dy = -1; dy <= 1 && !bateu; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = cx + dx, ny = cy + dy
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue
        const n = ny * W + nx, t = g.tipo[n]
        if (t === G_MURO || t === G_PORTAO) { danificarSegmento(m, g.seg[n], st.danoMuro * DT * 4); bateu = true; break }
      }
      if (!bateu) {
        // marca de horda ou muro ja rompido: anda em volta
        const ax = rng.f() - 0.5, ay = rng.f() - 0.5
        m.mover(i, ax, ay, vel * 0.4, PASSA_ZUMBI)
      }
      return
    }
    e.estado[i] = Z_CACANDO
    const n = descerAtrator(m, c)
    if (n >= 0) { m.moverParaCelula(i, n, vel, PASSA_ZUMBI); return }
  }

  // vaga (ja passou pelo LOD de 2 passos)
  e.estado[i] = Z_VAGANDO
  if ((fase & 3) === 0) {
    if (rng.f() < 0.4) {
      const ax = rng.f() - 0.5, ay = rng.f() - 0.5, l = Math.sqrt(ax * ax + ay * ay) + 1e-6
      e.vx[i] = (ax / l) * vel * 0.35; e.vy[i] = (ay / l) * vel * 0.35
    } else { e.vx[i] = 0; e.vy[i] = 0 }
  }
  if (e.vx[i] !== 0 || e.vy[i] !== 0) m.integrar(i, PASSA_ZUMBI)
}

export function atacarPorta(m: Mundo, i: number, p: number, dano: number): void {
  if (m.portaHp[p] <= 0) {
    // porta trancada pelos moradores (mais fraca que a barricada; nao aparece como barricada)
    const t = m.trancaHp[p] - Math.ceil(dano)
    m.trancaHp[p] = t < 0 ? 0 : t
    if (t <= 0) m.eventos.push(4, m.e.x[i], m.e.y[i], 0)
    m.e.estado[i] = Z_CERCO; m.e.vx[i] = 0; m.e.vy[i] = 0
    return
  }
  const hp = m.portaHp[p] - Math.ceil(dano)
  m.portaHp[p] = hp < 0 ? 0 : hp
  if (hp <= 0) { m.versaoEstruturas++; m.eventos.push(4, m.e.x[i], m.e.y[i], 0) }
  m.e.estado[i] = Z_CERCO
  m.e.vx[i] = 0; m.e.vy[i] = 0
}

/** cada baiacu marca na mira dos zumbis comuns e corredores da rua a ate SEGUE_BAIACU (o mais perto vence) */
function marcarSeguidores(m: Mundo): void {
  const e = m.e, g = m.grade, W = g.W, H = g.H, cab = m.hash.cabeca, prox = m.hash.prox
  const rc = Math.ceil(SEGUE_BAIACU / 3), r2 = SEGUE_BAIACU * SEGUE_BAIACU
  for (let k = 0; k < m.nBaiacus; k++) {
    const b = m.baiacus[k], bx = e.x[b], by = e.y[b]
    if (e.tipo[b] !== T_ZUMBI || e.sub[b] !== M_BAIACU || e.camada[b] >= 0) continue
    const c0x = Math.floor(bx / 3), c0y = Math.floor(by / 3)
    for (let cy = Math.max(0, c0y - rc); cy <= Math.min(H - 1, c0y + rc); cy++)
      for (let cx = Math.max(0, c0x - rc); cx <= Math.min(W - 1, c0x + rc); cx++)
        for (let j = cab[cy * W + cx]; j >= 0; j = prox[j]) {
          if (e.tipo[j] !== T_ZUMBI || (e.sub[j] !== M_COMUM && e.sub[j] !== M_CORREDOR)) continue
          const dx = e.x[j] - bx, dy = e.y[j] - by, d = dx * dx + dy * dy
          if (d > r2) continue
          const a = e.mira[j]
          if (a >= 0 && a !== b && e.tipo[a] === T_ZUMBI && e.sub[a] === M_BAIACU) {
            const ax = e.x[j] - e.x[a], ay = e.y[j] - e.y[a]
            if (ax * ax + ay * ay <= d) continue
          }
          e.mira[j] = b
        }
  }
}
