import { ICONE_ARVORE, ICONE_ARVORE_HORDA, iconeEm } from './icones.ts'
import { ARVORE, ARVORE_HORDA, N_ARVORE, RAMOS, RAMOS_HORDA, SP_MAX, spGasto, validarArvore, type NoArvore } from '../nucleo/arvore.ts'
import { NIVEL_MAX, NIVEL_NO_EXERCITO, NIVEL_NO_HORDA } from '../nucleo/liberacao.ts'

/*
 * TELA DA ARVORE PRE-MISSAO (radar): tres ramos saindo do centro, cinco nos cada (raiz, A1 -> A2,
 * B1 -> B2). Linhas: cinza = bloqueado, ciano = disponivel, verde-dourado = liberado.
 * Toque/clique num no: compra (ou tira, com os filhos). No Ramo 3 o toque soma uma carga e o "−"
 * tira uma. A caixa de informacao mostra o no sob o dedo/mouse (nome, SP, efeito).
 * Cada mudanca vale so se a arvore inteira for valida e vai ao nucleo pelo comando `arvore`.
 * Cabe em 812x375 (celular deitado). A horda usa a mesma tela com a ARVORE_HORDA (sem cargas).
 */
const ICONE = ICONE_ARVORE
const ICONE_HORDA = ICONE_ARVORE_HORDA
const ALT = 340, CX = 400, CY = 150
/** recorte do desenho: os nos vao de x 61 a 756; as margens de 800 so encolhiam tudo no celular */
const VX = 52, VL = 712
/** angulo de cada ramo (graus) e distancias raiz/meio/ponta; x esticado para o celular deitado */
const ANG = [200, 340, 90], DIST = [52, 104, 150], ABRE = 26, ESTICA = 2.05

/** os dois desenhos tem o mesmo formato: ramo = k / 5 */
function posicao(k: number): [number, number] {
  const ramo = Math.floor(k / 5), base = k - ramo * 5
  const nivel = base === 0 ? 0 : base === 1 || base === 3 ? 1 : 2
  const lado = base === 0 ? 0 : base <= 2 ? -1 : 1
  // Ramo 3 desce: a ponta abre mais para o nome do meio nao ficar embaixo dela
  const abre = ramo === 2 && nivel === 2 ? ABRE * 2 : ABRE
  const a = ((ANG[ramo] + lado * abre) * Math.PI) / 180, r = DIST[nivel]
  return [CX + Math.cos(a) * r * ESTICA, CY + Math.sin(a) * r]
}

/** nome do no: longo quebra em duas linhas (no celular a fonte e maior e o nome inteiro encostava no vizinho) */
function rotulo(nome: string, x: number, y: number, emCima: boolean): string {
  const meio = nome.length / 2
  let corte = -1
  for (let i = 0; i < nome.length; i++) if (nome[i] === ' ' && (corte < 0 || Math.abs(i - meio) < Math.abs(corte - meio))) corte = i
  if (nome.length <= 11 || corte < 0) return `<text x="${x}" y="${y}" class="nm">${nome}</text>`
  // duas linhas: em cima, a segunda fica onde estava a unica; embaixo, a primeira fica onde estava a unica
  const y1 = emCima ? y - 11 : y
  return `<text x="${x}" y="${y1}" class="nm"><tspan x="${x}">${nome.slice(0, corte)}</tspan><tspan x="${x}" dy="1.1em">${nome.slice(corte + 1)}</tspan></text>`
}

/** ponta deitada dos ramos laterais: nome em cima (embaixo encosta no nome do no do meio) */
function nomeEmCima(k: number): boolean {
  const ramo = Math.floor(k / 5), base = k - ramo * 5
  if (ramo === 2 || (base !== 2 && base !== 4)) return false
  return Math.abs(posicao(k)[1] - CY) < 25
}

