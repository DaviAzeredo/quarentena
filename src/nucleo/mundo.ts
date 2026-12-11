import { nivelLiberado } from './liberacao.ts'
import { acharSetor, noSetor, type Setor } from './setor.ts'
import type { EstadoDoutrina } from './doutrina.ts'
import { bonusMordida, type EstadoExtracao } from './extracao.ts'
import { fatorGanho } from './economia.ts'
import { ARV_H, H_VORACIDADE, R1A1, ARV } from './arvore.ts'

/** 6 direcoes a cada 60 graus e mais 6 deslocadas 30 graus (x, y): focos do anel do Surto Curto */
const DIR_ANEL = [1, 0, 0.5, 0.866, -0.5, 0.866, -1, 0, -0.5, -0.866, 0.5, -0.866, 0.866, 0.5, 0, 1, -0.866, 0.5, -0.866, -0.5, 0, -1, 0.866, -0.5]
import {
  C_ABRIGADO, C_CALMO, C_HOLD, C_PANICO, C_SALVO, CEL, DT, G_LIVRE, G_PORTAO, HP, INF, M_COMUM, MUTACOES,
  ATRATOR_GROSSO, HP_PONTE, MAPA_MUITO_GRANDE, PASSOS_POR_S, RENDA, T_CIVIL, T_SOLDADO, T_VAZIO, T_ZUMBI, Z_CACANDO,
  N_MUTACOES, ESTOURO, M_PUSTULENTO, CICLO,
} from './constantes.ts'
import { Entidades } from './entidades.ts'
import { Grade } from './grade.ts'
import { HashEspacial } from './hash.ts'
import type { MapaCompacto } from './mapa.ts'
import { Rng, mistura } from './rng.ts'
import { CalculadorCampo, CampoJanela, Toque } from './campo.ts'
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

export interface JogadorCfg {
  time: number
  humano: boolean
  /** maior nivel que o perfil deste jogador liberou no lado dele (1..5; ausente = tudo aberto). liberacao.ts */
  liberado?: number
}
export interface ConfigPartida {
  semente: number
  populacao: number
  jogadores: JogadorCfg[] // indice = id do jogador (dono)
  zumbisPorFoco?: number
  capacidade?: number
  /** partida com arvore: o exercito humano comeca com o kit enxuto e libera o resto pela arvore (padrao: nao) */
  arvore?: boolean
  /** a IA aprende o adversario durante a partida (padrao: sim) */
  aprender?: boolean
  /**
   * comandantes que planejam simulando o futuro: true (os dois, padrao), 'horda', 'exercito' ou false.
   * A/B de 8 sementes (Copacabana 60 mil, 15 min): horda +7% soldados derrubados; exercito -6%
   * infectados e -5% soldados perdidos, e em pares cada decisao "frente" poupou ~60 mordidas em 180 s.
   */
  comandante?: boolean | 'horda' | 'exercito'
  /** biomassa inicial da horda (padrao 40; o tutorial da mais para testar os poderes) */
  biomassa?: number
  /**
   * tutorial da horda: a defesa da IA fica nos postos (sem helicoptero, bombardeio nem esquadrao de
   * reforco) e a horda zerada renasce nos focos em vez de encerrar a partida (era fim aos ~60 s em 30 de 32 focos)
   */
  tutorial?: boolean
  /** SP da arvore nesta partida (o nivel decide: 10 no 1, 30 no 5; padrao SP_MAX) */
  sp?: number
  /** limite da partida em segundos (o nivel decide; padrao 7200) */
  duracaoS?: number
  /**
   * fim por tempo nos niveis: o exercito vence com pelo menos esta fracao dos civis vivos (o nivel
   * calibra pela partida IA contra IA, ferramentas/niveis.ts). Sem ela vale a regra das 2 h (75% seguros).
   */
  metaVivos?: number
  /**
   * Surto Curto (setor.ts): raio do setor (m) que recebe civis e focos; o resto do mapa fica vazio.
   * Ausente = mapa inteiro.
   */
  setor?: number
  /** preparacao com relogio (s): o combate comeca sozinho ao fim, mesmo sem todos no PRONTO */
  prepS?: number
  /** escala do ciclo de dia e noite (1 = 10 min de dia e 7 de noite; o Surto Curto condensa) */
  ciclo?: number
  /** Operacao Extracao no fim (nivel 5; extracao.ts) */
  extracao?: boolean
  /** fator da renda do exercito (por segundo e por abate) e da biomassa por segundo da horda */
  renda?: number
  /** dinheiro inicial do exercito (padrao 12000) */
  dinheiro?: number
}

