import { C_ABRIGADO, C_CALMO, C_HOLD, C_PANICO, C_SALVO, CEL, PASSOS_POR_S, T_CIVIL, T_SOLDADO, T_VAZIO, T_ZUMBI } from './constantes.ts'
import { atualizarCampos } from './campos.ts'
import { passoCivis } from './civis.ts'
import { passoZumbis } from './zumbis.ts'
import { passoInteriores } from './predios.ts'
import { passoCombate } from './combate.ts'
import { passoApoio, pedirBombardeio, pedirHelicoptero, pedirResgate } from './apoio.ts'
import { grito, marcaDeHorda, marcarFoco, mutar, novoFoco, passoHorda, soltarFocos } from './horda.ts'
import { criarBarricada, criarCorredor, criarGuarnicao, criarHold, criarPortao, criarZona } from './estruturas.ts'
import { iaDefesaPreparar, iaDefesaPasso } from './iaDefesa.ts'
import { FASE_COMBATE, FASE_FIM, FASE_PREP, Mundo, TIME_EXERCITO, TIME_ZUMBI, type ConfigPartida } from './mundo.ts'
import type { MapaCompacto } from './mapa.ts'
import { HashEspacial } from './hash.ts'

/** Todo ato de jogador. `a` e sempre numerico: cabe em JSON e na rede sem ambiguidade. */
export interface Comando { j: number; k: string; a: number[] }

const VELOCIDADES = [0, 1, 2, 4, 8]
const DURACAO_MAX_S = 1800

export interface EstruturasSnapshot {
  versao: number
  zonas: { id: number; dono: number; pts: number[]; rompida: boolean }[]
  segmentos: { celulas: number[]; portao: boolean; zona: number }[]
  guarnicoes: { id: number; predio: number; andar: number; tipo: number; dono: number; ativa: boolean }[]
  holds: { x: number; y: number; rExt: number; rInt: number; dono: number }[]
  corredores: { pts: number[]; dono: number }[]
  focos: { x: number; y: number; dono: number; oculto: boolean }[]
  marcas: { x: number; y: number; dono: number }[]
  portas: number[] // [predio, hp, ...]
  patamares: number[] // [predio, nivel, hp, ...]
  interiores: number[]
}

export interface Hud {
  tick: number; passo: number; segundos: number; fase: number; velocidade: number
  civis: number; zumbis: number; soldados: number; civisIniciais: number
  infectados: number; mortos: number; resgatados: number; zumbisMortos: number
  salvos: number; panico: number; abrigados: number
  jogadores: { time: number; humano: boolean; pronto: boolean; dinheiro: number; biomassa: number; recargas: Record<string, number> }[]
  guarnicoes: number[] // [id, municao, pentes(-1 = infinito), soldados, ...]
  segHp: number[] // hp% por segmento
  resultado: { vencedor: number; motivo: string; estrelas: number; salvosPct: number; infectadosPct: number } | null
  mensagens: { j: number; txt: string }[]
}

export class Simulacao {
  readonly m: Mundo
  private ultimaVersao = -1
  private contagem = { salvos: 0, panico: 0, abrigados: 0 }

  constructor(mapa: MapaCompacto, cfg: ConfigPartida) {
    this.m = new Mundo(mapa, cfg)
    this.m.contarPopulacao()
    iaDefesaPreparar(this.m)
    this.recontar()
  }

  /** um tick do lockstep: comandos do tick e depois 0..4 passos do mundo conforme a velocidade */
  tick(cmds: Comando[]): void {
    const m = this.m
    for (const c of cmds) this.aplicar(c)
    m.tick++
    if (m.fase !== FASE_COMBATE) return
    m.acumulador += m.velocidade
    while (m.acumulador >= 2) { m.acumulador -= 2; this.passoMundo(); if (m.fase !== FASE_COMBATE) { m.acumulador = 0; break } }
  }

