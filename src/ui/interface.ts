import type { Jogo, Saida } from '../jogo.ts'
import {
  ARMADILHAS, BIOMASSA, CUSTO, DRONE, GUARNICOES, HOLD, HP, LIMITE, MELHORIAS, MURO_AVULSO, MUTACOES, NIVEL, RECARGA, RENDA, SINALIZADOR,
} from '../nucleo/constantes.ts'
import { NOMES_MODO } from '../nucleo/esquadroes.ts'
import { areaPoligono, perimetro } from '../nucleo/geom.ts'
import { FASE_COMBATE, FASE_FIM, FASE_PREP, TIME_EXERCITO } from '../nucleo/mundo.ts'
import type { Hud, Unidade } from '../nucleo/sim.ts'

/*
 * HUD em estilo de terminal tatico:
 *   topo      fase, relogio, dia/noite | CIVIS SEGUROS X% — META Y% | velocidade, menu
 *   comando   (embaixo) esquerda: grupos de acoes com atalho e custo; centro: orcamento;
 *             direita: camadas, loadout e INICIAR. No celular deitado os grupos viram abas.
 *   inspetor  (canto superior direito) ficha do que foi tocado: nivel, vida, atributos,
 *             logistica e botoes de reembolso, subir nivel, reabastecer, fogo, detonar.
 *   painel    (canto superior esquerdo) dica da ferramenta, desenho de zona, loadout.
 */

type Ferramenta =
  | 'ver' | 'tropa' | 'morteiro' | 'sniper' | 'torreta' | 'espinhos' | 'minas' | 'c4' | 'holofote'
  | 'corredor' | 'hold' | 'zona' | 'muro' | 'fortificar' | 'portao'
  | 'bomba' | 'heli' | 'drone' | 'sinalizador'
  | 'foco' | 'marca' | 'grito' | 'novoFoco' | 'baiacu' | 'corredorZ' | 'estalador'

interface DefFerr { id: Ferramenta; ic: string; nome: string; tecla: string; custo: string; soComb?: boolean; soPrep?: boolean; recarga?: string }

const $ = (n: number) => '$' + Math.round(n).toLocaleString('pt-BR')
const GRUPOS_EXERCITO: { titulo: string; curto: string; itens: DefFerr[] }[] = [
  {
    titulo: 'UNIDADES / ARMADILHAS', curto: 'UNID', itens: [
      { id: 'tropa', ic: '⛨', nome: 'Guarnição', tecla: '1', custo: $(GUARNICOES[0].custo) },
      { id: 'morteiro', ic: '✹', nome: 'Morteiro', tecla: '2', custo: $(GUARNICOES[2].custo) },
      { id: 'sniper', ic: '⌖', nome: 'Sniper', tecla: '3', custo: $(GUARNICOES[1].custo) },
      { id: 'torreta', ic: '⚙', nome: 'Torreta', tecla: '4', custo: $(GUARNICOES[3].custo) },
      { id: 'espinhos', ic: '⋀', nome: 'Espinhos', tecla: '5', custo: $(ARMADILHAS[0].custo) },
      { id: 'minas', ic: '✱', nome: 'Minas', tecla: '6', custo: $(ARMADILHAS[1].custo) },
      { id: 'c4', ic: 'C4', nome: 'C4', tecla: '7', custo: $(ARMADILHAS[2].custo) },
      { id: 'holofote', ic: '☀', nome: 'Holofote', tecla: '8', custo: $(ARMADILHAS[3].custo) },
    ],
  },
  {
    titulo: 'MULTIDÃO', curto: 'MULT', itens: [
      { id: 'corredor', ic: '➜', nome: 'Corredor', tecla: 'Q', custo: `$${CUSTO.corredorPor10m / 10}/m` },
      { id: 'hold', ic: '◎', nome: 'Contenção', tecla: 'W', custo: `$${Math.round(CUSTO.hold / HOLD.padrao)}/m raio` },
    ],
  },
  {
    titulo: 'INFRAESTRUTURA', curto: 'INFRA', itens: [
      { id: 'zona', ic: '⬡', nome: 'Zona segura', tecla: 'A', custo: `$${CUSTO.muroPorM}/m muro` },
      { id: 'muro', ic: '▬', nome: 'Muro', tecla: 'S', custo: `$${MURO_AVULSO.porM}/m` },
      { id: 'fortificar', ic: '▣', nome: 'Fortificar', tecla: 'D', custo: $(CUSTO.barricadaPorta) },
    ],
  },
  {
    titulo: 'APOIO', curto: 'APOIO', itens: [
      { id: 'bomba', ic: '✈', nome: 'Bombardeio', tecla: 'Z', custo: `${RECARGA.bombardeio}s`, soComb: true, recarga: 'bombardeio' },
      { id: 'heli', ic: '⚑', nome: 'Helicóptero', tecla: 'X', custo: `${RECARGA.helicoptero}s`, soComb: true, recarga: 'helicoptero' },
      { id: 'drone', ic: '◇', nome: 'Drone', tecla: 'C', custo: $(DRONE.custo), soComb: true, recarga: 'drone' },
      { id: 'sinalizador', ic: '✦', nome: 'Sinalizador', tecla: 'V', custo: $(SINALIZADOR.custo), soComb: true },
    ],
  },
]
const GRUPOS_HORDA: { titulo: string; curto: string; itens: DefFerr[] }[] = [
  {
    titulo: 'HORDA', curto: 'HORDA', itens: [
      { id: 'foco', ic: '☣', nome: 'Foco', tecla: '1', custo: `até ${LIMITE.focosPorJogador}`, soPrep: true },
      { id: 'marca', ic: '⚑', nome: 'Marca', tecla: '2', custo: `🧬${BIOMASSA.marca}`, soComb: true },
      { id: 'grito', ic: '📢', nome: 'Grito', tecla: '3', custo: `${RECARGA.grito}s`, soComb: true, recarga: 'grito' },
      { id: 'novoFoco', ic: '✚', nome: 'Novo foco', tecla: '4', custo: `🧬${BIOMASSA.novoFoco}`, soComb: true, recarga: 'novoFoco' },
    ],
  },
  {
    titulo: 'MUTAÇÕES', curto: 'MUT', itens: [
      { id: 'baiacu', ic: '⬤', nome: MUTACOES[1].nome, tecla: 'Q', custo: `🧬${MUTACOES[1].custo}`, soComb: true },
      { id: 'corredorZ', ic: '»', nome: MUTACOES[2].nome, tecla: 'W', custo: `🧬${MUTACOES[2].custo}`, soComb: true },
      { id: 'estalador', ic: '◐', nome: MUTACOES[3].nome, tecla: 'E', custo: `🧬${MUTACOES[3].custo}`, soComb: true },
    ],
  },
]
const TIPO_GUARNICAO: Partial<Record<Ferramenta, number>> = { tropa: 0, sniper: 1, morteiro: 2, torreta: 3 }
const TIPO_ARMADILHA: Partial<Record<Ferramenta, number>> = { espinhos: 0, minas: 1, c4: 2, holofote: 3 }
const MUTACAO_DE: Partial<Record<Ferramenta, number>> = { baiacu: 1, corredorZ: 2, estalador: 3 }
const NOME_UNIDADE = ['Guarnição', 'Sniper', 'Morteiro', 'Torreta']
/** meta do exercito: as tres estrelas (75% dos civis vivos no fim) */
const META = 0.75

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (html) e.innerHTML = html
  return e
}
const fmtTempo = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const fmtN = (n: number) => n >= 10000 ? (n / 1000).toFixed(n >= 100000 ? 0 : 1) + 'k' : String(n)
const pct = (v: number) => (v * 100).toFixed(v < 0.1 ? 1 : 0) + '%'
const barra = (v: number, cls = '') => `<span class="hpb ${cls}"><i style="width:${Math.max(0, Math.min(100, Math.round(v * 100)))}%"></i></span>`

