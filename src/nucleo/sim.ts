import { EXTRACAO, fracaoEvacuada, passoExtracao, vivosTotais } from './extracao.ts'
import { FAIXAS, faixa, fatorPassiva } from './economia.ts'
import { NIVEL_MAX, nivelDoComando } from './liberacao.ts'
import { alcanceDe } from './alcance.ts'
import { criarNavio, passoNavios } from './navio.ts'
import { criarEspecial, passoEspeciais } from './especiais.ts'
import { passoOperacoes, usarHabilidade } from './operacoes.ts'
import { predioHpMax } from './desabamento.ts'
import { aplicarArvore, cargas, temNo, R1A1, SP_MAX } from './arvore.ts'
import { cadaColonia, criarColonia, evoluirColonia, geradoresVivos, passoColonias, passoDaLeva, precoEvoluir, removerColonia } from './colonias.ts'
import { criarArmadilhaH, detonarH, passoArmadilhasH } from './armadilhasHorda.ts'
import { passoEstouros } from './mutantes.ts'
import { COR_MUTACAO, ARMADILHAS, META_SEGUROS, C_ABRIGADO, C_CALMO, C_HOLD, C_PANICO, C_SALVO, CEL, DT, GUARNICOES, M_ESTALADOR, NIVEL, OCULTO_EXERCITO, PASSOS_POR_S, PE_DIREITO, RENDA, TICKS_POR_S, U_DANO, Z_EMBOSCADA, T_CIVIL, T_SOLDADO, T_VAZIO, T_ZUMBI } from './constantes.ts'
import { atualizarCampos, sincronizarGrossa } from './campos.ts'
import { ORDEM, ordenarZumbis } from './ordem.ts'
import { acido, despertar, esporos, frenesi, naNevoa, nevoa, ninho, passoPoderes } from './poderes.ts'
import { passoCivis } from './civis.ts'
import { passoZumbis } from './zumbis.ts'
import { criarEsquadrao, moverEsquadrao, passoEsquadroes } from './esquadroes.ts'
import { passoInteriores } from './predios.ts'
import { passoCombate } from './combate.ts'
import { passoApoio, pedirBombardeio, pedirDrone, pedirHelicoptero, pedirResgate } from './apoio.ts'
import { grito, marcaDeHorda, marcarFoco, mutar, novoFoco, passoHorda, renascerNosFocos, revelarEmboscadas, soltarFocos } from './horda.ts'
import {
  comprarMelhoria, criarBarricada, criarCorredor, criarGuarnicao, criarHold, criarMuro, criarPortao, criarZona, ordemDeFogo,
  pentesMax, precoNivel, precoPente, reabastecer, reembolsar, subirNivel, valorReembolso,
} from './estruturas.ts'
import { celulasPontesCaidas, criarArmadilha, desmontar, detonar, luzDoDia, passoArmadilhas, sinalizador } from './armadilhas.ts'
import { iaDefesaPreparar, iaDefesaPasso } from './iaDefesa.ts'
import { iaHordaPasso } from './iaHorda.ts'
import { moradoresNaZona, passoMoradores, totalMoradores } from './moradores.ts'
import { FASE_COMBATE, FASE_FIM, FASE_PREP, Mundo, TIME_EXERCITO, TIME_ZUMBI, type ConfigPartida } from './mundo.ts'
import type { MapaCompacto } from './mapa.ts'
import { HashEspacial } from './hash.ts'

/** Todo ato de jogador. `a` e sempre numerico: cabe em JSON e na rede sem ambiguidade. */
export interface Comando { j: number; k: string; a: number[] }

const VELOCIDADES = [0, 1, 2, 4, 8]
/** 60 min: tres noites (a primeira ensina, as outras duas usam o que se aprendeu) */
/** partida de 2 h (ordem do dono, 2026-12-05): da tempo de a contaminacao chegar a 100% */
export const DURACAO_MAX_S = 7200

export interface EstruturasSnapshot {
  versao: number
  zonas: { id: number; dono: number; pts: number[]; celulas: number[]; rompida: boolean }[]
  segmentos: { celulas: number[]; portao: boolean; zona: number }[]
  /** traco dos muros avulsos (o das zonas e o poligono da zona) */
  tracos: { pts: number[]; dono: number }[]
  navios: { id: number; dono: number; x: number; y: number }[]
  /** predios que vieram abaixo e as celulas de escombro em volta */
  especiais: { predio: number; tipo: number; dono: number }[]
  /** celulas em chamas (incendiario) */
  fogo: number[]
  desabados: number[]
  escombros: number[]
  guarnicoes: { id: number; predio: number; andar: number; tipo: number; dono: number; ativa: boolean; movel: boolean; nivel: number; bx: number; by: number }[]
  holds: { x: number; y: number; rExt: number; rInt: number; dono: number }[]
  corredores: { pts: number[]; dono: number }[]
  focos: { x: number; y: number; dono: number; oculto: boolean }[]
  marcas: { x: number; y: number; dono: number }[]
  nevoas: { x: number; y: number; r: number; dono: number }[]
  ninhos: { predio: number; dono: number }[]
  /** colonias da horda; `vista` = false: so a horda ve (estaladores escondidos) */
  colonias: { predio: number; tipo: number; dono: number; filha: boolean; vista: boolean; nivel: number }[]
  /** armadilhas da horda; `vista` = false: so a horda ve (casulo e bolsa escondidos) */
  armadilhasH: { id: number; tipo: number; dono: number; x: number; y: number; vista: boolean }[]
  portas: number[] // [predio, hp, ...]
  patamares: number[] // [predio, nivel, hp, ...]
  interiores: number[]
  /** [id, tipo, dono, x, y, raio, ativa(1/0), ...minas: celulas vivas por armadilha em `minas`] */
  armadilhas: { id: number; tipo: number; dono: number; x: number; y: number; raio: number; minas: number[] }[]
  luzes: { x: number; y: number; r: number; dono: number; ceu: boolean }[]
  pontesCaidas: number[]
  muros: { celulas: number[]; dono: number }[]
}