export class TelaArvore {
  private raiz: HTMLElement
  private v = new Array(N_ARVORE).fill(0)
  private foco = -1
  private soLeitura = false
  /** o toque longo acabou de mostrar a info: o clique seguinte nao compra */
  private leitura = false
  private enviar: (v: number[]) => void
  private arv: NoArvore[]
  private ramos: string[]
  private icones: string[]
  private titulo: string
  aberta = false
  /** abriu ou fechou (o Surto Curto segura o relogio da preparacao com a arvore aberta) */
  aoMudar: (aberta: boolean) => void = () => {}
  /** SP do nivel desta partida (vem do HUD) */
  sp = SP_MAX
  /** nivel do perfil deste jogador (1..5): no de nivel maior fica com cadeado (liberacao.ts) */
  liberado = NIVEL_MAX

  constructor(pai: HTMLElement, enviar: (v: number[]) => void, horda = false) {
    this.enviar = enviar
    this.arv = horda ? ARVORE_HORDA : ARVORE
    this.ramos = horda ? RAMOS_HORDA : RAMOS
    this.icones = horda ? ICONE_HORDA : ICONE
    this.titulo = horda ? 'ÁRVORE DA HORDA' : 'ÁRVORE PRÉ-MISSÃO'
    this.raiz = document.createElement('div')
    this.raiz.className = 'arvore oculto' + (horda ? ' horda' : '')
    pai.append(this.raiz)
    this.raiz.addEventListener('click', (ev) => this.clique(ev))
    this.raiz.addEventListener('pointerover', (ev) => { const k = this.noDe(ev); if (k >= 0 && k !== this.foco) { this.foco = k; this.info() } })
    // toque longo (0,45 s) num no: so le a info, sem comprar (o clique que vem depois e ignorado)
    let timer = 0, x0 = 0, y0 = 0
    const cancelar = () => { if (timer) { clearTimeout(timer); timer = 0 } }
    this.raiz.addEventListener('pointerdown', (ev) => {
      const k = this.noDe(ev)
      cancelar()
      if (k < 0) return
      x0 = ev.clientX; y0 = ev.clientY
      timer = window.setTimeout(() => { timer = 0; this.leitura = true; this.foco = k; this.info() }, 450)
    })
    this.raiz.addEventListener('pointermove', (ev) => { if (timer && Math.hypot(ev.clientX - x0, ev.clientY - y0) > 10) cancelar() })
    this.raiz.addEventListener('pointerup', cancelar)
    this.raiz.addEventListener('pointercancel', cancelar)
    this.raiz.addEventListener('contextmenu', (ev) => ev.preventDefault())
  }

  abrir(v: ArrayLike<number>, soLeitura: boolean): void {
    for (let k = 0; k < N_ARVORE; k++) this.v[k] = v[k] | 0
    this.soLeitura = soLeitura
    if (!this.aberta) { this.aberta = true; this.aoMudar(true) }
    this.raiz.classList.remove('oculto')
    this.desenhar()
  }
  fechar(): void { if (this.aberta) { this.aberta = false; this.aoMudar(false) } this.raiz.classList.add('oculto') }

  /** o nucleo respondeu (outra aba, recusa): segue o que vale de verdade */
  sincronizar(v: ArrayLike<number>): void {
    let igual = true
    for (let k = 0; k < N_ARVORE; k++) if ((v[k] | 0) !== this.v[k]) { igual = false; break }
    if (igual || !this.aberta) return
    for (let k = 0; k < N_ARVORE; k++) this.v[k] = v[k] | 0
    this.desenhar()
  }

  private nivelNo(k: number): number { return (this.arv === ARVORE_HORDA ? NIVEL_NO_HORDA : NIVEL_NO_EXERCITO)[k] }

  private estado(k: number): 'liberado' | 'disponivel' | 'bloqueado' | 'trancado' {
    if (this.v[k] > 0) return 'liberado'
    if (this.nivelNo(k) > this.liberado) return 'trancado'
    const pai = this.arv[k].pai
    if (pai >= 0 && !(this.v[pai] > 0)) return 'bloqueado'
    return spGasto(this.v, this.arv) + this.arv[k].custo <= this.sp ? 'disponivel' : 'bloqueado'
  }