export interface Jogador {
  id: number
  time: number
  humano: boolean
  pronto: boolean
  /** com a arvore pre-missao aberta (Surto Curto: o relogio da preparacao espera) */
  naArvore: boolean
  dinheiro: number
  biomassa: number
  recargas: Record<string, number> // passo do mundo em que libera
  melhorias: number[] // nivel de cada MELHORIA (0..3)
  /** arvore pre-missao (no -> 0/1; Ramo 3: cargas compradas) e cargas ja gastas por habilidade */
  arvore: Uint8Array
  cargasUsadas: Uint8Array
  /** passa pelos portoes da arvore sem SP (IA de defesa, testes): sem as passivas */
  livre: boolean
  /** pesquisa da cura (0..1, soma dos hospitais vivos) e se ja terminou (fica para sempre) */
  cura: number
  curaPronta: boolean
  /** mutacoes feitas (o tutorial le) */
  mutacoes: number
  /** nivel do perfil (1..5): ferramenta de nivel maior fica trancada (liberacao.ts) */
  liberado: number
}

/** zona = -1: muro avulso (barra rua, sem zona) */
export interface Segmento { id: number; zona: number; dono: number; celulas: number[]; hp: number; hpMax: number; portao: boolean; rompido: boolean }
export interface Zona { id: number; dono: number; pts: number[]; celulas: number[]; segmentos: number[]; portoes: number; rompida: boolean; caida: boolean; zumbisDentro: number; area: number }
export interface Guarnicao {
  id: number; predio: number; andar: number; tipo: number; dono: number; pentes: number; municao: number; recarga: number; soldados: number[]; ativa: boolean
  // esquadrao movel (infantaria): predio = -1 quando esta na rua
  movel: boolean; modo: number; dx: number; dy: number; ax: number; ay: number
  /** campo de caminho ate a ancora, recortado na janela que o BFS alcancou; campoLim = limite usado */
  /** blindado (Ramo 3): um veiculo, metralhadora da torreta, nunca entra em predio */
  apc?: boolean
  /** paraquedistas (Ramo 3): pelotao de elite que so caca (OPS.para) */
  elite?: boolean
  campo: CampoJanela | null; campoLim?: number; folga?: number; campoCel: number; calmo: number; ameaca: number; zx: number; zy: number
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
/** area de poder da horda com prazo (frenesi, nevoa) */
export interface AreaHorda { x: number; y: number; r: number; dono: number; ate: number }
/** predio infestado pela horda: solta zumbis na porta a cada PODERES.ninho.cada s */
export interface Ninho { predio: number; dono: number; prox: number }
/**
 * colonia da horda num predio (colonias.ts): `tipo` = mutacao que gera; `filha` = veio da Expansao
 * (nao conta no teto do jogador); `pago` = biomassa devolvida se a arvore tirar o no; `vista` = o
 * exercito ja achou (colonia de estaladores comeca escondida)
 */
/** colonia da horda; tipo 0 = tumor (biomassa); nivel 1..3 (Evoluir) */
export interface Colonia { id: number; predio: number; tipo: number; dono: number; prox: number; expande: number; filha: boolean; pago: number; vista: boolean; nivel: number }
/** armadilha da horda na rua (AH_CASULO, AH_BOLSA, AH_BILE); `ate` so na bile; `vista` = o exercito ve */
/** `arma` = passo em que arma (-1: posta na preparacao, arma ARMADILHA_H.arma s depois do surto) */
export interface ArmadilhaH { id: number; tipo: number; dono: number; x: number; y: number; ate: number; vista: boolean; pago: number; arma: number }
export interface Grito { x: number; y: number; dono: number; ate: number; raio: number; campo: Uint16Array }
export interface Navio { id: number; dono: number; x: number; y: number; prox: number; tiros: number }
/** predio especial: base (gera esquadrao) ou hospital (pesquisa a cura); `feito` = parte da cura que este hospital ja fez */
export interface Especial { id: number; predio: number; tipo: number; dono: number; prox: number; feito: number; parado: boolean; esquadroes: number[] }
export interface Granada { x: number; y: number; t: number; dano: number; raio: number; dono: number; estrutura: number; de?: Guarnicao }
/** armadilha na rua; `cargas`: espinhos = vida restante, minas = minas vivas, C4 = 1 ate detonar */
export interface Armadilha { id: number; tipo: number; dono: number; x: number; y: number; celulas: number[]; cargas: number; minas: number[]; ativa: boolean }
/** luz a noite: holofote (ate = -1) ou sinalizador */
export interface Luz { x: number; y: number; r: number; ate: number; dono: number }
export interface Bombardeio { ax: number; ay: number; bx: number; by: number; t: number; dono: number; impactos: number; pesado?: boolean }
/** linha de fogo: celulas (eram rua livre) e o passo em que apaga */
export interface Fogo { dono: number; celulas: number[]; ate: number }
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

/** Passabilidade por tipo de celula: [livre, predio, agua, muro, portao, escombro] */
export const PASSA_ZUMBI = Uint8Array.from([1, 0, 0, 0, 0, 0, 0])
/** civil atravessa muro (o povo e puxado para dentro pela muralha); zumbi nao */
export const PASSA_CIVIL = Uint8Array.from([1, 0, 0, 1, 1, 0, 0])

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
  /** rascunho do BFS dos esquadroes: do tamanho da grade, sempre INF em repouso (um so para todos) */
  private rascunho: Uint16Array | null = null
  readonly toqueCampo = new Toque()
  /** campo da patrulha (um esquadrao por passo): nao mexe no campo da ancora */
  campoPatrulha: CampoJanela | null = null
  /** passo e quantos BFS grandes de esquadrao ja rodaram nele (teto por passo contra os picos) */
  bfsGrandePasso = -1
  bfsGrandes = 0
  rascunhoCampo(): Uint16Array {
    if (!this.rascunho) { this.rascunho = new Uint16Array(this.grade.tipo.length); this.rascunho.fill(INF) }
    return this.rascunho
  }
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
  /** Surto Curto: preparacao corrida (em meios-tick: soma a velocidade a cada tick) e ticks esperando a arvore */
  prepAcum = 0
  prepEspera = 0
  acumulador = 0
  jogadores: Jogador[] = []
  zonas: Zona[] = []
  segmentos: Segmento[] = []
  /** traco de cada muro avulso (so desenho: o render faz uma linha continua por ele) */
  murosAvulsos: { pts: number[]; dono: number }[] = []
  guarnicoes: Guarnicao[] = []
  holds: Hold[] = []
  corredores: Corredor[] = []
  focos: Foco[] = []
  /** Surto Curto: o circulo com civis e focos (null = mapa inteiro) */
  setor: Setor | null = null
  /** Operacao Extracao (nivel 5; extracao.ts): null ate a janela abrir; campo e alcance da chamada */
  extracao: EstadoExtracao | null = null
  extrCampo: Uint16Array | null = null
  extrAlcance = 0
  /** doutrina do comandante de cada exercito da IA (indice = jogador; doutrina.ts) */
  doutrinas: (EstadoDoutrina | undefined)[] = []
  /** ciclo de dia e noite desta partida (s), CICLO na escala da config */
  ciclo = { ...CICLO }
  marcas: Marca[] = []
  gritos: Grito[] = []
  frenesis: AreaHorda[] = []
  nevoas: AreaHorda[] = []
  ninhos: Ninho[] = []
  /** colonias da horda postas pelo jogador (o `colonias` acima e o campo de caminho dos estaladores) */
  coloniasH: Colonia[] = []
  /** armadilhas da horda */
  armadilhasH: ArmadilhaH[] = []
  /** celulas com bile (lento para civil e soldado); null ate a primeira bile */
  bileDe: Uint8Array | null = null
  nBile = 0
  /** estouros na fila (pustulento, bolsa): x, y, dono, raio, dano, infecta, estrutura */
  estouros: number[] = []
  granadas: Granada[] = []
  bombardeios: Bombardeio[] = []
  aeronaves: Aeronave[] = []
  armadilhas: Armadilha[] = []
  luzes: Luz[] = []
  /** celula -> indice em armadilhas (-1): o zumbi so consulta a propria celula */
  readonly armDe: Int16Array
  /**
   * cache por zumbi de cgAlvo.valor(celula): celula onde foi lido e o valor. Vale enquanto o campo e a
   * grade grossa nao mudam (alvoChave); quem segue na mesma celula nao rele o mapa de 6,7 mi celulas
   */
  readonly alvoCel: Int32Array
  readonly alvoVal: Uint16Array
  alvoChave = ''
  /** ordem espacial (ordem.ts): origem[slot] = slot de quem esta ali no ultimo quadro lido pelo render; null = nada mudou */
  origem: Int32Array | null = null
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
  /** vida de cada predio (-1 = cheia, ainda nao tocada), desabados e as celulas de escombro (desenho) */
  readonly predioHp: Float32Array
  readonly desabado: Uint8Array
  escombros: number[] = []
  /** navios de apoio na agua */
  navios: Navio[] = []
  /** predios especiais (base militar, hospital) */
  especiais: Especial[] = []
  /** linhas de fogo acesas; zumbis curados (viraram civis) */
  fogos: Fogo[] = []
  curados = 0
  /** slots de zumbis curando (a entrada vale enquanto e.curaAte[i] > 0) */
  curando: number[] = []
  /** passo em que acaba a comida do predio (os moradores saem atras da zona); fixo desde o povoamento */
  readonly estoqueAte: Int32Array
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
  infPor = new Array<number>(N_MUTACOES).fill(0)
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
    const grosso = nCel > MAPA_MUITO_GRANDE, atratorGrosso = nCel > ATRATOR_GROSSO
    this.perigo = new Uint16Array(grosso ? 1 : nCel).fill(INF)
    this.alvoZ = new Uint16Array(grosso ? 1 : nCel).fill(INF)
    this.atrator = new Uint16Array(atratorGrosso ? 1 : nCel).fill(INF)
    // comandante da horda sem jogador zumbi humano; do exercito quando o exercito e da IA
    const cmd = cfg.comandante ?? true
    const cmdH = (cmd === true || cmd === 'horda') && !cfg.jogadores.some((j) => j.time === TIME_ZUMBI && j.humano)
    const cmdE = (cmd === true || cmd === 'exercito') && cfg.jogadores.some((j) => j.time === TIME_EXERCITO && !j.humano)
    if (grosso || atratorGrosso || cmdH || cmdE) {
      this.grossa = new GradeGrossa(this.grade.W, this.grade.H)
      this.grossa.construir(this.grade.tipo, PASSA_ZUMBI, this.grade.versao)
      this.grade.mudancas = []
    } else this.grossa = null
    if (grosso) { const gg = this.grossa!; this.cgPerigo = new CampoGrosso(gg, true); this.cgAlvo = new CampoGrosso(gg) }
    else { this.cgPerigo = null; this.cgAlvo = null }
    this.cgAtrator = atratorGrosso ? new CampoGrosso(this.grossa!) : null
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
    this.moradores = new Int32Array(nP); this.fugindo = new Int32Array(nP); this.estoqueAte = new Int32Array(nP); this.predioHp = new Float32Array(nP).fill(-1); this.desabado = new Uint8Array(nP)
    this.alarmado = new Uint8Array(nP); this.evacuando = new Uint8Array(nP); this.trancaHp = new Int16Array(nP)
    this.armDe = new Int16Array(nCel).fill(-1)
    this.alvoCel = new Int32Array(this.e.tipo.length).fill(-1); this.alvoVal = new Uint16Array(this.e.tipo.length)
    this.ponteHp = new Float32Array(this.grade.nPontes).fill(HP_PONTE)

