import * as THREE from 'three'
import type { Hud } from '../nucleo/sim.ts'
import type { Jogo } from '../jogo.ts'
import { FASE_COMBATE, FASE_PREP } from '../nucleo/mundo.ts'
import type { Lado, Perfis } from '../perfil.ts'
import { INES, MATRIZ, type Personagem } from './retratos.ts'

/*
 * GUIA: um personagem que conduz a partida (ordem do dono: tutorial e alguem te guiando, nao uma
 * caixa de texto). Cada batida do roteiro: o guia FALA (1-2 frases, maquina de escrever com bipe),
 * MOSTRA (voa a camera, abre a aba, pulsa o botao de verdade, marca o ponto no mapa), ESPERA o
 * jogador fazer (o predicado le o HUD de verdade) e REAGE. Fora do roteiro, comenta a partida
 * (falas reativas com tempo de espera). Tocar no balao adianta o texto e segue as falas.
 */
export type Texto = string | { toque: string; teclado: string } | (() => string)
export interface Alvo {
  /** ferramenta da barra: o guia abre a aba e pulsa o botao */
  botao?: string
  /** seletor CSS na tela (INICIAR, no da arvore, velocidade); pode mudar a cada quadro */
  sel?: string | (() => string | null)
  /** ponto do mundo (x leste, y norte, z altura, em metros) */
  mundo?: () => readonly [number, number, number] | null
}
export interface Base { cam: [number, number, number]; vel: number; cargas: number; focos: string; mutacoes: number }
export interface Batida {
  fala: Texto
  alvo?: Alvo
  /** para onde a camera voa antes de pedir */
  camera?: () => { x: number; y: number; dist: number } | null
  /** o jogador fez? sem `espera` a batida e so fala: toque para seguir (o jogo pausa no combate) */
  espera?: (h: Hud, b: Base) => boolean
  /** fala curta de acerto */
  reage?: string
  /** fica no ar pelo menos isso (ms) antes de aceitar `espera` */
  min?: number
  /** o balao desce para o pe da tela (arvore aberta) */
  pe?: boolean
  /** ao comecar (abrir aba, etc.) */
  antes?: () => void
  /** sem trava: o jogador joga livre enquanto a batida espera (as de fecho, que duram minutos) */
  livre?: boolean
  /** pergunta com dois botoes no balao: a resposta escolhe o resto do roteiro (o jogador precisa responder) */
  pergunta?: { sim: string; nao: string; responder: (sim: boolean) => Batida[] }
}

type Estado = 'quieto' | 'digitando' | 'lendo' | 'esperando' | 'ok' | 'comentando' | 'perguntando'

const CPS = 48 // letras por segundo
const ESPERA_FALA = 22000 // ms entre falas reativas
/** eventos que a trava do roteiro filtra (pointerup/move ficam livres: um arraste ja comecado termina) */
const TRAVADOS = ['pointerdown', 'click', 'dblclick', 'contextmenu', 'keydown'] as const

export class Guia {
  readonly lado: Lado
  readonly p: Personagem
  private pai: HTMLElement
  private jogo: Jogo
  private perfis: Perfis
  private saida: (k: string, a: number[]) => void
  private podePausar: boolean
  private raiz: HTMLElement
  private retrato: HTMLElement
  private txt: HTMLElement
  private dica: HTMLElement
  private opcoes: HTMLElement
  private anel: HTMLElement
  private marca: HTMLElement
  readonly toque = matchMedia('(hover: none) and (pointer: coarse)').matches

  private fila: Batida[] = []
  private k = 0
  private estado: Estado = 'quieto'
  private html = ''
  private letras = 0
  private mostradas = 0
  private tIni = 0
  private tOk = 0
  private tBatida = 0
  private tComentario = -1e9
  private ultimaFala = ''
  private base: Base = { cam: [0, 0, 0], vel: 2, cargas: 0, focos: '', mutacoes: 0 }
  private baseOk = false
  private velAntes = 0
  private retomando = 0
  private voo: { de: [number, number, number]; para: [number, number, number]; t0: number } | null = null
  private ultimoHud: Hud | null = null
  private raf = 0
  private v = new THREE.Vector3()
  private audio: AudioContext | null = null
  private ruidoBuf: AudioBuffer | null = null
  /** fim do roteiro (o perfil marca o nivel 1 como visto) */
  aoAcabarRoteiro: () => void = () => {}
  /** quem o predicado de base usa para ler os focos e as cargas */
  medirBase: (h: Hud) => Omit<Base, 'cam'> = (h) => ({ vel: h.velocidade, cargas: 0, focos: '', mutacoes: 0 })