type Selecao = { k: 'unidade'; id: number } | { k: 'predio'; p: number } | { k: 'armadilha'; id: number } | { k: 'zumbi'; codigo: number } | null

/** HUD, barra de comando, inspetor e paineis. Converte toques e teclas em comandos. */
export class Interface {
  private raiz: HTMLElement
  private topo: HTMLElement
  private comando: HTMLElement
  private painel: HTMLElement
  private inspetor: HTMLElement
  private aviso: HTMLElement
  private botoes = new Map<Ferramenta, HTMLButtonElement>()
  private defs = new Map<Ferramenta, DefFerr>()
  private velBotoes: HTMLButtonElement[] = []
  private ferramenta: Ferramenta = 'ver'
  private pts: number[] = []
  private sel: Selecao = null
  private inspHtml = ''
  private corteNivel = 0
  private predioAberto = -1
  private fim: HTMLElement | null = null
  private ordemMover = -1
  private ordemFogo = -1
  private raioHold: number = HOLD.padrao
  private camAltura = false
  private camIcones = true
  private velAntes = 2
  aoSair: () => void = () => {}

  readonly jogo: Jogo
  readonly saida: Saida
  readonly meuIndice: number
  constructor(raiz: HTMLElement, jogo: Jogo, saida: Saida, meuIndice: number) {
    this.jogo = jogo; this.saida = saida; this.meuIndice = meuIndice
    this.raiz = raiz
    raiz.innerHTML = ''
    this.topo = el('div', 'topo')
    this.comando = el('div', 'comando')
    this.painel = el('div', 'painel oculto')
    this.inspetor = el('div', 'inspetor oculto')
    this.aviso = el('div', 'aviso')
    raiz.append(this.topo, this.comando, this.painel, this.inspetor, this.aviso)
    this.montarTopo()
    this.montarComando()
    this.inspetor.addEventListener('click', (ev) => this.acaoInspetor(ev))
    this.escolher('ver')
    jogo.toque = (x, y) => this.toque(x, y)
    jogo.longo = (x, y) => this.longo(x, y)
    jogo.desenhaInicio = (x, y) => this.desenhaInicio(x, y)
    jogo.desenhaMove = (x, y) => this.desenhaMove(x, y)
    jogo.desenhaFim = (x, y) => this.desenhaFim(x, y)
    // um ouvinte de teclado por vez: a partida anterior (sair para o menu) solta o dela
    Interface.teclado?.()
    const ouvinte = (ev: KeyboardEvent) => this.tecla(ev)
    window.addEventListener('keydown', ouvinte)
    Interface.teclado = () => window.removeEventListener('keydown', ouvinte)
  }
  private static teclado: (() => void) | null = null
  /** solta o teclado (chamado ao sair da partida) */
  destruir(): void { Interface.teclado?.(); Interface.teclado = null }

  private get exercito(): boolean { return this.jogo.meuTime === TIME_EXERCITO }

  // ---------------- topo ----------------
  private montarTopo(): void {
    this.topo.innerHTML = `
      <div class="esq"><div class="fase"></div><div class="relogio"></div><div class="ceu"></div>
        <div class="st civ" title="Civis vivos"></div><div class="st zum" title="Zumbis"></div><div class="st sol" title="Soldados"></div></div>
      <div class="meta"><div class="meta-txt"></div><div class="meta-barra"><i class="vivos"></i><i class="seguros"></i><b class="alvo"></b></div></div>
      <div class="dir"><div class="vel"></div><button class="menu" title="Menu">☰</button></div>`
    const vel = this.topo.querySelector('.vel')!
    ;[[0, '⏸'], [1, '½'], [2, '1×'], [4, '2×'], [8, '4×']].forEach(([v, t]) => {
      const b = el('button', 'v', String(t))
      b.onclick = () => this.saida('vel', [Number(v)])
      b.dataset.v = String(v)
      vel.append(b); this.velBotoes.push(b)
    })
    ;(this.topo.querySelector('.menu') as HTMLButtonElement).onclick = () => this.menuRapido()
    ;(this.topo.querySelector('.alvo') as HTMLElement).style.left = META * 100 + '%'
  }