  aplicar(c: Comando): void {
    const m = this.m, a = c.a, j = c.j
    if (!m.jogadores[j] || !Array.isArray(a) || a.length > 64 || !a.every((v) => typeof v === 'number' && Number.isFinite(v))) return
    if (m.fase === FASE_FIM) return
    switch (c.k) {
      case 'pronto':
        m.jogadores[j].pronto = true
        if (m.fase === FASE_PREP && m.jogadores.every((jj) => jj.pronto)) this.iniciarCombate()
        break
      case 'vel':
        // com mais de um humano, so o host (jogador 0) controla o tempo
        if (m.jogadores.filter((jj) => jj.humano).length > 1 && j !== 0) { m.msg(j, 'So o host muda a velocidade'); break }
        if (VELOCIDADES.includes(a[0])) m.velocidade = a[0]
        break
      case 'zona': if (a.length >= 6 && a.length % 2 === 0) criarZona(m, j, a); break
      case 'portao': criarPortao(m, j, a[0], a[1]); break
      case 'guarnicao': criarGuarnicao(m, j, a[0] | 0, a[1] | 0, a[2] | 0); break
      case 'barricada': criarBarricada(m, j, a[0] | 0, a[1] | 0); break
      case 'corredor': if (a.length >= 4 && a.length % 2 === 0) criarCorredor(m, j, a); break
      case 'hold': criarHold(m, j, a[0], a[1]); break
      case 'bomba': if (m.fase === FASE_COMBATE) pedirBombardeio(m, j, a[0], a[1], a[2], a[3]); break
      case 'heli': if (m.fase === FASE_COMBATE) pedirHelicoptero(m, j, a[0], a[1]); break
      case 'resgate': if (m.fase === FASE_COMBATE) pedirResgate(m, j, a[0] | 0); break
      case 'foco': marcarFoco(m, j, a[0], a[1]); break
      case 'marca': if (m.fase === FASE_COMBATE) marcaDeHorda(m, j, a[0], a[1]); break
      case 'grito': if (m.fase === FASE_COMBATE) grito(m, j, a[0], a[1]); break
      case 'mutar': if (m.fase === FASE_COMBATE) mutar(m, j, a[0], a[1], a[2] | 0); break
      case 'novoFoco': if (m.fase === FASE_COMBATE) novoFoco(m, j, a[0], a[1]); break
    }
  }

  iniciarCombate(): void {
    const m = this.m
    if (m.fase !== FASE_PREP) return
    m.fase = FASE_COMBATE
    soltarFocos(m)
    m.contarPopulacao()
    m.versaoEstruturas++
  }

  passoMundo(): void {
    const m = this.m, e = m.e, g = m.grade
    m.passo++
    const W = g.W, H = g.H, celDe = m.celDe, cam = e.camada, tp = e.tipo, ex = e.x, ey = e.y
    for (let i = 0; i < e.hi; i++) {
      if (tp[i] === T_VAZIO || cam[i] >= 0) { celDe[i] = -1; continue }
      let cx = Math.floor(ex[i] / CEL), cy = Math.floor(ey[i] / CEL)
      if (cx < 0) cx = 0; else if (cx >= W) cx = W - 1
      if (cy < 0) cy = 0; else if (cy >= H) cy = H - 1
      celDe[i] = cy * W + cx
    }
    HashEspacial.construirPar(m.hash, m.hashAlvo, celDe, e.hi, tp, 1 << T_ZUMBI, (1 << T_CIVIL) | (1 << T_SOLDADO))
    m.contarOcupacao()
    atualizarCampos(m)
    passoCivis(m)
    passoZumbis(m)
    passoInteriores(m)
    passoCombate(m)
    passoApoio(m)
    passoHorda(m)
    iaDefesaPasso(m)
    if (m.passo % PASSOS_POR_S === 0) { m.contarPopulacao(); this.recontar(); this.checarFim() }
  }

  private recontar(): void {
    const e = this.m.e
    let s = 0, p = 0, a = 0
    for (let i = 0; i < e.hi; i++) {
      if (e.tipo[i] !== T_CIVIL) continue
      const st = e.estado[i]
      if (st === C_SALVO || st === C_HOLD) s++; else if (st === C_PANICO) p++; else if (st === C_ABRIGADO) a++
    }
    this.contagem = { salvos: s, panico: p, abrigados: a }
    void C_CALMO
  }