  constructor(pai: HTMLElement, jogo: Jogo, lado: Lado, perfis: Perfis, saida: (k: string, a: number[]) => void, podePausar: boolean) {
    this.pai = pai; this.jogo = jogo; this.lado = lado; this.perfis = perfis; this.saida = saida; this.podePausar = podePausar
    this.p = lado === 'horda' ? MATRIZ : INES
    this.raiz = document.createElement('div')
    this.raiz.className = `guia quieto ${this.p.classe}`
    this.raiz.innerHTML = `<div class="g-retrato">${this.p.retrato}</div>
      <div class="g-balao"><div class="g-topo"><b>${this.p.nome}</b><small>${this.p.cargo}</small>
        <span class="g-bts"><button data-g="som" title="Som">${this.perfis.p.opcoes.som ? '🔊' : '🔇'}</button><button data-g="pular" title="Pular esta fala">Pular</button><button data-g="sair" title="Encerrar o guia">Sair</button></span></div>
        <p class="g-txt"></p><div class="g-opcoes oculto"></div><div class="g-dica">toque para continuar ▸</div></div>`
    this.retrato = this.raiz.querySelector('.g-retrato')!
    this.txt = this.raiz.querySelector('.g-txt')!
    this.dica = this.raiz.querySelector('.g-dica')!
    this.opcoes = this.raiz.querySelector('.g-opcoes')!
    this.anel = document.createElement('div'); this.anel.className = 'g-anel oculto'
    this.marca = document.createElement('div'); this.marca.className = 'g-marca oculto'; this.marca.innerHTML = '<i></i><b>▼</b>'
    pai.append(this.marca, this.anel, this.raiz)
    pai.classList.add('com-guia')
    this.raiz.addEventListener('click', (ev) => this.clique(ev))
    for (const t of TRAVADOS) document.addEventListener(t, this.trava, true)
    this.raf = requestAnimationFrame(this.quadro)
  }

  /** o roteiro: uma lista de batidas que roda em ordem */
  roteiro(batidas: Batida[]): void {
    this.fila = batidas
    this.k = 0
    if (batidas.length) this.comecar()
  }

  get emRoteiro(): boolean { return this.k < this.fila.length }

  /** fala reativa (nao interrompe o roteiro); `unica` = so a primeira vez neste aparelho */
  comentar(id: string, fala: Texto, unica = false): boolean {
    if (this.emRoteiro || this.estado === 'comentando') return false
    if (performance.now() - this.tComentario < ESPERA_FALA) return false
    if (unica && !this.perfis.dizer(this.lado, id)) return false
    this.tComentario = performance.now()
    this.raiz.classList.remove('quieto', 'ok')
    this.estado = 'comentando'
    this.escrever(this.texto(fala))
    return true
  }

  /** chamado a cada HUD */
  atualizar(h: Hud): void {
    this.ultimoHud = h
    this.desviar()
    if (!this.emRoteiro) return
    if (this.retomando) { if (h.velocidade === this.retomando) this.retomando = 0; else return }
    if (!this.baseOk && !this.voo) { this.marcarBase(h); this.baseOk = true }
    const b = this.fila[this.k]
    if (this.estado === 'ok') { if (performance.now() - this.tOk > 1700) this.avancar(); return }
    if (!b.espera || !this.baseOk || this.digitando) return
    if (b.min && performance.now() - this.tBatida < b.min) return
    if (b.espera(h, this.base)) {
      this.estado = 'ok'
      this.tOk = performance.now()
      this.raiz.classList.add('ok')
      if (b.reage) this.escrever(b.reage)
      this.anel.classList.add('oculto'); this.marca.classList.add('oculto')
    }
  }

  destruir(): void {
    for (const t of TRAVADOS) document.removeEventListener(t, this.trava, true)
    cancelAnimationFrame(this.raf)
    this.retomar()
    this.raiz.remove(); this.anel.remove(); this.marca.remove()
    this.pai.classList.remove('com-guia')
    this.audio?.close().catch(() => {})
  }

  // ------------------------------------------------------------------ roteiro