  // ---------------- barra de comando ----------------
  private montarComando(): void {
    const grupos = this.exercito ? GRUPOS_EXERCITO : GRUPOS_HORDA
    const esq = el('div', 'grupos')
    grupos.forEach((g, gi) => {
      const box = el('div', 'grupo' + (gi === 0 ? ' ativo' : ''))
      const tit = el('button', 'gtit', `<span class="longo">${g.titulo}</span><span class="curto">${g.curto}</span>`)
      tit.onclick = () => { esq.querySelectorAll('.grupo').forEach((x) => x.classList.toggle('ativo', x === box)) }
      const lista = el('div', 'ferrs')
      for (const d of g.itens) {
        this.defs.set(d.id, d)
        const b = el('button', 'cmd', `<span class="tk">[${d.tecla}]</span><span class="ic">${d.ic}</span><span class="nm">${d.nome}</span><span class="cs">${d.custo}</span><span class="rc"></span>`)
        b.title = `${d.nome} [${d.tecla}] · ${d.custo}`
        b.onclick = () => this.escolher(this.ferramenta === d.id ? 'ver' : d.id)
        this.botoes.set(d.id, b)
        lista.append(b)
      }
      box.append(tit, lista)
      esq.append(box)
    })
    const centro = el('div', 'orcamento', `<div class="din"></div><div class="renda"></div>`)
    const dir = el('div', 'acoes')
    const camA = el('button', 'cam', '<span class="tk">[H]</span>Altura')
    camA.onclick = () => this.alternarAltura()
    const camI = el('button', 'cam on', '<span class="tk">[I]</span>Ícones')
    camI.onclick = () => this.alternarIcones()
    const load = el('button', 'cam', '<span class="tk">[U]</span>Loadout')
    load.onclick = () => this.loadout()
    const pronto = el('button', 'pronto', '<span class="tk">[↵]</span>INICIAR')
    pronto.onclick = () => this.saida('pronto', [])
    if (!this.exercito) load.classList.add('oculto')
    if (!this.exercito) camI.classList.add('oculto')
    void CUSTO
    const ver = el('button', 'cam vercmd', '<span class="tk">[Esc]</span>Ver')
    ver.onclick = () => this.escolher('ver')
    dir.append(ver, camA, camI, load, pronto)
    this.comando.append(esq, centro, dir)
  }

  private alternarAltura(): void {
    this.camAltura = !this.camAltura
    this.jogo.camadaAltura(this.camAltura)
    this.comando.querySelectorAll('.cam')[1].classList.toggle('on', this.camAltura)
    this.avisar(this.camAltura ? 'Altura dos prédios: azul baixo → vermelho alto (60 m). Mais alto = mais alcance.' : 'Camada de altura desligada')
  }
  private alternarIcones(): void {
    this.camIcones = !this.camIcones
    this.jogo.camadaIcones(this.camIcones)
    this.comando.querySelectorAll('.cam')[2].classList.toggle('on', this.camIcones)
  }

  /** tela de toque: sem dica de teclado ([Esc], [1]...) */
  private readonly toqueSo = matchMedia('(hover: none) and (pointer: coarse)').matches
  private get esc(): string { return this.toqueSo ? '' : '[Esc] ' }
  private menuAberto = false

  private menuRapido(): void {
    // o mesmo botao abre e fecha
    if (this.menuAberto && !this.painel.classList.contains('oculto')) { this.menuAberto = false; this.fecharPainel(); return }
    this.menuAberto = true
    const ajuda = this.toqueSo
      ? 'Arraste: mover · pinça: zoom · 2 dedos na vertical: inclinar · toque: inspecionar.'
      : 'Arraste: mover · roda: zoom · toque: inspecionar.<br>Teclado: atalhos entre colchetes · Espaço pausa · Esc volta a Ver.'
    this.mostrarPainel(`<div class="i-topo"><h3>PARTIDA</h3><button data-a="fechar" class="fecha">✕</button></div>
      <button data-a="tela">Tela cheia</button>
      <button data-a="sair" class="perigo">Sair para o menu</button>
      <button data-a="fechar">Voltar ao jogo</button>
      <p class="mini">Mapa: © OpenStreetMap contributors (ODbL) quando real.<br>${ajuda}</p>`,
      { tela: () => document.documentElement.requestFullscreen?.().catch(() => {}), sair: () => this.aoSair(), fechar: () => { this.menuAberto = false; this.fecharPainel() } })
  }

  private tecla(ev: KeyboardEvent): void {
    if (ev.target instanceof HTMLInputElement || ev.target instanceof HTMLSelectElement || ev.ctrlKey || ev.metaKey || ev.altKey) return
    const k = ev.key.length === 1 ? ev.key.toUpperCase() : ev.key
    if (k === 'Escape') { this.escolher('ver'); this.fecharInspetor(); return }
    if (k === ' ') { ev.preventDefault(); const v = this.jogo.hud?.velocidade ?? 2; if (v) { this.velAntes = v; this.saida('vel', [0]) } else this.saida('vel', [this.velAntes]); return }
    if (k === 'Enter') { this.saida('pronto', []); return }
    if (k === 'H') { this.alternarAltura(); return }
    if (k === 'I' && this.exercito) { this.alternarIcones(); return }
    if (k === 'U' && this.exercito) { this.loadout(); return }
    for (const [id, d] of this.defs) if (d.tecla === k) { const b = this.botoes.get(id); if (b && !b.disabled) this.escolher(this.ferramenta === id ? 'ver' : id); return }
  }

  /** ultima contagem de moradores por predio (chega a cada ~1 s) */
  private moradores: Int32Array | null = null

