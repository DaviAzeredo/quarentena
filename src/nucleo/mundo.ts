import {
  C_ABRIGADO, C_CALMO, C_HOLD, C_PANICO, C_SALVO, CEL, DT, G_LIVRE, G_PORTAO, HP, INF, M_COMUM, MUTACOES,
  HP_PONTE, MAPA_MUITO_GRANDE, PASSOS_POR_S, RENDA, T_CIVIL, T_SOLDADO, T_VAZIO, T_ZUMBI, Z_CACANDO,
} from './constantes.ts'
import { Entidades } from './entidades.ts'
import { Grade } from './grade.ts'
import { HashEspacial } from './hash.ts'
import type { MapaCompacto } from './mapa.ts'
import { Rng, mistura } from './rng.ts'
import { CalculadorCampo } from './campo.ts'
import { CampoGrosso, GradeGrossa } from './grosso.ts'
import { Influencia, Setores } from './setores.ts'
import { ComandoHorda } from './comandoHorda.ts'
import { ComandoExercito } from './comandoExercito.ts'
import type { Interior } from './predios.ts'
import type { Borda } from './postos.ts'
import { EM_CASA, povoarPredios, totalMoradores } from './moradores.ts'
import { Memoria } from './aprendizado.ts'
import { Reconhecimento } from './reconhecimento.ts'

export const TIME_EXERCITO = 0
export const TIME_ZUMBI = 1

export interface JogadorCfg { time: number; humano: boolean }
export interface ConfigPartida {
  semente: number
  populacao: number
  jogadores: JogadorCfg[] // indice = id do jogador (dono)
  zumbisPorFoco?: number
  capacidade?: number
  /** a IA aprende o adversario durante a partida (padrao: sim) */
  aprender?: boolean
  /**
   * comandantes que planejam simulando o futuro: true (os dois, padrao), 'horda', 'exercito' ou false.
   * A/B de 8 sementes (Copacabana 60 mil, 15 min): horda +7% soldados derrubados; exercito -6%
   * infectados e -5% soldados perdidos, e em pares cada decisao "frente" poupou ~60 mordidas em 180 s.
   */
  comandante?: boolean | 'horda' | 'exercito'
}

export interface Jogador {
  id: number
  time: number
  humano: boolean
  pronto: boolean
  dinheiro: number
  biomassa: number
  recargas: Record<string, number> // passo do mundo em que libera
  melhorias: number[] // nivel de cada MELHORIA (0..3)
}