  private comecar(): void {
    const b = this.fila[this.k]
    this.raiz.classList.remove('quieto', 'ok')
    this.estado = 'digitando' // nunca herda o 'ok' da batida anterior
    this.opcoes.classList.add('oculto')
    this.tBatida = performance.now()
    this.baseOk = false
    try { b.antes?.() } catch (e) { console.error(e) }
    if (b.alvo?.botao) this.abrirAba(b.alvo.botao)
    const cam = b.camera?.()
    if (cam) this.voar(cam.x, cam.y, cam.dist)
    // so fala no meio do combate: pausa para o jogador ler (so no jogo solo)
    const h = this.ultimoHud
    if (!b.espera && this.podePausar && h && h.fase === FASE_COMBATE && h.velocidade > 0) { this.velAntes = h.velocidade; this.saida('vel', [0]) }
    this.escrever(this.texto(b.fala))
  }

  private avancar(): void {
    this.retomar()
    this.k++
    this.anel.classList.add('oculto'); this.marca.classList.add('oculto')
    if (this.k < this.fila.length) { this.comecar(); return }
    this.raiz.classList.remove('pe', 'ok')
    this.pai.querySelector('.arvore')?.classList.remove('com-guia')
    this.estado = 'quieto'
    this.raiz.classList.add('quieto')
    this.aoAcabarRoteiro()
  }

  private retomar(): void {
    if (!this.velAntes) return
    this.saida('vel', [this.velAntes])
    this.retomando = this.velAntes
    this.velAntes = 0
    this.baseOk = false
  }

  private sair(): void {
    this.fila = []; this.k = 0
    this.retomar()
    this.anel.classList.add('oculto'); this.marca.classList.add('oculto')
    this.raiz.classList.remove('pe', 'ok')
    this.pai.querySelector('.arvore')?.classList.remove('com-guia')
    this.estado = 'quieto'
    this.raiz.classList.add('quieto')
    this.aoAcabarRoteiro()
  }

  private clique(ev: Event): void {
    this.acordarAudio()
    const g = ((ev.target as Element).closest('[data-g]') as HTMLElement | null)?.dataset.g
    if (g === 'som') {
      this.perfis.p.opcoes.som = !this.perfis.p.opcoes.som
      this.perfis.salvar()
      ;(ev.target as HTMLElement).closest('button')!.textContent = this.perfis.p.opcoes.som ? '🔊' : '🔇'
      return
    }
    if (g === 'sair') { this.sair(); return }
    if (g === 'sim' || g === 'nao') { this.responder(g === 'sim'); return }
    // pular a pergunta = nao
    if (g === 'pular') { if (this.estado === 'perguntando') this.responder(false); else if (this.emRoteiro) this.avancar(); else this.calar(); return }
    if (this.estado === 'perguntando') { this.chamar(); return }
    if (this.digitando) { this.mostradas = this.letras; this.pintar(); this.fimDigitar(); return }
    if (this.estado === 'quieto') { this.raiz.classList.remove('quieto'); this.estado = 'comentando'; this.tComentario = performance.now(); this.escrever(this.ultimaFala || 'Estou aqui.'); return }
    if (this.estado === 'comentando') { this.calar(); return }
    if (this.estado === 'lendo' || this.estado === 'ok') this.avancar()
  }

  private calar(): void { this.estado = 'quieto'; this.raiz.classList.add('quieto') }

  private texto(t: Texto): string { return typeof t === 'function' ? t() : typeof t === 'string' ? t : this.toque ? t.toque : t.teclado }

  // ------------------------------------------------------------------ maquina de escrever

  private escrever(html: string): void {
    this.html = html
    this.ultimaFala = html
    this.letras = html.replace(/<[^>]*>/g, '').length
    this.mostradas = 0
    this.tIni = performance.now()
    if (this.estado !== 'comentando' && this.estado !== 'ok') this.estado = 'digitando'
    this.digitando = true
    this.retrato.classList.add('fala')
    this.dica.classList.add('oculto')
    this.estatica()
    this.pintar()
  }
  private digitando = false

