/*
 * OPERACAO EXTRACAO (Etapa 4, ordem do dono 2026-12-10): a janela final do nivel 5 (Ilhas, 200 mil, 2 h).
 *
 * Abre (uma vez) quando faltam 20 min, ou quando os vivos caem a 15% dos iniciais, ou quando restam menos
 * de 2.000 vivos fora da zona segura. Tres pontos de 35 m de raio, nos trechos com mais gente viva e
 * longe um do outro (sem rng: o mesmo em todos os aparelhos).
 *  - Chamada: civil na rua a ate 400 m (andando como civil) corre para o ponto; quem esta em casa
 *    nesse raio so sai (aos poucos, pela porta) se houver soldado guardando o ponto: sem tropa, os
 *    moradores ficam (medido: o exercito parado evacuava 15% sozinho). No ponto o civil espera como num
 *    ponto de contencao (Hold sem dono).
 *  - Embarque: 3 por segundo em cada ponto. Zumbi dentro do ponto sem soldado a 50 m bloqueia; com
 *    soldado perto, metade do ritmo.
 *    Medido (ferramentas/niveis.ts, nivel 5, 2026-12-10): IA x IA abre aos 97 min (15% vivos), evacua
 *    4.581 de 29.996 (15%, 2 estrelas) e vence; o exercito parado abre aos 55 min, evacua 3.801 e perde
 *    (3,9% vivos). Embarque de 0,5/s sem tropa derrubou a IA para 1.225 (os esquadroes dela morrem no
 *    fim): ficou 3/s para todos.
 *  - Fim: o exercito vence na hora com 25% evacuados (da gente viva quando a janela abriu, no maximo 15%
 *    dos iniciais: baseDaExtracao). Conter o surto (horda zerada) vale 3 estrelas. No fim do
 *    relogio vence com 4% dos iniciais vivos (vitoria de emergencia, 1 estrela); 2 estrelas com 12%
 *    evacuados, 3 com 25%. A horda vence zerando os civis ou deixando menos de 4% vivos; mordida perto de
 *    um ponto aberto rende o dobro de biomassa.
 */
import { C_HOLD, CEL, G_LIVRE, PASSOS_POR_S, T_CIVIL, T_SOLDADO, T_ZUMBI } from './constantes.ts'
import { FASE_COMBATE, PASSA_CIVIL, TIME_ZUMBI, type Mundo } from './mundo.ts'
import { sairDeCasa } from './moradores.ts'

export const EXTRACAO = {
  /** gatilhos */
  restanteS: 20 * 60, vivosPct: 0.15, foraMin: 2000,
  /** pontos */
  n: 3, raio: 35, alcance: 400, separacao: 1500,
  /** embarque por ponto (civis por segundo); soldado que destrava o ponto; ritmo com zumbi e tropa */
  embarquePorS: 3, guarda: 50, lento: 0.5,
  /** moradores que saem de casa por janela de 2 s (todos os pontos) */
  sairPorJanela: 40,
  /** fim: meta de evacuados (fracao da base) e estrelas */
  meta: 0.25, duasEstrelas: 0.12, emergencia: 0.04,
  /** horda: mordida a ate bonusRaio de um ponto rende bonusMordida vezes */
  bonusRaio: 150, bonusMordida: 2,
}
/** estado do ponto: 0 embarcando, 1 lento (zumbi e tropa), 2 bloqueado (zumbi sem tropa) */
export const P_LIVRE = 0, P_LENTO = 1, P_BLOQUEADO = 2

/** aviso: passo ate o qual o aviso de bloqueio nao se repete (o ponto pisca quando o zumbi entra e sai) */
export interface PontoExtracao { x: number; y: number; hold: number; evacuados: number; credito: number; estado: number; aviso: number }
export interface EstadoExtracao {
  /** passo em que abriu; vivos quando abriu (a base das metas); por que abriu */
  desde: number; base: number; motivo: string
  evacuados: number
  pontos: PontoExtracao[]
  /** distancia (custo 2 por celula) ate o ponto mais perto, andando como civil */
  campo: Uint16Array
  alcance: number
  /** predios com morador no alcance (saem de casa aos poucos) e por onde a fila de saida vai */
  predios: number[]; pontoDo: number[]; vez: number
  versao: number
}