export interface Hud {
  tick: number; passo: number; segundos: number; fase: number; velocidade: number
  /** SP da arvore e limite da partida (s), vindos do nivel */
  sp: number; duracaoS: number
  /** meta de vivos no fim do tempo (nivel); 0 = regra das 2 h (75% seguros) */
  metaVivos: number
  /** Surto Curto: setor com civis (null = mapa inteiro) e preparacao com relogio (s; 0 = sem relogio) */
  setor: { x: number; y: number; r: number } | null; prepS: number
  /** Surto Curto: segundos que faltam da preparacao e se o relogio espera alguem na arvore */
  prepRestS: number; prepEsperaArvore: boolean
  /** faixa da economia (0 Inicio, 1 Meio, 2 Fim; economia.ts) e doutrina de cada exercito da IA (-1 = nenhuma; doutrina.ts) */
  faixa: number; doutrinas: number[]
  /** Operacao Extracao aberta (nivel 5): pontos (estado 0 embarcando, 1 lento, 2 bloqueado), evacuados e a meta em civis */
  extracao: { pontos: { x: number; y: number; r: number; estado: number; evacuados: number }[]; evacuados: number; meta: number; duas: number; desdeS: number; motivo: string } | null
  civis: number; zumbis: number; soldados: number; civisIniciais: number
  infectados: number; mortos: number; resgatados: number; zumbisMortos: number
  salvos: number; panico: number; abrigados: number
  jogadores: { time: number; humano: boolean; pronto: boolean; dinheiro: number; biomassa: number; recargas: Record<string, number>; melhorias: number[]; arvore: number[]; cargas: number[]; livre: boolean; cura: number; curaPronta: boolean; mutacoes: number; liberado: number }[]
  guarnicoes: number[] // [id, municao, pentes(-1 = infinito), soldados, ...]
  esquadroes: number[] // [id, x, y, z, modo, soldados, dono, hpMedio, zumbisPerto, ...]
  portas: number[] // [predio, hp, ...] barricadas de porta de pe
  patamares: number[] // [predio, nivel, hp, ...]
  renda: number
  segHp: number[] // hp% por segmento
  resultado: { vencedor: number; motivo: string; estrelas: number; salvosPct: number; infectadosPct: number } | null
  mensagens: { j: number; txt: string }[]
  /** 1 dia, 0 noite */
  luz: number
  /** civis seguros (zona, contencao, resgatados) */
  seguros: number
  unidades: Unidade[]
  armadilhas: { id: number; tipo: number; dono: number; x: number; y: number; cargas: number; max: number }[]
  /** predios especiais: vida 0..1; hospital: o que ele fez da cura e se esta parado (zumbi dentro); base: esquadroes vivos */
  especiais: { id: number; predio: number; tipo: number; dono: number; vida: number; feito: number; parado: boolean; esquadroes: number; prox: number }[]
  /** colonias da horda: vida do predio 0..1, proxima leva (s), a cada (s), e se veio da Expansao */
  colonias: { id: number; predio: number; tipo: number; dono: number; vida: number; prox: number; cada: number; filha: boolean; vista: boolean; nivel: number; evoluir: number }[]
  /** armadilhas da horda: `resta` = s ate a bile secar (0 nas outras) */
  armadilhasH: { id: number; tipo: number; dono: number; x: number; y: number; vista: boolean; resta: number; armando: number }[]
  /** moradores em casa por predio (a cada ~1 s; nos outros quadros vem vazio) */
  moradores: Int32Array | null
  /** soldados dentro de cada predio, de qualquer unidade (esquadrao e paraquedista incluidos; a cada ~1 s) */
  soldadosPredio: Int32Array | null
  emCasa: number
}