  private fimDigitar(): void {
    this.retrato.classList.remove('fala')
    this.digitando = false
    if (this.estado !== 'digitando') return
    const b = this.fila[this.k]
    this.estado = b?.pergunta ? 'perguntando' : b?.espera ? 'esperando' : 'lendo'
    this.dica.classList.toggle('oculto', this.estado !== 'lendo')
    if (b?.pergunta) {
      this.opcoes.innerHTML = `<button data-g="sim" class="g-sim">${b.pergunta.sim}</button><button data-g="nao" class="g-nao">${b.pergunta.nao}</button>`
      this.opcoes.classList.remove('oculto')
    }
  }

  /** resposta da pergunta: o resto do roteiro vira o que ela devolve */
  private responder(sim: boolean): void {
    const b = this.fila[this.k]
    if (this.estado !== 'perguntando' || !b?.pergunta) return
    this.opcoes.classList.add('oculto'); this.opcoes.innerHTML = ''
    this.fila = [...this.fila.slice(0, this.k + 1), ...b.pergunta.responder(sim)]
    this.estado = 'lendo'
    this.avancar()
  }

  /** o html ate a letra `mostradas` (as tags entram inteiras) */
  private pintar(): void {
    let n = this.mostradas, s = '', i = 0
    const h = this.html
    while (i < h.length && n > 0) {
      if (h[i] === '<') { const f = h.indexOf('>', i); s += h.slice(i, f + 1); i = f + 1; continue }
      if (h[i] === '&') { const f = h.indexOf(';', i); if (f > i && f - i < 8) { s += h.slice(i, f + 1); i = f + 1; n--; continue } }
      s += h[i++]; n--
    }
    // fecha as tags abertas (o resto do html sem texto)
    s += h.slice(i).replace(/[^<]*(<[^>]*>)?/g, (_m, tag: string | undefined) => (tag && tag.startsWith('</') ? tag : ''))
    this.txt.innerHTML = s
  }

  // ------------------------------------------------------------------ quadro (camera, anel, marca, texto)

  private quadro = (t: number): void => {
    this.raf = requestAnimationFrame(this.quadro)
    // texto
    if (this.digitando && this.mostradas < this.letras) {
      const alvo = Math.min(this.letras, Math.floor(((t - this.tIni) / 1000) * CPS))
      if (alvo > this.mostradas) {
        const pulou = alvo - this.mostradas
        this.mostradas = alvo
        this.pintar()
        if (pulou > 0 && this.mostradas % 3 === 0) this.bipe()
        if (this.mostradas >= this.letras) this.fimDigitar()
      }
    }
    if (this.estado === 'comentando' && !this.digitando && t - this.tComentario > 9000) this.calar()
    // voo da camera
    const c = this.jogo.cena
    if (this.voo) {
      const u = Math.min(1, (t - this.voo.t0) / 1100), e = u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2
      c.alvoX = this.voo.de[0] + (this.voo.para[0] - this.voo.de[0]) * e
      c.alvoY = this.voo.de[1] + (this.voo.para[1] - this.voo.de[1]) * e
      c.dist = this.voo.de[2] + (this.voo.para[2] - this.voo.de[2]) * e
      if (u >= 1) { this.voo = null; this.baseOk = false } // a base re-marca: o voo nao conta como acao do jogador
    }
    // alvo do roteiro
    const b = this.emRoteiro && this.estado !== 'ok' ? this.fila[this.k] : null
    this.posAnel(b?.alvo)
    this.posMarca(b?.alvo?.mundo?.() ?? null)
  }

  /** o elemento de tela que a batida aponta (null se nao ha ou se a arvore aberta o cobre) */
  private alvoEl(a: Alvo | undefined): Element | null {
    let el: Element | null = null
    if (a?.sel) { const s = typeof a.sel === 'function' ? a.sel() : a.sel; if (s) el = this.pai.querySelector(s) }
    if (!el && a?.botao) el = this.botao(a.botao)
    // com a arvore aberta por cima, so aponta o que esta dentro dela
    const arv = this.pai.querySelector('.arvore')
    if (el && arv && !arv.classList.contains('oculto') && !arv.contains(el)) el = null
    return el
  }

  // ------------------------------------------------------------------ trava do roteiro