const BLOCO = 100

/** os vivos que contam (na rua, em casa e os que ja sairam do mapa) */
export function vivosTotais(m: Mundo): number {
  return m.nCivis + m.resgatados + (m.extracao?.evacuados ?? 0)
}

/** a janela deve abrir agora? (fora = vivos fora da zona segura) */
export function deveAbrir(m: Mundo, fora: number): string {
  const dur = m.cfg.duracaoS ?? 7200, ini = m.civisIniciais || 1
  if (m.segundos() >= dur - EXTRACAO.restanteS) return 'faltam 20 minutos'
  if (vivosTotais(m) <= ini * EXTRACAO.vivosPct) return 'os vivos caíram a 15%'
  if (fora < EXTRACAO.foraMin) return 'menos de 2.000 civis fora de abrigo'
  return ''
}

/** tres pontos nos blocos com mais gente viva (menos zumbis), separados; centro numa celula de rua */
export function escolherPontos(m: Mundo): [number, number][] {
  const g = m.grade, e = m.e
  const larg = g.W * CEL, alt = g.H * CEL
  const bw = Math.max(1, Math.ceil(larg / BLOCO)), bh = Math.max(1, Math.ceil(alt / BLOCO))
  const peso = new Float64Array(bw * bh)
  const bloco = (x: number, y: number) => Math.min(bh - 1, Math.max(0, Math.floor(y / BLOCO))) * bw + Math.min(bw - 1, Math.max(0, Math.floor(x / BLOCO)))
  for (const p of g.predios) if (m.moradores[p.id] > 0) peso[bloco(p.cx, p.cy)] += m.moradores[p.id]
  for (let i = 0; i < e.hi; i++) {
    const t = e.tipo[i]
    if (t !== T_CIVIL && t !== T_ZUMBI) continue
    const cam = e.camada[i]
    const x = cam >= 0 ? g.predios[cam].cx : e.x[i], y = cam >= 0 ? g.predios[cam].cy : e.y[i]
    peso[bloco(x, y)] += t === T_CIVIL ? 1 : -2
  }
  // soma num raio de 300 m, com peso maior no centro (o ponto cai em cima da gente, nao na borda)
  const rb = 3, soma = new Float64Array(bw * bh)
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
    let s = 0
    for (let dy = -rb; dy <= rb; dy++) {
      const yy = y + dy
      if (yy < 0 || yy >= bh) continue
      for (let dx = -rb; dx <= rb; dx++) {
        const xx = x + dx
        const d2 = dx * dx + dy * dy
        if (xx >= 0 && xx < bw && d2 <= rb * rb) s += peso[yy * bw + xx] * (rb * rb + 1 - d2)
      }
    }
    soma[y * bw + x] = s
  }
  const ordem = Array.from({ length: bw * bh }, (_, k) => k).sort((a, b) => soma[b] - soma[a] || a - b)
  const pts: [number, number][] = []
  for (let sep = EXTRACAO.separacao; pts.length < EXTRACAO.n && sep >= 100; sep /= 2) {
    for (const k of ordem) {
      if (pts.length >= EXTRACAO.n) break
      const cx = ((k % bw) + 0.5) * BLOCO, cy = (Math.floor(k / bw) + 0.5) * BLOCO
      if (pts.some(([px, py]) => (px - cx) * (px - cx) + (py - cy) * (py - cy) < sep * sep)) continue
      const c = m.celulaLivrePerto(cx, cy, (cc) => g.tipo[cc] === G_LIVRE && g.zona[cc] === 0, 60)
      if (c < 0) continue
      const x = g.centroX(c), y = g.centroY(c)
      if (pts.some(([px, py]) => (px - x) * (px - x) + (py - y) * (py - y) < sep * sep)) continue
      pts.push([x, y])
    }
  }
  return pts
}

