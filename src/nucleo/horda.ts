import { BIOMASSA, DT, C_SALVO, DRONE, G_LIVRE, INF, LIMITE, M_ESTALADOR, MUTACOES, RAIO_DESCOBRE_SOLDADO, RECARGA, T_CIVIL, T_SOLDADO, T_ZUMBI, Z_CONVOCADO, Z_EMBOSCADA } from './constantes.ts'
import { entrarPredio } from './predios.ts'
import { FASE_PREP, PASSA_ZUMBI, TIME_ZUMBI, type Mundo } from './mundo.ts'

function zumbi(m: Mundo, j: number): boolean {
  if (m.timeDe(j) !== TIME_ZUMBI) { m.msg(j, 'So o comandante da horda'); return false }
  return true
}
function gastar(m: Mundo, j: number, v: number): boolean {
  const jog = m.jogadores[j]
  if (jog.biomassa < v) { m.msg(j, 'Biomassa insuficiente (' + v + ')'); return false }
  jog.biomassa -= v
  return true
}
function recarga(m: Mundo, j: number, k: string, s: number): boolean {
  const jog = m.jogadores[j], livre = jog.recargas[k] ?? 0
  if (m.passo < livre) { m.msg(j, 'Recarregando: ' + Math.ceil((livre - m.passo) / 10) + ' s'); return false }
  jog.recargas[k] = m.passo + m.emPassos(s)
  return true
}

/** foco escolhido na preparacao: escondido do exercito ate o surto */
export function marcarFoco(m: Mundo, j: number, x: number, y: number): boolean {
  if (!zumbi(m, j)) return false
  if (m.fase !== FASE_PREP) return false
  const meus = m.focos.filter((f) => f.dono === j)
  if (meus.length >= LIMITE.focosPorJogador) { m.focos.splice(m.focos.indexOf(meus[0]), 1) }
  const g = m.grade, c = g.cel(x, y)
  if (g.tipo[c] !== G_LIVRE || g.zona[c] > 0) { m.msg(j, 'Foco precisa estar na rua, fora de zona'); return false }
  m.focos.push({ x, y, dono: j, oculto: true })
  m.versaoEstruturas++
  return true
}

/** inicio do surto: cada foco solta seus zumbis (nunca dentro de zona) */
export function soltarFocos(m: Mundo): void {
  const humanos = m.focos.some((f) => f.dono >= 0)
  const primeiroZumbi = m.jogadores.findIndex((jj) => jj.time === TIME_ZUMBI)
  const lista = humanos ? m.focos.filter((f) => f.dono >= 0) : m.focos.map((f) => ({ ...f, dono: primeiroZumbi }))
  const g = m.grade, n = m.cfg.zumbisPorFoco ?? 8
  for (const f of lista) {
    const c = m.celulaLivrePerto(f.x, f.y, (cc) => g.tipo[cc] === G_LIVRE && g.zona[cc] === 0, 60)
    if (c < 0) continue
    for (let k = 0; k < n; k++) m.criarZumbi(g.centroX(c) + m.rng.entre(-3, 3), g.centroY(c) + m.rng.entre(-3, 3), f.dono)
  }
  if (!humanos) {
    // a horda da IA tambem arma emboscadas: estaladores escondidos perto dos focos
    let k = 0
    for (const f of lista) for (let t = 0; t < 2; t++) {
      const p = predioParaEmboscada(m, f.x + m.rng.entre(-150, 150), f.y + m.rng.entre(-150, 150), 120)
      if (p >= 0 && esconderEstalador(m, p, f.dono) >= 0) k++
    }
    void k
  }
  m.focos = lista.map((f) => ({ ...f, oculto: false }))
  m.zumbisIniciados = true
  m.versaoEstruturas++
}

export function marcaDeHorda(m: Mundo, j: number, x: number, y: number): boolean {
  if (!zumbi(m, j) || !gastar(m, j, BIOMASSA.marca)) return false
  m.marcas.push({ x, y, dono: j, ate: m.passo + m.emPassos(30) })
  m.versaoEstruturas++
  return true
}

/** grito: zumbis do jogador num raio de 60 m correm para o ponto por 8 s */
export function grito(m: Mundo, j: number, x: number, y: number): boolean {
  if (!zumbi(m, j) || !recarga(m, j, 'grito', RECARGA.grito)) return false
  const g = m.grade, campo = new Uint16Array(g.tipo.length)
  const c = g.cel(x, y)
  m.fontes[0] = c
  m.calc.calcular(campo, g.tipo, PASSA_ZUMBI, m.fontes, null, 1, 2 * 22)
  m.gritos = m.gritos.filter((gg) => gg.dono !== j)
  m.gritos.push({ x, y, dono: j, ate: m.passo + m.emPassos(8), raio: 60, campo })
  const e = m.e
  for (let i = 0; i < e.hi; i++) {
    if (e.tipo[i] !== T_ZUMBI || e.camada[i] >= 0 || e.dono[i] !== j) continue
    if (campo[g.cel(e.x[i], e.y[i])] !== INF) { e.estado[i] = Z_CONVOCADO; e.alvo[i] = j }
  }
  if (m.eventos.length < 6000) m.eventos.push(5, x, y, 60)
  return true
}

