import { fatorPassiva } from './economia.ts'
import { noSetor } from './setor.ts'
import { N_MUTACOES, BIOMASSA, DT, C_SALVO, DRONE, G_LIVRE, INF, LIMITE, M_BAIACU, M_CORREDOR, M_ESTALADOR, MUTACOES, PASSOS_POR_S, RAIO_DESCOBRE_SOLDADO, RECARGA, T_CIVIL, T_SOLDADO, T_ZUMBI, Z_CACANDO, Z_CONVOCADO, Z_EMBOSCADA } from './constantes.ts'
import { entrarPredio, sairPredio } from './predios.ts'
import { ARV_H, H_CARAPACA, H_CONTAGIO, H_INSTINTO, H_METABOLISMO, H_SIMBIOSE, temNoH } from './arvore.ts'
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
  jog.recargas[k] = m.passo + m.emPassos(s * (temNoH(m, j, H_INSTINTO) ? ARV_H.instinto : 1))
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
  if (!noSetor(m.setor, x, y, 60)) { m.msg(j, 'Foco precisa estar no setor'); return false }
  m.focos.push({ x, y, dono: j, oculto: true })
  m.versaoEstruturas++
  return true
}

/** inicio do surto: cada foco solta seus zumbis (nunca dentro de zona) */
export function soltarFocos(m: Mundo): void {
  const humanos = m.focos.some((f) => f.dono >= 0)
  const primeiroZumbi = m.jogadores.findIndex((jj) => jj.time === TIME_ZUMBI)
  const lista = humanos ? m.focos.filter((f) => f.dono >= 0) : m.focos.map((f) => ({ ...f, dono: primeiroZumbi }))
  for (const f of lista) brotarNoFoco(m, f.x, f.y, f.dono)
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

/** os zumbis de um foco (na rua livre mais perto, nunca em zona) */
function brotarNoFoco(m: Mundo, x: number, y: number, dono: number): number {
  const g = m.grade, n = m.cfg.zumbisPorFoco ?? 8
  const c = m.celulaLivrePerto(x, y, (cc) => g.tipo[cc] === G_LIVRE && g.zona[cc] === 0, 60)
  if (c < 0) return 0
  for (let k = 0; k < n; k++) m.criarZumbi(g.centroX(c) + m.rng.entre(-3, 3), g.centroY(c) + m.rng.entre(-3, 3), dono)
  return n
}

/** tutorial da horda: horda zerada renasce nos focos (a partida nao acaba no meio da aula) */
export function renascerNosFocos(m: Mundo): number {
  let n = 0
  for (const f of m.focos) n += brotarNoFoco(m, f.x, f.y, f.dono)
  if (!n) return 0
  m.contarPopulacao()
  for (const jog of m.jogadores) if (jog.time === TIME_ZUMBI) m.msg(jog.id, 'Tutorial: a horda caiu e renasceu nos focos')
  return n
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
    if (e.sub[i] === M_ESTALADOR) continue // estalador e da colonia: o grito nao o tira de la
    if (campo[g.cel(e.x[i], e.y[i])] !== INF) { e.estado[i] = Z_CONVOCADO; e.alvo[i] = j }
  }
  if (m.eventos.length < 6000) m.eventos.push(5, x, y, 60)
  return true
}

/** biomassa da mutacao (Metabolismo: 30% mais barata) */
export function custoMutacao(m: Mundo, j: number, tipo: number): number { return Math.round(MUTACOES[tipo].custo * (temNoH(m, j, H_METABOLISMO) ? ARV_H.metabolismo : 1)) }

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
  if (!gastar(m, j, custoMutacao(m, j, tipo))) return false
  e.sub[melhor] = tipo; e.hp[melhor] = st.hp * (temNoH(m, j, H_CARAPACA) ? ARV_H.carapaca : 1)
  m.jogadores[j].mutacoes++
  if (m.mem) m.mem.foco(e.x[melhor], e.y[melhor])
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
  const ct = temNoH(m, j, H_CONTAGIO) ? ARV_H.contagio : 1, custo = Math.round(BIOMASSA.novoFoco * ct)
  if (!gastar(m, j, custo)) return false
  if (!recarga(m, j, 'novoFoco', RECARGA.novoFoco * ct)) { m.jogadores[j].biomassa += custo; return false }
  if (m.mem) m.mem.foco(e.x[melhor], e.y[melhor])
  m.infectar(melhor, j)
  return true
}

/**
 * Evolucao natural (sem jogador zumbi humano a horda evolui sozinha, na linha que combinamos):
 * com o tempo de surto, parte dos zumbis comuns da rua vira corredor (rapido), estalador (vai se
 * esconder num predio e embosca) e baiacu (lento, muita vida e ataque, arromba muro). Cotas pela
 * fracao da horda; poucos por vez, sorteados pelo rng do mundo (deterministico).
 */