  atualizar(h: Hud): void {
    if (h.moradores) this.moradores = h.moradores
    const eu = h.jogadores[this.meuIndice]
    const q = (s: string) => this.topo.querySelector(s) as HTMLElement
    q('.fase').textContent = h.fase === FASE_PREP ? 'PREPARAÇÃO' : h.fase === FASE_COMBATE ? 'SURTO' : 'FIM'
    q('.fase').className = 'fase f' + h.fase
    q('.relogio').textContent = fmtTempo(h.segundos)
    q('.ceu').textContent = h.luz > 0.99 ? '☀' : h.luz < 0.01 ? '☾ NOITE' : h.luz < 0.5 ? '☾' : '◐'
    q('.ceu').classList.toggle('noite', h.luz < 0.5)
    q('.civ').innerHTML = `<i></i>${fmtN(h.civis)}`
    q('.zum').innerHTML = `<i></i>${fmtN(h.zumbis)}`
    q('.sol').innerHTML = `<i></i>${h.soldados}`
    // meta da missao
    const ini = Math.max(1, h.civisIniciais)
    const seguros = h.seguros / ini, vivos = (h.civis + h.resgatados) / ini
    if (this.exercito) {
      q('.meta-txt').innerHTML = `CIVIS SEGUROS <b>${pct(seguros)}</b> — META <b>${pct(META)}</b> <small>vivos ${pct(vivos)}</small>`
      ;(q('.vivos')).style.width = vivos * 100 + '%'
      ;(q('.seguros')).style.width = seguros * 100 + '%'
    } else {
      const inf = h.infectados / ini
      q('.meta-txt').innerHTML = `INFECTADOS <b>${pct(inf)}</b> — META <b>100%</b> <small>civis ${fmtN(h.civis)}</small>`
      ;(q('.vivos')).style.width = '0%'
      ;(q('.seguros')).style.width = inf * 100 + '%'
    }
    q('.meta').classList.toggle('zumbi', !this.exercito)
    const din = this.comando.querySelector('.din') as HTMLElement, renda = this.comando.querySelector('.renda') as HTMLElement
    if (eu) {
      if (eu.time === TIME_EXERCITO) { din.textContent = $(eu.dinheiro); renda.textContent = `+${RENDA.porSegundo}/s · ORÇAMENTO` }
      else { din.textContent = '🧬 ' + eu.biomassa; renda.textContent = 'BIOMASSA' }
    }
    this.jogo.marcarEsquadroes(h.esquadroes, this.sel?.k === 'unidade' ? this.sel.id : -1)
    const pr = this.comando.querySelector('.pronto') as HTMLButtonElement
    pr.style.display = h.fase === FASE_PREP && eu && !eu.pronto ? '' : 'none'
    pr.innerHTML = '<span class="tk">[↵]</span>' + (h.jogadores.filter((j) => j.humano).length > 1 ? 'PRONTO' : 'INICIAR')
    const soHost = h.jogadores.filter((j) => j.humano).length > 1 && this.meuIndice !== 0
    for (const b of this.velBotoes) { b.classList.toggle('on', Number(b.dataset.v) === h.velocidade); b.disabled = soHost }
    for (const [f, b] of this.botoes) {
      const d = this.defs.get(f)!
      const r = d.recarga && eu ? eu.recargas[d.recarga] ?? 0 : 0
      ;(b.querySelector('.rc') as HTMLElement).textContent = r > 0 ? String(Math.ceil(r)) : ''
      b.classList.toggle('recarga', r > 0)
      b.disabled = (!!d.soComb && h.fase !== FASE_COMBATE) || (!!d.soPrep && h.fase !== FASE_PREP)
    }
    this.atualizarInspetor(h)
    for (const m of h.mensagens) if (m.j === this.meuIndice) this.avisar(m.txt)
    if (h.resultado && !this.fim) this.mostrarFim(h)
  }

  avisar(txt: string): void {
    const d = el('div', 'msg', txt)
    this.aviso.append(d)
    setTimeout(() => d.remove(), 2600)
    while (this.aviso.children.length > 3) this.aviso.firstChild?.remove()
  }

  // ---------------- ferramentas ----------------
  private escolher(f: Ferramenta): void {
    this.ferramenta = f
    this.pts = []
    this.ordemFogo = -1
    this.ordemMover = -1
    this.jogo.limparPrevia()
    for (const [k, b] of this.botoes) b.classList.toggle('on', k === f)
    if (f === 'ver') { this.fecharPainel(); return }
    if (f === 'zona') { this.painelZona(); return }
    const tg = TIPO_GUARNICAO[f]
    if (tg !== undefined) { this.painelUnidade(tg); return }
    const ta = TIPO_ARMADILHA[f]
    if (ta !== undefined) { const st = ARMADILHAS[ta]; this.dica(`<b>${st.nome}</b> ${$(st.custo)} — ${st.descricao} Toque na rua.`); return }
    if (f === 'hold') { this.painelHold(); return }
    const mu = MUTACAO_DE[f]
    if (mu !== undefined) { this.dica(`<b>${MUTACOES[mu].nome}</b> 🧬${MUTACOES[mu].custo} — ${MUTACOES[mu].descricao} Toque perto de um zumbi seu.`); return }
    const dicas: Partial<Record<Ferramenta, string>> = {
      corredor: `<b>Corredor de evacuação</b> $${CUSTO.corredorPor10m / 10}/m — arraste: setas guiam civis em pânico.`,
      muro: `<b>Muro</b> $${MURO_AVULSO.porM}/m (até ${MURO_AVULSO.maxM} m) — arraste na rua para barrar a horda. Destrutível.`,
      fortificar: `<b>Fortificar prédio</b> ${$(CUSTO.barricadaPorta)} — toque no prédio: barricada na porta (o patamar fica no inspetor).`,
      portao: `<b>Portão</b> ${$(CUSTO.portao)} — toque no muro da sua zona. Civis passam, zumbis não.`,
      bomba: `<b>Bombardeio</b> — arraste a linha (até 260 m). Mata tudo: civis, muros e pontes também. Recarga ${RECARGA.bombardeio}s.`,
      heli: `<b>Helicóptero</b> — toque: circula atirando nos maiores grupos. Recarga ${RECARGA.helicoptero}s.`,
      drone: `<b>Drone</b> ${$(DRONE.custo)} — toque para lançar; toques seguintes movem. A varredura (${DRONE.raio} m) revela estaladores.`,
      sinalizador: `<b>Sinalizador</b> ${$(SINALIZADOR.custo)} — toque: ${SINALIZADOR.raio} m de luz por ${SINALIZADOR.duracao} s. À noite a tropa só vê longe onde há luz.`,
      foco: `<b>Foco</b> — escolha até ${LIMITE.focosPorJogador} focos do surto. O exército não vê.`,
      marca: `<b>Marca de horda</b> 🧬${BIOMASSA.marca} — atrai zumbis sem alvo por 30 s.`,
      grito: `<b>Grito</b> — zumbis seus a 60 m correm para o ponto. Recarga ${RECARGA.grito}s.`,
      novoFoco: `<b>Novo foco</b> 🧬${BIOMASSA.novoFoco} — infecta um civil isolado, longe de tropas.`,
    }
    this.dica(dicas[f] ?? '')
  }

  private dica(html: string): void {
    this.mostrarPainel(`<p>${html}</p><button data-a="ok">${this.esc}Cancelar</button>`, { ok: () => this.escolher('ver') })
  }