function calcularCampo(m: Mundo, ext: EstadoExtracao): void {
  const g = m.grade, F = m.fontes, r = Math.ceil(EXTRACAO.raio / CEL)
  let n = 0
  for (const p of ext.pontos) {
    const c0 = g.cel(p.x, p.y), x0 = c0 % g.W, y0 = (c0 - x0) / g.W
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const x = x0 + dx, y = y0 + dy
      if (x < 0 || y < 0 || x >= g.W || y >= g.H || dx * dx + dy * dy > r * r) continue
      const c = y * g.W + x
      if (PASSA_CIVIL[g.tipo[c]] === 1 && n < F.length) F[n++] = c
    }
  }
  m.calc.calcular(ext.campo, g.tipo, PASSA_CIVIL, F, null, n, ext.alcance + 4)
  ext.versao = g.versao
}

export function abrirExtracao(m: Mundo, motivo: string): EstadoExtracao {
  const g = m.grade
  const pts = escolherPontos(m)
  const ext: EstadoExtracao = {
    desde: m.passo, base: baseDaExtracao(m), motivo, evacuados: 0, pontos: [], pontoDo: [],
    campo: new Uint16Array(g.W * g.H), alcance: Math.round((EXTRACAO.alcance / CEL) * 2), predios: [], vez: 0, versao: -1,
  }
  for (const [x, y] of pts) {
    const id = m.novoId()
    // Hold sem dono (-1): o civil que chega para e espera; o jogador nao gasta o limite dele
    m.holds.push({ id, dono: -1, x, y, rExt: EXTRACAO.raio + 5, rInt: EXTRACAO.raio })
    ext.pontos.push({ x, y, hold: id, evacuados: 0, credito: 0, estado: P_LIVRE, aviso: 0 })
  }
  calcularCampo(m, ext)
  for (const p of g.predios) {
    if (m.moradores[p.id] <= 0 || !p.portas.length || ext.campo[p.portas[0]] >= ext.alcance) continue
    let k0 = 0, dm = Infinity
    ext.pontos.forEach((q, k) => { const d = (q.x - p.cx) * (q.x - p.cx) + (q.y - p.cy) * (q.y - p.cy); if (d < dm) { dm = d; k0 = k } })
    ext.predios.push(p.id); ext.pontoDo.push(k0)
  }
  m.extracao = ext
  m.extrCampo = ext.campo; m.extrAlcance = ext.alcance
  m.versaoEstruturas++
  for (const j of m.jogadores) {
    if (!j.humano) continue
    m.msg(j.id, j.time === TIME_ZUMBI
      ? 'A Matriz sente: eles vão fugir pelo ar. Três pontos de extração abertos. Cerquem e devorem.'
      : `Operação Extração: ${motivo}. Três pontos abertos. Leve os civis até eles e guarde o embarque. Câmbio.`)
  }
  return ext
}

/**
 * base das metas: os vivos quando a janela abriu, no maximo 15% dos iniciais. Sem o teto, quem chega
 * aos 20 min finais com muita gente viva teria metas impossiveis (3 pontos x 3/s x 20 min = 10.800).
 */
export function baseDaExtracao(m: Mundo): number {
  return Math.max(1, Math.min(m.nCivis, Math.round((m.civisIniciais || m.nCivis) * EXTRACAO.vivosPct)))
}

/** mordida perto de um ponto aberto rende mais (x,y: onde o civil foi mordido) */
export function bonusMordida(m: Mundo, x: number, y: number): number {
  const ext = m.extracao
  if (!ext) return 1
  const r2 = EXTRACAO.bonusRaio * EXTRACAO.bonusRaio
  for (const p of ext.pontos) if ((p.x - x) * (p.x - x) + (p.y - y) * (p.y - y) <= r2) return EXTRACAO.bonusMordida
  return 1
}

/** fracao evacuada da base (0 sem janela) */
export function fracaoEvacuada(m: Mundo): number {
  const ext = m.extracao
  return ext ? ext.evacuados / ext.base : 0
}

