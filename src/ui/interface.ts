import { FAIXAS } from '../nucleo/economia.ts'
import type { Jogo, Saida } from '../jogo.ts'
import { META_SEGUROS, PE_DIREITO,
  AH_BILE, AH_BOLSA, AH_CASULO, ARMADILHA_H, ARMADILHAS_H, mutacaoDaCor, M_CUSPIDOR, M_ESCALADOR, M_PUSTULENTO,
  ARMADILHAS, BIOMASSA, COLONIA, M_BAIACU, M_CORREDOR, M_ESTALADOR, OPS, PODERES, E_BASE, E_HOSPITAL, ESPECIAL, G_MORTEIRO, G_OBUS, NAVIO, CUSTO, DRONE, GUARNICOES, HOLD, HP, LIMITE, MELHORIAS, MURO_AVULSO, MUTACOES, NIVEL, RECARGA, SINALIZADOR,
} from '../nucleo/constantes.ts'
import { NOMES_MODO } from '../nucleo/esquadroes.ts'
import { alcanceDe } from '../nucleo/alcance.ts'
import { ARV_H, HABILIDADES as ARVORE_HAB, H_BAIACUS, H_ESTALADORES, H_METABOLISMO, R1A2, R1B1, R2, R2A1, R2A2, R2B1, R2B2 } from '../nucleo/arvore.ts'
import { TelaArvore } from './arvore.ts'
import { NIVEL_MAX, nivelDaFerramenta } from '../nucleo/liberacao.ts'
import { ICONE_FERRAMENTA, icone, semEmoji } from './icones.ts'
import { areaPoligono, perimetro } from '../nucleo/geom.ts'
import { FASE_COMBATE, FASE_FIM, FASE_PREP, TIME_EXERCITO } from '../nucleo/mundo.ts'
import type { Hud, Unidade } from '../nucleo/sim.ts'

/*
 * HUD em estilo de console militar (placas de aco, icones SVG de icones.ts, tema.css):
 *   topo      fase, relogio, dia/noite | CIVIS SEGUROS X% — META Y% | velocidade, menu
 *   comando   (embaixo) esquerda: grupos de acoes com atalho e custo; centro: orcamento;
 *             direita: camadas, loadout e INICIAR. No celular deitado os grupos viram abas.
 *   inspetor  (canto superior direito) ficha do que foi tocado: nivel, vida, atributos,
 *             logistica e botoes de reembolso, subir nivel, reabastecer, fogo, detonar.
 *   painel    (canto superior esquerdo) dica da ferramenta, desenho de zona, loadout.
 */

type Ferramenta =
  | 'ver' | 'tropa' | 'morteiro' | 'sniper' | 'torreta' | 'obus' | 'navio' | 'espinhos' | 'minas' | 'c4' | 'holofote'
  | 'corredor' | 'hold' | 'zona' | 'muro' | 'fortificar' | 'portao' | 'base' | 'hospital'
  | 'op0' | 'op1' | 'op2' | 'op3' | 'op4'
  | 'bomba' | 'heli' | 'drone' | 'sinalizador'
  | 'foco' | 'marca' | 'grito' | 'novoFoco' | 'baiacu' | 'corredorZ' | 'estalador'
  | 'frenesi' | 'despertar' | 'acido' | 'nevoa' | 'ninho' | 'esporos'
  | 'colCorredor' | 'colEstalador' | 'colBaiacu'
  | 'cuspidor' | 'escalador' | 'pustulento' | 'colCuspidor' | 'colEscalador' | 'tumor' | 'casulo' | 'bolsa' | 'bile'

interface DefFerr { id: Ferramenta; ic: string; nome: string; tecla: string; custo: string; soComb?: boolean; soPrep?: boolean; recarga?: string; ops?: number }

/** botao de camada pelo rotulo (a ordem dos botoes muda com o modo) */
const camBotao = (raiz: HTMLElement, rotulo: string): HTMLElement | undefined => [...raiz.querySelectorAll<HTMLElement>('.cam')].find((b) => b.textContent?.includes(rotulo))
/** formatador unico: toLocaleString cria um Intl.NumberFormat a cada chamada (caro a 10 Hz) */
const NUM = new Intl.NumberFormat('pt-BR')
const $ = (n: number) => '$' + NUM.format(Math.round(n))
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
      { id: 'obus', ic: '⇗', nome: 'Obus', tecla: '9', custo: $(GUARNICOES[G_OBUS].custo) },
      { id: 'navio', ic: '⛴', nome: 'Navio', tecla: '0', custo: $(NAVIO.custo) },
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
      { id: 'base', ic: '★', nome: 'Base militar', tecla: 'F', custo: $(ESPECIAL.custo[E_BASE]) },
      { id: 'hospital', ic: '✚', nome: 'Hospital', tecla: 'G', custo: $(ESPECIAL.custo[E_HOSPITAL]) },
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
/** Ramo 3 da arvore: teclas 1..5 no combate (na preparacao as teclas sao das unidades) */
GRUPOS_EXERCITO.push({
  titulo: 'OPERAÇÕES', curto: 'OPS', itens: [
    { id: 'op0', ic: '⛆', nome: 'Paraquedistas', tecla: '1', custo: '', soComb: true, ops: 0 },
    { id: 'op1', ic: '🔥', nome: 'Incendiário', tecla: '2', custo: '', soComb: true, ops: 1 },
    { id: 'op2', ic: '✈', nome: 'Ataque pesado', tecla: '3', custo: '', soComb: true, ops: 2 },
    { id: 'op3', ic: '▣', nome: 'Blindado', tecla: '4', custo: '', soComb: true, ops: 3 },
    { id: 'op4', ic: '✚', nome: 'A Cura', tecla: '5', custo: '', soComb: true, ops: 4 },
  ],
})
/** no que libera cada botao (kit enxuto): sem ele o botao some na partida com arvore */
const NO_DO_BOTAO: Partial<Record<Ferramenta, number>> = { sniper: R2A1, morteiro: R2B1, torreta: R1A2, obus: R2A2, navio: R2B2, c4: R1B1 }
const GRUPOS_HORDA: { titulo: string; curto: string; itens: DefFerr[] }[] = [
  {
    titulo: 'HORDA', curto: 'HORDA', itens: [
      { id: 'foco', ic: '☣', nome: 'Foco', tecla: '1', custo: `até ${LIMITE.focosPorJogador}`, soPrep: true },
      { id: 'marca', ic: '⚑', nome: 'Marca', tecla: '2', custo: `🧬${BIOMASSA.marca}`, soComb: true },
      { id: 'grito', ic: '📢', nome: 'Grito', tecla: '3', custo: `${RECARGA.grito}s`, soComb: true, recarga: 'grito' },
      { id: 'novoFoco', ic: '✚', nome: 'Novo foco', tecla: '4', custo: `🧬${BIOMASSA.novoFoco}`, soComb: true, recarga: 'novoFoco' },
      { id: 'frenesi', ic: '⚡', nome: 'Frenesi', tecla: '5', custo: `🧬${PODERES.frenesi.custo}`, soComb: true, recarga: 'frenesi' },
      { id: 'despertar', ic: '⇪', nome: 'Despertar', tecla: '6', custo: `🧬${PODERES.despertar.custo}`, soComb: true, recarga: 'despertar' },
    ],
  },
  {
    titulo: 'PODERES', curto: 'PODER', itens: [
      { id: 'acido', ic: '☠', nome: 'Ácido', tecla: 'Z', custo: `🧬${PODERES.acido.custo}`, soComb: true, recarga: 'acido' },
      { id: 'nevoa', ic: '☁', nome: 'Névoa', tecla: 'X', custo: `🧬${PODERES.nevoa.custo}`, soComb: true, recarga: 'nevoa' },
      { id: 'ninho', ic: '⬢', nome: 'Ninho', tecla: 'C', custo: `🧬${PODERES.ninho.custo}` },
      { id: 'esporos', ic: '✺', nome: 'Esporos', tecla: 'V', custo: `🧬${PODERES.esporos.custo}`, soComb: true, recarga: 'esporos' },
    ],
  },
  {
    titulo: 'MUTAÇÕES', curto: 'MUT', itens: [
      { id: 'baiacu', ic: '⬤', nome: MUTACOES[1].nome, tecla: 'Q', custo: `🧬${MUTACOES[1].custo}`, soComb: true },
      { id: 'corredorZ', ic: '»', nome: MUTACOES[2].nome, tecla: 'W', custo: `🧬${MUTACOES[2].custo}`, soComb: true },
      { id: 'estalador', ic: '◐', nome: MUTACOES[3].nome, tecla: 'E', custo: `🧬${MUTACOES[3].custo}`, soComb: true },
      { id: 'cuspidor', ic: '≀', nome: MUTACOES[M_CUSPIDOR].nome, tecla: 'R', custo: `🧬${MUTACOES[M_CUSPIDOR].custo}`, soComb: true },
      { id: 'escalador', ic: '⇡', nome: MUTACOES[M_ESCALADOR].nome, tecla: 'Y', custo: `🧬${MUTACOES[M_ESCALADOR].custo}`, soComb: true },
      { id: 'pustulento', ic: '✸', nome: MUTACOES[M_PUSTULENTO].nome, tecla: 'U', custo: `🧬${MUTACOES[M_PUSTULENTO].custo}`, soComb: true },
    ],
  },
  {
    titulo: 'COLÔNIAS', curto: 'COL', itens: [
      { id: 'colCorredor', ic: '»', nome: 'Col. corredores', tecla: 'A', custo: `🧬${COLONIA.custo[M_CORREDOR]}` },
      { id: 'colEstalador', ic: '◐', nome: 'Col. estaladores', tecla: 'S', custo: `🧬${COLONIA.custo[M_ESTALADOR]}` },
      { id: 'colBaiacu', ic: '⬤', nome: 'Col. baiacus', tecla: 'D', custo: `🧬${COLONIA.custo[M_BAIACU]}` },
      { id: 'colCuspidor', ic: '≀', nome: 'Col. cuspidores', tecla: 'F', custo: `🧬${COLONIA.custo[M_CUSPIDOR]}` },
      { id: 'colEscalador', ic: '⇡', nome: 'Col. escaladores', tecla: 'G', custo: `🧬${COLONIA.custo[M_ESCALADOR]}` },
      { id: 'tumor', ic: '❂', nome: 'Tumor', tecla: 'B', custo: `🧬${COLONIA.custo[0]}` },
    ],
  },
  {
    titulo: 'ARMADILHAS', curto: 'ARM', itens: [
      { id: 'casulo', ic: '⬮', nome: 'Casulo', tecla: '7', custo: `🧬${ARMADILHAS_H[AH_CASULO].custo}` },
      { id: 'bolsa', ic: '◉', nome: 'Bolsa ácida', tecla: '8', custo: `🧬${ARMADILHAS_H[AH_BOLSA].custo}` },
      { id: 'bile', ic: '≈', nome: 'Bile', tecla: '9', custo: `🧬${ARMADILHAS_H[AH_BILE].custo}`, soComb: true },
    ],
  },
]
/** colonia de cada botao e o no da arvore da horda que a libera */
const TIPO_COLONIA: Partial<Record<Ferramenta, number>> = { colCorredor: M_CORREDOR, colEstalador: M_ESTALADOR, colBaiacu: M_BAIACU, colCuspidor: M_CUSPIDOR, colEscalador: M_ESCALADOR, tumor: 0 }
/** botao de cada tipo de colonia (inverso) e o codigo do botao no inspetor do predio */
const BOTAO_COLONIA: [number, string, Ferramenta][] = [[M_CORREDOR, 'cc', 'colCorredor'], [M_ESTALADOR, 'ce', 'colEstalador'], [M_BAIACU, 'cb', 'colBaiacu'], [M_CUSPIDOR, 'cu', 'colCuspidor'], [M_ESCALADOR, 'cs', 'colEscalador'], [0, 'ct', 'tumor']]
const TIPO_ARMADILHA_H: Partial<Record<Ferramenta, number>> = { casulo: AH_CASULO, bolsa: AH_BOLSA, bile: AH_BILE }
const NO_DO_BOTAO_H: Partial<Record<Ferramenta, number>> = { colEstalador: H_ESTALADORES, colBaiacu: H_BAIACUS }
/** raio de cada poder da horda (anel mostrado no toque) */
const RAIO_PODER: Partial<Record<Ferramenta, number>> = { bile: ARMADILHAS_H[AH_BILE].raio, frenesi: PODERES.frenesi.raio, despertar: PODERES.despertar.raio, acido: PODERES.acido.raio, nevoa: PODERES.nevoa.raio, esporos: PODERES.esporos.raio, grito: 60 }
const TIPO_GUARNICAO: Partial<Record<Ferramenta, number>> = { tropa: 0, sniper: 1, morteiro: 2, torreta: 3, obus: G_OBUS }
/** postos no teto: postos arrastando do botao ate o predio */
const MONTADAS: Ferramenta[] = ['sniper', 'morteiro', 'torreta', 'obus']
const TIPO_ARMADILHA: Partial<Record<Ferramenta, number>> = { espinhos: 0, minas: 1, c4: 2, holofote: 3 }
const MUTACAO_DE: Partial<Record<Ferramenta, number>> = { baiacu: 1, corredorZ: 2, estalador: 3, cuspidor: M_CUSPIDOR, escalador: M_ESCALADOR, pustulento: M_PUSTULENTO }
const NOME_UNIDADE = ['Guarnição', 'Sniper', 'Morteiro', 'Torreta', 'Obus']
/** meta do exercito: as tres estrelas (75% dos civis vivos no fim) */
const META = META_SEGUROS

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (html) e.innerHTML = html
  return e
}
/*
 * HUD a 10 Hz: escrever no DOM o MESMO valor tambem invalida estilo e layout (medido no celular
 * emulado: ~30% do thread principal em estilo/layout/pintura). Toda escrita do atualizar passa
 * por aqui e so toca o DOM quando o valor muda.
 */