  private painelUnidade(tipo: number): void {
    const st = GUARNICOES[tipo]
    const ondas = tipo === 0
      ? 'Toque na rua: desembarca um esquadrão de 8 que patrulha, caça a horda e evacua prédios. Toque num prédio: a guarnição se espalha entre térreo e teto, recua para cima se invadirem e retoma.'
      : 'Posto fixo: toque num prédio e ele é montado no teto (mais alto = mais alcance). Não se move.'
    this.mostrarPainel(`<p><b>${NOME_UNIDADE[tipo]}</b> ${$(st.custo)} · ${tipo === 0 ? 8 : st.soldados} soldados — ${ondas}</p>
      <table>${this.linhasStats(tipo, 1)}</table><button data-a="ok">${this.esc}Cancelar</button>`, { ok: () => this.escolher('ver') })
  }

  private painelHold(): void {
    const r = this.raioHold
    this.mostrarPainel(`<p><b>Ponto de contenção</b> — o anel externo atrai civis, o interno os segura. Toque na rua.</p>
      <label>Raio <b class="rh">${r} m</b> <input type="range" min="${HOLD.min}" max="${HOLD.max}" value="${r}" class="raio"></label>
      <p class="mini">Custo: <b class="ch">${$(Math.round((CUSTO.hold * r) / HOLD.padrao))}</b> ($${Math.round(CUSTO.hold / HOLD.padrao)} por metro de raio)</p>
      <button data-a="ok">${this.esc}Cancelar</button>`, { ok: () => this.escolher('ver') })
    const inp = this.painel.querySelector('.raio') as HTMLInputElement
    inp.oninput = () => {
      this.raioHold = Number(inp.value)
      ;(this.painel.querySelector('.rh') as HTMLElement).textContent = inp.value + ' m'
      ;(this.painel.querySelector('.ch') as HTMLElement).textContent = $(Math.round((CUSTO.hold * this.raioHold) / HOLD.padrao))
    }
  }

  /** posto fixo vai sempre para o teto; a guarnicao se espalha sozinha */
  private andarEm(p: number): number { return this.jogo.grade.predios[p].andares }

  private toque(x: number, y: number): void {
    const f = this.ferramenta
    if (this.ordemMover >= 0) { this.saida('mover', [this.ordemMover, x, y]); this.avisar('Esquadrão a caminho'); this.ordemMover = -1; this.jogo.mostrarAnel(x, y, 4, 0x4aa3ff); setTimeout(() => this.jogo.limparPrevia(), 900); return }
    if (this.ordemFogo >= 0) { this.saida('fogo', [this.ordemFogo, x, y]); this.ordemFogo = -1; this.jogo.mostrarAnel(x, y, 7, 0xff7a3d); setTimeout(() => this.jogo.limparPrevia(), 900); return }
    if (f === 'ver') { this.inspecionarEm(x, y); return }
    const tg = TIPO_GUARNICAO[f]
    if (tg !== undefined) {
      const p = this.jogo.predioEm(x, y)
      if (p >= 0) this.saida('guarnicao', [p, tg, this.andarEm(p)])
      else if (tg === 0) this.saida('tropa', [x, y])
      else this.avisar('Toque num prédio')
      return
    }
    const ta = TIPO_ARMADILHA[f]
    if (ta !== undefined) { this.saida('armadilha', [ta, x, y]); return }
    const mu = MUTACAO_DE[f]
    if (mu !== undefined) { this.saida('mutar', [x, y, mu]); return }
    if (f === 'zona') { this.pts.push(Math.round(x), Math.round(y)); this.jogo.mostrarPrevia(this.pts, this.pts.length >= 6, 0x3d8bff); this.painelZona(); return }
    if (f === 'fortificar') { const p = this.jogo.predioEm(x, y); if (p >= 0) this.saida('barricada', [p, -1]); else this.avisar('Toque num prédio'); return }
    if (f === 'hold') { this.saida('hold', [x, y, this.raioHold]); return }
    if (f === 'heli') { this.saida('heli', [x, y]); this.escolher('ver'); return }
    const simples: Partial<Record<Ferramenta, string>> = { portao: 'portao', drone: 'drone', sinalizador: 'sinalizador', foco: 'foco', marca: 'marca', grito: 'grito', novoFoco: 'novoFoco' }
    const k = simples[f]
    if (k) this.saida(k, [x, y])
  }

  private longo(x: number, y: number): void {
    const p = this.jogo.predioEm(x, y)
    if (p >= 0) this.selecionar({ k: 'predio', p })
  }

  private desenhaInicio(x: number, y: number): boolean {
    if (this.ferramenta !== 'corredor' && this.ferramenta !== 'bomba' && this.ferramenta !== 'muro') return false
    this.pts = [x, y]
    return true
  }
  private desenhaMove(x: number, y: number): void {
    if (this.ferramenta === 'bomba' || this.ferramenta === 'muro') {
      this.pts = [this.pts[0], this.pts[1], x, y]
      const l = Math.hypot(x - this.pts[0], y - this.pts[1])
      this.jogo.mostrarPrevia(this.pts, false, this.ferramenta === 'bomba' ? 0xff5533 : l > MURO_AVULSO.maxM ? 0xff4d5e : 0xdfe7ee)
      return
    }
    const n = this.pts.length
    if (Math.hypot(x - this.pts[n - 2], y - this.pts[n - 1]) > 6) { this.pts.push(x, y); this.jogo.mostrarPrevia(this.pts, false, 0x7ee8ff) }
  }
  private desenhaFim(x: number, y: number): void {
    if (this.ferramenta === 'bomba') { this.saida('bomba', [this.pts[0], this.pts[1], x, y]); this.escolher('ver'); return }
    if (this.ferramenta === 'muro') { this.saida('muro', [this.pts[0], this.pts[1], x, y].map((v) => Math.round(v))); this.pts = []; this.jogo.limparPrevia(); return }
    if (this.pts.length >= 4) this.saida('corredor', this.pts.slice(0, 60).map((v) => Math.round(v)))
    this.pts = []
    this.jogo.limparPrevia()
  }

  // ---------------- paineis ----------------
  private mostrarPainel(html: string, acoes: Record<string, () => void>): void {
    this.painel.innerHTML = html
    this.painel.classList.remove('oculto')
    this.painel.querySelectorAll<HTMLElement>('[data-a]').forEach((b) => { b.onclick = () => acoes[b.dataset.a!]?.() })
  }
  private fecharPainel(): void { this.painel.classList.add('oculto') }

