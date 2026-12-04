import type { Jogo, Saida } from '../jogo.ts'
import { BIOMASSA, CUSTO, GUARNICOES, LIMITE, MUTACOES, RECARGA } from '../nucleo/constantes.ts'
import { areaPoligono, perimetro } from '../nucleo/geom.ts'
import { FASE_COMBATE, FASE_FIM, FASE_PREP, TIME_EXERCITO } from '../nucleo/mundo.ts'
import type { Hud } from '../nucleo/sim.ts'

type Ferramenta = 'ver' | 'zona' | 'portao' | 'corredor' | 'hold' | 'bomba' | 'heli' | 'foco' | 'marca' | 'grito' | 'mutar' | 'novoFoco'

const ROTULO: Record<Ferramenta, [string, string]> = {
  ver: ['👁', 'Ver'], zona: ['⬡', 'Zona'], portao: ['⛩', 'Portão'], corredor: ['➜', 'Corredor'], hold: ['◎', 'Contenção'],
  bomba: ['✈', 'Bombardeio'], heli: ['🚁', 'Helicóptero'],
  foco: ['☣', 'Foco'], marca: ['⚑', 'Marca'], grito: ['📢', 'Grito'], mutar: ['🧬', 'Mutar'], novoFoco: ['✚', 'Novo foco'],
}
const RECARGA_DE: Partial<Record<Ferramenta, string>> = { bomba: 'bombardeio', heli: 'helicoptero', grito: 'grito', novoFoco: 'novoFoco' }

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (html) e.innerHTML = html
  return e
}
const fmtTempo = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const fmtN = (n: number) => n >= 10000 ? (n / 1000).toFixed(n >= 100000 ? 0 : 1) + 'k' : String(n)

/** HUD, barra de ferramentas e paineis. Converte toques em comandos. */
export class Interface {
  private raiz: HTMLElement
  private topo: HTMLElement
  private barra: HTMLElement
  private painel: HTMLElement
  private aviso: HTMLElement
  private botoes = new Map<Ferramenta, HTMLButtonElement>()
  private velBotoes: HTMLButtonElement[] = []
  private ferramenta: Ferramenta = 'ver'
  private pts: number[] = []
  private mutacao = 1
  private predioSel = -1
  private corteNivel = 0
  private fim: HTMLElement | null = null
  aoSair: () => void = () => {}

  readonly jogo: Jogo
  readonly saida: Saida
  readonly meuIndice: number
  constructor(raiz: HTMLElement, jogo: Jogo, saida: Saida, meuIndice: number) {
    this.jogo = jogo; this.saida = saida; this.meuIndice = meuIndice
    this.raiz = raiz
    raiz.innerHTML = ''
    this.topo = el('div', 'topo')
    this.barra = el('div', 'barra')
    this.painel = el('div', 'painel oculto')
    this.aviso = el('div', 'aviso')
    raiz.append(this.topo, this.barra, this.painel, this.aviso)
    const time = jogo.meuTime
    const lista: Ferramenta[] = time === TIME_EXERCITO ? ['ver', 'zona', 'portao', 'corredor', 'hold', 'bomba', 'heli'] : ['ver', 'foco', 'marca', 'grito', 'mutar', 'novoFoco']
    for (const f of lista) {
      const b = el('button', 'ferr', `<span class="ic">${ROTULO[f][0]}</span><span class="rt">${ROTULO[f][1]}</span><span class="rc"></span>`)
      b.onclick = () => this.escolher(f)
      this.botoes.set(f, b)
      this.barra.append(b)
    }
    this.escolher('ver')
    jogo.toque = (x, y) => this.toque(x, y)
    jogo.longo = (x, y) => this.longo(x, y)
    jogo.desenhaInicio = (x, y) => this.desenhaInicio(x, y)
    jogo.desenhaMove = (x, y) => this.desenhaMove(x, y)
    jogo.desenhaFim = (x, y) => this.desenhaFim(x, y)
    this.montarTopo()
  }

  // ---------------- topo ----------------
  private montarTopo(): void {
    this.topo.innerHTML = `
      <div class="fase"></div><div class="relogio"></div>
      <div class="st civ" title="Civis vivos"></div><div class="st zum" title="Zumbis"></div><div class="st sol" title="Soldados"></div>
      <div class="st din"></div>
      <div class="vel"></div>
      <button class="pronto">Iniciar surto</button>
      <button class="menu">☰</button>`
    const vel = this.topo.querySelector('.vel')!
    ;[[0, '⏸'], [1, '½'], [2, '1×'], [4, '2×'], [8, '4×']].forEach(([v, t]) => {
      const b = el('button', 'v', String(t))
      b.onclick = () => this.saida('vel', [Number(v)])
      b.dataset.v = String(v)
      vel.append(b); this.velBotoes.push(b)
    })
    ;(this.topo.querySelector('.pronto') as HTMLButtonElement).onclick = () => this.saida('pronto', [])
    ;(this.topo.querySelector('.menu') as HTMLButtonElement).onclick = () => this.menuRapido()
  }

