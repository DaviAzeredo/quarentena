import { guardandoExtracao } from './extracao.ts'
import { doutrinaDe } from './doutrina.ts'
import { C_PANICO, CEL, G_LIVRE, GUARNICOES, HP, INF, NIVEL, OPS, S_POSTO, S_SUBINDO, SINALIZADOR, T_CIVIL, T_SOLDADO, T_ZUMBI, VEL, U_PENTES } from './constantes.ts'
import { iluminado, visaoSemLuz } from './armadilhas.ts'
import { CampoJanela, calcularJanela, descerJanela } from './campo.ts'
import { FASE_COMBATE, TIME_EXERCITO, type Guarnicao, type Mundo } from './mundo.ts'

/** soldado atravessa muro e portao da zona (escada de servico): [livre, predio, agua, muro, portao] */
const PASSA_SOLDADO = Uint8Array.from([1, 0, 0, 1, 1, 0, 0])
import { entrarPredio } from './predios.ts'
import { cosseno, seno } from './trig.ts'
import { NOITE, SEGURAR } from './aprendizado.ts'
import { VALIDADE_INFO_S } from './reconhecimento.ts'
import { lentoEm } from './armadilhasHorda.ts'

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
/** sinalizadores no kit de cada esquadrao (repostos na zona) */
export const SINAIS_KIT = 2
/** civis em panico perto do esquadrao que o fazem escoltar ate a zona; passo da escolta (o civil cansado acompanha) */
export const ESCOLTA_MIN = 5
const VEL_ESCOLTA = 1.5 // abaixo do civil seguindo (1,9): ninguem fica para tras
/** zona mais longe que isto: nao escolta */
export const ESCOLTA_MAX = 350
/** outro esquadrao ja vai (ou ja luta) a menos disto do alvo: a patrulha procura outro */
const RAIO_TOMADO = 50

const d2 = (x: number, y: number) => x * x + y * y
/** escolta: [civis minimos, distancia maxima]; o exercito da IA segue a doutrina (Resgate escolta mais) */
function escolta(m: Mundo, dono: number): [number, number] {
  const jd = m.jogadores[dono]
  if (!jd || jd.humano) return [ESCOLTA_MIN, ESCOLTA_MAX]
  const d = doutrinaDe(m, dono)
  return [d.escoltaMin, d.escoltaMax]
}

export function ehMovel(tipo: number): boolean { return tipo === 0 }

/** quantos soldados cada um vale na tatica: o paraquedista de elite encara horda maior */
export function peso(gu: Guarnicao): number { return gu.elite ? OPS.para.peso : 1 }

/** novo esquadrao na rua (preparacao: aparece; combate: desembarca de paraquedas no ponto) */
export function criarEsquadrao(m: Mundo, j: number, x: number, y: number): boolean { return !!esquadraoNaRua(m, j, x, y, GUARNICOES[0].custo, true) }

/** esquadrao de 8 na celula livre perto de (x, y), pelo preco dado (base militar: o preco da base) */
export function esquadraoNaRua(m: Mundo, j: number, x: number, y: number, custo: number, avisar: boolean): Guarnicao | null {
  if (m.timeDe(j) !== TIME_EXERCITO) return null
  const g = m.grade
  const c = m.celulaLivrePerto(x, y, (cc) => g.tipo[cc] === G_LIVRE, 6)
  if (c < 0) { if (avisar) m.msg(j, 'Toque na rua para desembarcar a tropa'); return null }
  const jog = m.jogadores[j]
  if (jog.dinheiro < custo) { if (avisar) m.msg(j, 'Orcamento insuficiente (' + custo + ')'); return null }
  jog.dinheiro -= custo
  const gu = novoEsquadrao(m, j, -1, 0)
  gu.investido = custo
  gu.ax = gu.dx = g.centroX(c); gu.ay = gu.dy = g.centroY(c)
  for (let k = 0; k < SOLDADOS_ESQUADRAO; k++) {
    // anel de 2,5 m em volta do ponto, mas so em celula livre (no predio o soldado ficava preso)
    let sx = gu.ax + seno(k * 0.785) * 2.5, sy = gu.ay + cosseno(k * 0.785) * 2.5
    if (PASSA_SOLDADO[g.tipo[g.cel(sx, sy)]] !== 1) { sx = gu.ax; sy = gu.ay }
    const i = m.e.criar(T_SOLDADO, sx, sy)
    if (i < 0) break
    m.e.sub[i] = 0; m.e.dono[i] = j; m.e.hp[i] = HP.soldado; m.e.alvo[i] = gu.id; m.e.estado[i] = S_POSTO
    gu.soldados.push(i); m.nSoldados++
  }
  gu.cheio = gu.soldados.length
  m.versaoEstruturas++
  return gu
}

