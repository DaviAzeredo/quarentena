import { NIVEIS } from './niveis.ts'

/*
 * PERFIL DO APARELHO: o site lembra niveis jogados, vitorias e o que liberou. Fica no localStorage
 * (nao e cookie: nao ha servidor e nada sai do aparelho). Nunca entra na simulacao (lockstep);
 * so decide o que o menu oferece e o que o guia ja disse. Sem armazenamento (modo privado), o
 * jogo segue com um perfil so da sessao.
 */
export type Lado = 'exercito' | 'horda'
export const LADOS: Lado[] = ['exercito', 'horda']

export interface RegNivel { jogadas: number; vitorias: number; derrotas: number; estrelas: number; melhorS: number }
export interface Totais { partidas: number; vitorias: number; salvos: number; infectados: number; abatidos: number; segundos: number }
export interface Partida { nivel: number; lado: Lado; venceu: boolean; estrelas: number; segundos: number; quando: number; curto?: boolean }
/** registro de um modo: por nivel e no total, de cada lado */
export interface Registro { niveis: Record<Lado, RegNivel[]>; totais: Record<Lado, Totais> }
export interface GuiaVisto { roteiro1: boolean; ditas: string[] }

export interface Perfil {
  v: 1
  criado: number
  /** maior nivel liberado de cada lado (1..5) */
  liberado: Record<Lado, number>
  niveis: Record<Lado, RegNivel[]>
  totais: Record<Lado, Totais>
  /** Surto Curto: registro proprio (nao libera nivel nem soma na campanha) */
  curto: Registro
  guia: Record<Lado, GuiaVisto>
  /** o guia ja se apresentou no menu */
  apresentado: boolean
  ultimas: Partida[]
  opcoes: { som: boolean; guia: boolean }
}

/** o que o fim da partida informa */
export interface Resultado { lado: Lado; nivel: number; venceu: boolean; estrelas: number; segundos: number; salvos: number; infectados: number; abatidos: number; curto?: boolean }

export interface Armazem { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }

export const CHAVE = 'quarentena.perfil.v1'
const CHAVE_VELHA = 'quarentena.tutorial'
const PREFIXO = 'QRT1.'
const MAX_ULTIMAS = 20

const regVazio = (): RegNivel => ({ jogadas: 0, vitorias: 0, derrotas: 0, estrelas: 0, melhorS: 0 })
const totVazio = (): Totais => ({ partidas: 0, vitorias: 0, salvos: 0, infectados: 0, abatidos: 0, segundos: 0 })

export function perfilVazio(agora = Date.now()): Perfil {
  return {
    v: 1, criado: agora,
    liberado: { exercito: 1, horda: 1 },
    niveis: { exercito: NIVEIS.map(regVazio), horda: NIVEIS.map(regVazio) },
    totais: { exercito: totVazio(), horda: totVazio() },
    curto: { niveis: { exercito: NIVEIS.map(regVazio), horda: NIVEIS.map(regVazio) }, totais: { exercito: totVazio(), horda: totVazio() } },
    guia: { exercito: { roteiro1: false, ditas: [] }, horda: { roteiro1: false, ditas: [] } },
    apresentado: false,
    ultimas: [],
    opcoes: { som: true, guia: true },
  }
}

const num = (x: unknown, min: number, max: number, padrao: number): number => (typeof x === 'number' && isFinite(x) ? Math.max(min, Math.min(max, Math.floor(x))) : padrao)
const obj = (x: unknown): Record<string, unknown> => (x && typeof x === 'object' ? (x as Record<string, unknown>) : {})

function lerRegistro(destino: Registro, b: Record<string, unknown>, l: Lado): void {
  const ns = obj(b.niveis)[l]
  if (Array.isArray(ns)) ns.slice(0, NIVEIS.length).forEach((r, i) => {
    const o = obj(r)
    destino.niveis[l][i] = { jogadas: num(o.jogadas, 0, 1e9, 0), vitorias: num(o.vitorias, 0, 1e9, 0), derrotas: num(o.derrotas, 0, 1e9, 0), estrelas: num(o.estrelas, 0, 3, 0), melhorS: num(o.melhorS, 0, 1e9, 0) }
  })
  const t = obj(obj(b.totais)[l])
  for (const k of Object.keys(destino.totais[l]) as (keyof Totais)[]) destino.totais[l][k] = num(t[k], 0, 1e12, 0)
}