  private desenhar(): void {
    const gasto = spGasto(this.v, this.arv)
    let svg = `<svg viewBox="${VX} 0 ${VL} ${ALT}" class="radar">`
    // aneis do radar
    for (const r of DIST) svg += `<ellipse cx="${CX}" cy="${CY}" rx="${r * ESTICA}" ry="${r}" class="anel"/>`
    // linhas (do pai, ou do centro para a raiz)
    for (let k = 0; k < N_ARVORE; k++) {
      const [x, y] = posicao(k), pai = this.arv[k].pai
      const [px, py] = pai >= 0 ? posicao(pai) : [CX, CY]
      const st = this.estado(k)
      // blueprint: tracejado se bloqueado, aceso se liberado; no liberado corre um pulso de energia
      svg += `<line x1="${px}" y1="${py}" x2="${x}" y2="${y}" class="l ${st}"/>`
      if (st === 'liberado') svg += `<line x1="${px}" y1="${py}" x2="${x}" y2="${y}" class="fluxo"/>`
    }
    svg += `<circle cx="${CX}" cy="${CY}" r="7" class="centro"/>`
    // nome dos ramos nos cantos (no centro brigava com os nos)
    svg += `<text x="${VX + 4}" y="12" class="ramo" style="text-anchor:start">${this.ramos[0]}</text>`
    svg += `<text x="${VX + VL - 4}" y="12" class="ramo" style="text-anchor:end">${this.ramos[1]}</text>`
    svg += `<text x="${CX}" y="${ALT - 6}" class="ramo">${this.ramos[2]}</text>`
    for (let k = 0; k < N_ARVORE; k++) {
      const [x, y] = posicao(k), no = this.arv[k], st = this.estado(k), ativa = no.tipo === 'ativa'
      svg += `<g class="no ${st}${k === this.foco ? ' foco' : ''}" data-no="${k}">
        <circle cx="${x}" cy="${y}" r="19"/>
        <circle cx="${x}" cy="${y}" r="23" class="aro" pathLength="100" stroke-dasharray="${st === 'liberado' ? (ativa ? Math.min(100, this.v[k] * 20) : 100) : st === 'disponivel' ? 12 : 0} 100" transform="rotate(-90 ${x} ${y})"/>
        <g class="ic">${iconeEm(this.icones[k], x, y, 20)}</g>
        ${rotulo(no.nome, x, y + (nomeEmCima(k) ? -25 : 31), nomeEmCima(k))}
        ${st === 'trancado' ? `<g class="cad">${iconeEm('cadeado', x + 20, y - 18, 11)}<text x="${x + 25}" y="${y + 4}" class="nv">NV. ${this.nivelNo(k)}</text></g>` : `<text x="${x + 17}" y="${y - 13}" class="sp">${no.custo}</text>`}
        ${ativa && this.v[k] > 0 ? `<text x="${x - 19}" y="${y - 13}" class="qt">×${this.v[k]}</text>` : ''}
      </g>`
      if (ativa && this.v[k] > 0 && !this.soLeitura) svg += `<g class="menos" data-menos="${k}"><circle cx="${x + 22}" cy="${y + 15}" r="9"/><text x="${x + 22}" y="${y + 19}">−</text></g>`
    }
    svg += '</svg>'
    this.raiz.innerHTML = `
      <div class="arv-topo"><b>${this.titulo}</b>
        <span class="arv-sp"><b>${this.sp - gasto}</b> SP livres de ${this.sp}</span>
        ${this.soLeitura ? '<span class="arv-trava">travada no combate</span>' : '<button data-a="reset">Resetar pontos</button>'}
        <button data-a="fechar">Fechar [T]</button></div>
      ${svg}
      <div class="arv-info"></div>`
    this.info()
  }