/** zona = -1: muro avulso (barra rua, sem zona) */
export interface Segmento { id: number; zona: number; dono: number; celulas: number[]; hp: number; hpMax: number; portao: boolean; rompido: boolean }
export interface Zona { id: number; dono: number; pts: number[]; celulas: number[]; segmentos: number[]; portoes: number; rompida: boolean; caida: boolean; zumbisDentro: number; area: number }
export interface Guarnicao {
  id: number; predio: number; andar: number; tipo: number; dono: number; pentes: number; municao: number; recarga: number; soldados: number[]; ativa: boolean
  // esquadrao movel (infantaria): predio = -1 quando esta na rua
  movel: boolean; modo: number; dx: number; dy: number; ax: number; ay: number
  campo: Uint16Array | null; campoCel: number; calmo: number; ameaca: number; zx: number; zy: number
  /** 1..4; quanto ja custou (reembolso); ordem de fogo do morteiro (tiros restantes no ponto); versao da grade do campo */
  nivel: number; investido: number; fogo: number; fx: number; fy: number; campoVer: number
  /** soldados quando foi criada (reembolso proporcional aos vivos) */
  cheio: number
  /** 0 posta na rua (patrulha), 1 posta num predio (defende e retoma); passo da proxima patrulha */
  origem: number; proxPatrulha: number
  /** esquadrao entrou num predio para limpar (caca andar por andar e sai) */
  limpar: number
  /** passo em que a limpeza comecou: andar visto vazio antes disso nao conta (zumbi anda entre andares) */
  limpaDesde: number
  /** estatistica (fora da assinatura): limpezas abandonadas ao achar mais zumbis que soldados */
  abortos: number
  /** estatistica (fora da assinatura): limpezas de predio comecadas */
  limpezas: number
  /** o movimento atual e da patrulha (chega a 12 m), nao ordem do jogador (6 m) */
  patrulha: number
  /** progresso do movimento: menor distancia ao destino e o passo em que ela melhorou */
  dMelhor: number; tMelhor: number
  /** estatistica (fora da assinatura): tiros dados e zumbis abatidos pela guarnicao */
  tiros: number; abates: number
  /** sinalizadores do kit do esquadrao (repoe na zona); indo a zona repor municao; escoltando civis ate a zona */
  sinais: number; reabastecer: number; escolta: number
  /** postura noturna aprendida em teste: braco, passo do fim da tentativa (0 = nenhuma), abates e soldados no inicio */
  postura: number; posturaAte: number; posturaAbates: number; posturaN: number
  /** posto fixo: ponto da borda do teto onde a tripulacao fica e atira, e a frente (normal para fora) */
  borda?: Borda
}
export interface Hold { id: number; dono: number; x: number; y: number; rExt: number; rInt: number }
export interface Corredor { id: number; dono: number; pts: number[] }
export interface Foco { x: number; y: number; dono: number; oculto: boolean }
export interface Marca { x: number; y: number; dono: number; ate: number }
export interface Grito { x: number; y: number; dono: number; ate: number; raio: number; campo: Uint16Array }
export interface Granada { x: number; y: number; t: number; dano: number; raio: number; dono: number; estrutura: number; de?: Guarnicao }
/** armadilha na rua; `cargas`: espinhos = vida restante, minas = minas vivas, C4 = 1 ate detonar */
export interface Armadilha { id: number; tipo: number; dono: number; x: number; y: number; celulas: number[]; cargas: number; minas: number[]; ativa: boolean }
/** luz a noite: holofote (ate = -1) ou sinalizador */
export interface Luz { x: number; y: number; r: number; ate: number; dono: number }
export interface Bombardeio { ax: number; ay: number; bx: number; by: number; t: number; dono: number; impactos: number }
export interface Aeronave {
  id: number; tipo: 'heli' | 'resgate' | 'drone'; dono: number
  x: number; y: number; z: number; ang: number
  alvoX: number; alvoY: number; predio: number
  fase: number // heli: 0 indo, 1 orbitando, 2 saindo, 3 fora, 4 voltando; resgate: 0 indo, 1 pousado, 2 indo a zona segura, 3 saindo
  t: number; municao: number; cargas: number; embarcados: number
  /** resgate: zona segura de destino, civis a bordo e vida de cada soldado a bordo */
  zona?: number; civis?: number; sold?: number[]
}

export const FASE_PREP = 0
export const FASE_COMBATE = 1
export const FASE_FIM = 2

export interface Resultado { vencedor: number; motivo: string; estrelas: number; salvosPct: number; infectadosPct: number }

/** Passabilidade por tipo de celula: [livre, predio, agua, muro, portao] */
export const PASSA_ZUMBI = Uint8Array.from([1, 0, 0, 0, 0])
/** civil atravessa muro (o povo e puxado para dentro pela muralha); zumbi nao */
export const PASSA_CIVIL = Uint8Array.from([1, 0, 0, 1, 1])