/** a cada 2 s (chamado pelo sim junto da recontagem): abre a janela, solta moradores, embarca */
export function passoExtracao(m: Mundo, foraDaZona: number): void {
  if (!m.cfg.extracao || m.fase !== FASE_COMBATE || !m.zumbisIniciados) return
  let ext = m.extracao
  if (!ext) {
    const motivo = deveAbrir(m, foraDaZona)
    if (!motivo) return
    ext = abrirExtracao(m, motivo)
  }
  if (ext.versao !== m.grade.versao) calcularCampo(m, ext)
  // uma volta nas entidades: zumbi no ponto, soldado de guarda e quem espera embarcar
  const e = m.e, np = ext.pontos.length
  const z = new Int32Array(np), s = new Int32Array(np)
  const filas: number[][] = ext.pontos.map(() => [])
  const r2 = EXTRACAO.raio * EXTRACAO.raio, g2 = EXTRACAO.guarda * EXTRACAO.guarda
  for (let i = 0; i < e.hi; i++) {
    const t = e.tipo[i]
    if ((t !== T_ZUMBI && t !== T_SOLDADO && t !== T_CIVIL) || e.camada[i] >= 0) continue
    for (let k = 0; k < np; k++) {
      const p = ext.pontos[k], dx = e.x[i] - p.x, dy = e.y[i] - p.y, d2 = dx * dx + dy * dy
      if (t === T_ZUMBI) { if (d2 <= r2) z[k]++ }
      else if (t === T_SOLDADO) { if (d2 <= g2) s[k]++ }
      else if (e.estado[i] === C_HOLD && e.alvo[i] === p.hold && filas[k].length < 64) filas[k].push(i)
    }
  }
  // moradores no alcance de um ponto GUARDADO saem aos poucos (fila circular pelos predios)
  let saiu = 0
  for (let k = 0; k < ext.predios.length && saiu < EXTRACAO.sairPorJanela; k++) {
    const q = (ext.vez + k) % ext.predios.length, b = ext.predios[q]
    if (s[ext.pontoDo[q]] > 0 && m.moradores[b] > 0 && sairDeCasa(m, b)) saiu++
  }
  if (ext.predios.length) ext.vez = (ext.vez + saiu + 1) % ext.predios.length
  const janela = 5 / PASSOS_POR_S
  for (let k = 0; k < np; k++) {
    const p = ext.pontos[k]
    const antes = p.estado
    p.estado = z[k] > 0 ? (s[k] > 0 ? P_LENTO : P_BLOQUEADO) : P_LIVRE
    if (p.estado === P_BLOQUEADO && antes !== P_BLOQUEADO && m.passo >= p.aviso) {
      p.aviso = m.passo + m.emPassos(30)
      for (const j of m.jogadores) if (j.humano && j.time !== TIME_ZUMBI) m.msg(j.id, `Ponto de extração ${k + 1} bloqueado por zumbis! Mande tropa.`)
    }
    if (p.estado === P_BLOQUEADO) { p.credito = 0; continue }
    p.credito += EXTRACAO.embarquePorS * janela * (p.estado === P_LENTO ? EXTRACAO.lento : 1)
    const fila = filas[k]
    let q = 0
    while (p.credito >= 1 && q < fila.length) {
      const i = fila[q++]
      m.nCivis--; e.remover(i)
      p.evacuados++; ext.evacuados++; p.credito -= 1
    }
    // sem fila o credito nao acumula (o ritmo e de embarque, nao um estoque)
    if (q >= fila.length) p.credito = Math.min(p.credito, 1)
  }
}

/** esquadrao parado a ate EXTRACAO.guarda de um ponto aberto: guarda o embarque (nao escolta nem patrulha) */
export function guardandoExtracao(m: Mundo, x: number, y: number): boolean {
  const ext = m.extracao
  if (!ext) return false
  const g2 = EXTRACAO.guarda * EXTRACAO.guarda
  for (const p of ext.pontos) if ((p.x - x) * (p.x - x) + (p.y - y) * (p.y - y) <= g2) return true
  return false
}

/** civil calmo no alcance de um ponto aberto: a chamada no radio poe ele para correr */
export function chamadoPelaExtracao(m: Mundo, c: number): boolean {
  return m.extrCampo !== null && m.extrCampo[c] < m.extrAlcance
}