    cfg.jogadores.forEach((j, id) => this.jogadores.push({
      id, time: j.time, humano: j.humano, pronto: !j.humano, naArvore: false,
      dinheiro: j.time === TIME_EXERCITO ? (cfg.dinheiro ?? 12000) : 0, biomassa: j.time === TIME_ZUMBI ? (cfg.biomassa ?? 40) : 0, recargas: {}, melhorias: [0, 0, 0, 0, 0],
      arvore: new Uint8Array(15), cargasUsadas: new Uint8Array(5), livre: !(cfg.arvore && j.humano), cura: 0, curaPronta: false, mutacoes: 0, liberado: nivelLiberado(j.liberado),
    }))
    // a horda aprende sem jogador zumbi humano; o exercito, quando e da IA
    const ap = cfg.aprender !== false
    const horda = ap && !this.jogadores.some((j) => j.time === TIME_ZUMBI && j.humano)
    const exercito = ap && this.jogadores.some((j) => j.time === TIME_EXERCITO && !j.humano)
    this.mem = horda || exercito ? new Memoria(this, horda, exercito) : null
    if (cmdH || cmdE) { this.setores = new Setores(this.grossa!); this.setores.construir(this.grade) } else this.setores = null
    this.cmdHorda = cmdH ? new ComandoHorda(this, this.setores!, new Influencia(this.setores!.n)) : null
    this.cmdExercito = cmdE ? new ComandoExercito(this, this.setores!, new Influencia(this.setores!.n), this.jogadores.findIndex((j) => j.time === TIME_EXERCITO && !j.humano)) : null
    if (cfg.ciclo && cfg.ciclo > 0) for (const k of ['dia', 'tarde', 'noite', 'manha'] as const) this.ciclo[k] = CICLO[k] * cfg.ciclo
    if (cfg.setor && cfg.setor > 0) this.setor = acharSetor(this.grade.predios, this.grade.W, this.grade.H, CEL, cfg.setor, cfg.semente)
    this.povoar(cfg.populacao)
    // focos do mapa: dos zumbis da IA (visiveis) ate um jogador zumbi escolher os seus
    for (let k = 0; k + 1 < mapa.focos.length; k += 2) if (noSetor(this.setor, mapa.focos[k], mapa.focos[k + 1])) this.focos.push({ x: mapa.focos[k], y: mapa.focos[k + 1], dono: -1, oculto: false })
    // setor com poucos focos do mapa: completa com pontos na rua num anel dentro dele
    // direcoes em tabela (o nucleo nao usa seno/cosseno: podem variar entre aparelhos)
    for (let a = 0; this.setor && this.focos.length < 3 && a < 12; a++) {
      const s = this.setor, rr = s.r * (a >= 6 ? 0.35 : 0.6)
      const c = this.celulaLivrePerto(s.x + DIR_ANEL[a * 2] * rr, s.y + DIR_ANEL[a * 2 + 1] * rr, (cc) => this.grade.tipo[cc] === G_LIVRE, 80)
      if (c >= 0) this.focos.push({ x: this.grade.centroX(c), y: this.grade.centroY(c), dono: -1, oculto: false })
    }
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
      if (this.setor && !noSetor(this.setor, g.centroX(c), g.centroY(c))) continue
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
    povoarPredios(this, emCasa, this.setor ? (p) => noSetor(this.setor, p.cx, p.cy) : undefined)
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
    // Voracidade: ARV_H.voracidade por mordida; a faixa da partida escala o ganho (economia.ts)
    // Operacao Extracao: mordida perto de um ponto aberto rende o dobro (onde o civil estava: rua ou predio)
    const ext = this.extracao ? bonusMordida(this, e.camada[i] >= 0 ? this.grade.predios[e.camada[i]].cx : e.x[i], e.camada[i] >= 0 ? this.grade.predios[e.camada[i]].cy : e.y[i]) : 1
    if (jd && jd.time === TIME_ZUMBI) jd.biomassa += (jd.arvore[H_VORACIDADE] > 0 ? ARV_H.voracidade : 1) * fatorGanho(this) * ext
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