export class Mundo {
  readonly cfg: ConfigPartida
  readonly rng: Rng
  readonly grade: Grade
  readonly e: Entidades
  readonly hash: HashEspacial // zumbis da rua
  readonly hashAlvo: HashEspacial // civis e soldados da rua
  readonly celDe: Int32Array
  readonly calc: CalculadorCampo
  // campos
  // no mapa muito grande estes tres ficam vazios: valem cgPerigo, cgAlvo e cgAtrator (grade grossa de
  // 6 m); quem le usa perigoEm/alvoEm/atratorEm e descer/subir de campos.ts
  readonly perigo: Uint16Array
  readonly alvoZ: Uint16Array
  readonly atrator: Uint16Array
  /** mapa muito grande: grade grossa (blocos de 2x2 com a topologia da fina) e os campos nela */
  readonly grossa: GradeGrossa | null
  readonly cgPerigo: CampoGrosso | null
  readonly cgAlvo: CampoGrosso | null
  readonly cgAtrator: CampoGrosso | null
  /** comandantes (planejam no jogo de guerra por setores de 96 m) */
  readonly setores: Setores | null
  readonly cmdHorda: ComandoHorda | null
  readonly cmdExercito: ComandoExercito | null
  readonly seguranca: Uint16Array
  /** barulho de tiro: a horda sem alvo a vista converge (ate ~120 m da tropa que atirou) */
  readonly ruido: Uint16Array
  temRuido = false
  ruidoAte = 0
  /** celulas de onde se atirou desde o ultimo calculo do ruido */
  ruidoFontes: number[] = []
  /** caminho ate as portas das colonias de estaladores (o estalador empacava na quina andando em reta) */
  readonly colonias: Uint16Array
  temColonias = false
  passoColonias = -1000
  assinaturaColonias = 0
  /** passo da ultima patrulha (BFS do mapa): uma por passo, para nao somar picos */
  ultimaPatrulha = -1
  /** baiacus na rua no passo anterior (a horda sem alvo segue o mais perto) */
  readonly baiacus = new Int32Array(64)
  nBaiacus = 0
  /** mascara do perigo: so expande perto de civil ou soldado (blocos de 8x8 celulas); INF = fora */
  readonly mascaraPerigo: Uint16Array
  /** mapa muito grande (mais de 3 milhoes de celulas): o atrator so expande perto da horda (criada sob demanda) */
  mascaraAtrator: Uint16Array | null = null
  /** mapa muito grande: os campos de caminho dos esquadroes saem de um conjunto fixo (13 MB cada) */
  readonly camposEsquadrao: { buf: Uint16Array; gu: Guarnicao | null; usado: number }[] = []
  blocosAtrator: Uint8Array | null = null
  readonly blocosPerigo: Uint8Array
  temSeguranca = false
  temAtrator = false
  versaoSeguranca = -1
  versaoAtrator = -1
  /** passo em que o surto comecou (evolucao natural conta dai) */
  passoSurto = 0
  passoAtrator = -1000
  // fontes reutilizaveis
  readonly fontes: Int32Array
  readonly iniciais: Uint16Array
  // estado de jogo
  tick = 0 // tick do lockstep
  passo = 0 // passo do mundo
  fase = FASE_PREP
  velocidade = 2 // em meios: 0 pausa, 1 = 0.5x, 2 = 1x, 4 = 2x, 8 = 4x
  acumulador = 0
  jogadores: Jogador[] = []
  zonas: Zona[] = []
  segmentos: Segmento[] = []
  guarnicoes: Guarnicao[] = []
  holds: Hold[] = []
  corredores: Corredor[] = []
  focos: Foco[] = []
  marcas: Marca[] = []
  gritos: Grito[] = []
  granadas: Granada[] = []
  bombardeios: Bombardeio[] = []
  aeronaves: Aeronave[] = []
  armadilhas: Armadilha[] = []
  luzes: Luz[] = []
  /** celula -> indice em armadilhas (-1): o zumbi so consulta a propria celula */
  readonly armDe: Int16Array
  /** vida de cada ponte do mapa; 0 = caiu */
  readonly ponteHp: Float32Array
  proxId = 1
  // predios
  readonly interiores: (Interior | null)[]
  readonly portaHp: Int16Array
  readonly patamar: Map<number, Int16Array> = new Map()
  readonly ocCiv: Int32Array
  readonly ocSold: Int32Array
  readonly ocZumb: Int32Array
  readonly ocInicio: Int32Array
  /** o que o exercito sabe de cada andar (soldado no andar ou drone); as decisoes da tropa leem isto, nao ocZumb */
  readonly rec: Reconhecimento
  ocItens: Int32Array
  private ocPos: Int32Array | null = null
  readonly guarnicaoDe: Int32Array // predio -> nº de soldados guarnecendo
  /** moradores em casa (nao sao entidades), quantos decidiram fugir, alarme e evacuacao por predio */
  readonly moradores: Int32Array
  readonly fugindo: Int32Array
  readonly alarmado: Uint8Array
  readonly evacuando: Uint8Array
  /** porta trancada por quem ficou em casa (a horda arromba na rua) */
  readonly trancaHp: Int16Array
  // estatisticas
  civisIniciais = 0
  infectados = 0
  mortosColateral = 0
  resgatados = 0
  zumbisMortos = 0
  soldadosPerdidos = 0
  /** infeccoes por mutacao de quem mordeu (estatistica, fora da assinatura) */
  infPor = [0, 0, 0, 0]
  /** memoria do adversario (aprendizado na partida); null = ninguem aprende */
  readonly mem: Memoria | null
  nCivis = 0
  nZumbis = 0
  nSoldados = 0
  zumbisIniciados = false
  resultado: Resultado | null = null
  versaoEstruturas = 0
  // nao entram na assinatura
  eventos: number[] = [] // [tipo, ...] ver render
  mensagens: { j: number; txt: string }[] = []
  densidade: Int32Array | null = null
  densidadePasso = -1