  checarFim(): void {
    const m = this.m
    if (m.fase !== FASE_COMBATE || !m.zumbisIniciados) return
    for (const z of m.zonas) z.caida = z.rompida && z.zumbisDentro > 0
    let vencedor = -1, motivo = ''
    if (m.nZumbis === 0) { vencedor = TIME_EXERCITO; motivo = 'Surto contido: nenhum zumbi de pe' }
    else if (m.nCivis === 0) { vencedor = TIME_ZUMBI; motivo = 'Nenhum civil restou' }
    else if (m.zonas.length > 0 && m.zonas.every((z) => z.caida) && m.nSoldados === 0) { vencedor = TIME_ZUMBI; motivo = 'Zonas e tropas destruidas' }
    else if (m.segundos() >= DURACAO_MAX_S) {
      if (m.nZumbis <= m.civisIniciais * 0.01) { vencedor = TIME_EXERCITO; motivo = 'Tempo esgotado: surto sob controle' }
      else { vencedor = TIME_ZUMBI; motivo = 'Tempo esgotado: surto fora de controle' }
    }
    if (vencedor < 0) return
    const vivos = m.nCivis + m.resgatados
    const pct = m.civisIniciais ? vivos / m.civisIniciais : 0
    const estrelas = vencedor === TIME_EXERCITO ? (pct >= 0.75 ? 3 : pct >= 0.5 ? 2 : pct >= 0.25 ? 1 : 0) : 0
    m.resultado = { vencedor, motivo, estrelas, salvosPct: pct, infectadosPct: m.civisIniciais ? m.infectados / m.civisIniciais : 0 }
    m.fase = FASE_FIM
    m.versaoEstruturas++
  }

  /** FNV-1a do estado que importa para o lockstep */
  assinatura(): number {
    const m = this.m, e = m.e
    let h = 0x811c9dc5
    const mix = (v: number) => { h ^= v; h = Math.imul(h, 0x01000193) }
    const fx = new Uint32Array(e.x.buffer), fy = new Uint32Array(e.y.buffer), fz = new Uint32Array(e.z.buffer)
    for (let i = 0; i < e.hi; i++) {
      mix(e.tipo[i]); if (e.tipo[i] === T_VAZIO) continue
      mix(fx[i]); mix(fy[i]); mix(fz[i]); mix(e.estado[i]); mix(e.sub[i]); mix(e.hp[i]); mix(e.camada[i]); mix(e.andar[i]); mix(e.degrau[i])
    }
    for (const v of m.rng.estado()) mix(v)
    for (const j of m.jogadores) { mix(Math.round(j.dinheiro)); mix(Math.round(j.biomassa)) }
    for (const s of m.segmentos) mix(Math.round(s.hp * 16))
    mix(m.passo); mix(m.tick); mix(m.infectados); mix(m.zumbisMortos)
    return h >>> 0
  }

  // ------------------- saida para o render -------------------

  escreverPosicoes(pos: Int16Array, cor: Uint8Array): number {
    const e = this.m.e, n = e.hi
    for (let i = 0; i < n; i++) {
      const t = e.tipo[i]
      if (t === T_VAZIO) { cor[i] = 0; continue }
      pos[i * 3] = Math.round(e.x[i] * 4); pos[i * 3 + 1] = Math.round(e.y[i] * 4); pos[i * 3 + 2] = Math.round(e.z[i] * 4)
      if (t === T_CIVIL) { const s = e.estado[i]; cor[i] = s === C_CALMO ? 1 : s === C_PANICO ? 2 : s === C_ABRIGADO ? 4 : 3 }
      else if (t === T_ZUMBI) cor[i] = 8 + e.sub[i]
      else if (t === T_SOLDADO) cor[i] = 16 + Math.max(0, e.dono[i]) * 4 + e.sub[i]
    }
    return n
  }