  private info(): void {
    const box = this.raiz.querySelector('.arv-info') as HTMLElement | null
    if (!box) return
    this.raiz.querySelectorAll('.no').forEach((g) => g.classList.toggle('foco', Number((g as HTMLElement).dataset.no) === this.foco))
    if (this.foco < 0) { box.innerHTML = `<small>Toque num nó para comprar; segure para só ler. Refazer é grátis até INICIAR.</small>`; return }
    const no = this.arv[this.foco], ativa = no.tipo === 'ativa'
    const tipo = no.tipo === 'passiva' ? 'Passiva' : no.tipo === 'unidade' ? (this.arv === ARVORE_HORDA ? 'Libera colônia' : 'Libera unidade') : 'Habilidade ativa (OPS)'
    const pai = no.pai >= 0 ? ` · exige ${this.arv[no.pai].nome}` : ''
    const nv = this.nivelNo(this.foco)
    if (nv > this.liberado) { box.innerHTML = `<b>${no.nome}</b> <span class="t cad">Liberado no nível ${nv}</span><br>${no.desc} <small>Vença o nível ${nv - 1} deste lado para liberar.</small>`; return }
    box.innerHTML = `<b>${no.nome}</b> <span class="t">${tipo} · ${no.custo} SP${ativa ? ' por carga' : ''}${pai}</span><br>${no.desc}${ativa ? ` <b>Cargas: ${this.v[this.foco]}${no.max !== undefined ? ` de ${no.max}` : ''}</b>` : ''}`
  }

  private noDe(ev: Event): number {
    const g = (ev.target as Element).closest?.('[data-no]') as HTMLElement | null
    return g ? Number(g.dataset.no) : -1
  }

  private clique(ev: MouseEvent): void {
    if (this.leitura) { this.leitura = false; if (this.noDe(ev) >= 0) return }
    const alvo = ev.target as Element
    const a = (alvo.closest('[data-a]') as HTMLElement | null)?.dataset.a
    if (a === 'fechar') { this.fechar(); return }
    if (a === 'reset' && !this.soLeitura) { this.mudar(new Array(N_ARVORE).fill(0)); return }
    const menos = (alvo.closest('[data-menos]') as HTMLElement | null)?.dataset.menos
    if (menos !== undefined && !this.soLeitura) {
      const k = Number(menos), v = this.v.slice()
      v[k] = Math.max(0, v[k] - 1)
      if (!v[k]) this.tirarFilhos(v, k)
      this.foco = k; this.mudar(v); return
    }
    const k = this.noDe(ev)
    if (k < 0) return
    this.foco = k
    if (this.soLeitura) { this.info(); return }
    const v = this.v.slice(), no = this.arv[k]
    if (no.tipo === 'ativa') {
      // teto de cargas por partida (Paraquedistas: 3)
      if (no.max !== undefined && v[k] >= no.max) { this.info(); return }
      v[k]++
    }
    else if (v[k]) { v[k] = 0; this.tirarFilhos(v, k) }
    else v[k] = 1
    // sem pai comprado: compra o pai junto (se couber)
    if (v[k] > 0 && no.pai >= 0 && !v[no.pai]) v[no.pai] = 1
    if (v[k] > 0 && no.pai >= 0 && this.arv[no.pai].pai >= 0 && !v[this.arv[no.pai].pai]) v[this.arv[no.pai].pai] = 1
    this.mudar(v)
  }

  private tirarFilhos(v: number[], k: number): void {
    for (let f = 0; f < N_ARVORE; f++) if (this.arv[f].pai === k && v[f]) { v[f] = 0; this.tirarFilhos(v, f) }
  }

  private mudar(v: number[]): void {
    const erro = validarArvore(v, this.arv, this.sp, this.liberado)
    if (erro) { this.aviso(erro); this.info(); return }
    for (let k = 0; k < N_ARVORE; k++) this.v[k] = v[k]
    this.enviar(v.slice())
    this.desenhar()
  }

  private aviso(txt: string): void {
    const box = this.raiz.querySelector('.arv-info') as HTMLElement | null
    if (box) box.innerHTML = `<b class="erro">${txt}</b>`
  }
}