export function mutar(m: Mundo, j: number, x: number, y: number, tipo: number): boolean {
  if (!zumbi(m, j)) return false
  const st = MUTACOES[tipo]
  if (!st || tipo === 0) return false
  const e = m.e
  let melhor = -1, dm = 40 * 40
  for (let i = 0; i < e.hi; i++) {
    if (e.tipo[i] !== T_ZUMBI || e.dono[i] !== j || e.sub[i] !== 0) continue
    const dx = e.x[i] - x, dy = e.y[i] - y, d = dx * dx + dy * dy
    if (d < dm) { dm = d; melhor = i }
  }
  if (melhor < 0) { m.msg(j, 'Nenhum zumbi seu comum a 40 m'); return false }
  let predio = -1
  if (tipo === M_ESTALADOR) {
    predio = predioParaEmboscada(m, e.x[melhor], e.y[melhor], 120)
    if (predio < 0) { m.msg(j, 'Estalador precisa de um predio com porta a 120 m'); return false }
  }
  if (!gastar(m, j, st.custo)) return false
  e.sub[melhor] = tipo; e.hp[melhor] = st.hp
  if (tipo === M_ESTALADOR) { e.estado[melhor] = Z_EMBOSCADA; e.alvo[melhor] = predio; e.folego[melhor] = 0 }
  return true
}

/** novo foco: infecta um civil isolado, longe de tropas */
export function novoFoco(m: Mundo, j: number, x: number, y: number): boolean {
  if (!zumbi(m, j)) return false
  const e = m.e
  for (const gu of m.guarnicoes) {
    if (!gu.ativa) continue
    const p = gu.predio >= 0 ? m.grade.predios[gu.predio] : { cx: gu.ax, cy: gu.ay }, dx = p.cx - x, dy = p.cy - y
    if (dx * dx + dy * dy < 50 * 50) { m.msg(j, 'Tropas perto demais'); return false }
  }
  let melhor = -1, dm = 25 * 25
  for (let i = 0; i < e.hi; i++) {
    if (e.tipo[i] !== T_CIVIL || e.camada[i] >= 0 || e.estado[i] === C_SALVO) continue
    const dx = e.x[i] - x, dy = e.y[i] - y, d = dx * dx + dy * dy
    if (d < dm) { dm = d; melhor = i }
  }
  if (melhor < 0) { m.msg(j, 'Nenhum civil exposto a 25 m'); return false }
  if (!gastar(m, j, BIOMASSA.novoFoco)) return false
  if (!recarga(m, j, 'novoFoco', RECARGA.novoFoco)) { m.jogadores[j].biomassa += BIOMASSA.novoFoco; return false }
  m.infectar(melhor, j)
  return true
}

export function passoHorda(m: Mundo): void {
  if (m.passo % 5 === 0) for (const jog of m.jogadores) if (jog.time === TIME_ZUMBI) jog.biomassa += BIOMASSA.porSegundo * 5 * DT
  if (m.marcas.length && m.marcas.some((mk) => mk.ate <= m.passo)) { m.marcas = m.marcas.filter((mk) => mk.ate > m.passo); m.versaoEstruturas++ }
  if (m.gritos.length) m.gritos = m.gritos.filter((gg) => gg.ate > m.passo)
}

/** predio com porta mais perto (para o estalador se esconder) */
export function predioParaEmboscada(m: Mundo, x: number, y: number, raio: number): number {
  let melhor = -1, dm = raio * raio
  for (const p of m.grade.predios) {
    if (!p.portas.length) continue
    const c = p.portas[0], dx = m.grade.centroX(c) - x, dy = m.grade.centroY(c) - y, d = dx * dx + dy * dy
    if (d < dm) { dm = d; melhor = p.id }
  }
  return melhor
}

/** estalador escondido ja dentro do predio (IA da horda no inicio do surto) */
export function esconderEstalador(m: Mundo, p: number, dono: number): number {
  const pr = m.grade.predios[p]
  const c = pr.portas[0]
  const i = m.criarZumbi(m.grade.centroX(c), m.grade.centroY(c), dono, M_ESTALADOR)
  if (i < 0) return -1
  m.celDe[i] = c
  entrarPredio(m, i, p)
  m.e.estado[i] = Z_EMBOSCADA; m.e.alvo[i] = p; m.e.folego[i] = 0
  return i
}

/**
 * Emboscada escondida so aparece para o exercito quando um soldado chega perto
 * (RAIO_DESCOBRE_SOLDADO) ou um drone passa com a varredura por cima.
 */
export function revelarEmboscadas(m: Mundo): void {
  const e = m.e
  const ocultos: number[] = []
  for (let i = 0; i < e.hi; i++) if (e.tipo[i] === T_ZUMBI && e.sub[i] === M_ESTALADOR && e.estado[i] === Z_EMBOSCADA && e.folego[i] === 0) ocultos.push(i)
  if (!ocultos.length) return
  const olhos: number[] = [] // x, y, raio2
  for (const a of m.aeronaves) if (a.tipo === 'drone') olhos.push(a.x, a.y, DRONE.raio * DRONE.raio)
  const r2 = RAIO_DESCOBRE_SOLDADO * RAIO_DESCOBRE_SOLDADO
  for (let i = 0; i < e.hi; i++) if (e.tipo[i] === T_SOLDADO) olhos.push(e.x[i], e.y[i], r2)
  for (const i of ocultos) {
    for (let k = 0; k < olhos.length; k += 3) {
      const dx = e.x[i] - olhos[k], dy = e.y[i] - olhos[k + 1]
      if (dx * dx + dy * dy <= olhos[k + 2]) {
        e.folego[i] = 1
        for (const jog of m.jogadores) if (jog.time === 0) m.msg(jog.id, 'Emboscada descoberta! Estalador no predio ' + e.camada[i])
        if (m.eventos.length < 6000) m.eventos.push(6, e.x[i], e.y[i], e.z[i])
        break
      }
    }
  }
}