  constructor(mapa: MapaCompacto, cfg: ConfigPartida) {
    this.cfg = cfg
    this.rng = new Rng(cfg.semente)
    this.grade = new Grade(mapa)
    const nCel = this.grade.W * this.grade.H
    const cap = cfg.capacidade ?? Math.max(4000, Math.ceil(cfg.populacao * 1.06) + 2000)
    this.e = new Entidades(cap)
    this.hash = new HashEspacial(nCel, cap)
    this.hashAlvo = new HashEspacial(nCel, cap)
    this.celDe = new Int32Array(cap).fill(-1)
    this.calc = new CalculadorCampo(this.grade.W, this.grade.H)
    const grosso = nCel > MAPA_MUITO_GRANDE
    this.perigo = new Uint16Array(grosso ? 1 : nCel).fill(INF)
    this.alvoZ = new Uint16Array(grosso ? 1 : nCel).fill(INF)
    this.atrator = new Uint16Array(grosso ? 1 : nCel).fill(INF)
    // comandante da horda sem jogador zumbi humano; do exercito quando o exercito e da IA
    const cmd = cfg.comandante ?? true
    const cmdH = (cmd === true || cmd === 'horda') && !cfg.jogadores.some((j) => j.time === TIME_ZUMBI && j.humano)
    const cmdE = (cmd === true || cmd === 'exercito') && cfg.jogadores.some((j) => j.time === TIME_EXERCITO && !j.humano)
    if (grosso || cmdH || cmdE) {
      this.grossa = new GradeGrossa(this.grade.W, this.grade.H)
      this.grossa.construir(this.grade.tipo, PASSA_ZUMBI, this.grade.versao)
      this.grade.mudancas = []
    } else this.grossa = null
    if (grosso) { const gg = this.grossa!; this.cgPerigo = new CampoGrosso(gg); this.cgAlvo = new CampoGrosso(gg); this.cgAtrator = new CampoGrosso(gg) }
    else { this.cgPerigo = null; this.cgAlvo = null; this.cgAtrator = null }
    this.seguranca = new Uint16Array(nCel).fill(INF)
    this.ruido = new Uint16Array(nCel).fill(INF)
    this.colonias = new Uint16Array(nCel).fill(INF)
    this.mascaraPerigo = new Uint16Array(nCel).fill(INF)
    this.blocosPerigo = new Uint8Array(Math.ceil(this.grade.W / 8) * Math.ceil(this.grade.H / 8))
    this.fontes = new Int32Array(Math.max(cap, nCel))
    this.iniciais = new Uint16Array(Math.max(cap, nCel))
    const nP = this.grade.predios.length
    this.interiores = new Array(nP).fill(null)
    this.portaHp = new Int16Array(nP)
    this.ocCiv = new Int32Array(nP); this.ocSold = new Int32Array(nP); this.ocZumb = new Int32Array(nP)
    this.ocInicio = new Int32Array(nP + 1)
    this.rec = new Reconhecimento(this.grade.predios)
    this.ocItens = new Int32Array(1024)
    this.guarnicaoDe = new Int32Array(nP)
    this.moradores = new Int32Array(nP); this.fugindo = new Int32Array(nP)
    this.alarmado = new Uint8Array(nP); this.evacuando = new Uint8Array(nP); this.trancaHp = new Int16Array(nP)
    this.armDe = new Int16Array(nCel).fill(-1)
    this.ponteHp = new Float32Array(this.grade.nPontes).fill(HP_PONTE)

    cfg.jogadores.forEach((j, id) => this.jogadores.push({
      id, time: j.time, humano: j.humano, pronto: !j.humano,
      dinheiro: j.time === TIME_EXERCITO ? 12000 : 0, biomassa: j.time === TIME_ZUMBI ? 40 : 0, recargas: {}, melhorias: [0, 0, 0, 0, 0],
    }))
    // a horda aprende sem jogador zumbi humano; o exercito, quando e da IA
    const ap = cfg.aprender !== false
    const horda = ap && !this.jogadores.some((j) => j.time === TIME_ZUMBI && j.humano)
    const exercito = ap && this.jogadores.some((j) => j.time === TIME_EXERCITO && !j.humano)
    this.mem = horda || exercito ? new Memoria(this, horda, exercito) : null
    if (cmdH || cmdE) { this.setores = new Setores(this.grossa!); this.setores.construir(this.grade) } else this.setores = null
    this.cmdHorda = cmdH ? new ComandoHorda(this, this.setores!, new Influencia(this.setores!.n)) : null
    this.cmdExercito = cmdE ? new ComandoExercito(this, this.setores!, new Influencia(this.setores!.n), this.jogadores.findIndex((j) => j.time === TIME_EXERCITO && !j.humano)) : null
    this.povoar(cfg.populacao)
    // focos do mapa: dos zumbis da IA (visiveis) ate um jogador zumbi escolher os seus
    for (let k = 0; k + 1 < mapa.focos.length; k += 2) this.focos.push({ x: mapa.focos[k], y: mapa.focos[k + 1], dono: -1, oculto: false })
  }

