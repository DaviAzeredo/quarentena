import type { Comando } from '../nucleo/sim.ts'
import type { Lote } from './driver.ts'
import { nomeLimpo } from './convite.ts'

/**
 * Sala de ate 4 jogadores: o host e o relogio e o relay (estrela).
 * Transportes: BroadcastChannel (abas do mesmo navegador, para testar) e WebRTC via PeerJS
 * (broker publico 0.peerjs.com, so para o aperto de mao; o jogo vai direto entre pares).
 * Nenhum dado do usuario sai: so o codigo aleatorio da sala.
 */
/** lib: maior nivel que o perfil do aparelho liberou [exercito, horda] (ausente = tudo aberto; liberacao.ts) */
export interface MembroSala { id: number; time: number; nome: string; lib?: [number, number] }
export interface ConfigSala { mapa: string; populacao: number; semente: number; /** nivel 1..5 (decide SP e duracao); ausente nos atalhos de teste */ nivel?: number; /** Surto Curto: 12 min num setor do mapa do nivel (niveis.ts) */ curto?: boolean }

export type MsgRede =
  | { t: 'oi'; nome: string; time: number; lib?: number[] }
  | { t: 'boasvindas'; id: number }
  | { t: 'lobby'; membros: MembroSala[]; cfg: ConfigSala }
  | { t: 'time'; time: number }
  | { t: 'nome'; nome: string }
  | { t: 'inicio'; membros: MembroSala[]; cfg: ConfigSala }
  | { t: 'cmd'; k: string; a: number[] }
  | { t: 'lote'; tick: number; cmds: Comando[] }
  | { t: 'hash'; tick: number; h: number }
  | { t: 'ack'; tick: number }
  | { t: 'desync'; tick: number }
  | { t: 'cheia' }

/** um canal ponto a ponto */
export interface Conexao { enviar(m: MsgRede): void; fechar(): void }

export interface Transporte {
  /** host: chama aoEntrar para cada par novo */
  hospedar(codigo: string, aoEntrar: (c: Conexao, aoMsg: (f: (m: MsgRede) => void) => void, aoSair: (f: () => void) => void) => void): Promise<void>
  /** cliente: conecta ao host */
  entrar(codigo: string, aoMsg: (m: MsgRede) => void, aoSair: () => void): Promise<Conexao>
  fechar(): void
}

export function codigoAleatorio(): string {
  const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const r = new Uint32Array(5)
  crypto.getRandomValues(r)
  return Array.from(r, (v) => a[v % a.length]).join('')
}

// ---------------- BroadcastChannel (mesmo navegador) ----------------
export class TransporteLocal implements Transporte {
  private bc: BroadcastChannel | null = null
  private eu = codigoAleatorio() + codigoAleatorio()

  async hospedar(codigo: string, aoEntrar: Parameters<Transporte['hospedar']>[1]): Promise<void> {
    const bc = new BroadcastChannel('quarentena-' + codigo)
    this.bc = bc
    const pares = new Map<string, { msg: (m: MsgRede) => void; sair: () => void }>()
    bc.onmessage = (ev) => {
      const { de, para, m } = ev.data as { de: string; para: string; m: MsgRede | { t: 'tchau' } }
      if (para !== 'host') return
      if (m.t === 'tchau') { pares.get(de)?.sair(); pares.delete(de); return }
      let p = pares.get(de)
      if (!p) {
        const reg = { msg: (_: MsgRede) => {}, sair: () => {} }
        pares.set(de, reg)
        p = reg
        aoEntrar({ enviar: (mm) => bc.postMessage({ de: 'host', para: de, m: mm }), fechar: () => bc.postMessage({ de: 'host', para: de, m: { t: 'cheia' } }) },
          (f) => { reg.msg = f }, (f) => { reg.sair = f })
      }
      p.msg(m)
    }
  }

  async entrar(codigo: string, aoMsg: (m: MsgRede) => void, aoSair: () => void): Promise<Conexao> {
    const bc = new BroadcastChannel('quarentena-' + codigo)
    this.bc = bc
    bc.onmessage = (ev) => {
      const { para, m } = ev.data as { para: string; m: MsgRede }
      if (para === this.eu) { if (m.t === 'cheia') aoSair(); else aoMsg(m) }
    }
    window.addEventListener('beforeunload', () => bc.postMessage({ de: this.eu, para: 'host', m: { t: 'tchau' } }))
    return { enviar: (m) => bc.postMessage({ de: this.eu, para: 'host', m }), fechar: () => bc.postMessage({ de: this.eu, para: 'host', m: { t: 'tchau' } }) }
  }
  fechar(): void { this.bc?.close() }
}

// ---------------- WebRTC via PeerJS (internet) ----------------
export class TransportePeer implements Transporte {
  private peer: import('peerjs').Peer | null = null

  private async criar(id?: string): Promise<import('peerjs').Peer> {
    const { Peer } = await import('peerjs')
    const peer = id ? new Peer(id, { debug: 0 }) : new Peer({ debug: 0 })
    this.peer = peer
    await new Promise<void>((ok, falha) => { peer.on('open', () => ok()); peer.on('error', (e) => falha(e)) })
    return peer
  }

  async hospedar(codigo: string, aoEntrar: Parameters<Transporte['hospedar']>[1]): Promise<void> {
    const peer = await this.criar('qrtn-' + codigo)
    peer.on('connection', (conn) => {
      let msg = (_: MsgRede) => {}, sair = () => {}
      conn.on('open', () => aoEntrar({ enviar: (m) => conn.send(m), fechar: () => conn.close() }, (f) => { msg = f }, (f) => { sair = f }))
      conn.on('data', (d) => msg(d as MsgRede))
      conn.on('close', () => sair())
    })
  }