  private menuRapido(): void {
    this.mostrarPainel(`<h3>Partida</h3>
      <button data-a="tela">Tela cheia</button>
      <button data-a="sair" class="perigo">Sair para o menu</button>
      <p class="mini">Mapa: © OpenStreetMap contributors (ODbL) quando real.<br>Arraste: mover · pinça: zoom · 2 dedos na vertical: inclinar · toque no prédio: ações</p>`,
      { tela: () => document.documentElement.requestFullscreen?.().catch(() => {}), sair: () => this.aoSair() })
  }

  atualizar(h: Hud): void {
    const eu = h.jogadores[this.meuIndice]
    const q = (s: string) => this.topo.querySelector(s) as HTMLElement
    q('.fase').textContent = h.fase === FASE_PREP ? 'PREPARAÇÃO' : h.fase === FASE_COMBATE ? 'SURTO' : 'FIM'
    q('.fase').className = 'fase f' + h.fase
    q('.relogio').textContent = fmtTempo(h.segundos)
    q('.civ').innerHTML = `<i></i>${fmtN(h.civis)}<small>${h.salvos ? ' ·' + fmtN(h.salvos) + ' salvos' : ''}</small>`
    q('.zum').innerHTML = `<i></i>${fmtN(h.zumbis)}`
    q('.sol').innerHTML = `<i></i>${h.soldados}`
    q('.din').textContent = eu ? (eu.time === TIME_EXERCITO ? '$ ' + eu.dinheiro.toLocaleString('pt-BR') : '🧬 ' + eu.biomassa) : ''
    const pr = q('.pronto') as HTMLButtonElement
    pr.style.display = h.fase === FASE_PREP && eu && !eu.pronto ? '' : 'none'
    pr.textContent = h.jogadores.filter((j) => j.humano).length > 1 ? 'Pronto' : 'Iniciar surto'
    const soHost = h.jogadores.filter((j) => j.humano).length > 1 && this.meuIndice !== 0
    for (const b of this.velBotoes) { b.classList.toggle('on', Number(b.dataset.v) === h.velocidade); b.disabled = soHost }
    // recargas nos botoes
    for (const [f, b] of this.botoes) {
      const k = RECARGA_DE[f]
      const r = k && eu ? eu.recargas[k] ?? 0 : 0
      ;(b.querySelector('.rc') as HTMLElement).textContent = r > 0 ? String(Math.ceil(r)) : ''
      b.classList.toggle('recarga', r > 0)
      const soComb = f === 'bomba' || f === 'heli' || f === 'marca' || f === 'grito' || f === 'mutar' || f === 'novoFoco'
      b.disabled = (soComb && h.fase !== FASE_COMBATE) || (f === 'foco' && h.fase !== FASE_PREP)
    }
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
    this.jogo.limparPrevia()
    for (const [k, b] of this.botoes) b.classList.toggle('on', k === f)
    const dicas: Partial<Record<Ferramenta, string>> = {
      ver: 'Toque num prédio para guarnecer, barricar, resgatar ou ver por dentro.',
      zona: `Toque os cantos da zona. Máx ${LIMITE.areaZona.toLocaleString('pt-BR')} m², ${LIMITE.zonasPorJogador} zonas. Muro: $${CUSTO.muroPorM}/m + $${CUSTO.zonaBase}.`,
      portao: `Toque no seu muro para abrir um portão ($${CUSTO.portao}). Civis passam, zumbis não.`,
      corredor: `Arraste para desenhar setas que guiam civis em pânico ($${CUSTO.corredorPor10m}/10 m).`,
      hold: `Toque na rua: o anel externo atrai civis, o interno os segura ($${CUSTO.hold}).`,
      bomba: `Arraste a linha do bombardeio (até 260 m). Mata tudo: civis e muros também. Recarga ${RECARGA.bombardeio}s.`,
      heli: `Toque onde o helicóptero vai circular atirando nos maiores grupos. Recarga ${RECARGA.helicoptero}s.`,
      foco: `Escolha até ${LIMITE.focosPorJogador} focos do surto. O exército não vê.`,
      marca: `Marca de horda (🧬${BIOMASSA.marca}): atrai zumbis sem alvo por 30 s.`,
      grito: `Grito: zumbis seus a 60 m correm para o ponto. Recarga ${RECARGA.grito}s.`,
      mutar: 'Escolha a mutação e toque perto de um zumbi seu.',
      novoFoco: `Infecta um civil isolado, longe de tropas (🧬${BIOMASSA.novoFoco}, recarga ${RECARGA.novoFoco}s).`,
    }
    if (f === 'zona') this.painelZona()
    else if (f === 'mutar') this.painelMutar()
    else if (f !== 'ver') this.mostrarPainel(`<p>${dicas[f] ?? ''}</p><button data-a="ok">OK</button>`, { ok: () => this.fecharPainel() })
    else this.fecharPainel()
    if (f === 'ver') this.avisar(dicas.ver!)
  }