  // ---------- utilidades ----------
  get W(): number { return this.grade.W }
  get H(): number { return this.grade.H }
  segundos(): number { return this.passo / PASSOS_POR_S }
  emPassos(s: number): number { return Math.round(s * PASSOS_POR_S) }
  novoId(): number { return this.proxId++ }
  msg(j: number, txt: string): void { this.mensagens.push({ j, txt }) }
  timeDe(j: number): number { return this.jogadores[j]?.time ?? -1 }

  /** deslocamento fixo por entidade: espalha a multidao dentro da celula */
  jitter(i: number): number { return (((mistura(i * 2654435761) & 1023) / 1023) - 0.5) * 1.6 }

  private povoar(n: number): void {
    const g = this.grade, W = g.W
    // calcadas: celulas livres vizinhas de predio, com peso pela area do predio
    const calcadas: number[] = []
    for (let c = 0; c < g.tipo.length; c++) {
      if (g.tipo[c] !== G_LIVRE) continue
      const x = c % W, y = (c - x) / W
      let perto = false
      for (let dy = -1; dy <= 1 && !perto; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy
        if (nx >= 0 && ny >= 0 && nx < W && ny < g.H && g.tipo[ny * W + nx] === 1) { perto = true; break }
      }
      calcadas.push(c)
      if (perto) { calcadas.push(c); calcadas.push(c) }
    }
    // a maioria comeca em casa (moradores por predio); o resto na rua
    const emCasa = Math.round(n * EM_CASA)
    povoarPredios(this, emCasa)
    const naRua = n - totalMoradores(this)
    if (!calcadas.length) { this.civisIniciais = totalMoradores(this); return }
    for (let k = 0; k < naRua; k++) {
      const c = calcadas[this.rng.i(calcadas.length)]
      const i = this.e.criar(T_CIVIL, g.centroX(c) + this.rng.entre(-1.4, 1.4), g.centroY(c) + this.rng.entre(-1.4, 1.4))
      if (i < 0) break
      this.e.estado[i] = C_CALMO
      this.e.folego[i] = 255
    }
    this.civisIniciais = this.e.vivos + totalMoradores(this)
  }