  async entrar(codigo: string, aoMsg: (m: MsgRede) => void, aoSair: () => void): Promise<Conexao> {
    const peer = await this.criar()
    const conn = peer.connect('qrtn-' + codigo, { reliable: true })
    await new Promise<void>((ok, falha) => { conn.on('open', () => ok()); conn.on('error', (e) => falha(e)); peer.on('error', (e) => falha(e)) })
    conn.on('data', (d) => aoMsg(d as MsgRede))
    conn.on('close', () => aoSair())
    return { enviar: (m) => conn.send(m), fechar: () => conn.close() }
  }
  fechar(): void { this.peer?.destroy() }
}

/** nivel liberado que veio da rede: dois inteiros 1..5, senao nada (quem manda lixo joga com tudo aberto, como antes) */
export function libLimpa(v: unknown): [number, number] | undefined {
  if (!Array.isArray(v) || v.length !== 2) return undefined
  const ok = (x: unknown) => typeof x === 'number' && Number.isInteger(x) && x >= 1 && x <= 5
  return ok(v[0]) && ok(v[1]) ? [v[0], v[1]] : undefined
}

/** lado do host: lobby, carimbo de comandos, relay de lotes e checagem de desync */
export class Host {
  membros: MembroSala[]
  private conexoes = new Map<number, Conexao>()
  private hashes = new Map<number, number>()
  private processados = new Map<number, number>()
  aoMudar: () => void = () => {}
  aoDesync: (tick: number) => void = () => {}
  aoComando: (c: Comando) => void = () => {}
  emJogo = false
  cfg: ConfigSala

  readonly transporte: Transporte
  readonly codigo: string
  constructor(transporte: Transporte, codigo: string, meuTime: number, cfg: ConfigSala) {
    this.transporte = transporte; this.codigo = codigo
    this.membros = [{ id: 0, time: meuTime, nome: 'Anfitrião' }]
    this.cfg = cfg
  }

  async abrir(): Promise<void> {
    await this.transporte.hospedar(this.codigo, (c, aoMsg, aoSair) => {
      if (this.emJogo || this.membros.length >= 4) { c.enviar({ t: 'cheia' }); return }
      let id = -1
      aoMsg((m) => {
        if (m.t === 'oi' && id < 0) {
          id = Math.max(...this.membros.map((x) => x.id)) + 1
          const time = this.membros.filter((x) => x.time === m.time).length < 2 ? m.time : 1 - m.time
          const lib = libLimpa(m.lib)
          this.membros.push({ id, time, nome: nomeLimpo(m.nome, 'Jogador ' + (id + 1)), ...(lib ? { lib } : {}) })
          this.conexoes.set(id, c)
          c.enviar({ t: 'boasvindas', id })
          this.lobby()
        } else if (m.t === 'time' && id >= 0 && !this.emJogo) {
          const eu = this.membros.find((x) => x.id === id)
          if (eu && this.membros.filter((x) => x.time === m.time).length < 2) { eu.time = m.time; this.lobby() }
        } else if (m.t === 'nome' && id >= 0 && !this.emJogo) {
          const eu = this.membros.find((x) => x.id === id)
          if (eu) { eu.nome = nomeLimpo(m.nome, eu.nome); this.lobby() }
        } else if (m.t === 'cmd' && id >= 0 && this.emJogo) {
          this.aoComando({ j: this.idx(id), k: String(m.k), a: Array.isArray(m.a) ? m.a.slice(0, 64).map(Number) : [] })
        } else if (m.t === 'ack' && id >= 0) {
          this.processados.set(id, Number(m.tick) || 0)
        } else if (m.t === 'hash' && id >= 0) {
          const meu = this.hashes.get(m.tick)
          if (meu !== undefined && meu !== m.h) { this.aoDesync(m.tick); c.enviar({ t: 'desync', tick: m.tick }) }
        }
      })
      aoSair(() => {
        this.conexoes.delete(id)
        this.processados.delete(id)
        if (!this.emJogo) { this.membros = this.membros.filter((x) => x.id !== id); this.lobby() }
      })
    })
  }

  /** indice do jogador na simulacao = posicao na lista de membros */
  idx(id: number): number { return this.membros.findIndex((x) => x.id === id) }

  lobby(): void {
    for (const c of this.conexoes.values()) c.enviar({ t: 'lobby', membros: this.membros, cfg: this.cfg })
    this.aoMudar()
  }

  /** nome do anfitriao (o dele nao passa pela rede) */
  trocarNome(nome: string): void { this.membros[0].nome = nomeLimpo(nome, this.membros[0].nome); this.lobby() }

  trocarTime(time: number): void {
    if (this.membros.filter((x) => x.time === time && x.id !== 0).length < 2) { this.membros[0].time = time; this.lobby() }
  }

  comecar(): void {
    this.emJogo = true
    for (const c of this.conexoes.values()) c.enviar({ t: 'inicio', membros: this.membros, cfg: this.cfg })
  }

  /** menor tick ja processado entre os pares conectados (Infinity sem pares) */
  minProcessado(): number {
    let m = Infinity
    for (const id of this.conexoes.keys()) m = Math.min(m, this.processados.get(id) ?? 0)
    return m
  }

  lote(l: Lote): void { for (const c of this.conexoes.values()) c.enviar({ t: 'lote', tick: l.tick, cmds: l.cmds }) }
  minhaAssinatura(tick: number, h: number): void { this.hashes.set(tick, h); if (this.hashes.size > 50) this.hashes.delete(this.hashes.keys().next().value!) }
  fechar(): void { this.transporte.fechar() }
}