  /** pustulento que estourou na mordida: some sem contar como abate (nem para a memoria) e estoura */
  estourarPustulento(i: number): void {
    const e = this.e
    if (e.tipo[i] !== T_ZUMBI) return
    this.estouros.push(e.x[i], e.y[i], e.dono[i], ESTOURO.raio, ESTOURO.dano, ESTOURO.infecta, 0)
    this.nZumbis--
    e.remover(i)
  }

  /** morte (tiro, bomba). Credita o abate ao dono do tiro. */
  matar(i: number, dono: number): void {
    const e = this.e, t = e.tipo[i]
    if (t === T_VAZIO) return
    if (t === T_ZUMBI) { this.zumbisMortos++; this.nZumbis--; const j = this.jogadores[dono]; if (j && j.time === TIME_EXERCITO) j.dinheiro += RENDA.porAbate * (this.cfg.renda ?? 1) * fatorGanho(this); if (this.mem) this.mem.morteZ(e.x[i], e.y[i], e.sub[i]); if (e.sub[i] === M_PUSTULENTO && e.camada[i] < 0) this.estouros.push(e.x[i], e.y[i], e.dono[i], ESTOURO.raio, ESTOURO.dano, ESTOURO.infecta, 0) }
    else if (t === T_CIVIL) { this.mortosColateral++; this.nCivis-- }
    else if (t === T_SOLDADO) { this.soldadosPerdidos++; this.nSoldados--; this.tirarDaGuarnicao(i); if (this.mem) this.mem.perdaS(e.x[i], e.y[i]) }
    if (e.camada[i] >= 0 && e.degrau[i] > 0) {
      const it = this.interiores[e.camada[i]]
      if (it) it.liberarDegrau(e.andar[i], e.degrau[i])
    }
    e.remover(i)
  }