  /** celula livre mais proxima (busca em espiral) que satisfaz o filtro */
  celulaLivrePerto(x: number, y: number, ok: (c: number) => boolean, raioMax = 40): number {
    const g = this.grade, c0 = g.cel(x, y), cx = c0 % g.W, cy = (c0 - cx) / g.W
    for (let r = 0; r <= raioMax; r++) {
      let melhor = -1, dm = Infinity
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(dx < 0 ? -dx : dx, dy < 0 ? -dy : dy) !== r) continue
        const nx = cx + dx, ny = cy + dy
        if (nx < 0 || ny < 0 || nx >= g.W || ny >= g.H) continue
        const c = ny * g.W + nx
        if (!ok(c)) continue
        const d = dx * dx + dy * dy
        if (d < dm) { dm = d; melhor = c }
      }
      if (melhor >= 0) return melhor
    }
    return -1
  }

  criarZumbi(x: number, y: number, dono: number, sub = M_COMUM): number {
    const i = this.e.criar(T_ZUMBI, x, y)
    if (i < 0) return -1
    this.e.sub[i] = sub; this.e.dono[i] = dono; this.e.hp[i] = MUTACOES[sub].hp; this.e.estado[i] = Z_CACANDO
    return i
  }

  /** mordida que pegou (estatistica por mutacao de quem mordeu; a memoria aprende a eficacia do tipo) */
  mordeu(sub: number): void { this.infPor[sub]++; if (this.mem) this.mem.mordeu(sub) }

  /** civil vira zumbi no mesmo passo (1:1). Soldado tambem. */
  infectar(i: number, dono: number): void {
    const e = this.e
    if (e.tipo[i] === T_CIVIL) { this.infectados++; this.nCivis--; }
    else if (e.tipo[i] === T_SOLDADO) { this.soldadosPerdidos++; this.nSoldados--; this.tirarDaGuarnicao(i); if (this.mem) this.mem.perdaS(e.x[i], e.y[i]) }
    else return
    if (this.mem) this.mem.mordida(e.x[i], e.y[i])
    e.tipo[i] = T_ZUMBI; e.sub[i] = M_COMUM; e.hp[i] = MUTACOES[M_COMUM].hp; e.estado[i] = Z_CACANDO
    e.dono[i] = dono; e.timer[i] = 2; e.alvo[i] = -1; e.mira[i] = -1; e.vx[i] = 0; e.vy[i] = 0
    this.nZumbis++
    const jd = this.jogadores[dono]
    if (jd && jd.time === TIME_ZUMBI) jd.biomassa += 1
    this.eventos.push(3, e.x[i], e.y[i], e.z[i])
  }

  tirarDaGuarnicao(i: number): void {
    const gid = this.e.alvo[i]
    const gu = this.guarnicoes.find((g) => g.id === gid)
    if (!gu) return
    const k = gu.soldados.indexOf(i)
    if (k >= 0) gu.soldados.splice(k, 1)
    if (!gu.movel && gu.predio >= 0) this.guarnicaoDe[gu.predio] = Math.max(0, this.guarnicaoDe[gu.predio] - 1)
    if (!gu.soldados.length) { gu.ativa = false; this.versaoEstruturas++ }
  }

  /** morte (tiro, bomba). Credita o abate ao dono do tiro. */
  matar(i: number, dono: number): void {
    const e = this.e, t = e.tipo[i]
    if (t === T_VAZIO) return
    if (t === T_ZUMBI) { this.zumbisMortos++; this.nZumbis--; const j = this.jogadores[dono]; if (j && j.time === TIME_EXERCITO) j.dinheiro += RENDA.porAbate; if (this.mem) this.mem.morteZ(e.x[i], e.y[i], e.sub[i]) }
    else if (t === T_CIVIL) { this.mortosColateral++; this.nCivis-- }
    else if (t === T_SOLDADO) { this.soldadosPerdidos++; this.nSoldados--; this.tirarDaGuarnicao(i); if (this.mem) this.mem.perdaS(e.x[i], e.y[i]) }
    if (e.camada[i] >= 0 && e.degrau[i] > 0) {
      const it = this.interiores[e.camada[i]]
      if (it) it.liberarDegrau(e.andar[i], e.degrau[i])
    }
    e.remover(i)
  }

  ferir(i: number, dano: number, dono: number): void {
    const e = this.e
    if (e.tipo[i] === T_CIVIL) { this.matar(i, dono); return }
    const hp = e.hp[i] - dano
    if (hp <= 0) this.matar(i, dono)
    else e.hp[i] = hp
  }

  /**
   * Move na rua com deslizamento em parede. dx,dy = direcao desejada (qualquer norma).
   * passa = tabela por tipo de celula.
   */
  mover(i: number, dx: number, dy: number, vel: number, passa: Uint8Array): void {
    const e = this.e
    const l = Math.sqrt(dx * dx + dy * dy)
    if (l < 1e-6) { e.vx[i] = 0; e.vy[i] = 0; return }
    const vx = (dx / l) * vel, vy = (dy / l) * vel
    e.vx[i] = vx; e.vy[i] = vy
    this.integrar(i, passa)
  }

  /** aplica a velocidade guardada com colisao */
  integrar(i: number, passa: Uint8Array): void {
    const e = this.e, g = this.grade
    const x = e.x[i], y = e.y[i]
    let nx = x + e.vx[i] * DT, ny = y + e.vy[i] * DT
    const maxX = g.W * CEL - 0.01, maxY = g.H * CEL - 0.01
    if (nx < 0.01) nx = 0.01; else if (nx > maxX) nx = maxX
    if (ny < 0.01) ny = 0.01; else if (ny > maxY) ny = maxY
    if (passa[g.tipo[g.cel(nx, ny)]]) { e.x[i] = nx; e.y[i] = ny; return }
    if (passa[g.tipo[g.cel(nx, y)]]) { e.x[i] = nx; e.vy[i] = 0; return }
    if (passa[g.tipo[g.cel(x, ny)]]) { e.y[i] = ny; e.vx[i] = 0; return }
    e.vx[i] = -e.vx[i] * 0.5; e.vy[i] = -e.vy[i] * 0.5
  }

  /** passo em direcao ao centro (com jitter) da celula n */
  moverParaCelula(i: number, n: number, vel: number, passa: Uint8Array): void {
    const g = this.grade, j = this.jitter(i), j2 = this.jitter(i + 7919)
    this.mover(i, g.centroX(n) + j - this.e.x[i], g.centroY(n) + j2 - this.e.y[i], vel, passa)
  }

  ehPortaoOuLivre(c: number): boolean { const t = this.grade.tipo[c]; return t === G_LIVRE || t === G_PORTAO }

  contarPopulacao(): void {
    const e = this.e
    let c = 0, z = 0, s = 0
    for (let i = 0; i < e.hi; i++) { const t = e.tipo[i]; if (t === T_CIVIL) c++; else if (t === T_ZUMBI) z++; else if (t === T_SOLDADO) s++ }
    // quem esta a bordo do resgate (indo para a zona) segue vivo
    for (const a of this.aeronaves) if (a.tipo === 'resgate') { c += a.civis ?? 0; s += a.sold?.length ?? 0 }
    this.nCivis = c + totalMoradores(this); this.nZumbis = z; this.nSoldados = s
  }

  /** ocupacao dos predios + lista por predio (ordenacao por contagem) */
  contarOcupacao(): void {
    const e = this.e, nP = this.interiores.length
    this.ocCiv.fill(0); this.ocSold.fill(0); this.ocZumb.fill(0)
    const ini = this.ocInicio
    ini.fill(0)
    let dentro = 0
    for (let i = 0; i < e.hi; i++) {
      const b = e.camada[i]
      if (b < 0 || e.tipo[i] === T_VAZIO) continue
      ini[b + 1]++; dentro++
      const t = e.tipo[i]
      if (t === T_CIVIL) this.ocCiv[b]++; else if (t === T_SOLDADO) this.ocSold[b]++; else this.ocZumb[b]++
    }
    for (let b = 1; b <= nP; b++) ini[b] += ini[b - 1]
    if (this.ocItens.length < dentro) this.ocItens = new Int32Array(dentro * 2)
    if (!this.ocPos || this.ocPos.length < nP) this.ocPos = new Int32Array(nP)
    const pos = this.ocPos
    pos.set(ini.subarray(0, nP))
    for (let i = 0; i < e.hi; i++) { const b = e.camada[i]; if (b >= 0 && e.tipo[i] !== T_VAZIO) this.ocItens[pos[b]++] = i }
  }

  /** zumbis da rua por bloco de 4x4 celulas (12 m): mira de helicoptero e IA */
  densidadeZumbis(): Int32Array {
    const bw = Math.ceil(this.W / 4), bh = Math.ceil(this.H / 4)
    if (!this.densidade) this.densidade = new Int32Array(bw * bh)
    if (this.densidadePasso === this.passo) return this.densidade
    const d = this.densidade, e = this.e, W = this.W
    d.fill(0)
    for (let i = 0; i < e.hi; i++) {
      if (e.tipo[i] !== T_ZUMBI || e.camada[i] >= 0) continue
      const c = this.celDe[i]
      if (c < 0) continue
      const cx = c % W, cy = (c - cx) / W
      d[(cy >> 2) * bw + (cx >> 2)]++
    }
    this.densidadePasso = this.passo
    return d
  }

  estadoCivilSeguro(i: number): boolean {
    const s = this.e.estado[i]
    return s === C_SALVO || s === C_ABRIGADO || s === C_HOLD
  }

  /** usado pelos testes e pela IA */
  contarCivis(): { calmos: number; panico: number; salvos: number; abrigados: number } {
    const e = this.e
    let calmos = 0, panico = 0, salvos = 0, abrigados = 0
    for (let i = 0; i < e.hi; i++) {
      if (e.tipo[i] !== T_CIVIL) continue
      const s = e.estado[i]
      if (s === C_CALMO) calmos++; else if (s === C_PANICO) panico++; else if (s === C_SALVO || s === C_HOLD) salvos++; else abrigados++
    }
    return { calmos, panico, salvos, abrigados }
  }

  hpSegmento(): number { return HP.muroSegmento }

  /** soldados que cabem no predio: area util (todas as lajes) / 12 m2, entre 8 e 160 */
  lotacao(p: number): number {
    const pr = this.grade.predios[p]
    return Math.max(8, Math.min(160, Math.floor((pr.area * (pr.andares + 1)) / 12)))
  }
}