const EVOLUCAO: { sub: number; aPartirS: number; fracao: number }[] = [
  { sub: M_CORREDOR, aPartirS: 60, fracao: 0.12 },
  { sub: M_ESTALADOR, aPartirS: 150, fracao: 0.03 },
  // 0,5%: com o estalador chegando na colonia (antes empacava na quina) a cota de 2,5% dava ~200 tanques em Copacabana
  { sub: M_BAIACU, aPartirS: 240, fracao: 0.005 },
]
function evolucaoNatural(m: Mundo): void {
  if (m.jogadores.some((j) => j.time === TIME_ZUMBI && j.humano)) return
  const t = (m.passo - m.passoSurto) / PASSOS_POR_S
  if (t < EVOLUCAO[0].aPartirS) return
  const e = m.e, cont = new Array<number>(N_MUTACOES).fill(0)
  // colonias: predio -> estaladores dela (e quantos estao dentro agora)
  const colonia = new Map<number, number>(), dentro = new Map<number, number>()
  let comuns = 0
  for (let i = 0; i < e.hi; i++) {
    if (e.tipo[i] !== T_ZUMBI) continue
    cont[e.sub[i]]++
    if (e.sub[i] === 0 && e.camada[i] < 0) comuns++
    if (e.sub[i] === M_ESTALADOR && e.alvo[i] >= 0) {
      colonia.set(e.alvo[i], (colonia.get(e.alvo[i]) ?? 0) + 1)
      if (e.camada[i] === e.alvo[i]) dentro.set(e.alvo[i], (dentro.get(e.alvo[i]) ?? 0) + 1)
    }
  }
  const total = cont.reduce((a, b) => a + b, 0)
  for (const ev of EVOLUCAO) {
    if (t < ev.aPartirS) continue
    // horda que aprende: a cota segue a eficacia do tipo nesta fase do dia (x0,5 a x2)
    const cota = m.mem && m.mem.horda ? Math.floor((total * ev.fracao * m.mem.fatorCota(ev.sub)) / 64) : Math.floor(total * ev.fracao)
    let falta = Math.min(4, cota - cont[ev.sub])
    if (falta <= 0) continue
    if (ev.sub === M_BAIACU) {
      // o baiacu sai das colonias: um estalador antigo de colonia cheia incha e sai pela porta
      const cheias = [...dentro.entries()].filter(([, n]) => n >= 3).map(([p]) => p).sort((a, b) => a - b)
      for (const p of cheias) {
        if (falta <= 0) break
        for (let i = 0; i < e.hi; i++) {
          if (e.tipo[i] !== T_ZUMBI || e.sub[i] !== M_ESTALADOR || e.camada[i] !== p || e.degrau[i] !== 0) continue
          e.sub[i] = M_BAIACU; e.hp[i] = MUTACOES[M_BAIACU].hp; e.estado[i] = Z_CACANDO; e.alvo[i] = -1; e.folego[i] = 1
          sairPredio(m, i, p, 0)
          falta--
          break
        }
      }
      continue
    }
    // comum da rua sorteado: comeca num indice aleatorio e anda
    let i = m.rng.i(e.hi), voltas = 0
    while (falta > 0 && voltas < e.hi) {
      if (e.tipo[i] === T_ZUMBI && e.sub[i] === 0 && e.camada[i] < 0) {
        if (ev.sub === M_ESTALADOR) {
          // vai para uma colonia perto (ate 10 por predio) ou funda uma no predio com porta mais perto
          let p = -1, dm = 400 * 400
          for (const [q, n] of colonia) {
            if (n >= 10) continue
            const pr = m.grade.predios[q], dx = pr.cx - e.x[i], dy = pr.cy - e.y[i], d = dx * dx + dy * dy
            if (d < dm) { dm = d; p = q }
          }
          if (p < 0) p = predioParaEmboscada(m, e.x[i], e.y[i], 250)
          if (p < 0) { i = (i + 1) % e.hi; voltas++; continue }
          e.estado[i] = Z_EMBOSCADA; e.alvo[i] = p; e.folego[i] = 0
          colonia.set(p, (colonia.get(p) ?? 0) + 1)
        }
        e.sub[i] = ev.sub; e.hp[i] = MUTACOES[ev.sub].hp
        falta--
      }
      i = (i + 1) % e.hi; voltas++
    }
  }
}

export function passoHorda(m: Mundo): void {
  if (m.passo % 10 === 7) evolucaoNatural(m)
  if (m.passo % 5 === 0) for (const jog of m.jogadores) if (jog.time === TIME_ZUMBI) jog.biomassa += BIOMASSA.porSegundo * (m.cfg.renda ?? 1) * fatorPassiva(m, jog) * 5 * DT * (temNoH(m, jog.id, H_SIMBIOSE) ? ARV_H.simbiose : 1)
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
        // estalador achado dentro da colonia do jogador: a colonia aparece para o exercito
        if (e.camada[i] >= 0) for (const c of m.coloniasH) if (c.predio === e.camada[i] && !c.vista) { c.vista = true; m.versaoEstruturas++ }
        for (const jog of m.jogadores) if (jog.time === 0) m.msg(jog.id, e.camada[i] >= 0 ? 'Emboscada descoberta! Estalador no predio ' + e.camada[i] : 'Estalador descoberto na rua, a caminho da colonia')
        if (m.eventos.length < 6000) m.eventos.push(6, e.x[i], e.y[i], e.z[i])
        break
      }
    }
  }
}