  private toque(x: number, y: number): void {
    const f = this.ferramenta
    if (f === 'ver') { const p = this.jogo.predioEm(x, y); if (p >= 0) this.painelPredio(p); else this.fecharPainel(); return }
    if (f === 'zona') { this.pts.push(Math.round(x), Math.round(y)); this.jogo.mostrarPrevia(this.pts, this.pts.length >= 6, 0x3d8bff); this.painelZona(); return }
    if (f === 'portao') { this.saida('portao', [x, y]); return }
    if (f === 'hold') { this.saida('hold', [x, y]); return }
    if (f === 'heli') { this.saida('heli', [x, y]); this.escolher('ver'); return }
    if (f === 'foco') { this.saida('foco', [x, y]); return }
    if (f === 'marca') { this.saida('marca', [x, y]); return }
    if (f === 'grito') { this.saida('grito', [x, y]); return }
    if (f === 'mutar') { this.saida('mutar', [x, y, this.mutacao]); return }
    if (f === 'novoFoco') { this.saida('novoFoco', [x, y]); return }
  }

  private longo(x: number, y: number): void {
    const p = this.jogo.predioEm(x, y)
    if (p >= 0) this.painelPredio(p)
  }

  private desenhaInicio(x: number, y: number): boolean {
    if (this.ferramenta !== 'corredor' && this.ferramenta !== 'bomba') return false
    this.pts = [x, y]
    return true
  }
  private desenhaMove(x: number, y: number): void {
    if (this.ferramenta === 'bomba') { this.pts = [this.pts[0], this.pts[1], x, y]; this.jogo.mostrarPrevia(this.pts, false, 0xff5533); return }
    const n = this.pts.length
    if (Math.hypot(x - this.pts[n - 2], y - this.pts[n - 1]) > 6) { this.pts.push(x, y); this.jogo.mostrarPrevia(this.pts, false, 0x7ee8ff) }
  }
  private desenhaFim(x: number, y: number): void {
    if (this.ferramenta === 'bomba') { this.saida('bomba', [this.pts[0], this.pts[1], x, y]); this.escolher('ver'); return }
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
  private fecharPainel(): void {
    this.painel.classList.add('oculto')
    if (this.predioSel >= 0) { this.jogo.predios.fechar(this.predioSel); this.predioSel = -1 }
  }

  private painelZona(): void {
    const n = this.pts.length / 2
    let info = 'Toque os cantos da zona no mapa.'
    if (n >= 3) {
      const a = areaPoligono(this.pts), custo = Math.round(CUSTO.zonaBase + perimetro(this.pts) * CUSTO.muroPorM)
      info = `${n} cantos · ${Math.round(a).toLocaleString('pt-BR')} m² ${a > LIMITE.areaZona ? '<b class="ruim">(grande demais)</b>' : ''} · custo $${custo.toLocaleString('pt-BR')}`
    }
    this.mostrarPainel(`<p>${info}</p><div class="linha">
      <button data-a="fechar" ${n < 3 ? 'disabled' : ''}>Erguer muro</button><button data-a="desfazer">Desfazer</button><button data-a="cancelar">Cancelar</button></div>`, {
      fechar: () => { this.saida('zona', this.pts.slice()); this.pts = []; this.jogo.limparPrevia(); this.painelZona() },
      desfazer: () => { this.pts.splice(-2); this.jogo.mostrarPrevia(this.pts, this.pts.length >= 6, 0x3d8bff); this.painelZona() },
      cancelar: () => this.escolher('ver'),
    })
  }

  private painelMutar(): void {
    const ops = [1, 2, 3].map((k) => `<button data-a="m${k}" class="${this.mutacao === k ? 'on' : ''}">${MUTACOES[k].nome} 🧬${MUTACOES[k].custo}</button>`).join('')
    this.mostrarPainel(`<p>Toque perto de um zumbi seu (comum) para mutar.</p><div class="linha">${ops}</div>`, {
      m1: () => { this.mutacao = 1; this.painelMutar() }, m2: () => { this.mutacao = 2; this.painelMutar() }, m3: () => { this.mutacao = 3; this.painelMutar() },
    })
  }

  private painelPredio(p: number): void {
    const pr = this.jogo.grade.predios[p]
    if (this.predioSel >= 0 && this.predioSel !== p) this.jogo.predios.fechar(this.predioSel)
    this.predioSel = p
    if (this.corteNivel > pr.andares || this.corteNivel === 0) this.corteNivel = pr.andares
    this.jogo.predios.abrir(p, this.corteNivel)
    const h = this.jogo.hud
    const exercito = this.jogo.meuTime === TIME_EXERCITO
    const emComb = h?.fase === FASE_COMBATE
    let nivelGu = pr.andares
    const corpo = () => {
      const guarnicoes = GUARNICOES.map((g, k) => `<button data-a="g${k}">${g.nome}<small>$${g.custo} · ${g.soldados} sold.</small></button>`).join('')
      return `<h3>Prédio ${p} · ${pr.andares} andares${pr.portas.length ? '' : ' · sem porta'}</h3>
      <label>Ver por dentro: nível <b class="nv">${this.corteNivel}</b> <input type="range" min="0" max="${pr.andares}" value="${this.corteNivel}" class="corte"></label>
      ${exercito ? `
      <label>Andar da tropa: <b class="ng">${nivelGu === pr.andares ? 'teto' : nivelGu}</b> <input type="range" min="0" max="${pr.andares}" value="${nivelGu}" class="nivelg"></label>
      <div class="linha g4">${guarnicoes}</div>
      <div class="linha"><button data-a="porta">Barricar porta $${CUSTO.barricadaPorta}</button><button data-a="patamar">Barricar patamar do andar $${CUSTO.barricadaPatamar}</button>
      ${emComb ? `<button data-a="resgate">Resgate no teto (${RECARGA.resgate}s)</button>` : ''}</div>
      <p class="mini">Tropa ${emComb ? 'desembarca na porta e sobe a escada ao vivo' : 'já começa no andar (preparação)'}. Alcance cresce com a altura. Dentro de zona: munição infinita.</p>` : ''}
      <button data-a="fechar">Fechar</button>`
    }
    const acoes: Record<string, () => void> = {
      fechar: () => this.fecharPainel(),
      porta: () => this.saida('barricada', [p, -1]),
      patamar: () => this.saida('barricada', [p, Math.max(1, nivelGu)]),
      resgate: () => this.saida('resgate', [p]),
    }
    GUARNICOES.forEach((_, k) => { acoes['g' + k] = () => this.saida('guarnicao', [p, k, nivelGu]) })
    this.mostrarPainel(corpo(), acoes)
    const corte = this.painel.querySelector('.corte') as HTMLInputElement
    corte.oninput = () => { this.corteNivel = Number(corte.value); (this.painel.querySelector('.nv') as HTMLElement).textContent = corte.value; this.jogo.predios.abrir(p, this.corteNivel) }
    const ng = this.painel.querySelector('.nivelg') as HTMLInputElement | null
    if (ng) ng.oninput = () => { nivelGu = Number(ng.value); (this.painel.querySelector('.ng') as HTMLElement).textContent = nivelGu === pr.andares ? 'teto' : String(nivelGu) }
    this.jogo.centralizar(pr.cx, pr.cy)
  }

  private mostrarFim(h: Hud): void {
    const r = h.resultado!
    const eu = h.jogadores[this.meuIndice]
    const venci = eu && eu.time === r.vencedor
    const est = '★'.repeat(r.estrelas) + '☆'.repeat(3 - r.estrelas)
    this.fim = el('div', 'fim', `<div class="caixa">
      <h2>${venci ? 'Vitória' : 'Derrota'}</h2><p>${r.motivo}</p>
      ${r.vencedor === TIME_EXERCITO ? `<div class="estrelas">${est}</div>` : ''}
      <table>
        <tr><td>Civis vivos</td><td>${(r.salvosPct * 100).toFixed(1)}%</td></tr>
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