  private painelZona(): void {
    const n = this.pts.length / 2
    let info = 'Toque os cantos da zona no mapa. O muro corre pela calçada; prédio meio dentro entra inteiro. Civis atravessam o muro; zumbis não.'
    if (n >= 3) {
      const a = areaPoligono(this.pts), cel = Math.max(1, Math.round(a / 9)), custo = Math.round(CUSTO.zonaBase + perimetro(this.pts) * CUSTO.muroPorM)
      info = `${n} cantos · ${Math.round(a).toLocaleString('pt-BR')} m² (${cel} células) ${a > LIMITE.areaZona ? '<b class="ruim">(grande demais)</b>' : ''}<br>custo ≈ <b>${$(custo)}</b> · ${$(custo / cel).replace(',', '.')}/célula`
    }
    this.mostrarPainel(`<p><b>Zona segura</b> — ${info}</p><div class="linha">
      <button data-a="fechar" ${n < 3 ? 'disabled' : ''}>Erguer muro</button><button data-a="desfazer">Desfazer</button><button data-a="cancelar">${this.esc}Cancelar</button></div>
      <p class="mini">Dentro: civis salvos e recarga infinita para a tropa. Máx ${LIMITE.areaZona.toLocaleString('pt-BR')} m², ${LIMITE.zonasPorJogador} zonas.</p>`, {
      fechar: () => { this.saida('zona', this.pts.slice()); this.pts = []; this.jogo.limparPrevia(); this.painelZona() },
      desfazer: () => { this.pts.splice(-2); this.jogo.mostrarPrevia(this.pts, this.pts.length >= 6, 0x3d8bff); this.painelZona() },
      cancelar: () => this.escolher('ver'),
    })
  }

  /** loadout: melhorias do exercito, com nivel e preco */
  private loadout(): void {
    const eu = this.jogo.hud?.jogadores[this.meuIndice]
    const niveis = eu?.melhorias ?? [0, 0, 0, 0, 0]
    const linhas = MELHORIAS.map((mh, k) => {
      const n = niveis[k], max = mh.precos.length
      const pontos = '■'.repeat(n) + '□'.repeat(max - n)
      return `<div class="melhoria"><div><b>${mh.nome}</b> <span class="niv">${pontos}</span><br><span class="mini">${mh.descricao}</span></div>
        <button data-a="m${k}" ${n >= max || (eu && eu.dinheiro < mh.precos[n]) ? 'disabled' : ''}>${n >= max ? 'MÁX' : $(mh.precos[n])}</button></div>`
    }).join('')
    const acoes: Record<string, () => void> = { ok: () => this.fecharPainel() }
    // o nivel volta pelo hud: reabre o painel depois da volta do comando
    MELHORIAS.forEach((_, k) => { acoes['m' + k] = () => { this.saida('melhoria', [k]); setTimeout(() => this.loadout(), 350) } })
    this.mostrarPainel(`<h3>LOADOUT / MELHORIAS</h3>${linhas}<button data-a="ok">Fechar</button>`, acoes)
  }

  // ---------------- inspetor ----------------
  private inspecionarEm(x: number, y: number): void {
    const h = this.jogo.hud
    const sq = this.esquadraoEm(x, y)
    if (sq >= 0) { this.selecionar({ k: 'unidade', id: sq }); return }
    const z = this.jogo.pontos.maisPerto(x, y, 7, [9, 10, 11, 13])
    if (z >= 0) { this.selecionar({ k: 'zumbi', codigo: this.jogo.pontos.codigo(z) }); return }
    if (h && this.exercito) {
      let melhor = -1, dm = 8 * 8
      for (const a of h.armadilhas) { const d = (a.x - x) ** 2 + (a.y - y) ** 2; if (d < dm) { dm = d; melhor = a.id } }
      if (melhor >= 0) { this.selecionar({ k: 'armadilha', id: melhor }); return }
    }
    const p = this.jogo.predioEm(x, y)
    if (p >= 0) { this.selecionar({ k: 'predio', p }); return }
    this.fecharInspetor()
  }

  private esquadraoEm(x: number, y: number): number {
    const l = this.jogo.hud?.esquadroes ?? []
    let melhor = -1, dm = 16 * 16
    for (let k = 0; k < l.length; k += 9) {
      const dx = l[k + 1] - x, dy = l[k + 2] - y, d = dx * dx + dy * dy
      if (d < dm) { dm = d; melhor = l[k] }
    }
    return melhor
  }

  private selecionar(s: Selecao): void {
    this.sel = s
    this.inspHtml = ''
    this.ordemMover = -1; this.ordemFogo = -1
    if (s?.k === 'predio') this.abrirCorte(s.p)
    else this.fecharCorte()
    if (s?.k === 'predio') this.jogo.centralizar(this.jogo.grade.predios[s.p].cx, this.jogo.grade.predios[s.p].cy)
    if (this.jogo.hud) this.atualizarInspetor(this.jogo.hud)
  }
  private fecharInspetor(): void { this.sel = null; this.inspetor.classList.add('oculto'); this.fecharCorte(); this.ordemMover = -1; this.ordemFogo = -1 }
  private abrirCorte(p: number): void {
    if (this.predioAberto >= 0 && this.predioAberto !== p) this.jogo.predios.fechar(this.predioAberto)
    const pr = this.jogo.grade.predios[p]
    if (this.predioAberto !== p) this.corteNivel = pr.andares
    this.predioAberto = p
    this.jogo.predios.abrir(p, this.corteNivel)
  }
  private fecharCorte(): void { if (this.predioAberto >= 0) { this.jogo.predios.fechar(this.predioAberto); this.predioAberto = -1 } }

  /** o html muda so quando os numeros mudam; botoes ficam estaveis entre quadros iguais */
  private pintar(html: string): void {
    if (html === this.inspHtml) return
    // nao troca o html no meio de um toque (o botao some e o clique se perde)
    if (this.inspetor.matches(':active')) return
    this.inspHtml = html
    this.inspetor.innerHTML = html
    this.inspetor.classList.remove('oculto')
    const corte = this.inspetor.querySelector('.corte') as HTMLInputElement | null
    if (corte) corte.oninput = () => { this.corteNivel = Number(corte.value); if (this.predioAberto >= 0) this.jogo.predios.abrir(this.predioAberto, this.corteNivel); (this.inspetor.querySelector('.nv') as HTMLElement).textContent = corte.value }
  }