const ultimoHtml = new WeakMap<Element, string>()
const ultimoEstilo = new WeakMap<HTMLElement, Map<string, string>>()
function poeTexto(e: Element | null, v: string): void { if (e && e.textContent !== v) e.textContent = v }
function poeHtml(e: Element | null, v: string): void { if (e && ultimoHtml.get(e) !== v) { ultimoHtml.set(e, v); e.innerHTML = v } }
function poeEstilo(e: HTMLElement | null, prop: string, v: string): void {
  if (!e) return
  let m = ultimoEstilo.get(e)
  if (!m) { m = new Map(); ultimoEstilo.set(e, m) }
  if (m.get(prop) === v) return
  m.set(prop, v)
  e.style.setProperty(prop, v)
}
function poeDisplay(e: HTMLElement, v: string): void { if (e.style.display !== v) e.style.display = v }
function poeDesligado(b: HTMLButtonElement, v: boolean): void { if (b.disabled !== v) b.disabled = v }
/** ferramenta pelo tipo (inverso dos mapas acima), montado uma vez */
const inverso = (m: Partial<Record<Ferramenta, number>>): Map<number, Ferramenta> => new Map((Object.keys(m) as Ferramenta[]).map((k) => [m[k]!, k]))
const FERR_GUARNICAO = inverso(TIPO_GUARNICAO), FERR_ARMADILHA = inverso(TIPO_ARMADILHA), FERR_ARMADILHA_H = inverso(TIPO_ARMADILHA_H)

const fmtTempo = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const fmtN = (n: number) => n >= 10000 ? (n / 1000).toFixed(n >= 100000 ? 0 : 1) + 'k' : String(n)
const pct = (v: number) => (v * 100).toFixed(v < 0.1 ? 1 : 0) + '%'
const barra = (v: number, cls = '') => `<span class="hpb ${cls}"><i style="width:${Math.max(0, Math.min(100, Math.round(v * 100)))}%"></i></span>`

type Selecao = { k: 'unidade'; id: number } | { k: 'predio'; p: number } | { k: 'armadilha'; id: number } | { k: 'armH'; id: number } | { k: 'zumbi'; codigo: number } | null

/** HUD, barra de comando, inspetor e paineis. Converte toques e teclas em comandos. */
export class Interface {
  private raiz: HTMLElement
  private topo: HTMLElement
  private comando: HTMLElement
  private painel: HTMLElement
  private inspetor: HTMLElement
  private aviso: HTMLElement
  private botoes = new Map<Ferramenta, HTMLButtonElement>()
  /** nome de cada jogador (online), pelo indice */
  nomes: string[] = []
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
    raiz.dataset.lado = this.exercito ? 'exercito' : 'horda'
    this.montarTopo()
    this.montarComando()
    this.inspetor.addEventListener('click', (ev) => this.acaoInspetor(ev))
    this.escolher('ver')
    this.telaArvore = new TelaArvore(raiz, (v) => this.saida('arvore', v), !this.exercito)
    // so na preparacao: o Surto Curto segura o relogio enquanto alguem escolhe a arvore
    this.telaArvore.aoMudar = (aberta) => { if (!this.jogo.hud || this.jogo.hud.fase === FASE_PREP) this.saida('naArvore', [aberta ? 1 : 0]) }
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
  destruir(): void {
    Interface.teclado?.(); Interface.teclado = null
    if (this.rafFatia) cancelAnimationFrame(this.rafFatia)
    this.obsBarra?.disconnect(); this.obsBarra = null
    this.rafFatia = 0; this.faltam = 0; this.hAtual = null
  }

  private get exercito(): boolean { return this.jogo.meuTime === TIME_EXERCITO }
  /** para o tutorial: arvore aberta e algo no inspetor */
  get arvoreAberta(): boolean { return !!this.telaArvore?.aberta }
  /** botao da barra pela ferramenta (o guia aponta para ele) */
  botao(id: string): HTMLElement | null { return this.botoes.get(id as Ferramenta) ?? null }
  /** abre a aba da barra que tem a ferramenta */
  abrirGrupoDe(id: string): void {
    const box = this.botoes.get(id as Ferramenta)?.closest(".grupo")
    if (box) this.comando.querySelectorAll('.grupo').forEach((x) => x.classList.toggle('ativo', x === box))
  }
  /** fim da partida, uma vez (o perfil grava) */
  aoFim: (h: Hud) => void = () => {}
  get selecionado(): boolean { return this.sel !== null }