export function novoEsquadrao(m: Mundo, j: number, predio: number, andar: number): Guarnicao {
  const st = GUARNICOES[0]
  const gu: Guarnicao = {
    id: m.novoId(), predio, andar, tipo: 0, dono: j, pentes: st.pentes + 2 * (m.jogadores[j]?.melhorias[U_PENTES] ?? 0), municao: st.pente, recarga: 0, soldados: [], ativa: true,
    movel: true, modo: predio >= 0 ? Q_ABRIGADO : Q_PARADO, dx: 0, dy: 0, ax: 0, ay: 0, campo: null, campoCel: -1, calmo: 0, ameaca: 0, zx: 0, zy: 0,
    nivel: 1, investido: st.custo, fogo: 0, fx: 0, fy: 0, campoVer: -1, cheio: 0, origem: predio >= 0 ? 1 : 0, proxPatrulha: 0, limpar: 0, limpaDesde: 0, abortos: 0, limpezas: 0, patrulha: 0, dMelhor: Infinity, tMelhor: 0, tiros: 0, abates: 0, sinais: SINAIS_KIT, reabastecer: 0, escolta: 0, postura: 0, posturaAte: 0, posturaAbates: 0, posturaN: 0,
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
  gu.patrulha = 0
  gu.dMelhor = Infinity; gu.tMelhor = m.passo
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

/** municao do esquadrao acabando sem pente de reserva: nao caca, vai repor na zona */
function semMunicao(gu: Guarnicao): boolean { return gu.pentes === 0 && gu.municao < 10 }

/** ponto livre dentro da zona do dono mais perto (ou -1): onde a tropa repoe e para onde escolta */
function celulaDaZona(m: Mundo, dono: number, x: number, y: number): number {
  const g = m.grade
  let melhor: [number, number] | null = null, dm = Infinity
  for (const z of m.zonas) {
    if (z.dono !== dono || z.caida) continue
    let sx = 0, sy = 0
    for (let k = 0; k < z.pts.length; k += 2) { sx += z.pts[k]; sy += z.pts[k + 1] }
    sx /= z.pts.length / 2; sy /= z.pts.length / 2
    const d = d2(sx - x, sy - y)
    if (d < dm) { dm = d; melhor = [sx, sy] }
  }
  if (!melhor) return -1
  return m.celulaLivrePerto(melhor[0], melhor[1], (cc) => g.tipo[cc] === G_LIVRE && g.zona[cc] > 0, 20)
}

/** esquadrao dentro da propria zona: repoe pentes, pente e sinalizadores */
function repor(m: Mundo, gu: Guarnicao): void {
  const st = GUARNICOES[gu.tipo]
  gu.pentes = st.pentes + 2 * (m.jogadores[gu.dono]?.melhorias[U_PENTES] ?? 0)
  gu.municao = Math.max(gu.municao, Math.round(st.pente * NIVEL.pente[gu.nivel - 1]))
  gu.sinais = SINAIS_KIT
  gu.reabastecer = 0
}

/** vai a um ponto sem ser ordem do jogador (patrulha, reabastecer, escolta): chega a 12 m */
function irPara(m: Mundo, gu: Guarnicao, c: number): void {
  const g = m.grade
  gu.dx = g.centroX(c); gu.dy = g.centroY(c); gu.modo = Q_MOVENDO; gu.patrulha = 1
  gu.dMelhor = Infinity; gu.tMelhor = m.passo
}

/** civis em panico na rua a 20 m do ponto */
function civisEmPanico(m: Mundo, x: number, y: number): number {
  const g = m.grade, W = g.W, H = g.H, e = m.e, cab = m.hashAlvo.cabeca, prox = m.hashAlvo.prox
  const c0x = Math.floor(x / CEL), c0y = Math.floor(y / CEL), rc = 7
  let n = 0
  for (let cy = Math.max(0, c0y - rc); cy <= Math.min(H - 1, c0y + rc); cy++)
    for (let cx = Math.max(0, c0x - rc); cx <= Math.min(W - 1, c0x + rc); cx++)
      for (let i = cab[cy * W + cx]; i >= 0; i = prox[i]) if (e.tipo[i] === T_CIVIL && e.estado[i] === C_PANICO) n++
  return n
}

/** outro esquadrao do mesmo dono ja vai (ou ja luta) ali: dois esquadroes nao vao ao mesmo alvo */
function tomado(m: Mundo, gu: Guarnicao, x: number, y: number, predio: number): boolean {
  const r2 = RAIO_TOMADO * RAIO_TOMADO
  for (const o of m.guarnicoes) {
    if (o === gu || !o.ativa || !o.movel || o.dono !== gu.dono) continue
    if (predio >= 0 && o.limpar && o.predio === predio) return true
    if (o.modo === Q_MOVENDO && o.patrulha && !o.escolta && !o.reabastecer && d2(o.dx - x, o.dy - y) < r2) return true
    if ((o.modo === Q_COMBATE || o.modo === Q_FLANQUEANDO) && d2(o.zx - x, o.zy - y) < r2) return true
  }
  return false
}

/**
 * Limite do campo ate o destino: 2,5x a reta (desvio de quarteirao cabe), nao o mapa todo.
 * O campo sem limite varria 1,9 milhao de celulas na Zona Sul (picos de ~30 ms por esquadrao).
 */
function limiteTrajeto(m: Mundo, gu: Guarnicao, x: number, y: number): number {
  const e = m.e
  for (const i of gu.soldados) if (e.camada[i] < 0) {
    const d = Math.sqrt(d2(e.x[i] - x, e.y[i] - y))
    return Math.min(60000, Math.max(RAIO_CAMPO, Math.ceil((d / CEL) * 2 * 2.5) + 40))
  }
  return 60000
}

/**
 * BFS grande (trajeto longo): no maximo um por passo. Trinta esquadroes recebendo ordem no mesmo
 * passo faziam picos de 87 ms (cada BFS longo, ~35 ms). Quem passa do teto anda no campo antigo
 * por um passo e calcula no seguinte.
 */
const LIMITE_GRANDE = 300
function podeBfsGrande(m: Mundo): boolean {
  if (m.bfsGrandePasso !== m.passo) { m.bfsGrandePasso = m.passo; m.bfsGrandes = 0 }
  if (m.bfsGrandes >= 1) return false
  m.bfsGrandes++
  return true
}

/**
 * campo de caminho ate a ancora (recalculado so quando a ancora muda de celula, a grade muda ou o
 * limite pedido cresce). Recortado na janela alcancada: custa o trajeto, nao o mapa.
 */
/**
 * Trajeto longo: o BFS so cresce numa elipse entre a ancora e o soldado mais perto dela (soma das
 * distancias ate 1,3x a reta + folga). O circulo de 2,5x a reta varria ~20x mais celulas. Se o
 * desvio nao cabe (o soldado ficou fora do campo), a proxima tentativa dobra a folga; sem nenhum
 * soldado na rua, nao ha elipse.
 */
const elipse = new Float64Array(5)
function campoAte(m: Mundo, gu: Guarnicao, x: number, y: number, limite = RAIO_CAMPO): CampoJanela {
  const g = m.grade, e = m.e, c = m.celulaLivrePerto(x, y, (cc) => PASSA_SOLDADO[g.tipo[cc]] === 1, 4)
  if (!gu.campo) { gu.campo = new CampoJanela(g.W); gu.campoCel = -1 }
  // soldado na rua sem caminho no campo atual (desvio maior que a elipse): refaz com folga maior
  let semCaminho = false
  if (gu.campo.w > 0 && c === gu.campoCel) {
    for (const i of gu.soldados) if (e.tipo[i] === T_SOLDADO && e.camada[i] < 0) { semCaminho = gu.campo.ler(g.cel(e.x[i], e.y[i])) === INF; break }
  }
  // grade mudou (muro novo, ponte caida): o caminho guardado pode passar por onde nao da mais
  if (c >= 0 && (c !== gu.campoCel || gu.campoVer !== g.versao || limite > (gu.campoLim ?? 0) || (semCaminho && (gu.folga ?? 1) < 8))) {
    if (limite > LIMITE_GRANDE && gu.campo.w > 0 && !podeBfsGrande(m)) return gu.campo
    if (c !== gu.campoCel) gu.folga = 1
    else if (semCaminho) gu.folga = (gu.folga ?? 1) * 2
    m.fontes[0] = c
    let el: Float64Array | null = null
    if (limite > LIMITE_GRANDE) {
      let sx = -1, sy = -1, md = Infinity
      for (const i of gu.soldados) if (e.tipo[i] === T_SOLDADO && e.camada[i] < 0) { const dd = d2(e.x[i] - x, e.y[i] - y); if (dd < md) { md = dd; sx = e.x[i]; sy = e.y[i] } }
      if (sx >= 0) {
        const ax = g.centroX(c) / CEL, ay = g.centroY(c) / CEL, bx = sx / CEL, by = sy / CEL
        const reta = Math.sqrt((ax - bx) * (ax - bx) + (ay - by) * (ay - by))
        elipse[0] = ax; elipse[1] = ay; elipse[2] = bx; elipse[3] = by
        elipse[4] = reta * (1 + 0.3 * (gu.folga ?? 1)) + 30 * (gu.folga ?? 1)
        el = elipse
      }
    }
    calcularJanela(m.calc, gu.campo, m.rascunhoCampo(), m.toqueCampo, g.tipo, PASSA_SOLDADO, m.fontes, 1, limite, el)
    gu.campoCel = c; gu.campoVer = g.versao; gu.campoLim = limite
  }
  return gu.campo
}

/** decisao tatica do esquadrao: a cada 2 passos (0,8 s) */
function decidir(m: Mundo, gu: Guarnicao): void {
  const g = m.grade
  const [cx, cy, nRua] = centro(m, gu)
  const nTotal = gu.soldados.length
  // forca na conta da tatica (paraquedista de elite vale OPS.para.peso soldados)
  const forca = nTotal * peso(gu)
  if (gu.posturaAte > 0 && m.passo >= gu.posturaAte) fecharPostura(m, gu)
  // limpando: o esquadrao varre andar por andar, do mais baixo ainda nao visto vazio (o que sabe vem do
  // catalogo: soldado no andar ou drone; ver reconhecimento.ts)
  if (gu.limpar && gu.predio >= 0) gu.andar = Math.max(0, m.rec.proximoAndar(gu.predio, gu.limpaDesde))
  if (gu.modo === Q_ABRIGADO) {
    const pr = g.predios[gu.predio]
    const [z] = ameaca(m, pr.cx, pr.cy, RAIO_AMEACA * 1.5)
    gu.ameaca = z
    // dentro so se sabe do andar onde ha soldado (ou do que o drone viu)
    const semZumbi = gu.limpar ? m.rec.proximoAndar(gu.predio, gu.limpaDesde) < 0 : m.rec.conhecidos(gu.predio, m.passo - m.emPassos(FRESCO_S)) === 0
    gu.calmo = z === 0 && semZumbi ? gu.calmo + 2 : 0
    // limpando o predio: sai quando viu todos os andares vazios, e volta a patrulhar
    if (gu.limpar) {
      // sem municao (e fora da zona) nao fica limpando: sai e vai repor
      const naZona = g.zona[g.cel(pr.cx, pr.cy)] > 0
      const sair = () => { gu.modo = Q_SAINDO; gu.limpar = 0; gu.dx = pr.cx; gu.dy = pr.cy; gu.proxPatrulha = m.passo }
      if (semMunicao(gu) && gu.municao === 0 && !naZona) { sair(); return }
      // achou mais zumbis do que soldados nos andares que viu: desiste e sai (nao sabia antes de entrar)
      if (m.rec.conhecidos(gu.predio, gu.limpaDesde) > forca) { sair(); gu.abortos++; return }
      if (semZumbi) { if (gu.calmo > m.emPassos(3)) sair() }
      else gu.calmo = 0
      return
    }
    // posta no predio pelo jogador: fica e defende; abrigada por tatica: volta para a rua quando acalma
    if (gu.origem === 0 && gu.calmo > m.emPassos(20)) { gu.modo = Q_SAINDO; gu.dx = pr.cx; gu.dy = pr.cy }
    return
  }
  // preso indo para o predio (porta tomada, caminho fechado): desiste depois de 30 s
  if (gu.modo === Q_ABRIGANDO) {
    // desiste so se empacou: 25 s sem chegar 3 m mais perto da porta (a caminhada pode ser longa)
    const porta = g.predios[gu.predio].portas[0]
    // ia limpar um predio que esvaziou no caminho (outro limpou, os zumbis sairam): desiste e patrulha de novo
    if (gu.limpar && m.rec.proximoAndar(gu.predio, gu.limpaDesde) < 0 && nRua === nTotal) {
      gu.limpar = 0; gu.predio = -1; gu.modo = Q_PARADO; gu.ax = cx; gu.ay = cy; gu.calmo = 0; gu.proxPatrulha = m.passo
      return
    }
    const dd = Math.sqrt(d2(cx - g.centroX(porta), cy - g.centroY(porta)))
    if (dd < gu.dMelhor - 3) { gu.dMelhor = dd; gu.tMelhor = m.passo }
    if (m.passo - gu.tMelhor > m.emPassos(25) && nRua > 0) {
      gu.limpar = 0; gu.calmo = 0
      // quem ja entrou sai antes (o esquadrao nao abandona soldado dentro do predio)
      if (nRua < nTotal) { gu.modo = Q_SAINDO; gu.dx = cx; gu.dy = cy } else { gu.modo = Q_PARADO; gu.predio = -1; gu.ax = cx; gu.ay = cy }
    }
    return
  }
  if (gu.modo === Q_SAINDO || nRua === 0) return
  // na propria zona: repoe pentes e sinalizadores
  const zn = g.zona[g.cel(cx, cy)]
  if (zn > 0 && m.zonas[zn - 1]?.dono === gu.dono) repor(m, gu)
  const [z, zx, zy] = ameaca(m, cx, cy, RAIO_AMEACA)
  gu.ameaca = z; gu.zx = zx; gu.zy = zy
  // municao no fim e nenhum pente: volta a zona para repor (atirando no caminho)
  if (gu.reabastecer === 0 && semMunicao(gu) && m.fase === FASE_COMBATE) {
    const c = celulaDaZona(m, gu.dono, cx, cy)
    if (c >= 0) { irPara(m, gu, c); gu.reabastecer = 1; gu.escolta = 0; gu.calmo = 0 }
  }
  const ordem = gu.modo === Q_MOVENDO
  if (z === 0) {
    gu.calmo += 2
    if (gu.modo === Q_COMBATE || gu.modo === Q_FLANQUEANDO || (gu.modo === Q_RECUANDO && gu.calmo > m.emPassos(6))) { gu.modo = Q_PARADO; gu.ax = cx; gu.ay = cy }
    // chegou (12 m: em beco o anel de formacao nao fecha em 6 m) ou empacou 25 s sem ameaca: para
    if (ordem) {
      gu.ax = gu.dx; gu.ay = gu.dy
      // empacou = 25 s sem chegar 3 m mais perto (em beco o anel nao fecha; caminho longo nao e empacar)
      const dd = Math.sqrt(d2(cx - gu.dx, cy - gu.dy))
      if (dd < gu.dMelhor - 3) { gu.dMelhor = dd; gu.tMelhor = m.passo }
      const empacou = m.passo - gu.tMelhor > m.emPassos(25)
      if (dd < (gu.patrulha ? 12 : 6) || empacou) {
        gu.modo = Q_PARADO; gu.ax = cx; gu.ay = cy; gu.patrulha = 0; gu.escolta = 0
        if (gu.reabastecer === 1 && empacou) gu.reabastecer = 2 // zona fora de alcance: nao insiste
      }
      // patrulha longa: a cada 30 s sem combate reavalia (o alvo pode ter sumido; outro pode estar mais perto)
      else if (gu.patrulha && !gu.escolta && !gu.reabastecer && gu.origem === 0 && gu.calmo > m.emPassos(30)) { gu.calmo = m.emPassos(3) + 2; patrulhar(m, gu, cx, cy) }
    }
    // guardando um ponto de extracao aberto (nivel 5): fica, sem escoltar nem patrulhar (luta se a horda vier)
    if (gu.modo === Q_PARADO && m.extracao && guardandoExtracao(m, cx, cy)) return
    // civis em panico em volta e zona para onde ir: escolta (passo mais lento, os civis seguem o soldado)
    if (!gu.elite && (gu.modo === Q_PARADO || (gu.modo === Q_MOVENDO && gu.patrulha)) && !gu.escolta && !gu.reabastecer && m.fase === FASE_COMBATE && zn === 0 && (m.passo & 3) < 2 && civisEmPanico(m, cx, cy) >= escolta(m, gu.dono)[0]) {
      // so zona perto (o civil em panico cansa e se acalma longe do perigo; escolta de 1 km tirava a tropa da caca)
      const c = celulaDaZona(m, gu.dono, cx, cy)
      const emax = escolta(m, gu.dono)[1]
      if (c >= 0 && d2(g.centroX(c) - cx, g.centroY(c) - cy) < emax * emax) { irPara(m, gu, c); gu.escolta = 1; return }
    }
    // tropa de rua parada e calma: patrulha (caca a horda perto dos civis, passa nos predios com gente)
    if (gu.modo === Q_PARADO && gu.origem === 0 && m.fase === FASE_COMBATE && m.passo >= gu.proxPatrulha && gu.calmo > m.emPassos(3)) {
      // noite, exercito da IA que aprende: caca com luz ou segura posicao, pelo que rendeu nas outras vezes
      if (m.mem && m.mem.exercito && m.mem.fase === NOITE && !m.jogadores[gu.dono]?.humano && posturaNoturna(m, gu, cx, cy)) return
      patrulhar(m, gu, cx, cy)
    }
    return
  }
  gu.calmo = 0
  // noite: a lanterna so alcanca 24 m; a horda que vem no escuro ganha um sinalizador do kit
  if (gu.sinais > 0 && visaoSemLuz(m, gu.dono) < 1 && !iluminado(m, zx, zy)) {
    m.luzes.push({ x: zx, y: zy, r: SINALIZADOR.raio, ate: m.passo + m.emPassos(SINALIZADOR.duracao), dono: gu.dono })
    gu.sinais--
    m.versaoEstruturas++
  }
  // escoltando civis ou indo repor: segue andando e atirando, a menos que a horda seja grande demais
  if (ordem && (gu.escolta || gu.reabastecer === 1) && z <= forca * 2) { gu.ax = gu.dx; gu.ay = gu.dy; return }
  gu.escolta = 0
  // 1) vantagem numerica: horda muito maior que o esquadrao -> recua para perto de amigos
  if (z > forca * 4) {
    // pressao alta: tenta altura antes de fugir
    const p = predioAlto(m, cx, cy, 35)
    if (p >= 0) { gu.modo = Q_ABRIGANDO; gu.predio = p; gu.andar = Math.min(3, g.predios[p].andares); gu.calmo = 0; gu.dMelhor = Infinity; gu.tMelhor = m.passo; return }
    const [rx, ry] = refugio(m, gu, cx, cy, zx, zy)
    gu.modo = Q_RECUANDO; gu.ax = rx; gu.ay = ry
    return
  }
  if (z > forca * 2) {
    const p = predioAlto(m, cx, cy, 25)
    if (p >= 0) { gu.modo = Q_ABRIGANDO; gu.predio = p; gu.andar = Math.min(3, g.predios[p].andares); gu.calmo = 0; gu.dMelhor = Infinity; gu.tMelhor = m.passo; return }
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
/**
 * raios de busca da patrulha (m): perto primeiro; sem nada, mais longe; sem nada, 1 km. O "mapa
 * inteiro" custava 35 ms por patrulha na Zona Sul e 300 ms nas ilhas (BFS de milhoes de celulas).
 */
const RAIOS_PATRULHA = [220, 450, 1000]
/** abrigado: o andar visto ha menos de 10 s conta como sabido agora */
const FRESCO_S = 10
function patrulhar(m: Mundo, gu: Guarnicao, cx: number, cy: number): void {
  const g = m.grade, n = gu.soldados.length * peso(gu)
  // um esquadrao por passo calcula a patrulha (cada uma pode varrer o mapa todo)
  if (m.ultimaPatrulha === m.passo) { gu.proxPatrulha = m.passo + 1; return }
  m.ultimaPatrulha = m.passo
  gu.proxPatrulha = m.passo + m.emPassos(12)
  // sem municao nao caca (a decisao manda repor na zona)
  if (semMunicao(gu)) return
  // onde da para chegar a pe: um campo a partir do esquadrao (um patio fechado ficava INF e o
  // esquadrao empurrava a parede para sempre). Campo proprio da patrulha: o da ancora fica.
  const c0 = m.celulaLivrePerto(cx, cy, (cc) => PASSA_SOLDADO[g.tipo[cc]] === 1, 4)
  if (c0 < 0) return
  if (!m.campoPatrulha) m.campoPatrulha = new CampoJanela(g.W)
  const campo = m.campoPatrulha
  const bfs = (raio: number): void => { m.fontes[0] = c0; calcularJanela(m.calc, campo, m.rascunhoCampo(), m.toqueCampo, g.tipo, PASSA_SOLDADO, m.fontes, 1, Math.round((raio / CEL) * 2 * 1.5)) }
  bfs(RAIOS_PATRULHA[1])
  // longe (raio de 1 km): sem BFS (era o pico de 17-27 ms do passo); escolhe pela reta x1,3 e o campo
  // em elipse da viagem confere o caminho (sem caminho, a folga cresce e o esquadrao desiste se empacar)
  let longe = false
  const chega = (x: number, y: number, r = 4) => m.celulaLivrePerto(x, y, (cc) => g.tipo[cc] === G_LIVRE && (longe || campo.ler(cc) !== INF), r)
  // distancia de verdade: o caminho a pe (custo 2 por celula de 3 m), nunca menos que a reta.
  // Pela reta o esquadrao escolhia um predio do outro lado da lagoa e andava 1,8 km.
  const anda = (c: number, reta: number) => (longe ? reta * 1.3 : Math.max(reta, campo.ler(c) * CEL * 0.5))
  const d = m.densidadeZumbis(), bw = Math.ceil(g.W / 4), bh = Math.ceil(g.H / 4), B = 4 * CEL
  const desdeInfo = m.passo - m.emPassos(VALIDADE_INFO_S)
  let alvo = -1, nota = 0, predio = -1
  // ha algo para cacar ate `raio`? (horda na rua ou predio com zumbi sabido): sem isso o BFS grande nao roda
  const temAlvo = (raio: number): boolean => {
    const r = Math.ceil(raio / B), bx0 = Math.floor(cx / B), by0 = Math.floor(cy / B)
    for (let by = Math.max(0, by0 - r); by <= Math.min(bh - 1, by0 + r); by++) for (let bx = Math.max(0, bx0 - r); bx <= Math.min(bw - 1, bx0 + r); bx++) {
      const z = d[by * bw + bx]
      if (z > 0 && z <= n * 4 && d2((bx + 0.5) * B - cx, (by + 0.5) * B - cy) <= raio * raio) return true
    }
    for (const p of g.predios) { const z = m.rec.conhecidos(p.id, desdeInfo); if (z > 0 && z <= n && p.portas.length && d2(p.cx - cx, p.cy - cy) <= raio * raio) return true }
    return false
  }
  for (const raio of RAIOS_PATRULHA) {
    // ultimo raio: 1 km (o surto pode ter andado para longe), so se ha o que cacar la
    // (o BFS de 1 km entra no teto de um BFS grande por passo; sem vez, tenta no proximo passo)
    if (raio > RAIOS_PATRULHA[1]) { if (!temAlvo(raio)) break; longe = true }
    // 1) horda na rua: bloco de 12 m com zumbis (mais peso onde ha civil); ate 4x o esquadrao (a
    //    tatica recua se apertar)
    const r = Math.ceil(raio / B), bx0 = Math.floor(cx / B), by0 = Math.floor(cy / B)
    for (let by = Math.max(0, by0 - r); by <= Math.min(bh - 1, by0 + r); by++) for (let bx = Math.max(0, bx0 - r); bx <= Math.min(bw - 1, bx0 + r); bx++) {
      const z = d[by * bw + bx]
      if (z === 0 || z > n * 4) continue
      const x = (bx + 0.5) * B, y = (by + 0.5) * B, dist = Math.sqrt(d2(x - cx, y - cy))
      if (dist > raio) continue
      const civ = m.hashAlvo.cabeca[g.cel(x, y)] >= 0 ? 2 : 1
      if ((z * civ) / (1 + dist / 60) <= nota) continue // a reta e o melhor caso: poda
      const c = chega(x, y)
      if (c < 0) continue
      const dc = anda(c, dist)
      const v = (z * civ) / (1 + dc / 60)
      if (v <= nota || dc > raio * 1.5 || tomado(m, gu, x, y, -1)) continue
      nota = v; alvo = c; predio = -1
    }
    // 2) predio com zumbis dentro (caca de casa em casa), porta alcancavel. So o que o exercito sabe
    //    (soldado no andar ou drone, nos ultimos VALIDADE_INFO_S): predio sem informacao nao entra na lista, e
    //    o que se sabe ate 1x o esquadrao. Dentro, andar a andar, desiste se achar mais (decidir).
    //    (A medida 48,9 -> 41,8 da regra de 1x lia a ocupacao verdadeira e nao vale mais.)
    for (const p of g.predios) {
      const z = m.rec.conhecidos(p.id, desdeInfo)
      if (z === 0 || z > n || !p.portas.length) continue
      const dist = Math.sqrt(d2(p.cx - cx, p.cy - cy))
      if (dist > raio) continue
      const peso = z * 2 * (m.ocCiv[p.id] > 0 ? 2 : 1)
      if (peso / (1 + dist / 60) <= nota || (!longe && campo.ler(p.portas[0]) === INF)) continue
      const dc = anda(p.portas[0], dist), v = peso / (1 + dc / 60)
      if (v <= nota || dc > raio * 1.5 || tomado(m, gu, p.cx, p.cy, p.id)) continue
      nota = v; predio = p.id; alvo = p.portas[0]
    }
    if (alvo >= 0) break
  }
  const alvoLonge = longe
  longe = false
  void alvoLonge
  if (predio >= 0) { gu.modo = Q_ABRIGANDO; gu.predio = predio; gu.andar = 0; gu.limpar = 1; gu.limpaDesde = m.passo; gu.limpezas++; gu.calmo = 0; gu.dMelhor = Infinity; gu.tMelhor = m.passo; return }
  // sem horda a vista, exercito da IA que aprende: vai onde o surto costuma abrir e morder (nesta fase do dia)
  const mem = m.mem
  if (alvo < 0 && mem && mem.exercito && !m.jogadores[gu.dono]?.humano) {
    const q = mem.quentesAgora()
    let qn = 0
    for (let k = 0; k < q.length; k += 2) {
      const x = mem.centroX(q[k]), y = mem.centroY(q[k]), dist = Math.sqrt(d2(x - cx, y - cy))
      if (dist > RAIOS_PATRULHA[1] || dist < 24 || q[k + 1] / (1 + dist / 60) <= qn || tomado(m, gu, x, y, -1)) continue
      const c = chega(x, y, 6)
      if (c < 0) continue
      const v = q[k + 1] / (1 + anda(c, dist) / 60)
      if (v > qn) { qn = v; alvo = c }
    }
  }
  if (alvo < 0 && !gu.elite && m.zonas.some((z) => z.dono === gu.dono && !z.caida)) {
    // 3) sem horda: o predio com mais gente em casa (a tropa passando faz evacuar para a zona;
    //    sem zona nao ha para onde evacuar, e o esquadrao ficava escolhendo o predio do lado)
    let pn = 0
    for (const p of g.predios) {
      if (m.moradores[p.id] <= 0 || !p.portas.length || m.evacuando[p.id] || campo.ler(p.portas[0]) === INF) continue
      const dist = Math.sqrt(d2(p.cx - cx, p.cy - cy))
      if (dist > RAIOS_PATRULHA[0] || dist < 30) continue
      const v = m.moradores[p.id] / (1 + dist / 60)
      if (v > pn) { pn = v; alvo = p.portas[0] }
    }
  }
  // 4) ronda: um ponto alcancavel a 80-160 m
  for (let k = 0; k < 16 && alvo < 0; k++) {
    const a = m.rng.f() * 6.283185307179586, l = 80 + m.rng.f() * 80
    alvo = chega(cx + l * cosseno(a), cy + l * seno(a), 8)
  }
  if (alvo < 0) return
  gu.dx = g.centroX(alvo); gu.dy = g.centroY(alvo); gu.modo = Q_MOVENDO; gu.patrulha = 1
  gu.dMelhor = Infinity; gu.tMelhor = m.passo
}

/** andar de cada soldado de uma guarnicao posta no predio: a maioria no terreo e no teto */
export function andarDaVez(k: number, F: number): number {
  if (F <= 0) return 0
  const ordem = [0, F, 0, F, Math.round(F / 2), 0, F, Math.max(1, Math.round(F / 3))]
  return Math.min(F, ordem[k % ordem.length])
}

/** postura noturna (bandido de 2 bracos): true = segura (nao patrulha agora); a tentativa dura 30 s */
function posturaNoturna(m: Mundo, gu: Guarnicao, cx: number, cy: number): boolean {
  const mem = m.mem!
  if (gu.posturaAte > 0) {
    if (gu.postura !== SEGURAR) return false
    gu.proxPatrulha = gu.posturaAte
    return true
  }
  const b = mem.escolherPostura()
  gu.postura = b; gu.posturaAte = m.passo + m.emPassos(30); gu.posturaAbates = gu.abates; gu.posturaN = gu.soldados.length
  if (b !== SEGURAR) return false
  // segura: sobe no predio alto perto (vantagem de altura, a lanterna cobre a porta) ou fica onde esta
  const p = predioAlto(m, cx, cy, 35)
  if (p >= 0) { gu.modo = Q_ABRIGANDO; gu.predio = p; gu.andar = Math.min(3, m.grade.predios[p].andares); gu.calmo = 0; gu.dMelhor = Infinity; gu.tMelhor = m.passo }
  gu.proxPatrulha = gu.posturaAte
  return true
}

/** fim da tentativa: abates - 3 x soldados perdidos nos 30 s */
function fecharPostura(m: Mundo, gu: Guarnicao): void {
  const r = (gu.abates - gu.posturaAbates) - 3 * Math.max(0, gu.posturaN - gu.soldados.length)
  gu.posturaAte = 0
  if (m.mem) m.mem.recompensa(m, gu.postura, r)
}

export function predioAlto(m: Mundo, x: number, y: number, raio: number): number {
  let melhor = -1, dm = raio * raio
  for (const p of m.grade.predios) {
    if (!p.portas.length || p.andares < 2) continue
    const c = p.portas[0], dx = m.grade.centroX(c) - x, dy = m.grade.centroY(c) - y, d = dx * dx + dy * dy
    // so fica de fora o predio que o exercito sabe infestado; o desconhecido e risco (descobre ao subir)
    if (d < dm && m.rec.conhecidos(p.id, m.passo - m.emPassos(VALIDADE_INFO_S)) === 0) { dm = d; melhor = p.id }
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
    // blindado nao entra em predio (qualquer ordem de abrigo vira parada na rua)
    if (gu.apc && (gu.modo === Q_ABRIGANDO || gu.predio >= 0)) { gu.modo = Q_PARADO; gu.predio = -1; gu.limpar = 0; gu.calmo = 0 }
    // ancora do movimento
    let ancX = gu.ax, ancY = gu.ay, limite = RAIO_CAMPO
    if (gu.modo === Q_MOVENDO) { ancX = gu.dx; ancY = gu.dy; limite = limiteTrajeto(m, gu, ancX, ancY) }
    let portaAbrigo = -1
    if (gu.modo === Q_ABRIGANDO) {
      const pr = g.predios[gu.predio]
      portaAbrigo = pr.portas[0]
      ancX = g.centroX(portaAbrigo); ancY = g.centroY(portaAbrigo)
      // a porta pode estar longe (caca pelo mapa): o campo ate ela nao pode parar em 180 m
      limite = limiteTrajeto(m, gu, ancX, ancY)
    }
    // campo so com alguem na rua (todos dentro do predio: o caminho da rua nao serve, e o limite sem
    // soldado na rua era o mapa inteiro)
    let algumNaRua = false
    for (const i of gu.soldados) if (e.tipo[i] === T_SOLDADO && e.camada[i] < 0) { algumNaRua = true; break }
    const campo = gu.modo === Q_COMBATE || !algumNaRua ? null : campoAte(m, gu, ancX, ancY, limite)
    // anda enquanto atira, corre sem atirar: recuando ou indo para o predio o esquadrao para de atirar e corre
    const corre = gu.modo === Q_RECUANDO || gu.modo === Q_ABRIGANDO
    const n = gu.soldados.length
    let naRua = 0, dentro = 0
    for (let k = 0; k < n; k++) {
      const i = gu.soldados[k]
      if (e.tipo[i] !== T_SOLDADO) continue
      if (e.camada[i] >= 0) { dentro++; continue }
      naRua++
      if (gu.modo === Q_SAINDO) continue
      const c = m.celDe[i] >= 0 ? m.celDe[i] : g.cel(e.x[i], e.y[i])
      // em celula onde nao se anda (empurrado para dentro de um predio): sai para a livre mais perto
      if (PASSA_SOLDADO[g.tipo[c]] !== 1) {
        const l = m.celulaLivrePerto(e.x[i], e.y[i], (cc) => PASSA_SOLDADO[g.tipo[cc]] === 1, 4)
        if (l >= 0) { e.x[i] = g.centroX(l); e.y[i] = g.centroY(l); m.celDe[i] = l }
        continue
      }
      // entrar no predio: vai direto a porta (sem anel de formacao) e entra a menos de uma celula dela
      if (portaAbrigo >= 0) {
        const px = g.centroX(portaAbrigo), py = g.centroY(portaAbrigo), ddx = px - e.x[i], ddy = py - e.y[i]
        if (c === portaAbrigo || ddx * ddx + ddy * ddy < CEL * CEL * 1.5) { m.celDe[i] = portaAbrigo; entrarPredio(m, i, gu.predio); e.estado[i] = S_SUBINDO; m.celDe[i] = -1; continue }
        if (campo && campo.ler(c) !== INF && campo.ler(c) > 2) { const nx = descerJanela(campo, W, H, g.tipo, PASSA_SOLDADO, c); if (nx >= 0) { m.moverParaCelula(i, nx, VEL.soldadoCorrendo, PASSA_SOLDADO); continue } }
        m.mover(i, ddx, ddy, VEL.soldadoCorrendo, PASSA_SOLDADO)
        continue
      }
      // quem esta mirando anda devagar (atira andando); sem alvo, corre
      const vel = (gu.escolta ? VEL_ESCOLTA : !corre && e.mira[i] >= 0 ? VEL.soldadoAtirando : VEL.soldadoCorrendo) * (m.nBile ? lentoEm(m, c) : 1)
      // kiting: zumbi encostado -> passo para tras (atirando, na marcha de quem atira)
      const perto = zumbiMaisPerto(m, i, c, W, H)
      if (perto >= 0) {
        const dx = e.x[i] - e.x[perto], dy = e.y[i] - e.y[perto]
        if (dx * dx + dy * dy < 36) { m.mover(i, dx, dy, vel, PASSA_SOLDADO); continue }
      }
      // posicao na formacao: anel em volta da ancora
      const ang = (k / n) * 6.283185307179586 + gu.id
      const r = k < 6 ? 2.6 : 5
      const tx = ancX + r * cosseno(ang), ty = ancY + r * seno(ang)
      const dx = tx - e.x[i], dy = ty - e.y[i], d2 = dx * dx + dy * dy
      if (d2 < 0.6) { e.vx[i] = 0; e.vy[i] = 0; continue }
      const vc = campo ? campo.ler(c) : INF
      if (vc !== INF && vc > 6) {
        const nx = descerJanela(campo!, W, H, g.tipo, PASSA_SOLDADO, c)
        if (nx >= 0) { m.moverParaCelula(i, nx, vel, PASSA_SOLDADO); continue }
      }
      m.mover(i, dx, dy, Math.min(vel, Math.sqrt(d2) / 0.4), PASSA_SOLDADO)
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