  hud(): Hud {
    const m = this.m
    const msgs = m.mensagens
    m.mensagens = []
    const hud: Hud = {
      tick: m.tick, passo: m.passo, segundos: m.segundos(), fase: m.fase, velocidade: m.velocidade,
      civis: m.nCivis, zumbis: m.nZumbis, soldados: m.nSoldados, civisIniciais: m.civisIniciais,
      infectados: m.infectados, mortos: m.mortosColateral, resgatados: m.resgatados, zumbisMortos: m.zumbisMortos,
      salvos: this.contagem.salvos, panico: this.contagem.panico, abrigados: this.contagem.abrigados,
      jogadores: m.jogadores.map((j) => {
        const rec: Record<string, number> = {}
        for (const k in j.recargas) { const r = (j.recargas[k] - m.passo) / PASSOS_POR_S; if (r > 0) rec[k] = r }
        return { time: j.time, humano: j.humano, pronto: j.pronto, dinheiro: Math.floor(j.dinheiro), biomassa: Math.floor(j.biomassa), recargas: rec }
      }),
      guarnicoes: [],
      segHp: m.segmentos.map((s) => (s.rompido ? 0 : Math.max(1, Math.round((100 * s.hp) / s.hpMax)))),
      resultado: m.resultado,
      mensagens: msgs,
    }
    for (const g of m.guarnicoes) if (g.ativa) {
      const pr = m.grade.predios[g.predio]
      const emZona = m.grade.zona[m.grade.cel(pr.cx, pr.cy)] > 0
      hud.guarnicoes.push(g.id, g.municao, emZona ? -1 : g.pentes, g.soldados.length)
    }
    return hud
  }

  /** snapshot das estruturas, so quando mudou */
  estruturas(): EstruturasSnapshot | null {
    const m = this.m
    if (m.versaoEstruturas === this.ultimaVersao) return null
    this.ultimaVersao = m.versaoEstruturas
    const portas: number[] = [], patamares: number[] = []
    for (let p = 0; p < m.portaHp.length; p++) if (m.portaHp[p] > 0) portas.push(p, m.portaHp[p])
    for (const [p, bar] of m.patamar) for (let n = 0; n < bar.length; n++) if (bar[n] > 0) patamares.push(p, n, bar[n])
    const interiores: number[] = []
    m.interiores.forEach((it, k) => { if (it) interiores.push(k) })
    return {
      versao: m.versaoEstruturas,
      zonas: m.zonas.map((z) => ({ id: z.id, dono: z.dono, pts: z.pts, rompida: z.rompida })),
      segmentos: m.segmentos.map((s) => ({ celulas: s.celulas, portao: s.portao, zona: s.zona })),
      guarnicoes: m.guarnicoes.map((g) => ({ id: g.id, predio: g.predio, andar: g.andar, tipo: g.tipo, dono: g.dono, ativa: g.ativa })),
      holds: m.holds.map((h) => ({ x: h.x, y: h.y, rExt: h.rExt, rInt: h.rInt, dono: h.dono })),
      corredores: m.corredores.map((c) => ({ pts: c.pts, dono: c.dono })),
      focos: m.focos.map((f) => ({ ...f })),
      marcas: m.marcas.map((k) => ({ x: k.x, y: k.y, dono: k.dono })),
      portas, patamares, interiores,
    }
  }

  /** aeronaves e bombardeios pendentes: [tipo(0 heli,1 resgate,2 bombardeiro), x, y, z, ang, dono] */
  aeronaves(): number[] {
    const m = this.m, out: number[] = []
    for (const a of m.aeronaves) out.push(a.tipo === 'heli' ? 0 : 1, a.x, a.y, a.z, a.ang, a.dono)
    for (const b of m.bombardeios) {
      const f = (m.passo - (b.t - 30)) / (30 + 8)
      out.push(2, b.ax + (b.bx - b.ax) * (f * 1.6 - 0.3), b.ay + (b.by - b.ay) * (f * 1.6 - 0.3), 120, 0, b.dono)
    }
    return out
  }
}

export { FASE_COMBATE, FASE_FIM, FASE_PREP }