  /**
   * dano que o soldado leva de fato: dentro de predio, com Arquitetura Defensiva do dono, ARV.resistencia
   * (mordida, cuspe, estouro). Os outros alvos levam o dano inteiro.
   */
  danoEm(i: number, dano: number): number {
    const e = this.e
    if (e.tipo[i] !== T_SOLDADO || e.camada[i] < 0) return dano
    const jd = this.jogadores[e.dono[i]]
    return jd && jd.time === TIME_EXERCITO && jd.arvore[R1A1] > 0 ? dano * ARV.resistencia : dano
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
    // tudo em variavel local: o Mundo tem centenas de campos e a leitura de this.x no laco de 200 mil
    // entidades custava 24 ms por passo (20% do passo com 200k zumbis)
    const cam = e.camada, tp = e.tipo, hi = e.hi, oc = this.ocCiv, os = this.ocSold, oz = this.ocZumb
    let dentro = 0
    for (let i = 0; i < hi; i++) {
      const b = cam[i]
      if (b < 0) continue
      const t = tp[i]
      if (t === T_VAZIO) continue
      ini[b + 1]++; dentro++
      if (t === T_CIVIL) oc[b]++; else if (t === T_SOLDADO) os[b]++; else oz[b]++
    }
    for (let b = 1; b <= nP; b++) ini[b] += ini[b - 1]
    if (this.ocItens.length < dentro) this.ocItens = new Int32Array(dentro * 2)
    if (!this.ocPos || this.ocPos.length < nP) this.ocPos = new Int32Array(nP)
    const pos = this.ocPos, it = this.ocItens
    pos.set(ini.subarray(0, nP))
    for (let i = 0; i < hi; i++) { const b = cam[i]; if (b >= 0 && tp[i] !== T_VAZIO) it[pos[b]++] = i }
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