  private atualizarInspetor(h: Hud): void {
    const s = this.sel
    if (!s) return
    if (s.k === 'unidade') {
      const u = h.unidades.find((x) => x.id === s.id)
      if (!u) { this.fecharInspetor(); return }
      this.pintar(this.htmlUnidade(u, h))
    } else if (s.k === 'armadilha') {
      const a = h.armadilhas.find((x) => x.id === s.id)
      if (!a) { this.fecharInspetor(); return }
      const st = ARMADILHAS[a.tipo], meu = a.dono === this.meuIndice
      const vida = a.tipo === 0 ? `<tr><td>Desgaste</td><td>${barra(a.cargas / a.max)} ${Math.max(0, a.cargas)}/${a.max}</td></tr>` : a.tipo === 1 ? `<tr><td>Minas</td><td>${a.cargas}/${a.max}</td></tr>` : ''
      this.pintar(`<div class="i-topo"><b>${st.nome.toUpperCase()}</b><button data-a="x">✕</button></div>
        <table>${vida}<tr><td>Raio</td><td>${st.raio} m</td></tr>${st.dano ? `<tr><td>Dano</td><td>${st.dano}${a.tipo === 0 ? '/s' : ''}</td></tr>` : ''}</table>
        <p class="mini">${st.descricao}</p>
        ${meu ? `<div class="linha">${a.tipo === 2 ? `<button data-a="detonar" class="perigo" ${h.fase !== FASE_COMBATE ? 'disabled' : ''}>DETONAR</button>` : ''}<button data-a="desmontar">Desmontar${h.fase === FASE_PREP ? ' +' + $(st.custo) : ''}</button></div>` : ''}`)
    } else if (s.k === 'predio') {
      this.pintar(this.htmlPredio(s.p, h))
    } else if (s.k === 'zumbi') {
      const sub = s.codigo === 13 ? 3 : s.codigo - 8, st = MUTACOES[sub]
      if (!st) return
      this.pintar(`<div class="i-topo"><b>${st.nome.toUpperCase()}</b><button data-a="x">✕</button></div>
        <table><tr><td>Vida</td><td>${st.hp}</td></tr><tr><td>Ataque</td><td>${st.ataque}</td></tr>
        <tr><td>Velocidade</td><td>${st.vel} m/s · escada ${st.degrausPorS} degraus/s</td></tr><tr><td>Dano em muro</td><td>${st.danoMuro}/s</td></tr></table>
        <p class="mini">${st.descricao}</p>`)
    }
  }

  private linhasStats(tipo: number, nivel: number): string {
    const g = GUARNICOES[tipo], n = nivel - 1
    return `<tr><td>Dano</td><td>${Math.round(g.dano * NIVEL.dano[n])}</td></tr>
      <tr><td>Cadência</td><td>${(g.cadencia * NIVEL.cadencia[n]).toFixed(1)}/s · acerto ${Math.round(g.acerto * 100)}%</td></tr>
      <tr><td>Alcance</td><td>${Math.round(g.alcanceBase * NIVEL.alcance[n])} m + ${g.alcancePorM} m por m de altura</td></tr>
      ${g.area ? `<tr><td>Raio explosão</td><td>${g.area} m</td></tr>` : ''}`
  }

  private htmlUnidade(u: Unidade, h: Hud): string {
    const meu = u.dono === this.meuIndice
    const prox = u.nivel < NIVEL.max ? u.nivel : -1
    const bonus = prox >= 0 ? `+${Math.round((NIVEL.dano[prox] / NIVEL.dano[prox - 1] - 1) * 100)}% dano · +${Math.round((NIVEL.cadencia[prox] / NIVEL.cadencia[prox - 1] - 1) * 100)}% cad · +${Math.round((NIVEL.alcance[prox] / NIVEL.alcance[prox - 1] - 1) * 100)}% alc` : ''
    const logistica = u.emZona
      ? `<span class="ok">∞ RECARGA INFINITA (ZONA SEGURA)</span>`
      : `<span class="${u.pentes === 0 ? 'ruim' : ''}">${u.pentes}/${u.pentesMax} pentes</span>`
    const esq = h.esquadroes
    let modo = ''
    for (let k = 0; k < esq.length; k += 9) if (esq[k] === u.id) modo = (NOMES_MODO[esq[k + 4]] ?? '') + ` · ${esq[k + 8]} zumbis a 36 m`
    const onde = u.movel ? (modo || 'Na rua') : `Prédio ${u.predio} · ${u.andar === this.jogo.grade.predios[u.predio]?.andares ? 'teto' : u.andar + 'º andar'}`
    const noite = h.luz < 0.5 ? `<tr><td>Noite</td><td class="ruim">vê ${Math.round(u.alcance * (0.35 + 0.65 * h.luz))} m sem luz</td></tr>` : ''
    return `<div class="i-topo"><b>${NOME_UNIDADE[u.tipo].toUpperCase()}</b> <span class="nivel">NÍVEL ${u.nivel}/${NIVEL.max}</span><button data-a="x">✕</button></div>
      <div class="i-linha">${barra(u.hp / HP.soldado, 'vida')} <span>${u.soldados}/${u.soldadosMax} soldados · vida ${Math.round(u.hp)}</span></div>
      <table>
        <tr><td>Dano</td><td>${u.dano}</td></tr>
        <tr><td>Cadência</td><td>${u.cadencia.toFixed(1)}/s</td></tr>
        <tr><td>Alcance</td><td>${u.alcance} m</td></tr>
        ${u.area ? `<tr><td>Raio explosão</td><td>${u.area} m</td></tr>` : ''}
        ${noite}
        <tr><td>Munição</td><td>${u.municao}/${u.pente} · ${logistica}</td></tr>
        <tr><td>Posição</td><td>${onde}</td></tr>
      </table>
      ${meu ? `<div class="linha">
        <button data-a="reembolso">Reembolso +${$(u.reembolso)}</button>
        ${prox >= 0 ? `<button data-a="nivel" class="up">LEVEL UP ${$(u.precoNivel)}<small>${bonus}</small></button>` : '<button disabled>NÍVEL MÁX</button>'}
      </div><div class="linha">
        ${!u.emZona && u.pentes < u.pentesMax ? `<button data-a="reabastecer">Reabastecer ${$((u.pentesMax - u.pentes) * u.precoPente)}</button>` : ''}
        ${u.movel ? `<button data-a="mover" class="${this.ordemMover === u.id ? 'on' : ''}">${this.ordemMover === u.id ? 'Toque o destino…' : 'Mover'}</button>` : ''}
        ${u.tipo === 2 && h.fase === FASE_COMBATE ? `<button data-a="fogo" class="${this.ordemFogo === u.id ? 'on' : ''}">${this.ordemFogo === u.id ? 'Toque o alvo…' : 'Ordem de fogo' + (u.fogo ? ' (' + u.fogo + ')' : '')}</button>` : ''}
      </div>` : ''}`
  }