/** tudo o que o inspetor mostra de uma guarnicao ou esquadrao */
export interface Unidade {
  id: number; tipo: number; dono: number; nivel: number; movel: boolean; predio: number; andar: number
  x: number; y: number; z: number; soldados: number; soldadosMax: number; hp: number
  municao: number; pente: number; pentes: number; pentesMax: number; emZona: boolean
  dano: number; cadencia: number; alcance: number; alcanceMin: number; area: number; fogo: number
  precoNivel: number; reembolso: number; precoPente: number
  /** onde o posto esta mirando (zumbi da mira do primeiro soldado); NaN sem alvo */
  alvoX: number; alvoY: number
  /** posto fixo: ponto da borda do teto (onde atira) e frente para fora; NaN nos outros */
  bordaX: number; bordaY: number; frenteX: number; frenteY: number
  /** blindado do Ramo 3 (um veiculo) */
  apc: boolean
  /** paraquedistas do Ramo 3 (elite) */
  elite: boolean
}

/** Surto Curto: quanto o relogio da preparacao espera, no total, por jogador na arvore */
export const ARVORE_ESPERA_S = 120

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
    // Surto Curto: a preparacao tem relogio (o PRONTO so adianta); conta em ticks, igual em todos os pares.
    // Anda na velocidade do jogo (a pausa do guia para) e espera quem esta na arvore, ate ARVORE_ESPERA_S
    // somados na partida (online, ninguem trava a sala deixando a arvore aberta)
    if (m.fase === FASE_PREP && m.cfg.prepS) {
      if (m.jogadores.some((jj) => jj.humano && jj.naArvore) && m.prepEspera < ARVORE_ESPERA_S * TICKS_POR_S) m.prepEspera++
      else m.prepAcum += m.velocidade
      if (m.prepAcum >= m.cfg.prepS * TICKS_POR_S * 2) this.iniciarCombate()
    }
    if (m.fase !== FASE_COMBATE) return
    m.acumulador += m.velocidade
    while (m.acumulador >= 2) { m.acumulador -= 2; this.passoMundo(); if (m.fase !== FASE_COMBATE) { m.acumulador = 0; break } }
  }

  aplicar(c: Comando): void {
    const m = this.m, a = c.a, j = c.j
    if (!m.jogadores[j] || !Array.isArray(a) || a.length > 64 || !a.every((v) => typeof v === 'number' && Number.isFinite(v))) return
    if (m.fase === FASE_FIM) return
    // ferramenta acima do nivel do perfil deste jogador: trancada (cada um com o seu, liberacao.ts)
    const jl = m.jogadores[j]
    if (jl.humano && !jl.livre && jl.liberado < NIVEL_MAX) { const nv = nivelDoComando(c.k, a); if (nv > jl.liberado) { m.msg(j, 'Liberado no nível ' + nv); return } }
    switch (c.k) {
      case 'naArvore':
        m.jogadores[j].naArvore = a[0] === 1
        break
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
      case 'hold': criarHold(m, j, a[0], a[1], a[2]); break
      case 'bomba': if (m.fase === FASE_COMBATE) pedirBombardeio(m, j, a[0], a[1], a[2], a[3]); break
      case 'heli': if (m.fase === FASE_COMBATE) pedirHelicoptero(m, j, a[0], a[1]); break
      case 'resgate': if (m.fase === FASE_COMBATE) pedirResgate(m, j, a[0] | 0); break
      case 'tropa': criarEsquadrao(m, j, a[0], a[1]); break
      case 'mover': moverEsquadrao(m, j, a[0] | 0, a[1], a[2]); break
      case 'drone': if (m.fase === FASE_COMBATE) pedirDrone(m, j, a[0], a[1]); break
      case 'foco': marcarFoco(m, j, a[0], a[1]); break
      case 'marca': if (m.fase === FASE_COMBATE) marcaDeHorda(m, j, a[0], a[1]); break
      case 'grito': if (m.fase === FASE_COMBATE) grito(m, j, a[0], a[1]); break
      case 'mutar': if (m.fase === FASE_COMBATE) mutar(m, j, a[0], a[1], a[2] | 0); break
      case 'novoFoco': if (m.fase === FASE_COMBATE) novoFoco(m, j, a[0], a[1]); break
      case 'frenesi': if (m.fase === FASE_COMBATE) frenesi(m, j, a[0], a[1]); break
      case 'despertar': if (m.fase === FASE_COMBATE) despertar(m, j, a[0], a[1]); break
      case 'acido': if (m.fase === FASE_COMBATE) acido(m, j, a[0], a[1]); break
      case 'nevoa': if (m.fase === FASE_COMBATE) nevoa(m, j, a[0], a[1]); break
      case 'esporos': if (m.fase === FASE_COMBATE) esporos(m, j, a[0], a[1]); break
      case 'ninho': if (m.fase !== FASE_FIM) ninho(m, j, a[0] | 0); break
      case 'colonia': criarColonia(m, j, a[0] | 0, a[1] | 0); break
      case 'evoluir': evoluirColonia(m, j, a[0] | 0); break
      case 'armadilhaH': criarArmadilhaH(m, j, a[0] | 0, a[1], a[2]); break
      case 'detonarH': detonarH(m, j, a[0] | 0); break
      case 'armadilha': criarArmadilha(m, j, a[0] | 0, a[1], a[2]); break
      case 'detonar': detonar(m, j, a[0] | 0); break
      case 'desmontar': desmontar(m, j, a[0] | 0); break
      case 'muro': if (a.length >= 4 && a.length % 2 === 0) criarMuro(m, j, a); break
      case 'nivel': subirNivel(m, j, a[0] | 0); break
      case 'reembolso': reembolsar(m, j, a[0] | 0); break
      case 'reabastecer': reabastecer(m, j, a[0] | 0); break
      case 'fogo': ordemDeFogo(m, j, a[0] | 0, a[1], a[2]); break
      case 'sinalizador': if (m.fase === FASE_COMBATE) sinalizador(m, j, a[0], a[1]); break
      case 'navio': criarNavio(m, j, a[0], a[1]); break
      case 'especial': criarEspecial(m, j, a[0] | 0, a[1] | 0); break
      case 'ops': usarHabilidade(m, j, a[0] | 0, a.slice(1)); break
      case 'melhoria': comprarMelhoria(m, j, a[0] | 0); break
      case 'arvore': aplicarArvore(m, j, a.map((x) => x | 0), (t, id) => { if (t === 'guarnicao') reembolsar(m, j, id); else if (t === 'colonia') removerColonia(m, id, true); else desmontar(m, j, id) }); break
    }
  }

  iniciarCombate(): void {
    const m = this.m
    if (m.fase !== FASE_PREP) return
    m.fase = FASE_COMBATE
    m.passoSurto = m.passo
    soltarFocos(m)
    m.contarPopulacao()
    m.versaoEstruturas++
  }

  passoMundo(): void {
    const m = this.m, e = m.e, g = m.grade
    m.passo++
    // zumbis da rua em ordem de bloco no mapa (cache); o celDe abaixo ja sai na ordem nova
    if (m.passo % ORDEM.cada === 0 && m.nZumbis >= ORDEM.minimo) ordenarZumbis(m)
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
    m.rec.atualizar(m)
    if (m.mem) m.mem.atualizar(m, luzDoDia(m))
    atualizarCampos(m)
    passoMoradores(m)
    passoCivis(m)
    // comandantes: planejam (fatiado) e conduzem as ordens; antes dos zumbis, que leem as ordens
    if (m.cmdHorda || m.cmdExercito) { sincronizarGrossa(m); if (m.cmdHorda) m.cmdHorda.passo(m); if (m.cmdExercito) m.cmdExercito.passo(m) }
    passoZumbis(m)
    passoEsquadroes(m)
    passoInteriores(m)
    passoArmadilhas(m)
    passoCombate(m)
    passoNavios(m)
    passoEspeciais(m)
    passoOperacoes(m)
    passoApoio(m)
    passoHorda(m)
    passoPoderes(m)
    passoColonias(m)
    passoArmadilhasH(m)
    passoEstouros(m)
    if ((m.passo & 1) === 0) revelarEmboscadas(m)
    iaDefesaPasso(m)
    iaHordaPasso(m)
    if (m.passo % 5 === 0) {
      for (const jog of m.jogadores) if (jog.time === TIME_EXERCITO) jog.dinheiro += RENDA.porSegundo * (m.cfg.renda ?? 1) * fatorPassiva(m, jog) * 5 * DT
      m.contarPopulacao(); this.recontar()
      if (m.cfg.extracao) passoExtracao(m, m.nCivis - this.contagem.salvos)
      this.checarFim()
    }
  }

  private recontar(): void {
    const e = this.m.e
    let s = 0, p = 0, a = 0
    for (let i = 0; i < e.hi; i++) {
      if (e.tipo[i] !== T_CIVIL) continue
      const st = e.estado[i]
      if (st === C_SALVO || st === C_HOLD) s++; else if (st === C_PANICO) p++; else if (st === C_ABRIGADO) a++
    }
    // em casa: seguro dentro de zona, abrigado fora dela
    const casa = totalMoradores(this.m), naZona = moradoresNaZona(this.m)
    this.contagem = { salvos: s + naZona, panico: p, abrigados: a + casa - naZona }
    void C_CALMO
  }

  checarFim(): void {
    const m = this.m
    if (m.fase !== FASE_COMBATE || !m.zumbisIniciados) return
    for (const z of m.zonas) z.caida = z.rompida && z.zumbisDentro > 0
    let vencedor = -1, motivo = ''
    // so dois fins de verdade (ordem do dono): todos os civis mortos, ou todos os zumbis mortos ou curados.
    // Zona caida nao encerra mais: a horda tem que achar cada morador. As 2 h so desempatam.
    // tutorial da horda: horda zerada renasce nos focos em vez de encerrar
    if (m.nZumbis === 0 && m.cfg.tutorial && renascerNosFocos(m) > 0) return
    // colonia ou ninho de pe ainda e horda: o exercito tem que limpar os predios (e fica sabendo, a cada 30 s)
    if (m.nZumbis === 0 && geradoresVivos(m) && m.passo % 75 === 0) for (const jog of m.jogadores) if (jog.time === TIME_EXERCITO) m.msg(jog.id, 'Nenhum zumbi de pé, mas a horda tem colônia ou ninho: limpe os prédios dela')
    const ext = m.extracao
    if (ext && ext.evacuados >= ext.base * EXTRACAO.meta) { vencedor = TIME_EXERCITO; motivo = 'Extração concluída: meta de evacuados' }
    else if (m.nZumbis === 0 && !geradoresVivos(m)) { vencedor = TIME_EXERCITO; motivo = 'Surto contido: nenhum zumbi de pe' }
    else if (m.nCivis === 0) { vencedor = TIME_ZUMBI; motivo = 'Contaminacao total: nenhum civil restou' }
    else if (m.segundos() >= (m.cfg.duracaoS ?? DURACAO_MAX_S)) {
      const seguros = m.civisIniciais ? (this.contagem.salvos + m.resgatados) / m.civisIniciais : 0
      const vivosT = m.civisIniciais ? vivosTotais(m) / m.civisIniciais : 0
      const meta = m.cfg.metaVivos
      const contido = m.nZumbis <= m.civisIniciais * 0.01 || (meta !== undefined ? vivosT >= meta : seguros >= META_SEGUROS)
      if (contido) { vencedor = TIME_EXERCITO; motivo = 'Tempo esgotado: surto sob controle' }
      else { vencedor = TIME_ZUMBI; motivo = m.cfg.extracao ? 'Tempo esgotado: evacuação impedida' : 'Tempo esgotado: surto fora de controle' }
    }
    if (vencedor < 0) return
    const vivos = vivosTotais(m)
    const pct = m.civisIniciais ? vivos / m.civisIniciais : 0
    // nivel 5: estrelas pela evacuacao (1 = emergencia, 4% vivos; 2 com 12% evacuados; 3 com 25%)
    const ev = fracaoEvacuada(m)
    const contido = m.nZumbis <= m.civisIniciais * 0.01
    const estrelas = vencedor !== TIME_EXERCITO ? 0 : m.cfg.extracao ? (contido || ev >= EXTRACAO.meta ? 3 : ev >= EXTRACAO.duasEstrelas ? 2 : 1) : (pct >= 0.75 ? 3 : pct >= 0.5 ? 2 : pct >= 0.25 ? 1 : 0)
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
    for (const g of m.guarnicoes) { mix(g.nivel); mix(g.pentes); mix(g.municao); mix(g.fogo); mix(g.ativa ? 1 : 0) }
    for (const a of m.armadilhas) { mix(a.tipo); mix(a.cargas); mix(a.ativa ? 1 : 0) }
    for (const v of m.ponteHp) mix(Math.round(v))
    for (let b = 0; b < m.moradores.length; b++) if (m.moradores[b] || m.trancaHp[b]) { mix(b); mix(m.moradores[b]); mix(m.fugindo[b]); mix(m.evacuando[b]); mix(m.trancaHp[b]) }
    for (const j of m.jogadores) for (const v of j.melhorias) mix(v)
    mix(m.luzes.length)
    if (m.mem) m.mem.assinar(mix)
    if (m.cmdHorda) { mix(m.cmdHorda.ondas); mix(m.cmdHorda.planosEscolhidos.length) }
    if (m.cmdExercito) { mix(m.cmdExercito.pontesDerrubadas); mix(m.cmdExercito.planosEscolhidos.length) }
    for (const d of m.doutrinas) if (d) mix(d.atual * 31 + d.trocas)
    if (m.extracao) { mix(m.extracao.evacuados); mix(m.extracao.desde); for (const p of m.extracao.pontos) mix(p.estado * 7 + (p.x | 0)) }
    for (const nv of m.navios) { mix(nv.id); mix(nv.x); mix(nv.y); mix(nv.tiros) }
    for (const s of m.especiais) { mix(s.id); mix(s.predio); mix(s.tipo); mix(s.prox); mix(Math.round(s.feito * 1e6)); mix(s.esquadroes.length) }
    for (const jog of m.jogadores) { mix(Math.round(jog.cura * 1e6)); mix(jog.curaPronta ? 1 : 0) }
    mix(m.curados)
    for (const f of m.fogos) { mix(f.ate); mix(f.celulas.length) }
    for (const i of m.curando) { mix(i); mix(m.e.curaAte[i]); mix(m.e.curaGer[i]) }
    for (const a of [...m.frenesis, ...m.nevoas]) { mix(a.dono); mix(a.ate); mix(Math.round(a.x)); mix(Math.round(a.y)) }
    for (const n of m.ninhos) { mix(n.predio); mix(n.dono); mix(n.prox) }
    for (const c of m.coloniasH) { mix(c.id); mix(c.predio); mix(c.tipo); mix(c.dono); mix(c.prox); mix(c.expande); mix(c.filha ? 1 : 0); mix(c.pago); mix(c.vista ? 1 : 0); mix(c.nivel) }
    for (const a of m.armadilhasH) { mix(a.id); mix(a.tipo); mix(a.dono); mix(Math.round(a.x)); mix(Math.round(a.y)); mix(a.ate); mix(a.vista ? 1 : 0); mix(a.arma) }
    mix(m.estouros.length); mix(m.nBile)
    for (let b = 0; b < m.desabado.length; b++) if (m.desabado[b] || m.predioHp[b] >= 0) { mix(b); mix(m.predioHp[b]); mix(m.desabado[b]) }
    for (const jog of m.jogadores) { for (let k = 0; k < jog.arvore.length; k++) mix(jog.arvore[k]); for (let k = 0; k < 5; k++) mix(jog.cargasUsadas[k]) }
    mix(m.passo); mix(m.tick); mix(m.infectados); mix(m.zumbisMortos)
    return h >>> 0
  }

  // ------------------- saida para o render -------------------

  escreverPosicoes(pos: Int16Array, cor: Uint8Array): number {
    const m = this.m, e = m.e, n = e.hi, rec = m.rec, agora = m.passo - 2
    // de dia o teto e visto do satelite: zumbi no teto nunca fica oculto (a noite vale a regra do andar)
    const dia = luzDoDia(m) >= 0.5
    const temNevoa = m.nevoas.length > 0
    for (let i = 0; i < n; i++) {
      const t = e.tipo[i]
      if (t === T_VAZIO) { cor[i] = 0; continue }
      pos[i * 3] = Math.round(e.x[i] * 4); pos[i * 3 + 1] = Math.round(e.y[i] * 4); pos[i * 3 + 2] = Math.round(e.z[i] * 4)
      if (t === T_CIVIL) { const s = e.estado[i]; cor[i] = s === C_CALMO ? 1 : s === C_PANICO ? 2 : s === C_ABRIGADO ? 4 : 3 }
      else if (t === T_ZUMBI) {
        cor[i] = e.curaAte[i] > 0 ? 14 : e.sub[i] === M_ESTALADOR && e.estado[i] === Z_EMBOSCADA && e.folego[i] === 0 ? 12 : COR_MUTACAO[e.sub[i]]
        // dentro de predio, num andar sem soldado nem drone agora: o exercito nao ve (a horda ve)
        const b = e.camada[i]
        if (b < 0 && temNevoa && naNevoa(m, e.x[i], e.y[i])) cor[i] |= OCULTO_EXERCITO
        if (b >= 0) {
          const topo = rec.base[b + 1] - rec.base[b] - 1, nv = Math.min(e.andar[i], topo)
          const noTeto = nv === topo && e.degrau[i] === 0
          if (!(dia && noTeto) && rec.andar(b, nv, agora) < 0) cor[i] |= OCULTO_EXERCITO
        }
      }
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
      sp: m.cfg.sp ?? SP_MAX, duracaoS: m.cfg.duracaoS ?? DURACAO_MAX_S, metaVivos: m.cfg.metaVivos ?? 0,
      civis: m.nCivis, zumbis: m.nZumbis, soldados: m.nSoldados, civisIniciais: m.civisIniciais,
      infectados: m.infectados, mortos: m.mortosColateral, resgatados: m.resgatados, zumbisMortos: m.zumbisMortos,
      salvos: this.contagem.salvos, panico: this.contagem.panico, abrigados: this.contagem.abrigados,
      jogadores: m.jogadores.map((j) => {
        const rec: Record<string, number> = {}
        for (const k in j.recargas) { const r = (j.recargas[k] - m.passo) / PASSOS_POR_S; if (r > 0) rec[k] = r }
        return { time: j.time, humano: j.humano, pronto: j.pronto, dinheiro: Math.floor(j.dinheiro), biomassa: Math.floor(j.biomassa), recargas: rec, melhorias: j.melhorias.slice(),
          arvore: Array.from(j.arvore), cargas: [0, 1, 2, 3, 4].map((h) => cargas(m, j.id, h)), livre: j.livre, cura: j.cura, curaPronta: j.curaPronta, mutacoes: j.mutacoes, liberado: j.liberado }
      }),
      guarnicoes: [], esquadroes: [], portas: [], patamares: [], renda: RENDA.porSegundo * (m.cfg.renda ?? 1) * FAIXAS[faixa(m)].passiva, extracao: m.extracao ? { pontos: m.extracao.pontos.map((p) => ({ x: p.x, y: p.y, r: EXTRACAO.raio, estado: p.estado, evacuados: p.evacuados })), evacuados: m.extracao.evacuados, meta: Math.ceil(m.extracao.base * EXTRACAO.meta), duas: Math.ceil(m.extracao.base * EXTRACAO.duasEstrelas), desdeS: m.extracao.desde / PASSOS_POR_S, motivo: m.extracao.motivo } : null, faixa: faixa(m), doutrinas: m.jogadores.map((j) => m.doutrinas[j.id]?.atual ?? -1), setor: m.setor, prepS: m.cfg.prepS ?? 0, prepRestS: Math.max(0, (m.cfg.prepS ?? 0) - m.prepAcum / (TICKS_POR_S * 2)), prepEsperaArvore: m.jogadores.some((jj) => jj.humano && jj.naArvore) && m.prepEspera < ARVORE_ESPERA_S * TICKS_POR_S,
      segHp: m.segmentos.map((s) => (s.rompido ? 0 : Math.max(1, Math.round((100 * s.hp) / s.hpMax)))),
      resultado: m.resultado,
      mensagens: msgs,
      luz: luzDoDia(m),
      seguros: this.contagem.salvos + m.resgatados,
      unidades: [],
      moradores: m.tick % 10 === 0 ? m.moradores.slice() : null,
      soldadosPredio: m.tick % 10 === 0 ? m.ocSold.slice() : null,
      emCasa: totalMoradores(m),
      armadilhas: m.armadilhas.filter((a) => a.ativa).map((a) => ({ id: a.id, tipo: a.tipo, dono: a.dono, x: a.x, y: a.y, cargas: a.cargas, max: ARMADILHAS[a.tipo].durabilidade })),
      colonias: m.coloniasH.map((c) => ({ id: c.id, predio: c.predio, tipo: c.tipo, dono: c.dono, vida: m.predioHp[c.predio] < 0 ? 1 : m.predioHp[c.predio] / predioHpMax(m, c.predio), prox: Math.max(0, (passoDaLeva(c) - m.passo) / PASSOS_POR_S), cada: cadaColonia(m, c.dono, c.tipo, c.nivel), filha: c.filha, vista: c.vista, nivel: c.nivel, evoluir: precoEvoluir(m, c) })),
      armadilhasH: m.armadilhasH.map((a) => ({ id: a.id, tipo: a.tipo, dono: a.dono, x: a.x, y: a.y, vista: a.vista, resta: a.ate ? Math.max(0, (a.ate - m.passo) / PASSOS_POR_S) : 0, armando: a.arma < 0 ? -1 : Math.max(0, (a.arma - m.passo) / PASSOS_POR_S) })),
      especiais: m.especiais.map((s) => ({ id: s.id, predio: s.predio, tipo: s.tipo, dono: s.dono, vida: m.predioHp[s.predio] < 0 ? 1 : m.predioHp[s.predio] / predioHpMax(m, s.predio), feito: s.feito, parado: s.parado, esquadroes: s.esquadroes.length, prox: Math.max(0, (s.prox - m.passo) / PASSOS_POR_S) })),
    }
    for (let p = 0; p < m.portaHp.length; p++) if (m.portaHp[p] > 0) hud.portas.push(p, m.portaHp[p])
    for (const [p, bar] of m.patamar) for (let n = 0; n < bar.length; n++) if (bar[n] > 0) hud.patamares.push(p, n, bar[n])
    for (const g of m.guarnicoes) if (g.ativa) {
      const pr = g.predio >= 0 ? m.grade.predios[g.predio] : null
      const emZona = pr ? m.grade.zona[m.grade.cel(pr.cx, pr.cy)] > 0 : m.grade.zona[m.grade.cel(g.ax, g.ay)] > 0
      hud.guarnicoes.push(g.id, g.municao, emZona ? -1 : g.pentes, g.soldados.length)
      if (g.movel) {
        let sx = 0, sy = 0, sz = 0, n = 0, hp = 0
        for (const i of g.soldados) { sx += m.e.x[i]; sy += m.e.y[i]; sz += m.e.z[i]; hp += m.e.hp[i]; n++ }
        if (n) hud.esquadroes.push(g.id, sx / n, sy / n, sz / n, g.modo, n, g.dono, hp / n, g.ameaca)
      }
      hud.unidades.push(this.unidade(g.id, emZona))
    }
    return hud
  }

  /** ficha de uma guarnicao para o inspetor */
  unidade(id: number, emZona: boolean): Unidade {
    const m = this.m, gu = m.guarnicoes.find((g) => g.id === id)!, st = gu.apc ? GUARNICOES[3] : GUARNICOES[gu.tipo], nv = gu.nivel - 1, e = m.e
    let sx = 0, sy = 0, sz = 0, hp = 0, n = 0
    for (const i of gu.soldados) { sx += e.x[i]; sy += e.y[i]; sz += e.z[i]; hp += e.hp[i]; n++ }
    const pr = gu.predio >= 0 ? m.grade.predios[gu.predio] : null
    const x = n ? sx / n : pr ? pr.cx : gu.ax, y = n ? sy / n : pr ? pr.cy : gu.ay
    const z = pr && !gu.movel ? gu.andar * PE_DIREITO : n ? sz / n : 0
    // mira: o zumbi do primeiro soldado que tem alvo (o morteiro com ordem de fogo mira o ponto)
    let alvoX = NaN, alvoY = NaN
    if (gu.fogo > 0) { alvoX = gu.fx; alvoY = gu.fy }
    else for (const i of gu.soldados) { const mi = e.mira[i]; if (mi >= 0 && e.tipo[mi] === T_ZUMBI) { alvoX = e.x[mi]; alvoY = e.y[mi]; break } }
    return {
      id, tipo: gu.tipo, dono: gu.dono, nivel: gu.nivel, movel: gu.movel, predio: gu.predio, andar: gu.andar,
      x, y, z, soldados: n, soldadosMax: gu.cheio || st.soldados, hp: n ? hp / n : 0,
      municao: gu.municao, pente: Math.round(st.pente * NIVEL.pente[nv]), pentes: gu.pentes, pentesMax: pentesMax(m, gu), emZona,
      dano: Math.round(st.dano * NIVEL.dano[nv] * (1 + 0.12 * (m.jogadores[gu.dono]?.melhorias[U_DANO] ?? 0))),
      cadencia: st.cadencia * NIVEL.cadencia[nv], alcance: Math.round(alcanceDe(gu.tipo, z, gu.nivel, pr && temNo(m, gu.dono, R1A1) ? pr.area : 0)), alcanceMin: st.alcanceMin,
      area: st.area, fogo: gu.fogo, precoNivel: precoNivel(m, gu), reembolso: valorReembolso(m, gu), precoPente: precoPente(m, gu),
      alvoX, alvoY,
      apc: !!gu.apc,
      elite: !!gu.elite,
      bordaX: gu.borda ? gu.borda.x : NaN, bordaY: gu.borda ? gu.borda.y : NaN, frenteX: gu.borda ? gu.borda.nx : NaN, frenteY: gu.borda ? gu.borda.ny : NaN,
    }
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
      zonas: m.zonas.map((z) => ({ id: z.id, dono: z.dono, pts: z.pts, celulas: z.celulas, rompida: z.rompida })),
      segmentos: m.segmentos.map((s) => ({ celulas: s.celulas, portao: s.portao, zona: s.zona })),
      tracos: m.murosAvulsos.map((w) => ({ pts: w.pts, dono: w.dono })),
      navios: m.navios.map((n) => ({ id: n.id, dono: n.dono, x: n.x, y: n.y })),
      especiais: m.especiais.map((s) => ({ predio: s.predio, tipo: s.tipo, dono: s.dono })),
      fogo: m.fogos.flatMap((f) => f.celulas),
      desabados: Array.from(m.desabado.keys()).filter((b) => m.desabado[b]),
      escombros: m.escombros.slice(),
      guarnicoes: m.guarnicoes.map((g) => ({ id: g.id, predio: g.predio, andar: g.andar, tipo: g.tipo, dono: g.dono, ativa: g.ativa, movel: g.movel, nivel: g.nivel, bx: g.borda ? g.borda.x : NaN, by: g.borda ? g.borda.y : NaN })),
      holds: m.holds.filter((h) => h.dono >= 0).map((h) => ({ x: h.x, y: h.y, rExt: h.rExt, rInt: h.rInt, dono: h.dono })),
      corredores: m.corredores.map((c) => ({ pts: c.pts, dono: c.dono })),
      focos: m.focos.map((f) => ({ ...f })),
      marcas: m.marcas.map((k) => ({ x: k.x, y: k.y, dono: k.dono })),
      nevoas: m.nevoas.map((k) => ({ x: k.x, y: k.y, r: k.r, dono: k.dono })),
      ninhos: m.ninhos.map((n) => ({ predio: n.predio, dono: n.dono })),
      colonias: m.coloniasH.map((c) => ({ predio: c.predio, tipo: c.tipo, dono: c.dono, filha: c.filha, vista: c.vista, nivel: c.nivel })),
      armadilhasH: m.armadilhasH.map((a) => ({ id: a.id, tipo: a.tipo, dono: a.dono, x: a.x, y: a.y, vista: a.vista })),
      portas, patamares, interiores,
      armadilhas: m.armadilhas.filter((a) => a.ativa).map((a) => ({ id: a.id, tipo: a.tipo, dono: a.dono, x: a.x, y: a.y, raio: ARMADILHAS[a.tipo].raio, minas: a.minas.filter((c) => c >= 0) })),
      luzes: m.luzes.map((l) => ({ x: l.x, y: l.y, r: l.r, dono: l.dono, ceu: l.ate >= 0 })),
      pontesCaidas: celulasPontesCaidas(m),
      muros: m.segmentos.filter((sg) => sg.zona < 0 && !sg.rompido).map((sg) => ({ celulas: sg.celulas, dono: sg.dono })),
    }
  }

  /** aeronaves e bombardeios pendentes: [tipo(0 heli,1 resgate,2 bombardeiro,3 drone), x, y, z, ang, dono] */
  aeronaves(): number[] {
    const m = this.m, out: number[] = []
    for (const a of m.aeronaves) out.push(a.tipo === 'heli' ? 0 : a.tipo === 'resgate' ? 1 : 3, a.x, a.y, a.z, a.ang, a.dono)
    for (const b of m.bombardeios) {
      const ini = m.emPassos(3), f = (m.passo - (b.t - ini)) / (ini + 8)
      out.push(2, b.ax + (b.bx - b.ax) * (f * 1.6 - 0.3), b.ay + (b.by - b.ay) * (f * 1.6 - 0.3), 120, 0, b.dono)
    }
    return out
  }
}

export { FASE_COMBATE, FASE_FIM, FASE_PREP }