/** aceita qualquer coisa e devolve um perfil valido (dado corrompido ou de outra versao vira zero) */
export function normalizar(bruto: unknown): Perfil {
  const p = perfilVazio(), b = obj(bruto)
  p.criado = num(b.criado, 0, 8.64e15, p.criado)
  p.apresentado = b.apresentado === true
  for (const l of LADOS) {
    p.liberado[l] = num(obj(b.liberado)[l], 1, NIVEIS.length, 1)
    lerRegistro(p, b, l)
    lerRegistro(p.curto, obj(b.curto), l)
    const g = obj(obj(b.guia)[l])
    p.guia[l] = { roteiro1: g.roteiro1 === true, ditas: Array.isArray(g.ditas) ? g.ditas.filter((s): s is string => typeof s === 'string').slice(0, 200) : [] }
  }
  if (Array.isArray(b.ultimas)) p.ultimas = b.ultimas.slice(0, MAX_ULTIMAS).map((x) => {
    const o = obj(x)
    return { nivel: num(o.nivel, 1, NIVEIS.length, 1), lado: o.lado === 'horda' ? 'horda' : 'exercito', venceu: o.venceu === true, estrelas: num(o.estrelas, 0, 3, 0), segundos: num(o.segundos, 0, 1e9, 0), quando: num(o.quando, 0, 8.64e15, 0), ...(o.curto === true ? { curto: true } : {}) } as Partida
  })
  const op = obj(b.opcoes)
  p.opcoes = { som: op.som !== false, guia: op.guia !== false }
  return p
}

export class Perfis {
  private arm: Armazem | null
  p: Perfil

  constructor(arm: Armazem | null) {
    this.arm = arm
    this.p = this.carregar()
  }

  private ler(k: string): string | null { try { return this.arm?.getItem(k) ?? null } catch { return null } }

  private carregar(): Perfil {
    const txt = this.ler(CHAVE)
    if (txt) { try { return normalizar(JSON.parse(txt)) } catch { /* corrompido: zera */ } }
    const p = perfilVazio()
    // quem ja viu o tutorial antigo nao precisa da apresentacao nem do roteiro completo
    if (this.ler(CHAVE_VELHA) === 'visto') { p.apresentado = true; p.guia.exercito.roteiro1 = true; p.guia.horda.roteiro1 = true }
    return p
  }

  salvar(): boolean {
    try { this.arm?.setItem(CHAVE, JSON.stringify(this.p)); return !!this.arm } catch { return false }
  }

  /** fim de partida (ou abandono, que conta como derrota). Surto Curto grava no registro dele e nao libera nivel */
  registrar(r: Resultado, agora = Date.now()): { liberou: number } {
    const p = this.p, l = r.lado, i = Math.max(1, Math.min(NIVEIS.length, r.nivel | 0)) - 1
    const modo: Registro = r.curto ? p.curto : p
    const reg = modo.niveis[l][i], tot = modo.totais[l]
    reg.jogadas++
    if (r.venceu) {
      reg.vitorias++
      reg.estrelas = Math.max(reg.estrelas, r.estrelas | 0)
      if (r.segundos > 0 && (reg.melhorS === 0 || r.segundos < reg.melhorS)) reg.melhorS = Math.floor(r.segundos)
    } else reg.derrotas++
    tot.partidas++
    if (r.venceu) tot.vitorias++
    tot.salvos += Math.max(0, r.salvos | 0)
    tot.infectados += Math.max(0, r.infectados | 0)
    tot.abatidos += Math.max(0, r.abatidos | 0)
    tot.segundos += Math.max(0, Math.floor(r.segundos))
    let liberou = 0
    if (!r.curto && r.venceu && i + 2 <= NIVEIS.length && p.liberado[l] < i + 2) { p.liberado[l] = i + 2; liberou = i + 2 }
    p.ultimas.unshift({ nivel: i + 1, lado: l, venceu: r.venceu, estrelas: r.estrelas | 0, segundos: Math.floor(r.segundos), quando: agora, ...(r.curto ? { curto: true } : {}) })
    p.ultimas.length = Math.min(p.ultimas.length, MAX_ULTIMAS)
    this.salvar()
    return { liberou }
  }

  /** marca uma fala de primeira vez como dita; true se era nova */
  dizer(l: Lado, id: string): boolean {
    const d = this.p.guia[l].ditas
    if (d.includes(id)) return false
    d.push(id)
    this.salvar()
    return true
  }

  /** codigo para levar o perfil a outro aparelho */
  exportar(): string {
    const json = JSON.stringify(this.p)
    const bytes = new TextEncoder().encode(json)
    let bin = ''
    for (const b of bytes) bin += String.fromCharCode(b)
    return PREFIXO + btoa(bin)
  }

  /** false se o codigo nao e um perfil */
  importar(codigo: string): boolean {
    const c = codigo.trim()
    if (!c.startsWith(PREFIXO)) return false
    try {
      const bin = atob(c.slice(PREFIXO.length))
      const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0))
      const bruto = JSON.parse(new TextDecoder().decode(bytes))
      if (obj(bruto).v !== 1) return false
      this.p = normalizar(bruto)
      this.salvar()
      return true
    } catch { return false }
  }

  apagar(): void {
    this.p = perfilVazio()
    this.p.apresentado = true
    try { this.arm?.removeItem(CHAVE_VELHA) } catch { /* nada */ }
    this.salvar()
  }
}

/** o localStorage do navegador, ou null se bloqueado */
export function armazemDoNavegador(): Armazem | null {
  try {
    const t = '__quarentena_teste'
    localStorage.setItem(t, '1'); localStorage.removeItem(t)
    // pede ao navegador para nao apagar o perfil quando faltar espaco
    void navigator.storage?.persist?.().catch(() => false)
    return localStorage
  } catch { return null }
}