  private htmlPredio(p: number, h: Hud): string {
    const pr = this.jogo.grade.predios[p]
    const exercito = this.exercito
    const lotacao = Math.max(8, Math.min(160, Math.floor((pr.area * (pr.andares + 1)) / 12)))
    const aqui = h.unidades.filter((u) => u.predio === p && !u.movel)
    const portaHp = (() => { const l = h.portas; for (let i = 0; i < l.length; i += 2) if (l[i] === p) return l[i + 1]; return 0 })()
    const patamares: string[] = []
    { const l = h.patamares; for (let i = 0; i < l.length; i += 3) if (l[i] === p) patamares.push(`${l[i + 1]}º`) }
    const ocup = aqui.reduce((s, u) => s + u.soldados, 0)
    const lista = aqui.map((u) => `<button data-a="u${u.id}" class="unid">${NOME_UNIDADE[u.tipo]} <small>nv ${u.nivel} · ${u.andar === pr.andares ? 'teto' : u.andar + 'º'}</small></button>`).join('')
    const emComb = h.fase === FASE_COMBATE
    return `<div class="i-topo"><b>PRÉDIO ${p}</b> <span class="nivel">${pr.andares} ANDARES · ${pr.andares * 3} m</span><button data-a="x">✕</button></div>
      <table>
        <tr><td>Porta</td><td>${portaHp > 0 ? barra(portaHp / HP.barricadaPorta, 'porta') + ' ' + portaHp : pr.portas.length ? 'aberta' : 'sem porta'}</td></tr>
        <tr><td>Em casa</td><td>${this.moradores ? this.moradores[p] : '—'} moradores</td></tr>
        <tr><td>Tropa</td><td>${ocup}/${lotacao} soldados</td></tr>
        ${patamares.length ? `<tr><td>Patamares</td><td>${patamares.join(', ')}</td></tr>` : ''}
      </table>
      ${lista ? `<div class="linha">${lista}</div>` : ''}
      <label>Ver por dentro: nível <b class="nv">${this.corteNivel}</b> <input type="range" min="0" max="${pr.andares}" value="${this.corteNivel}" class="corte"></label>
      ${exercito ? `<div class="linha">
        <button data-a="porta" ${portaHp >= HP.barricadaPorta ? 'disabled' : ''}>${portaHp > 0 ? 'Consertar porta' : 'Fortificar porta'} ${$(Math.ceil((CUSTO.barricadaPorta * Math.max(0, HP.barricadaPorta - portaHp)) / HP.barricadaPorta))}</button>
        <button data-a="patamar">Patamar ${Math.max(1, this.corteNivel)}º ${$(CUSTO.barricadaPatamar)}</button>
        ${emComb ? `<button data-a="resgate">Resgate no teto</button>` : ''}</div>` : ''}`
  }

  private acaoInspetor(ev: MouseEvent): void {
    const alvo = (ev.target as HTMLElement).closest('[data-a]') as HTMLElement | null
    if (!alvo || (alvo as HTMLButtonElement).disabled) return
    const a = alvo.dataset.a!, s = this.sel
    this.inspHtml = '' // redesenha no proximo quadro (estado do botao muda)
    if (a === 'x') { this.fecharInspetor(); return }
    if (s?.k === 'unidade') {
      if (a === 'reembolso') this.saida('reembolso', [s.id])
      else if (a === 'nivel') this.saida('nivel', [s.id])
      else if (a === 'reabastecer') this.saida('reabastecer', [s.id])
      else if (a === 'mover') { this.escolher('ver'); this.ordemMover = s.id; this.avisar('Toque o destino no mapa') }
      else if (a === 'fogo') { this.escolher('ver'); this.ordemFogo = s.id; this.avisar('Toque o alvo do morteiro (ponte, barricada, muro, horda)') }
    } else if (s?.k === 'armadilha') {
      if (a === 'detonar') this.saida('detonar', [s.id])
      else if (a === 'desmontar') this.saida('desmontar', [s.id])
    } else if (s?.k === 'predio') {
      if (a === 'porta') this.saida('barricada', [s.p, -1])
      else if (a === 'patamar') this.saida('barricada', [s.p, Math.max(1, this.corteNivel)])
      else if (a === 'resgate') this.saida('resgate', [s.p])
      else if (a.startsWith('u')) this.selecionar({ k: 'unidade', id: Number(a.slice(1)) })
    }
    if (this.jogo.hud) this.atualizarInspetor(this.jogo.hud)
  }

  private mostrarFim(h: Hud): void {
    const r = h.resultado!
    const eu = h.jogadores[this.meuIndice]
    const venci = eu && eu.time === r.vencedor
    const est = '★'.repeat(r.estrelas) + '☆'.repeat(3 - r.estrelas)
    this.fim = el('div', 'fim', `<div class="caixa">
      <h2>${venci ? 'VITÓRIA' : 'DERROTA'}</h2><p>${r.motivo}</p>
      ${r.vencedor === TIME_EXERCITO ? `<div class="estrelas">${est}</div>` : ''}
      <table>
        <tr><td>Civis vivos</td><td>${(r.salvosPct * 100).toFixed(1)}% (meta ${pct(META)})</td></tr>
        <tr><td>Infectados</td><td>${(r.infectadosPct * 100).toFixed(1)}%</td></tr>
        <tr><td>Resgatados</td><td>${h.resgatados}</td></tr>
        <tr><td>Mortos por fogo amigo</td><td>${h.mortos}</td></tr>
        <tr><td>Zumbis abatidos</td><td>${h.zumbisMortos}</td></tr>
        <tr><td>Duração</td><td>${fmtTempo(h.segundos)}</td></tr>
      </table>
      <button data-a="sair">Menu</button></div>`)
    this.raiz.append(this.fim)
    ;(this.fim.querySelector('[data-a=sair]') as HTMLButtonElement).onclick = () => this.aoSair()
    void FASE_FIM
  }
}