  /*
   * Ordem do dono: no roteiro o jogador so faz o que o guia pede (antes dava para fechar a arvore
   * enquanto a Capita falava dela). Enquanto a batida espera, so respondem: o balao, o elemento
   * apontado, e o mapa e os paineis da ferramenta quando a fala pede o mapa (botao ou ponto no
   * mundo). Batida so de fala (ou a reacao de acerto): toque em qualquer lugar segue a conversa.
   * Sem elemento para apontar, a trava abre (nunca prende o jogador).
   */
  private trava = (ev: Event): void => {
    if (!this.emRoteiro || this.estado === 'quieto') return
    // online o combate nao pausa: travar o jogador ali o deixava parado enquanto a horda andava.
    // Na preparacao trava (ninguem comeca sem o PRONTO dele)
    if (!this.podePausar && this.ultimoHud && this.ultimoHud.fase !== FASE_PREP) return
    const b = this.fila[this.k]
    // pergunta no ar: so os dois botoes do balao (Enter = sim, Esc = nao)
    if (this.estado === 'perguntando') {
      const t = ev.target instanceof Element ? ev.target : null
      if (ev instanceof KeyboardEvent) {
        if (ev.key === 'Enter' || ev.key === 'Escape') { ev.preventDefault(); ev.stopImmediatePropagation(); this.responder(ev.key === 'Enter') }
        else if (ev.key !== 'F3') ev.stopImmediatePropagation()
        return
      }
      if (t && this.raiz.contains(t)) return
      ev.stopImmediatePropagation(); ev.preventDefault()
      if (ev.type === 'pointerdown') this.chamar()
      return
    }
    const soFala = !b.espera || this.estado === 'ok'
    if (b.livre && !soFala) return
    const alvo = soFala ? null : this.alvoEl(b.alvo)
    if (!soFala && !alvo && (b.alvo?.sel || b.alvo?.botao) && !b.alvo?.mundo) return
    if (ev instanceof KeyboardEvent) {
      if (soFala) {
        if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); ev.stopImmediatePropagation(); this.seguirConversa() }
        else if (ev.key !== 'F3') ev.stopImmediatePropagation()
        return
      }
      if (!this.teclaPermitida(ev, alvo, b)) { ev.stopImmediatePropagation(); ev.preventDefault() }
      return
    }
    const t = ev.target instanceof Element ? ev.target : null
    if (!t) return
    if (this.raiz.contains(t)) return
    if (soFala) {
      ev.stopImmediatePropagation(); ev.preventDefault()
      if (ev.type === 'click') this.seguirConversa()
      return
    }
    if (alvo?.contains(t)) return
    const mapa = !!(b.alvo?.botao || b.alvo?.mundo)
    if (mapa && (t === this.jogo.cena.canvas || t.closest('.painel, .inspetor'))) return
    ev.stopImmediatePropagation(); ev.preventDefault()
    if (ev.type === 'pointerdown') this.chamar()
  }

  /** teclado na batida que espera: so o atalho do alvo ([1], [↵]...), Esc da ferramenta e Espaco na velocidade */
  private teclaPermitida(ev: KeyboardEvent, alvo: Element | null, b: Batida): boolean {
    if (ev.key === 'F3') return true
    if (ev.key === 'Escape') return !!b.alvo?.botao
    if (ev.key === ' ') return !!alvo?.matches('.vel')
    const tk = alvo?.querySelector('.tk')?.textContent?.replace(/[[\]]/g, '')
    if (!tk) return false
    if (tk === '↵') return ev.key === 'Enter'
    return ev.key.toUpperCase() === tk.toUpperCase()
  }

  /** toque fora do balao numa batida de fala: como tocar no balao */
  private seguirConversa(): void {
    if (this.digitando) { this.mostradas = this.letras; this.pintar(); this.fimDigitar(); return }
    if (this.estado === 'lendo' || this.estado === 'ok') this.avancar()
  }

  /** toque barrado: o balao e o anel piscam para lembrar o que falta */
  private chamar(): void {
    for (const e of [this.raiz, this.anel]) { e.classList.remove('chama'); void e.offsetWidth; e.classList.add('chama') }
    clearTimeout(this.tChama)
    this.tChama = window.setTimeout(() => { this.raiz.classList.remove('chama'); this.anel.classList.remove('chama') }, 750)
  }
  private tChama = 0

  private posAnel(a: Alvo | undefined): void {
    const el = this.alvoEl(a)
    const r = el?.getBoundingClientRect()
    if (!r || r.width < 2 || r.height < 2) { this.anel.classList.add('oculto'); return }
    const raiz = this.pai.getBoundingClientRect()
    this.anel.classList.remove('oculto')
    this.anel.style.transform = `translate(${r.left - raiz.left - 4}px, ${r.top - raiz.top - 4}px)`
    this.anel.style.width = `${r.width + 8}px`
    this.anel.style.height = `${r.height + 8}px`
  }

  private posMarca(p: readonly [number, number, number] | null): void {
    if (!p) { this.marca.classList.add('oculto'); return }
    const cam = this.jogo.cena.camera
    this.v.set(p[0], p[2], -p[1]).project(cam)
    const cv = this.jogo.cena.canvas
    if (this.v.z > 1 || Math.abs(this.v.x) > 1.05 || Math.abs(this.v.y) > 1.05) { this.marca.classList.add('oculto'); return }
    const x = (this.v.x * 0.5 + 0.5) * cv.clientWidth, y = (-this.v.y * 0.5 + 0.5) * cv.clientHeight
    this.marca.classList.remove('oculto')
    this.marca.style.transform = `translate(${x}px, ${y}px)`
  }

  // ------------------------------------------------------------------ acoes do guia

  /** a barra guarda os botoes; o guia so os procura */
  botao: (id: string) => HTMLElement | null = () => null
  abrirAba: (id: string) => void = () => {}

  voar(x: number, y: number, dist: number): void {
    const c = this.jogo.cena
    this.voo = { de: [c.alvoX, c.alvoY, c.dist], para: [x, y, dist], t0: performance.now() }
  }

  private marcarBase(h: Hud): void {
    const p = this.jogo.cena.camera.position
    this.base = { cam: [p.x, p.y, p.z], ...this.medirBase(h) }
  }

  /** distancia da camera desde o comeco da batida (o voo do guia nao conta) */
  distCam(b: Base): number {
    const p = this.jogo.cena.camera.position
    return Math.hypot(p.x - b.cam[0], p.y - b.cam[1], p.z - b.cam[2])
  }

  /** foge do painel (esquerda); com a arvore aberta vai para o pe (a arvore encolhe por cima) */
  private desviar(): void {
    const painel = this.pai.querySelector('.painel')
    this.raiz.classList.toggle('dir', !!painel && !painel.classList.contains('oculto'))
    const arv = this.pai.querySelector('.arvore')
    const pe = !!arv && !arv.classList.contains('oculto') && !this.raiz.classList.contains('quieto')
    this.raiz.classList.toggle('pe', pe)
    arv?.classList.toggle('com-guia', pe)
  }

  // ------------------------------------------------------------------ som (bipe de radio / pulso organico)

  private acordarAudio(): void {
    if (this.audio || !this.perfis.p.opcoes.som) return
    try {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!AC) return
      this.audio = new AC()
      const n = Math.floor(this.audio.sampleRate * 0.12)
      this.ruidoBuf = this.audio.createBuffer(1, n, this.audio.sampleRate)
      const d = this.ruidoBuf.getChannelData(0)
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n)
    } catch { this.audio = null }
  }

  private bipe(): void {
    const a = this.audio
    if (!a || !this.perfis.p.opcoes.som || a.state !== 'running') { if (a?.state === 'suspended') void a.resume(); return }
    const o = a.createOscillator(), g = a.createGain(), t = a.currentTime
    if (this.lado === 'horda') { o.type = 'sine'; o.frequency.setValueAtTime(95 + Math.random() * 60, t); o.frequency.linearRampToValueAtTime(70, t + 0.09); g.gain.setValueAtTime(0.09, t) }
    else { o.type = 'square'; o.frequency.setValueAtTime(620 + Math.random() * 260, t); g.gain.setValueAtTime(0.018, t) }
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07)
    o.connect(g).connect(a.destination)
    o.start(t); o.stop(t + 0.1)
  }

  /** estatica do radio (exercito) ou respiracao (horda) no comeco da fala */
  private estatica(): void {
    const a = this.audio
    if (!a || !this.ruidoBuf || !this.perfis.p.opcoes.som || a.state !== 'running') return
    const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain()
    s.buffer = this.ruidoBuf
    f.type = this.lado === 'horda' ? 'lowpass' : 'bandpass'
    f.frequency.value = this.lado === 'horda' ? 300 : 1800
    g.gain.value = this.lado === 'horda' ? 0.12 : 0.05
    s.connect(f).connect(g).connect(a.destination)
    s.start()
  }
}