  // ---------------- topo ----------------
  private montarTopo(): void {
    this.topo.innerHTML = `
      <div class="esq"><div class="fase"></div><div class="relogio">${icone('relogio')}<span class="n"></span></div><div class="ceu"></div>
        <div class="st civ" title="Civis vivos">${icone('civil')}<span class="n"></span></div><div class="st zum" title="Zumbis">${icone('zumbi')}<span class="n"></span></div><div class="st sol" title="Soldados">${icone('soldado')}<span class="n"></span></div></div>
      <div class="meta"><div class="meta-txt"></div><div class="meta-barra"><i class="vivos"></i><i class="seguros"></i><b class="alvo"></b></div></div>
      <div class="dir"><div class="vel"></div><button class="menu" title="Menu">${icone('menu')}</button></div>`
    const vel = this.topo.querySelector('.vel')!
    ;[[0, '⏸'], [1, '½'], [2, '1×'], [4, '2×'], [8, '4×']].forEach(([v, t]) => {
      const b = el('button', 'v', t === '⏸' ? icone('pausa') : String(t))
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
        const b = el('button', 'cmd', `<span class="tk">[${d.tecla}]</span><span class="ic">${icone(ICONE_FERRAMENTA[d.id]) || d.ic}</span><span class="nm">${d.nome}</span><span class="cs">${semEmoji(d.custo)}</span><span class="rc"></span>`)
        b.title = `${d.nome} [${d.tecla}] · ${d.custo}`
        b.onclick = () => { if (this.arrastou) { this.arrastou = false; return } this.escolher(this.ferramenta === d.id ? 'ver' : d.id) }
        // unidade montada (posto no teto): arrasta do botao ate o predio, com o anel do alcance
        if (MONTADAS.includes(d.id)) { b.classList.add('arrasta'); b.onpointerdown = (ev) => this.iniciarArraste(d.id, ev) }
        this.botoes.set(d.id, b)
        lista.append(b)
      }
      box.append(tit, lista)
      esq.append(box)
    })
    const centro = el('div', 'orcamento', `<div class="din"></div><div class="renda"></div>`)
    centro.classList.toggle('bio', !this.exercito)
    const dir = el('div', 'acoes')
    const camA = el('button', 'cam', `<span class="tk">[H]</span>${icone('altura')}<span class="rt">Altura</span>`)
    camA.onclick = () => this.alternarAltura()
    const camI = el('button', 'cam on', `<span class="tk">[I]</span>${icone('pino')}<span class="rt">Ícones</span>`)
    camI.onclick = () => this.alternarIcones()
    const alc = el('button', 'cam alc', `<span class="tk">[R]</span>${icone('alcance')}<span class="rt">Alcances</span>`)
    alc.onclick = () => this.alternarAlcances()
    if (!this.exercito) alc.classList.add('oculto')
    const arv = el('button', 'cam arv', `<span class="tk">[T]</span>${icone('arvore')}<span class="rt">Árvore</span>`)
    arv.onclick = () => this.alternarArvore()
    const load = el('button', 'cam', `<span class="tk">[U]</span>${icone('mochila')}<span class="rt">Loadout</span>`)
    load.onclick = () => this.loadout()
    const pronto = el('button', 'pronto', `<span class="tk">[↵]</span>${icone('play')}<span class="rt">INICIAR</span>`)
    pronto.onclick = () => this.saida('pronto', [])
    if (!this.exercito) load.classList.add('oculto')
    if (!this.exercito) camI.classList.add('oculto')
    void CUSTO
    const ver = el('button', 'cam vercmd', `<span class="tk">[Esc]</span>${icone('olho')}<span class="rt">Ver</span>`)
    ver.onclick = () => this.escolher('ver')
    // online: quem ainda nao tocou PRONTO (a preparacao so acaba com todos)
    const esperando = el('span', 'esperando')
    dir.append(ver, camA, camI, alc, arv, load, pronto, esperando)
    this.comando.append(esq, centro, dir)
  }

  private alternarAltura(): void {
    this.camAltura = !this.camAltura
    this.jogo.camadaAltura(this.camAltura)
    camBotao(this.comando, 'Altura')?.classList.toggle('on', this.camAltura)
    this.avisar(this.camAltura ? 'Altura dos prédios: azul baixo → vermelho alto (60 m). Mais alto = mais alcance.' : 'Camada de altura desligada')
  }
  private alternarIcones(): void {
    this.camIcones = !this.camIcones
    this.jogo.camadaIcones(this.camIcones)
    camBotao(this.comando, 'Ícones')?.classList.toggle('on', this.camIcones)
  }
  /** anel do alcance de todas as unidades montadas no mapa (o da selecionada aparece sempre) */
  private camAlcances = false
  private alternarAlcances(): void {
    this.camAlcances = !this.camAlcances
    this.comando.querySelector('.alc')?.classList.toggle('on', this.camAlcances)
    this.avisar(this.camAlcances ? 'Alcances: anel de cada unidade montada (morteiro: anel interno = zona cega)' : 'Alcances desligados')
    if (this.jogo.hud) this.desenharAlcances(this.jogo.hud)
  }
  /** aneis: a unidade selecionada e, com Alcances ligado, todas as montadas (postos no teto) */
  private desenharAlcances(h: Hud): void {
    const l: number[] = []
    const selId = this.sel?.k === 'unidade' ? this.sel.id : -1
    for (const u of h.unidades) {
      if (u.id !== selId && (!this.camAlcances || u.movel)) continue
      const x = Number.isFinite(u.bordaX) ? u.bordaX : u.x, y = Number.isFinite(u.bordaY) ? u.bordaY : u.y
      l.push(x, y, u.alcance, u.alcanceMin, u.dono, u.id === selId ? 1 : 0)
    }
    this.jogo.aneisAlcance(l)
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
    if (k === 'R' && this.exercito) { this.alternarAlcances(); return }
    if (k === 'T') { this.alternarArvore(); return }
    // no combate 1..5 sao as operacoes (OPS); na preparacao, as unidades
    const comb = this.jogo.hud?.fase === FASE_COMBATE
    for (const [id, d] of this.defs) {
      if (d.tecla !== k || (d.ops !== undefined) !== (comb && this.exercito && /^[1-5]$/.test(k))) continue
      const b = this.botoes.get(id)
      if (b && !b.disabled && b.style.display !== 'none') this.escolher(this.ferramenta === id ? 'ver' : id)
      return
    }
  }

  /** ultima contagem de moradores por predio (chega a cada ~1 s) */
  private moradores: Int32Array | null = null
  /** ultima contagem de soldados dentro de cada predio (chega a cada ~1 s) */
  private soldadosPredio: Int32Array | null = null

  private barraAlt = -1
  /** elementos fixos do topo (consulta uma vez; refaz se o topo for redesenhado) */
  private qTopo = new Map<string, HTMLElement>()
  /**
   * HUD fatiado: na mensagem do worker so o topo, o dinheiro, os avisos e o fim (o que o jogador le
   * a cada decimo de segundo). O resto (botoes e recargas, arvore, inspetor e alcances) vai um pedaco
   * por quadro, em rodizio, sempre com o HUD mais novo. O HUD chega a cada ~6 quadros e sao 3 pedacos:
   * cada um atrasa no maximo 3 quadros (50 ms), e a escrita no DOM (estilo, layout) nao cai toda num quadro so.
   */
  private hAtual: Hud | null = null
  private fatia = 0
  private faltam = 0
  private rafFatia = 0
  /** sem requestAnimationFrame (testes, aba sem quadro) faz tudo na hora */
  fatiado = typeof requestAnimationFrame === 'function'
  private readonly fatias: ((h: Hud) => void)[] = [
    (h) => this.atualizarBotoes(h),
    (h) => { const eu = h.jogadores[this.meuIndice]; if (eu) this.atualizarArvore(h, eu) },
    (h) => { this.atualizarInspetor(h); this.desenharAlcances(h) },
  ]
  private readonly rodarFatia = (): void => {
    this.rafFatia = 0
    const h = this.hAtual
    if (!h || this.faltam <= 0) return
    const f = this.fatia
    this.fatia = (f + 1) % this.fatias.length
    this.faltam--
    try { this.fatias[f](h) } finally { if (this.faltam > 0) this.rafFatia = requestAnimationFrame(this.rodarFatia) }
  }

  atualizar(h: Hud): void {
    this.atualizarTopo(h)
    this.hAtual = h
    if (!this.fatiado || h.resultado) {
      // sem quadro, ou fim de partida: tudo agora (o fim congela o HUD)
      for (const f of this.fatias) f(h)
      this.faltam = 0
    } else {
      this.faltam = this.fatias.length
      if (!this.rafFatia) this.rafFatia = requestAnimationFrame(this.rodarFatia)
    }
    for (const m of h.mensagens) if (m.j === this.meuIndice) this.avisar(m.txt)
    if (h.resultado && !this.fim) { this.mostrarFim(h); try { this.aoFim(h) } catch (e) { console.error(e) } }
  }

  /**
   * ultimo valor escrito em cada elemento do topo (por elemento e por chave): compara com o que o
   * proprio HUD escreveu, sem ler o DOM. Elemento novo (topo redesenhado) comeca sem nada.
   */
  private ultTopo = new WeakMap<Element, Map<string, string | boolean>>()
  private mudou(e: Element, chave: string, v: string | boolean): boolean {
    let m = this.ultTopo.get(e)
    if (!m) { m = new Map(); this.ultTopo.set(e, m) }
    if (m.get(chave) === v) return false
    m.set(chave, v)
    return true
  }
  private texto(e: Element | null, v: string): void { if (e && this.mudou(e, 't', v)) e.textContent = v }
  private classe(e: Element | null, c: string, ligar: boolean): void { if (e && this.mudou(e, 'c:' + c, ligar)) e.classList.toggle(c, ligar) }
  /** altura da barra de comando (no desktop ela quebra em 2 fileiras): aviso e tutor ficam logo acima.
   *  Vem do ResizeObserver (layout ja feito): o HUD nunca le offsetHeight, que forcaria layout */
  private obsBarra: ResizeObserver | null = null
  private medirBarra(): void {
    const ba = this.comando.offsetHeight
    if (ba !== this.barraAlt) { this.barraAlt = ba; this.raiz.style.setProperty('--barra', ba + 'px') }
  }
  private qEl(raiz: HTMLElement, s: string): HTMLElement {
    let e = this.qTopo.get(s)
    if (!e || !e.isConnected) { e = raiz.querySelector(s) as HTMLElement; this.qTopo.set(s, e) }
    return e
  }

  private atualizarTopo(h: Hud): void {
    if (h.moradores) this.moradores = h.moradores
    if (h.soldadosPredio) this.soldadosPredio = h.soldadosPredio
    if (!this.obsBarra && typeof ResizeObserver === 'function') {
      this.obsBarra = new ResizeObserver(() => this.medirBarra())
      this.obsBarra.observe(this.comando)
    } else if (!this.obsBarra) this.medirBarra()
    const eu = h.jogadores[this.meuIndice]
    const q = (s: string) => this.qEl(this.topo, s)
    const fase = q('.fase')
    this.texto(fase, h.fase === FASE_PREP ? 'PREPARAÇÃO' : h.fase === FASE_COMBATE ? 'SURTO' : 'FIM')
    if (fase && this.mudou(fase, 'cn', 'fase f' + h.fase)) fase.className = 'fase f' + h.fase
    this.texto(q('.relogio .n'), h.duracaoS ? `${fmtTempo(h.segundos)}/${fmtTempo(h.duracaoS)}` : fmtTempo(h.segundos))
    const ceu = h.luz > 0.99 ? 'sol' : h.luz < 0.01 ? 'lua' : h.luz < 0.5 ? 'lua' : 'crepusculo'
    const eCeu = q('.ceu')
    if (eCeu && this.mudou(eCeu, 'ceu', ceu + (h.luz < 0.01 ? '!' : ''))) { eCeu.dataset.c = ceu; eCeu.innerHTML = icone(ceu) + (h.luz < 0.01 ? '<span>NOITE</span>' : '') }
    this.classe(eCeu, 'noite', h.luz < 0.5)
    this.texto(q('.civ .n'), fmtN(h.civis))
    this.texto(q('.zum .n'), fmtN(h.zumbis))
    this.texto(q('.sol .n'), String(h.soldados))
    this.alertaZumbis(h)
    // meta da missao
    const ini = Math.max(1, h.civisIniciais)
    const ext = h.extracao
    const seguros = h.seguros / ini, vivos = (h.civis + h.resgatados + (ext?.evacuados ?? 0)) / ini
    if (ext) {
      // Operacao Extracao (nivel 5): a barra conta os evacuados ate a meta; a marca e a 2a estrela
      const meta = Math.max(1, ext.meta)
      poeHtml(q('.meta-txt'), this.exercito
        ? `EXTRAÇÃO <b>${fmtN(ext.evacuados)}</b>/${fmtN(meta)} <small>vivos ${pct(vivos)}</small>`
        : `FUGA <b>${fmtN(ext.evacuados)}</b>/${fmtN(meta)} — IMPEÇA <small>vivos ${pct(vivos)}</small>`)
      poeEstilo(q('.vivos'), 'width', Math.min(100, (ext.evacuados / meta) * 100).toFixed(1) + '%')
      poeEstilo(q('.seguros'), 'width', '0%')
      poeEstilo(q('.alvo'), 'left', ((ext.duas / meta) * 100).toFixed(1) + '%')
    } else if (h.metaVivos > 0) {
      // nivel: vence no fim do tempo quem fica do lado certo da meta de vivos
      poeHtml(q('.meta-txt'), this.exercito
        ? `CIVIS VIVOS <b>${pct(vivos)}</b> — META <b>${pct(h.metaVivos)}</b> <small>seguros ${pct(seguros)}</small>`
        : `CIVIS VIVOS <b>${pct(vivos)}</b> — DERRUBE ABAIXO DE <b>${pct(h.metaVivos)}</b>`)
      poeEstilo(q('.vivos'), 'width', (vivos * 100).toFixed(1) + '%')
      poeEstilo(q('.seguros'), 'width', (seguros * 100).toFixed(1) + '%')
      poeEstilo(q('.alvo'), 'left', (h.metaVivos * 100).toFixed(1) + '%')
    } else if (this.exercito) {
      poeHtml(q('.meta-txt'), `CIVIS SEGUROS <b>${pct(seguros)}</b> — META <b>${pct(META)}</b> <small>vivos ${pct(vivos)}</small>`)
      poeEstilo(q('.vivos'), 'width', (vivos * 100).toFixed(1) + '%')
      poeEstilo(q('.seguros'), 'width', (seguros * 100).toFixed(1) + '%')
    } else {
      const inf = h.infectados / ini
      poeHtml(q('.meta-txt'), `INFECTADOS <b>${pct(inf)}</b> — META <b>100%</b> <small>civis ${fmtN(h.civis)}</small>`)
      poeEstilo(q('.vivos'), 'width', '0%')
      poeEstilo(q('.seguros'), 'width', (inf * 100).toFixed(1) + '%')
    }
    this.classe(q('.meta'), 'zumbi', !this.exercito)
    if (eu) {
      const alvo = eu.time === TIME_EXERCITO ? eu.dinheiro : eu.biomassa
      this.contar(this.qEl(this.comando, '.din'), alvo, eu.time === TIME_EXERCITO)
      this.texto(this.qEl(this.comando, '.renda'), (eu.time === TIME_EXERCITO ? `+${Math.round(h.renda)}/s · ORÇAMENTO` : 'BIOMASSA') + ` · ${FAIXAS[h.faixa].nome.toUpperCase()}`)
    }
    this.jogo.marcarEsquadroes(h.esquadroes, this.sel?.k === 'unidade' ? this.sel.id : -1)
  }

  /** barra de comando: altura, pronto, velocidade e recarga de cada botao */
  private atualizarBotoes(h: Hud): void {
    const eu = h.jogadores[this.meuIndice]
    const pr = this.comando.querySelector('.pronto') as HTMLButtonElement
    poeDisplay(pr, h.fase === FASE_PREP && eu && !eu.pronto ? '' : 'none')
    const rotPronto = h.jogadores.filter((j) => j.humano).length > 1 ? 'PRONTO' : 'INICIAR'
    // online, na preparacao: quem falta tocar PRONTO (sem isso o anfitriao nao sabia por que nao comecava)
    const faltam = h.fase === FASE_PREP && rotPronto === 'PRONTO' ? h.jogadores.map((j, i) => (j.humano && !j.pronto && i !== this.meuIndice ? this.nomes[i] ?? 'Jogador ' + (i + 1) : '')).filter(Boolean) : []
    const esp = this.comando.querySelector('.esperando') as HTMLElement
    // Surto Curto: a preparacao tem relogio (o combate comeca sozinho)
    const rel = h.fase === FASE_PREP && h.prepS ? 'Surto em ' + Math.ceil(h.prepRestS) + ' s' + (h.prepEsperaArvore ? ' · parado na árvore' : h.velocidade === 0 ? ' · pausado' : '') : ''
    const espera = h.fase !== FASE_PREP || rotPronto !== 'PRONTO' ? '' : faltam.length ? 'Aguardando ' + faltam.join(', ') : eu && !eu.pronto ? 'Todos esperam o seu PRONTO' : ''
    poeTexto(esp, rel && espera ? rel + ' · ' + espera : rel || espera)
    poeDisplay(esp, esp.textContent ? '' : 'none')
    if (pr.dataset.rot !== rotPronto) { pr.dataset.rot = rotPronto; pr.innerHTML = `<span class="tk">[↵]</span>${icone('play')}<span class="rt">${rotPronto}</span>` }
    const soHost = h.jogadores.filter((j) => j.humano).length > 1 && this.meuIndice !== 0
    for (const b of this.velBotoes) { b.classList.toggle('on', Number(b.dataset.v) === h.velocidade); poeDesligado(b, soHost) }
    for (const [f, b] of this.botoes) {
      const d = this.defs.get(f)!
      const r = d.recarga && eu ? eu.recargas[d.recarga] ?? 0 : 0
      poeTexto(b.querySelector('.rc'), r > 0 ? String(Math.ceil(r)) : '')
      b.classList.toggle('recarga', r > 0)
      const rm = r > 0 ? Math.max(r, this.recMax.get(f) ?? 0) : 0
      this.recMax.set(f, rm)
      poeEstilo(b, '--recarga', rm > 0 ? (r / rm).toFixed(3) : '0')
      // botao de OPS: quem liga e desliga e a fatia da arvore (carga). Escrever aqui tambem fazia as
      // duas fatias brigarem em quadros alternados, e o botao sem carga piscava
      if (d.ops === undefined) poeDesligado(b, (!!d.soComb && h.fase !== FASE_COMBATE) || (!!d.soPrep && h.fase !== FASE_PREP))
    }
  }

  /**
   * Partida com arvore: a barra so mostra o que esta liberado (com a contagem no mapa), a aba OPS
   * mostra as cargas, a tela da arvore abre sozinha na primeira preparacao e trava no combate.
   */
  private atualizarArvore(h: Hud, eu: Hud['jogadores'][number]): void {
    const mudouFase = h.fase !== this.faseAntes
    this.faseAntes = h.fase
    // contagem no mapa por botao
    const qt = new Map<Ferramenta, number>()
    const soma = (f: Ferramenta) => qt.set(f, (qt.get(f) ?? 0) + 1)
    for (const u of h.unidades) if (u.dono === this.meuIndice && !u.apc) { const f = FERR_GUARNICAO.get(u.tipo); if (f) soma(f) }
    for (const a of h.armadilhas) if (a.dono === this.meuIndice) { const f = FERR_ARMADILHA.get(a.tipo); if (f) soma(f) }
    for (const n of this.jogo.snapshot?.navios ?? []) if (n.dono === this.meuIndice) soma('navio')
    for (const s of h.especiais) if (s.dono === this.meuIndice) soma(s.tipo === E_BASE ? 'base' : 'hospital')
    for (const c of h.colonias) if (c.dono === this.meuIndice) { const b = BOTAO_COLONIA.find(([t]) => t === c.tipo); if (b) soma(b[2]) }
    for (const a of h.armadilhasH) if (a.dono === this.meuIndice) { const f = FERR_ARMADILHA_H.get(a.tipo); if (f) soma(f) }
    let temOps = false
    for (const [f, b] of this.botoes) {
      const d = this.defs.get(f)!
      const no = this.exercito ? NO_DO_BOTAO[f] : NO_DO_BOTAO_H[f]
      const oculto = !eu.livre && no !== undefined && !(eu.arvore[no] > 0)
      // acima do nivel do perfil: fica no lugar, com cadeado e o nivel que libera (liberacao.ts)
      const tr = this.nivelTrancado(f, eu)
      this.marcarTrancado(b, tr)
      poeDisplay(b, oculto && !tr ? 'none' : '')
      let badge = b.querySelector('.qt') as HTMLElement | null
      if (!badge) { badge = el('span', 'qt'); b.append(badge) }
      const n = qt.get(f) ?? 0
      poeTexto(badge, n ? String(n) : '')
      const tc = TIPO_COLONIA[f]
      if (tc !== undefined) { const cs = b.querySelector('.cs') as HTMLElement, v = String(this.custoCol(tc)); if (cs.dataset.v !== v) { cs.dataset.v = v; cs.innerHTML = semEmoji('🧬' + v) } }
      if (d.ops !== undefined) {
        const c = eu.cargas[d.ops], cura = d.ops === 4
        const falta = cura && !eu.curaPronta
        poeTexto(b.querySelector('.cs'), falta ? 'pesquisa ' + pct(eu.cura) : '×' + c)
        poeDesligado(b, !tr && (h.fase !== FASE_COMBATE || c <= 0 || falta))
        poeDisplay(b, !tr && !eu.livre && !(eu.arvore[ARVORE_HAB[d.ops]] > 0) ? 'none' : '')
        if (b.style.display === '' && !tr) temOps = true
      }
    }
    // aba OPS: some sem nenhuma carga comprada; abre sozinha quando o combate comeca
    const grupoOps = this.botoes.get('op0')?.closest('.grupo') as HTMLElement | null
    if (grupoOps) {
      poeDisplay(grupoOps, temOps ? '' : 'none')
      if (mudouFase && h.fase === FASE_COMBATE && temOps) this.comando.querySelectorAll('.grupo').forEach((x) => x.classList.toggle('ativo', x === grupoOps))
    }
    if (this.exercito) this.jogo.pontos.destacarEspeciais(eu.arvore[R2] > 0)
    const t = this.telaArvore
    if (!t) return
    t.sp = h.sp
    t.liberado = eu.livre ? NIVEL_MAX : eu.liberado
    if (!eu.livre && h.fase === FASE_PREP && !this.arvoreAbriu) { this.arvoreAbriu = true; t.abrir(eu.arvore, false) }
    if (t.aberta) t.sincronizar(eu.arvore)
    if (mudouFase && h.fase !== FASE_PREP && t.aberta) t.fechar()
  }

  private alternarArvore(): void {
    const t = this.telaArvore, h = this.jogo.hud, eu = h?.jogadores[this.meuIndice]
    if (!t || !h || !eu) return
    t.sp = h.sp
    t.liberado = eu.livre ? NIVEL_MAX : eu.liberado
    if (t.aberta) t.fechar()
    else t.abrir(eu.arvore, h.fase !== FASE_PREP)
  }

  /** recarga maxima vista por botao (fecha a varredura radial) */
  private recMax = new Map<Ferramenta, number>()
  /** orcamento corre ate o valor (count-up) e pisca ao gastar ou ganhar */
  private mostrado = NaN
  private piscando = false
  private contar(din: HTMLElement | null, alvo: number, dinheiro: boolean): void {
    if (!din) return
    const antes = this.mostrado
    if (!Number.isFinite(antes) || Math.abs(alvo - antes) < 1) this.mostrado = alvo
    else this.mostrado = antes + (alvo - antes) * 0.25
    if (Number.isFinite(antes) && Math.abs(alvo - antes) >= 1 && !this.piscando) {
      const c = alvo < antes ? 'gasto' : 'ganho'
      if (c === 'gasto' || alvo - antes > 50) { this.piscando = true; din.classList.add(c); setTimeout(() => { din.classList.remove(c); this.piscando = false }, 450) }
    }
    // estrutura (simbolo + numero) uma vez por modo; depois so o texto do numero muda
    if (this.mudou(din, 'modo', dinheiro ? '$' : 'bio')) din.innerHTML = (dinheiro ? '<small>$</small>' : icone('dna', 'bio')) + '<span class="v"></span>'
    this.texto(din.lastElementChild, NUM.format(Math.round(this.mostrado)))
  }
  /** placa de zumbis pulsa quando a horda cresce rapido (>4% em 3 s de jogo) */
  private zumHist: [number, number][] = []
  private alertaZumbis(h: Hud): void {
    const l = this.zumHist
    l.push([h.segundos, h.zumbis])
    while (l.length > 2 && h.segundos - l[0][0] > 3) l.shift()
    const sobe = l.length > 1 && h.zumbis > 20 && h.zumbis > l[0][1] * 1.04
    this.classe(this.qEl(this.topo, '.zum'), 'alerta', sobe && this.exercito)
  }

  avisar(txt: string): void {
    const d = el('div', 'msg', txt)
    this.aviso.append(d)
    setTimeout(() => d.remove(), 2600)
    while (this.aviso.children.length > 3) this.aviso.firstChild?.remove()
  }

  // ---------------- ferramentas ----------------
  /** nivel que libera a ferramenta quando o perfil deste jogador ainda nao chegou nele (0 = livre) */
  private nivelTrancado(f: Ferramenta, eu = this.jogo.hud?.jogadores[this.meuIndice]): number {
    if (!eu || eu.livre) return 0
    const nv = nivelDaFerramenta(f)
    return nv > eu.liberado ? nv : 0
  }

  /** cadeado em SVG e "NV. N" no lugar do custo; o botao segue tocavel (mostra a dica) */
  private marcarTrancado(b: HTMLButtonElement, nv: number): void {
    const v = String(nv)
    if (b.dataset.trancado === v || (!nv && b.dataset.trancado === undefined)) return
    b.classList.toggle('trancado', nv > 0)
    b.querySelector('.cad')?.remove()
    if (nv) { b.dataset.trancado = v; b.append(el('span', 'cad', `${icone('cadeado')}<b>NV. ${nv}</b>`)) } else delete b.dataset.trancado
  }

  private escolher(f: Ferramenta): void {
    const tr = f === 'ver' ? 0 : this.nivelTrancado(f)
    if (tr) {
      const d = this.defs.get(f)
      this.dica(`<b>${d?.nome ?? f}</b> liberado no <b>nível ${tr}</b>. Vença o nível ${tr - 1} deste lado para usar.`)
      return
    }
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
    const tc = TIPO_COLONIA[f]
    if (tc !== undefined) { this.dica(this.dicaColonia(tc)); return }
    const th = TIPO_ARMADILHA_H[f]
    if (th !== undefined) { const st = ARMADILHAS_H[th]; this.dica(`<b>${st.nome}</b> 🧬${st.custo} — ${st.descricao} Toque na rua, fora de zona${th !== AH_BILE ? `, a ${ARMADILHA_H.longeTropa} m da tropa` : ''}. Até ${st.max}${th !== AH_BILE ? `; uma a cada ${ARMADILHA_H.recarga} s no surto` : ''}.`); return }
    const mu = MUTACAO_DE[f]
    if (mu !== undefined) { this.dica(`<b>${MUTACOES[mu].nome}</b> 🧬${MUTACOES[mu].custo} — ${MUTACOES[mu].descricao} Toque perto de um zumbi seu.`); return }
    const dicas: Partial<Record<Ferramenta, string>> = {
      corredor: `<b>Corredor de evacuação</b> $${CUSTO.corredorPor10m / 10}/m — arraste: setas guiam civis em pânico.`,
      muro: `<b>Muro</b> $${MURO_AVULSO.porM}/m (até ${MURO_AVULSO.maxM} m) — arraste na rua para barrar a horda. Destrutível.`,
      base: `<b>Base militar</b> ${$(ESPECIAL.custo[E_BASE])} — toque num prédio com porta. No combate, a cada ${ESPECIAL.base.cada} s sai um esquadrão de 8 (${$(ESPECIAL.base.custo)}) que patrulha sozinho, até ${ESPECIAL.base.vivos} vivos. Chama a horda; zumbi na porta derruba o prédio.`,
      hospital: `<b>Hospital improvisado</b> ${$(ESPECIAL.custo[E_HOSPITAL])} — toque num prédio com porta. Pesquisa a cura: ${Math.round(ESPECIAL.hospital.segundos / 60)} min com um; o segundo soma metade. Para com zumbi dentro; se desabar, perde o que fez. Chama a horda.`,
      fortificar: `<b>Fortificar prédio</b> ${$(CUSTO.barricadaPorta)} — toque no prédio: barricada na porta (o patamar fica no inspetor).`,
      portao: `<b>Portão</b> ${$(CUSTO.portao)} — toque no muro da sua zona. Civis passam, zumbis não.`,
      bomba: `<b>Bombardeio</b> — arraste a linha (até 260 m). Mata tudo: civis, muros e pontes também. Recarga ${RECARGA.bombardeio}s.`,
      heli: `<b>Helicóptero</b> — toque: circula atirando nos maiores grupos. Recarga ${RECARGA.helicoptero}s.`,
      drone: `<b>Drone</b> ${$(DRONE.custo)} — toque para lançar; toques seguintes movem. A varredura (${DRONE.raio} m) revela estaladores.`,
      op0: `<b>Paraquedistas</b> — toque: 8 de elite saltam no ponto já no nível ${OPS.para.nivel}, com vida em dobro e pentes a mais. Só caçam: encaram horda ${OPS.para.peso}x maior que a tropa comum e não param para escoltar. 1 carga.`,
      op1: `<b>Bombardeio incendiário</b> — arraste a linha (até ${OPS.fogo.comp} m): fogo por ${OPS.fogo.dur} s que a horda não atravessa. Queima quem estiver nela. 1 carga.`,
      op2: `<b>Ataque aéreo pesado</b> — arraste a linha (até ${OPS.pesado.comp} m): derruba todo prédio que pegar e quem estiver dentro. 1 carga.`,
      op3: `<b>Blindado</b> — toque na rua: veículo com a metralhadora da torreta que patrulha sozinho. Não entra em prédio. 1 carga.`,
      op4: `<b>A Cura</b> — toque: zumbis a ${OPS.cura.raio} m viram civis em ${OPS.cura.tempo} s e passam a cura por contato (até ${OPS.cura.geracoes} gerações). Exige a pesquisa de um hospital. 1 carga.`,
      navio: `<b>Navio de apoio</b> ${$(NAVIO.custo)} — toque na água aberta (rio largo, baía, mar). Salvas de ${NAVIO.salva} tiros a cada ${NAVIO.cada} s na maior aglomeração até ${NAVIO.alcance} m. Até ${NAVIO.max}.`,
      sinalizador: `<b>Sinalizador</b> ${$(SINALIZADOR.custo)} — toque: ${SINALIZADOR.raio} m de luz por ${SINALIZADOR.duracao} s. À noite a tropa só vê longe onde há luz.`,
      foco: `<b>Foco</b> — escolha até ${LIMITE.focosPorJogador} focos do surto. O exército não vê.`,
      marca: `<b>Marca de horda</b> 🧬${BIOMASSA.marca} — atrai zumbis sem alvo por 30 s.`,
      grito: `<b>Grito</b> — zumbis seus a 60 m correm para o ponto. Recarga ${RECARGA.grito}s.`,
      novoFoco: `<b>Novo foco</b> 🧬${BIOMASSA.novoFoco} — infecta um civil isolado, longe de tropas.`,
      frenesi: `<b>Frenesi</b> 🧬${PODERES.frenesi.custo} — toque: seus zumbis a ${PODERES.frenesi.raio} m correm ${Math.round((PODERES.frenesi.fator - 1) * 100)}% mais por ${PODERES.frenesi.dur} s. Use para alcançar quem foge ou passar pelo fogo da tropa. Recarga ${PODERES.frenesi.recarga}s.`,
      despertar: `<b>Despertar</b> 🧬${PODERES.despertar.custo} — toque: seus zumbis parados dentro dos prédios a ${PODERES.despertar.raio} m saem para a rua e vão ao ponto (os estaladores de emboscada ficam). Recarga ${PODERES.despertar.recarga}s.`,
      acido: `<b>Ácido</b> 🧬${PODERES.acido.custo} — toque num muro, portão ou porta barricada: corrói ${PODERES.acido.dano} de vida a ${PODERES.acido.raio} m. Abre a zona segura. Recarga ${PODERES.acido.recarga}s.`,
      nevoa: `<b>Névoa</b> 🧬${PODERES.nevoa.custo} — toque: ${PODERES.nevoa.raio} m de névoa por ${PODERES.nevoa.dur} s. Seus zumbis lá dentro somem da tela do exército e só levam tiro a menos de ${PODERES.nevoa.tiro} m. Recarga ${PODERES.nevoa.recarga}s.`,
      ninho: `<b>Ninho</b> 🧬${PODERES.ninho.custo} — toque num prédio com porta, fora de zona: solta ${PODERES.ninho.leva} zumbis a cada ${PODERES.ninho.cada} s. Acaba se a tropa ocupar o prédio, um soldado chegar a ${PODERES.ninho.limpa} m da porta ou o prédio desabar. Até ${PODERES.ninho.max}.`,
      esporos: `<b>Esporos</b> 🧬${PODERES.esporos.custo} — toque: infecta até ${PODERES.esporos.max} civis na rua a ${PODERES.esporos.raio} m. Não funciona com soldado a ${PODERES.esporos.tropa} m. Recarga ${PODERES.esporos.recarga}s.`,
    }
    this.dica(dicas[f] ?? '')
  }

  /** biomassa da colonia para mim (Metabolismo: 30% mais barata) */
  private custoCol(t: number): number {
    const eu = this.jogo.hud?.jogadores[this.meuIndice]
    return Math.round(COLONIA.custo[t] * (eu && !this.exercito && eu.arvore[H_METABOLISMO] > 0 ? ARV_H.metabolismo : 1))
  }

  private dicaColonia(t: number): string {
    if (t === 0) return `<b>${COLONIA.nome[0]}</b> 🧬${this.custoCol(0)} — toque num prédio com porta, fora de zona e sem tropa: rende 🧬${COLONIA.leva[0]} a cada ${COLONIA.cada[0]} s. O exército só o vê com drone por cima. Acaba com tropa dentro, soldado a ${COLONIA.limpa} m da porta ou desabamento. Não se expande. Até ${COLONIA.teto} (Colmeia +1). Evolua no prédio para render mais rápido.`
    const como = t === M_ESTALADOR ? `a cada ${COLONIA.cada[t]} s nasce um estalador escondido lá dentro, em emboscada (até ${COLONIA.escondidos}). O exército não vê a colônia até achar um deles.`
      : t === M_BAIACU ? `a cada ${COLONIA.cada[t]} s sai um baiacu pela porta (até ${COLONIA.baiacusVivos} baiacus seus de pé).`
      : `a cada ${COLONIA.cada[t]} s ${COLONIA.leva[t] > 1 ? 'saem ' + COLONIA.leva[t] : 'sai 1'} ${MUTACOES[t].nome.toLowerCase()}${COLONIA.leva[t] > 1 ? 'es' : ''} pela porta.`
    return `<b>${COLONIA.nome[t]}</b> 🧬${this.custoCol(t)} — toque num prédio com porta, fora de zona e sem tropa: ${como} Acaba com tropa dentro, soldado a ${COLONIA.limpa} m da porta ou desabamento. Até ${COLONIA.teto} (Colmeia +1). Com <b>Expansão</b> se espalha para prédios vizinhos. Evolua no prédio (nível 2 e 3) para soltar mais rápido.`
  }

  /**
   * dica da ferramenta: no celular deitado fica em 3 linhas (o resto num toque no texto) para nao
   * cobrir o mapa; o toque no predio atras do painel grande caia no painel ou no Cancelar
   */
  private dica(html: string): void {
    this.mostrarPainel(`<p class="dt">${html}</p><button data-a="ok">${this.esc}Cancelar</button>`, { ok: () => this.escolher('ver') })
    this.painel.classList.add('dica')
    const p = this.painel.querySelector('.dt') as HTMLElement
    p.onclick = () => this.painel.classList.toggle('aberta')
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

  /**
   * Arraste de unidade montada: do botao ao predio. Um fantasma segue o dedo; o predio sob ele acende
   * (verde se vale, vermelho se nao) e o anel do alcance aparece com a altura daquele teto. Soltar
   * num predio manda a guarnicao; fora, cancela. Toque sem arrastar segue o fluxo antigo (arma a ferramenta).
   */
  private arrastou = false
  /** tela da arvore pre-missao; abre sozinha na primeira preparacao */
  private telaArvore: TelaArvore | null = null
  private arvoreAbriu = false
  private faseAntes = -1
  private iniciarArraste(f: Ferramenta, ev: PointerEvent): void {
    const tg = TIPO_GUARNICAO[f]
    if (tg === undefined || this.nivelTrancado(f)) return
    const x0 = ev.clientX, y0 = ev.clientY, id = ev.pointerId
    let ativo = false, fantasma: HTMLElement | null = null, alvo = -1
    // morteiro: cada predio tocado no arraste ganha um (enquanto houver dinheiro)
    const varios = tg === G_MORTEIRO, marcados: number[] = []
    const mover = (e: PointerEvent) => {
      if (e.pointerId !== id) return
      if (!ativo) {
        if (Math.hypot(e.clientX - x0, e.clientY - y0) < 12) return
        ativo = true
        fantasma = el('div', 'fantasma', this.defs.get(f)?.ic ?? '?')
        document.body.append(fantasma)
      }
      fantasma!.style.left = e.clientX + 'px'; fantasma!.style.top = e.clientY - 46 + 'px'
      this.jogo.limparPrevia()
      alvo = -1
      const p = this.jogo.predioNaTela(e.clientX, e.clientY)
      if (p < 0) { fantasma!.classList.add('fora'); return }
      fantasma!.classList.remove('fora')
      alvo = p
      const pr = this.jogo.grade.predios[p], z = pr.andares * PE_DIREITO
      const din = this.jogo.hud?.jogadores[this.meuIndice]?.dinheiro ?? 0
      if (varios && !marcados.includes(p) && din >= (marcados.length + 1) * GUARNICOES[tg].custo) marcados.push(p)
      for (const b of marcados) { const q = this.jogo.grade.predios[b]; this.jogo.mostrarContorno(q.pts, q.andares * PE_DIREITO, 0x7dff9a) }
      if (varios) fantasma!.dataset.n = String(marcados.length)
      const ok = varios ? marcados.includes(p) : din >= GUARNICOES[tg].custo
      this.jogo.mostrarContorno(pr.pts, z, ok ? 0x7dff9a : 0xff4d5e)
      this.jogo.mostrarAnel(pr.cx, pr.cy, alcanceDe(tg, z, 1), ok ? 0xffffff : 0xff4d5e)
      if (GUARNICOES[tg].alcanceMin > 0) this.jogo.mostrarAnel(pr.cx, pr.cy, GUARNICOES[tg].alcanceMin, 0xff6a4a)
    }
    const soltar = (e: PointerEvent) => {
      if (e.pointerId !== id) return
      window.removeEventListener('pointermove', mover); window.removeEventListener('pointerup', soltar); window.removeEventListener('pointercancel', soltar)
      fantasma?.remove()
      this.jogo.limparPrevia()
      if (!ativo) return
      this.arrastou = true
      setTimeout(() => { this.arrastou = false }, 50)
      if (e.type === 'pointerup' && varios && marcados.length) { for (const b of marcados) this.saida('guarnicao', [b, tg, this.andarEm(b)]); if (marcados.length > 1) this.avisar(marcados.length + ' morteiros') }
      else if (e.type === 'pointerup' && alvo >= 0) this.saida('guarnicao', [alvo, tg, this.andarEm(alvo)])
      else this.avisar('Solte num prédio para montar no teto')
    }
    window.addEventListener('pointermove', mover); window.addEventListener('pointerup', soltar); window.addEventListener('pointercancel', soltar)
  }

  /**
   * predio tocado: pelo teto quando veio de um toque na tela (camera inclinada: o chao sob o dedo
   * fica atras da fachada do predio alto), senao pelo ponto do mundo
   */
  private predioTocado(x: number, y: number): number {
    const t = this.jogo.toquePx
    if (t) { const p = this.jogo.predioNaTela(t[0], t[1]); if (p >= 0) return p }
    return this.jogo.predioEm(x, y)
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
      const p = this.predioTocado(x, y)
      if (p >= 0) this.saida('guarnicao', [p, tg, this.andarEm(p)])
      else if (tg === 0) this.saida('tropa', [x, y])
      else this.avisar('Toque num prédio')
      return
    }
    const ta = TIPO_ARMADILHA[f]
    if (ta !== undefined) { this.saida('armadilha', [ta, x, y]); return }
    const mu = MUTACAO_DE[f]
    if (mu !== undefined) { this.saida('mutar', [x, y, mu]); return }
    const th = TIPO_ARMADILHA_H[f]
    if (th !== undefined) { this.saida('armadilhaH', [th, x, y]); if (th === AH_BILE) { this.jogo.mostrarAnel(x, y, ARMADILHAS_H[AH_BILE].raio, 0x8fc23a); setTimeout(() => this.jogo.limparPrevia(), 900) } return }
    if (f === 'zona') { this.pts.push(Math.round(x), Math.round(y)); this.jogo.mostrarPrevia(this.pts, this.pts.length >= 6, 0x3d8bff); this.painelZona(); return }
    if (f === 'fortificar') { const p = this.predioTocado(x, y); if (p >= 0) this.saida('barricada', [p, -1]); else this.avisar('Toque num prédio'); return }
    if (f === 'base' || f === 'hospital') { const p = this.predioTocado(x, y); if (p >= 0) { this.saida('especial', [p, f === 'base' ? E_BASE : E_HOSPITAL]); this.escolher('ver') } else this.avisar('Toque num prédio'); return }
    if (f === 'hold') { this.saida('hold', [x, y, this.raioHold]); return }
    if (f === 'heli') { this.saida('heli', [x, y]); this.escolher('ver'); return }
    if (f === 'op0' || f === 'op3' || f === 'op4') { this.saida('ops', [f === 'op0' ? 0 : f === 'op3' ? 3 : 4, x, y]); this.escolher('ver'); return }
    if (f === 'ninho') { const p = this.predioTocado(x, y); if (p >= 0) { this.saida('ninho', [p]); this.escolher('ver') } else this.avisar('Toque num prédio com porta'); return }
    const tc = TIPO_COLONIA[f]
    if (tc !== undefined) { const p = this.predioTocado(x, y); if (p >= 0) { this.saida('colonia', [p, tc]); this.escolher('ver') } else this.avisar('Toque num prédio com porta'); return }
    const simples: Partial<Record<Ferramenta, string>> = { navio: 'navio', portao: 'portao', drone: 'drone', sinalizador: 'sinalizador', foco: 'foco', marca: 'marca', grito: 'grito', novoFoco: 'novoFoco',
      frenesi: 'frenesi', despertar: 'despertar', acido: 'acido', nevoa: 'nevoa', esporos: 'esporos' }
    const k = simples[f]
    if (k) this.saida(k, [x, y])
    // poder da horda com area: o anel do raio aparece no ponto por um instante
    const raio = RAIO_PODER[f]
    if (raio) { this.jogo.mostrarAnel(x, y, raio, 0xb84dff); setTimeout(() => this.jogo.limparPrevia(), 900) }
  }

  private longo(x: number, y: number): void {
    const p = this.predioTocado(x, y)
    if (p >= 0) this.selecionar({ k: 'predio', p })
  }

  private desenhaInicio(x: number, y: number): boolean {
    const f = this.ferramenta
    if (f !== 'corredor' && f !== 'bomba' && f !== 'muro' && f !== 'op1' && f !== 'op2') return false
    this.pts = [x, y]
    return true
  }
  private desenhaMove(x: number, y: number): void {
    const f = this.ferramenta
    if (f === 'bomba' || f === 'muro' || f === 'op1' || f === 'op2') {
      this.pts = [this.pts[0], this.pts[1], x, y]
      const l = Math.hypot(x - this.pts[0], y - this.pts[1])
      const max = f === 'muro' ? MURO_AVULSO.maxM : f === 'op1' ? OPS.fogo.comp : f === 'op2' ? OPS.pesado.comp : Infinity
      this.jogo.mostrarPrevia(this.pts, false, f === 'muro' ? (l > max ? 0xff4d5e : 0xdfe7ee) : f === 'op1' ? 0xff9a2a : 0xff5533)
      return
    }
    const n = this.pts.length
    if (Math.hypot(x - this.pts[n - 2], y - this.pts[n - 1]) > 6) { this.pts.push(x, y); this.jogo.mostrarPrevia(this.pts, false, 0x7ee8ff) }
  }
  private desenhaFim(x: number, y: number): void {
    if (this.ferramenta === 'bomba') { this.saida('bomba', [this.pts[0], this.pts[1], x, y]); this.escolher('ver'); return }
    if (this.ferramenta === 'op1' || this.ferramenta === 'op2') { this.saida('ops', [this.ferramenta === 'op1' ? 1 : 2, this.pts[0], this.pts[1], x, y]); this.escolher('ver'); return }
    if (this.ferramenta === 'muro') { this.saida('muro', [this.pts[0], this.pts[1], x, y].map((v) => Math.round(v))); this.pts = []; this.jogo.limparPrevia(); return }
    if (this.pts.length >= 4) this.saida('corredor', this.pts.slice(0, 60).map((v) => Math.round(v)))
    this.pts = []
    this.jogo.limparPrevia()
  }

  // ---------------- paineis ----------------
  private mostrarPainel(html: string, acoes: Record<string, () => void>): void {
    this.painel.innerHTML = semEmoji(html)
    this.painel.classList.remove('oculto', 'dica', 'aberta')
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
    const z = this.jogo.pontos.maisPerto(x, y, 7, [5, 6, 7, 9, 10, 11, 13])
    if (z >= 0) { this.selecionar({ k: 'zumbi', codigo: this.jogo.pontos.codigo(z) }); return }
    if (h && this.exercito) {
      let melhor = -1, dm = 8 * 8
      for (const a of h.armadilhas) { const d = (a.x - x) ** 2 + (a.y - y) ** 2; if (d < dm) { dm = d; melhor = a.id } }
      if (melhor >= 0) { this.selecionar({ k: 'armadilha', id: melhor }); return }
    }
    // armadilha da horda: a horda ve as suas; o exercito so a que achou (a bile e visivel)
    if (h) {
      let melhor = -1, dm = 8 * 8
      for (const a of h.armadilhasH) { if (this.exercito ? !a.vista : a.dono !== this.meuIndice) continue; const d = (a.x - x) ** 2 + (a.y - y) ** 2; if (d < dm) { dm = d; melhor = a.id } }
      if (melhor >= 0) { this.selecionar({ k: 'armH', id: melhor }); return }
    }
    const p = this.predioTocado(x, y)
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
    this.inspetor.innerHTML = semEmoji(html)
    this.inspetor.classList.remove('oculto')
    const corte = this.inspetor.querySelector('.corte') as HTMLInputElement | null
    if (corte) corte.oninput = () => { this.corteNivel = Number(corte.value); if (this.predioAberto >= 0) this.jogo.predios.abrir(this.predioAberto, this.corteNivel); (this.inspetor.querySelector('.nv') as HTMLElement).textContent = corte.value; moverCorte(this.inspetor, this.corteNivel) }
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
    } else if (s.k === 'armH') {
      const a = h.armadilhasH.find((x) => x.id === s.id)
      if (!a) { this.fecharInspetor(); return }
      const st = ARMADILHAS_H[a.tipo], meu = a.dono === this.meuIndice
      this.pintar(`<div class="i-topo"><b>${st.nome.toUpperCase()}</b> <span class="nivel">HORDA${a.vista ? '' : ' · ESCONDIDA'}</span><button data-a="x">✕</button></div>
        <table><tr><td>Raio</td><td>${st.raio} m</td></tr>${a.tipo !== AH_BILE ? `<tr><td>Arma</td><td>${a.armando < 0 ? 'no surto' : a.armando > 0 ? 'em ' + Math.ceil(a.armando) + ' s' : 'armada'}</td></tr>` : ''}${a.resta ? `<tr><td>Seca em</td><td>${Math.ceil(a.resta)} s</td></tr>` : ''}</table>
        <p class="mini">${st.descricao}</p>
        ${meu && a.tipo === AH_BOLSA ? `<div class="linha"><button data-a="detonarH" class="perigo" ${h.fase !== FASE_COMBATE || a.armando !== 0 ? 'disabled' : ''}>ESTOURAR</button></div>` : ''}`)
    } else if (s.k === 'predio') {
      this.pintar(this.htmlPredio(s.p, h))
    } else if (s.k === 'zumbi') {
      const sub = mutacaoDaCor(s.codigo), st = MUTACOES[sub]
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
    return `<div class="i-topo"><b>${u.elite ? 'PARAQUEDISTAS · ELITE' : NOME_UNIDADE[u.tipo].toUpperCase()}</b> <span class="nivel">NÍVEL ${u.nivel}/${NIVEL.max}</span><button data-a="x">✕</button></div>
      <div class="i-linha">${barra(u.hp / (HP.soldado * (u.elite ? OPS.para.vida : 1)), 'vida')} <span>${u.soldados}/${u.soldadosMax} soldados · vida ${Math.round(u.hp)}</span></div>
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
        ${prox >= 0 ? `<button data-a="nivel" class="up">${icone('nivelUp')} LEVEL UP ${$(u.precoNivel)}<small>${bonus}</small></button>` : '<button disabled>NÍVEL MÁX</button>'}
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
    // todo soldado dentro (esquadrao e paraquedista tambem), nao so as guarnicoes fixas; na preparacao
    // o nucleo ainda nao contou quem esta dentro, e vale a soma das guarnicoes postas
    const ocup = Math.max(aqui.reduce((s, u) => s + u.soldados, 0), this.soldadosPredio?.[p] ?? 0)
    const lista = aqui.map((u) => `<button data-a="u${u.id}" class="unid">${NOME_UNIDADE[u.tipo]} <small>nv ${u.nivel} · ${u.andar === pr.andares ? 'teto' : u.andar + 'º'}</small></button>`).join('')
    const emComb = h.fase === FASE_COMBATE
    const esp = h.especiais.find((s) => s.predio === p), eu = h.jogadores[this.meuIndice]
    const linhaEsp = !esp ? '' : esp.tipo === E_BASE
      ? `<tr><td>Base</td><td>${barra(esp.vida, 'porta')} · ${esp.esquadroes}/${ESPECIAL.base.vivos} esquadrões${emComb ? ` · próximo ${Math.ceil(esp.prox)} s` : ''}</td></tr>`
      : `<tr><td>Hospital</td><td>${barra(esp.vida, 'porta')} · ${esp.parado ? '<b class="perigo">PARADO: zumbi dentro</b>' : 'pesquisando'}</td></tr>
         <tr><td>Cura</td><td>${barra(eu?.cura ?? 0)} ${eu?.curaPronta ? 'PRONTA' : pct(eu?.cura ?? 0)} (este: ${pct(esp.feito)})</td></tr>`
    // colonia: a horda ve sempre; o exercito so a que ja achou
    const col = h.colonias.find((c) => c.predio === p && (!exercito || c.vista))
    const linhaCol = !col ? '' : `<tr><td>${col.tipo === 0 ? 'Tumor' : 'Colônia'}</td><td>${barra(col.vida, 'porta')} · nv ${col.nivel}${col.filha ? ' · expansão' : ''}${!exercito ? (emComb ? ` · ${col.tipo === 0 ? '🧬' + COLONIA.leva[0] : 'leva'} em ${Math.ceil(col.prox)} s` : ` · a cada ${Math.round(col.cada)} s`) : ''}</td></tr>`
    const meuCol = col && !exercito && col.dono === this.meuIndice
    const botaoEvo = !meuCol ? '' : `<div class="linha"><button data-a="evo" ${!col.evoluir || (eu?.biomassa ?? 0) < col.evoluir ? 'disabled' : ''}>${col.evoluir ? `Evoluir para nv ${col.nivel + 1} 🧬${col.evoluir}` : 'Nível máximo'}</button></div>`
    const podeCol = !exercito && !col && !esp && pr.portas.length
    const botoesCol = botaoEvo + (!podeCol ? '' : `<div class="linha">${BOTAO_COLONIA
      .filter(([, , f]) => this.botoes.get(f)?.style.display !== 'none')
      .map(([t, a]) => `<button data-a="${a}" ${(eu?.biomassa ?? 0) < this.custoCol(t) ? 'disabled' : ''}>${COLONIA.nome[t]} 🧬${this.custoCol(t)}</button>`).join('')}</div>`)
    return `<div class="i-topo"><b>${col ? COLONIA.nome[col.tipo].toUpperCase() : esp ? ESPECIAL.nome[esp.tipo].toUpperCase() : 'PRÉDIO ' + p}</b> <span class="nivel">${pr.andares} ANDARES · ${pr.andares * 3} m</span><button data-a="x">✕</button></div>
      <div class="i-dados"><table>
        ${linhaEsp}${linhaCol}
        <tr><td>Porta</td><td>${portaHp > 0 ? barra(portaHp / HP.barricadaPorta, 'porta') + ' ' + portaHp : pr.portas.length ? 'aberta' : 'sem porta'}</td></tr>
        <tr><td>Em casa</td><td>${this.moradores ? this.moradores[p] : '—'} moradores</td></tr>
        <tr><td>Tropa</td><td>${ocup}/${lotacao} soldados</td></tr>
        ${patamares.length ? `<tr><td>Patamares</td><td>${patamares.join(', ')}</td></tr>` : ''}
      </table>
      ${esquemaPredio(pr.andares, this.corteNivel, aqui.map((u) => u.andar), patamares.map((x) => parseInt(x, 10)), portaHp > 0 ? portaHp / HP.barricadaPorta : -1, pr.portas.length > 0)}</div>
      ${lista ? `<div class="linha">${lista}</div>` : ''}
      <label>Ver por dentro: nível <b class="nv">${this.corteNivel}</b> <input type="range" min="0" max="${pr.andares}" value="${this.corteNivel}" class="corte"></label>
      ${exercito ? `<div class="linha">
        <button data-a="porta" ${portaHp >= HP.barricadaPorta ? 'disabled' : ''}>${portaHp > 0 ? 'Consertar porta' : 'Fortificar porta'} ${$(Math.ceil((CUSTO.barricadaPorta * Math.max(0, HP.barricadaPorta - portaHp)) / HP.barricadaPorta))}</button>
        <button data-a="patamar">Patamar ${Math.max(1, this.corteNivel)}º ${$(CUSTO.barricadaPatamar)}</button>
        ${emComb ? `<button data-a="resgate">Resgate no teto</button>` : ''}
        ${!esp && pr.portas.length ? `<button data-a="eb">Virar base ${$(ESPECIAL.custo[E_BASE])}</button><button data-a="eh">Virar hospital ${$(ESPECIAL.custo[E_HOSPITAL])}</button>` : ''}</div>` : botoesCol}`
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
    } else if (s?.k === 'armH') {
      if (a === 'detonarH') this.saida('detonarH', [s.id])
    } else if (s?.k === 'predio') {
      if (a === 'porta') this.saida('barricada', [s.p, -1])
      else if (a === 'patamar') this.saida('barricada', [s.p, Math.max(1, this.corteNivel)])
      else if (a === 'resgate') this.saida('resgate', [s.p])
      else if (a === 'eb' || a === 'eh') this.saida('especial', [s.p, a === 'eb' ? E_BASE : E_HOSPITAL])
      else if (a === 'evo') this.saida('evoluir', [s.p])
      else if (BOTAO_COLONIA.some(([, c]) => c === a)) this.saida('colonia', [s.p, BOTAO_COLONIA.find(([, c]) => c === a)![0]])
      else if (a.startsWith('u')) this.selecionar({ k: 'unidade', id: Number(a.slice(1)) })
    }
    if (this.jogo.hud) this.atualizarInspetor(this.jogo.hud)
  }

  private mostrarFim(h: Hud): void {
    const r = h.resultado!
    const eu = h.jogadores[this.meuIndice]
    const venci = eu && eu.time === r.vencedor
    const est = [0, 1, 2].map((k) => `<i class="${k < r.estrelas ? 'ganha' : ''}" style="--k:${k}">${icone('estrela')}</i>`).join('')
    this.fim = el('div', 'fim ' + (venci ? 'venceu' : 'perdeu'), `<div class="caixa">
      <div class="faixa"><h2>${venci ? 'VITÓRIA' : 'DERROTA'}</h2></div><p class="motivo">${r.motivo}</p>
      ${r.vencedor === TIME_EXERCITO ? `<div class="estrelas">${est}</div>` : ''}
      <table>
        <tr><td>Civis vivos</td><td>${(r.salvosPct * 100).toFixed(1)}% (meta ${pct(h.metaVivos || META)}${h.metaVivos ? '' : ' seguros'})</td></tr>
        <tr><td>Infectados</td><td>${(r.infectadosPct * 100).toFixed(1)}%</td></tr>
        <tr><td>Resgatados</td><td>${h.resgatados}</td></tr>
        <tr><td>Mortos por fogo amigo</td><td>${h.mortos}</td></tr>
        <tr><td>Zumbis abatidos</td><td>${h.zumbisMortos}</td></tr>
        <tr><td>Duração</td><td>${fmtTempo(h.segundos)}</td></tr>
      </table>
      <button data-a="sair">${icone('sair')} Menu</button></div>`)
    this.raiz.append(this.fim)
    ;(this.fim.querySelector('[data-a=sair]') as HTMLButtonElement).onclick = () => this.aoSair()
    void FASE_FIM
  }
}

/**
 * ESQUEMA do predio (so desenho, com o que o inspetor ja sabe): uma coluna de andares, a linha
 * do corte (slider "ver por dentro"), marcas da tropa por andar, patamares barricados e a porta
 * no pe (barra de vida, aberta ou sem porta). Nao le nada novo do nucleo.
 */
const ESQ_A = 96, ESQ_L = 30
function esquemaPredio(andares: number, corte: number, tropa: number[], patamares: number[], porta: number, temPorta: boolean): string {
  const n = Math.max(1, andares), h = (ESQ_A - 10) / (n + 1)
  const y = (k: number): number => ESQ_A - 8 - (k + 1) * h
  let faixas = ''
  // muitos andares: desenha um traco a cada `passo` para nao virar borrao
  const passo = n > 30 ? 5 : n > 15 ? 2 : 1
  for (let k = 0; k <= n; k += passo) faixas += `<path d="M4 ${y(k).toFixed(1)}H${ESQ_L - 4}"/>`
  const tr = [...new Set(tropa)].map((k) => `<rect x="${ESQ_L - 9}" y="${(y(Math.min(k, n)) - 1.5).toFixed(1)}" width="5" height="3" class="e-tropa"/>`).join('')
  const pt = patamares.map((k) => `<rect x="3" y="${(y(Math.min(k, n)) - 1).toFixed(1)}" width="${ESQ_L - 6}" height="2" class="e-patamar"/>`).join('')
  const pe = !temPorta ? '<rect x="11" y="89" width="8" height="5" class="e-sem"/>'
    : porta < 0 ? '<rect x="11" y="88" width="8" height="6" class="e-aberta"/>'
    : `<rect x="11" y="88" width="8" height="6" class="e-porta-f"/><rect x="11" y="${(94 - 6 * porta).toFixed(1)}" width="8" height="${(6 * porta).toFixed(1)}" class="e-porta"/>`
  return `<svg class="esquema" viewBox="0 0 ${ESQ_L} ${ESQ_A}" data-n="${n}" aria-hidden="true">
    <rect x="3" y="${y(n).toFixed(1)}" width="${ESQ_L - 6}" height="${(ESQ_A - 8 - y(n)).toFixed(1)}" class="e-casco"/>
    <g class="e-andar">${faixas}</g>
    <rect x="3" y="${y(Math.min(corte, n)).toFixed(1)}" width="${ESQ_L - 6}" height="${(ESQ_A - 8 - y(Math.min(corte, n))).toFixed(1)}" class="e-corte"/>
    ${pt}${tr}${pe}
    <path d="M0 ${y(Math.min(corte, n)).toFixed(1)}H${ESQ_L}" class="e-linha"/>
  </svg>`
}

/** o slider mexeu: so a linha e a area do corte andam (sem redesenhar o inspetor) */
function moverCorte(raiz: HTMLElement, corte: number): void {
  const svg = raiz.querySelector('.esquema') as SVGSVGElement | null
  if (!svg) return
  const n = Number(svg.dataset.n) || 1, h = (ESQ_A - 10) / (n + 1), yy = ESQ_A - 8 - (Math.min(corte, n) + 1) * h
  svg.querySelector('.e-linha')?.setAttribute('d', `M0 ${yy.toFixed(1)}H${ESQ_L}`)
  const r = svg.querySelector('.e-corte')
  r?.setAttribute('y', yy.toFixed(1)); r?.setAttribute('height', (ESQ_A - 8 - yy).toFixed(1))
}
