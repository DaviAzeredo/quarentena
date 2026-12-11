/** Unidades: metros, segundos. Mundo em x (leste), y (norte), z (altura). */
export const CEL = 3 // celula da grade da rua (m)
export const CEL_INT = 1.5 // celula da laje dentro do predio (m)
export const PE_DIREITO = 3 // m por andar
export const DEGRAUS = 18 // degraus por andar (2 lances de 9)
/** Um passo do mundo vale 0,4 s de jogo: a 1x o jogo anda no ritmo que o David pediu
 * (o antigo 4x) sem custar 4 passos por tick. Tudo que conta tempo usa segundos -> emPassos. */
export const DT = 0.4 // s por passo do mundo
export const PASSOS_POR_S = 1 / DT
/** ticks do lockstep por segundo real (o relogio solta um lote a cada 100 ms; rede/driver.ts) */
export const TICKS_POR_S = 10

// tipos de entidade
export const T_VAZIO = 0
export const T_CIVIL = 1
export const T_ZUMBI = 2
export const T_SOLDADO = 3

// estados do civil
export const C_CALMO = 0
export const C_PANICO = 1
export const C_SALVO = 2 // dentro de zona segura
export const C_ABRIGADO = 3 // dentro de predio, parado
export const C_HOLD = 4 // seguro num ponto de contencao

// estados do zumbi
export const Z_VAGANDO = 0
export const Z_CACANDO = 1
export const Z_CERCO = 2 // batendo em muro, portao ou porta
export const Z_CONVOCADO = 3 // grito
export const Z_EMBOSCADA = 4 // estalador escondido num predio
export const Z_ORDEM = 5 // seguindo a ordem do comandante da horda (decide a cada 4 passos, como o cerco)

// estados do soldado
export const S_SUBINDO = 0
export const S_POSTO = 1

// mutacoes do zumbi (sub)
export const M_COMUM = 0
export const M_BAIACU = 1 // muita vida e ataque, arromba muro
export const M_CORREDOR = 2 // rapido
export const M_ESTALADOR = 3 // se esconde em predio e embosca quem passa
export const M_CUSPIDOR = 4 // cospe acido de longe no soldado (rua e posto no teto)
export const M_ESCALADOR = 5 // entra pela janela: ignora barricada e tranca, sobe escada rapido
export const M_PUSTULENTO = 6 // estoura ao morder ou morrer: fere a tropa e infecta civis em volta
/** mutacoes que existem (indice de MUTACOES) */
export const N_MUTACOES = 7
/** cor do ponto de cada mutacao (paleta do render): 8..11 os antigos, 5..7 os novos (12..14 sao estados) */
export const COR_MUTACAO = [8, 9, 10, 11, 5, 6, 7]
/** mutacao de uma cor do ponto (inversa de COR_MUTACAO; 12/13 estalador escondido) */
export function mutacaoDaCor(k: number): number { return k === 12 || k === 13 ? M_ESTALADOR : COR_MUTACAO.indexOf(k) }

// guarnicoes (sub do soldado)
export const G_INFANTARIA = 0
export const G_ATIRADOR = 1
export const G_MORTEIRO = 2
export const G_METRALHADORA = 3
/** obus de telhado (arvore R2-A2): mapa inteiro, zona cega perto */
export const G_OBUS = 4

// celulas da grade
export const G_LIVRE = 0
export const G_PREDIO = 1
export const G_AGUA = 2
export const G_MURO = 3
export const G_PORTAO = 4
/** escombro de predio desabado: ninguem atravessa */
export const G_ESCOMBRO = 5
/** linha de fogo do bombardeio incendiario (arvore R3-A1): ninguem atravessa enquanto queima */
export const G_FOGO = 6

export const INF = 0xffff

export interface StatsGuarnicao {
  nome: string
  soldados: number
  custo: number
  alcanceBase: number // m
  alcancePorM: number // m de alcance por m de altura
  alcanceMin: number
  cadencia: number // tiros/s por soldado
  dano: number
  acerto: number // 0..1
  pente: number // tiros por pente
  pentes: number // pentes fora da zona
  recarga: number // s
  area: number // raio de dano em area (m), 0 = alvo unico
}

export const GUARNICOES: StatsGuarnicao[] = [
  { nome: 'Infantaria', soldados: 4, custo: 800, alcanceBase: 32, alcancePorM: 0.9, alcanceMin: 0, cadencia: 1.2, dano: 45, acerto: 0.55, pente: 30, pentes: 6, recarga: 2.5, area: 0 },
  { nome: 'Sniper', soldados: 1, custo: 1000, alcanceBase: 70, alcancePorM: 2.2, alcanceMin: 0, cadencia: 0.6, dano: 400, acerto: 0.92, pente: 5, pentes: 6, recarga: 3, area: 0 },
  { nome: 'Morteiro', soldados: 2, custo: 1500, alcanceBase: 110, alcancePorM: 1, alcanceMin: 18, cadencia: 0.2, dano: 220, acerto: 1, pente: 4, pentes: 3, recarga: 5, area: 7 },
  { nome: 'Torreta', soldados: 2, custo: 1200, alcanceBase: 28, alcancePorM: 0.6, alcanceMin: 0, cadencia: 7, dano: 30, acerto: 0.45, pente: 100, pentes: 4, recarga: 4, area: 0 },
  { nome: 'Obus', soldados: 2, custo: 2600, alcanceBase: 9000, alcancePorM: 0, alcanceMin: 60, cadencia: 0.1, dano: 260, acerto: 1, pente: 3, pentes: 4, recarga: 8, area: 11 },
]
/** navio de apoio (arvore R2-B2): so na agua com folga; salva na maior aglomeracao do alcance */
/**
 * PREDIOS ESPECIAIS (converter um predio comum): base militar gera esquadrao; hospital pesquisa a cura.
 * Os dois chamam a horda (fonte forte do atrator); zumbi dentro ou na porta tira vida do predio, e
 * com vida 0 ele desaba (o progresso daquele hospital se perde).
 */
/**
 * OPERACOES ESPECIAIS (Ramo 3 da arvore): habilidades com cargas, so no combate.
 *   para     paraquedistas: pelotao de elite de 8 no ponto, ja cacando (nao reembolsa). Nivel `nivel`
 *            ao pousar, vida x`vida`, `pentes` a mais, e na tatica cada um vale `peso` soldados:
 *            encara horda maior antes de recuar, nao escolta civil nem evacua predio (so caca)
 *   fogo     linha de ate `comp` m, `meia` celulas de cada lado, por `dur` s; queima zumbi que esta nela
 *   pesado   linha de `impactos` explosoes de raio `raio`; derruba todo predio que pegar
 *   apc      blindado: 1 veiculo com vida `vida` e a metralhadora da torreta; so anda na rua
 *   cura     projetil (exige a pesquisa do hospital): zumbi no raio vira civil em `tempo` s; quem esta
 *            curando passa a cura por contato (`contato` m) com chance `chance` por s, ate `geracoes`
 */
export const OPS = {
  para: { nivel: 4, vida: 2, pentes: 4, peso: 3 },
  fogo: { comp: 200, meia: 1, dur: 40, danoPorS: 40 },
  pesado: { comp: 260, impactos: 10, raio: 16, dano: 3000 },
  apc: { vida: 3000 },
  cura: { raio: 14, tempo: 8, contato: 2.5, chance: 0.35, geracoes: 3 },
}
export const E_BASE = 1, E_HOSPITAL = 2
export const ESPECIAL = {
  custo: [0, 2500, 2000], nome: ['', 'Base militar', 'Hospital improvisado'], maxPorTipo: 2,
  /** base: um esquadrao de 8 a cada `cada` s, se houver `custo` no caixa e menos de `vivos` dela em campo */
  base: { cada: 90, custo: 300, vivos: 6 },
  /** hospital: 100% em `segundos` com um hospital; cada hospital a mais rende `extra` */
  hospital: { segundos: 2400, extra: 0.5 },
  /** vida por segundo que cada zumbi dentro (ou na porta) arranca */
  danoZumbi: 3,
}
export const NAVIO = { custo: 3000, alcance: 520, salva: 4, cada: 10, dano: 200, raio: 9, folga: 4, max: 2 }

export interface StatsZumbi { nome: string; hp: number; vel: number; degrausPorS: number; danoMuro: number; ataque: number; custo: number; descricao: string }
export const MUTACOES: StatsZumbi[] = [
  { nome: 'Comum', hp: 100, vel: 2.9, degrausPorS: 4, danoMuro: 4, ataque: 25, custo: 0, descricao: 'Persegue o alvo visivel mais perto.' },
  { nome: 'Baiacu', hp: 1200, vel: 1.6, degrausPorS: 2.5, danoMuro: 24, ataque: 80, custo: 40, descricao: 'Muita vida e ataque. Arromba muro e barricada.' },
  { nome: 'Corredor', hp: 70, vel: 4.6, degrausPorS: 8, danoMuro: 3, ataque: 20, custo: 15, descricao: 'Rapido: alcanca quem foge.' },
  { nome: 'Estalador', hp: 160, vel: 3.8, degrausPorS: 6, danoMuro: 6, ataque: 45, custo: 30, descricao: 'Se esconde num predio e embosca quem passa. Invisivel ao exercito ate um soldado ou drone achar.' },
  { nome: 'Cuspidor', hp: 90, vel: 2.6, degrausPorS: 4, danoMuro: 4, ataque: 20, custo: 25, descricao: 'Cospe acido a 15 m no soldado da rua e a 25 m no posto do teto. Para a tropa de longe.' },
  { nome: 'Escalador', hp: 110, vel: 3.4, degrausPorS: 12, danoMuro: 3, ataque: 30, custo: 30, descricao: 'Entra pela janela: barricada e tranca nao seguram. Sobe escada correndo atras de quem se abriga.' },
  { nome: 'Pustulento', hp: 140, vel: 2.2, degrausPorS: 3, danoMuro: 8, ataque: 25, custo: 25, descricao: 'Estoura ao morder ou ao morrer: fere soldados a 7 m e infecta civis a 4 m.' },
]
/**
 * Mutantes novos (numeros):
 *   cuspe     a cada `cada` s, `dano` no soldado mais perto: rua ate `rua` m, posto no teto ate `posto` m
 *   estouro   ao morder ou morrer: `dano` em soldado da rua a `raio` m, civil a `infecta` m vira zumbi
 */
export const CUSPE = { cada: 2, dano: 30, rua: 15, posto: 25 }
export const ESTOURO = { dano: 140, raio: 7, infecta: 4 }

export const VEL = {
  civilCalmo: 1.1,
  civilPanicoMax: 3.2,
  civilPanicoMin: 1.7,
  soldado: 2.6,
  /** esquadrao na rua: andando enquanto atira (o comum, a 2,6, alcanca) e correndo sem atirar (escapa do comum, nao do corredor) */
  soldadoAtirando: 1.3,
  soldadoCorrendo: 3.6,
  degrausCivil: 5,
  degrausSoldado: 6,
}

export const CUSTO = {
  zonaBase: 300, // ordem do dono (2026-12-05): zona barata (era 1000 + 8 $/m)
  muroPorM: 3,
  portao: 300,
  barricadaPorta: 250,
  barricadaPatamar: 150,
  corredorPor10m: 40,
  hold: 400,
}

export const LIMITE = {
  zonasPorJogador: 3,
  areaZona: 150000, // m2 (60 mil era um quadrado de ~245 m: pequeno demais, relato do David 2026-12-10)
  verticesZona: 24,
  portoesPorZona: 4,
  holdsPorJogador: 4,
  corredoresPorJogador: 8,
  focosPorJogador: 3,
}

export const HP = {
  muroSegmento: 500,
  portao: 900,
  barricadaPorta: 450,
  barricadaPatamar: 300,
  civil: 1,
  soldado: 100,
}

export const RECARGA = { // s
  bombardeio: 60,
  drone: 20,
  helicoptero: 50,
  resgate: 45,
  grito: 25,
  novoFoco: 120,
}

/** dinheiro do exercito: renda continua + premio por abate */
export const RENDA = { porSegundo: 45, porAbate: 2 }

export const BIOMASSA = { marca: 20, novoFoco: 30, porSegundo: 1 }
/**
 * Poderes da horda (jogador zumbi). Custo em biomassa, recarga em s, raios em m.
 * - frenesi: os seus zumbis no raio correm mais por um tempo
 * - despertar: os seus zumbis parados dentro de predios saem e vao ao ponto (marca)
 * - acido: corroi muro, portao e barricada de porta no raio
 * - nevoa: zumbi dentro some da tela do exercito e so leva tiro de perto
 * - ninho: predio com porta que solta zumbis; acaba com tropa no predio, soldado na porta ou desabamento
 * - esporos: infecta civis expostos no raio, longe da tropa
 */
export const PODERES = {
  frenesi: { custo: 25, recarga: 30, raio: 50, dur: 12, fator: 1.6 },
  despertar: { custo: 30, recarga: 40, raio: 100, max: 400 },
  acido: { custo: 40, recarga: 45, raio: 15, dano: 450 },
  nevoa: { custo: 35, recarga: 60, raio: 60, dur: 40, tiro: 25 },
  ninho: { custo: 80, max: 3, cada: 20, leva: 4, limpa: 20 },
  esporos: { custo: 50, recarga: 60, raio: 20, max: 6, tropa: 40 },
}

/**
 * Colonias da horda (jogador): predio com porta que gera mutantes, como a base militar gera tropa.
 * Indice = mutacao (M_BAIACU, M_CORREDOR, M_ESTALADOR). Corredores no kit; estaladores e baiacus
 * pela arvore. Estalador nasce escondido dentro (emboscada) ate `escondidos` por colonia; corredor e
 * baiacu saem pela porta e cacam (baiacu ate `baiacusVivos` do jogador vindos de colonia ou nao).
 * Acaba com tropa dentro, soldado a `limpa` m da porta ou desabamento. Expansao (arvore): a cada
 * `expansao.cada` s a colonia pode tomar um predio vizinho a `expansao.raio` m (no maximo
 * `tetoTotal` por tipo, uma colonia nova por passo no mapa todo).
 */
export const COLONIA = {
  /** indice 0 = tumor (nao gera mutante: rende biomassa, `leva` a cada `cada` s) */
  nome: ['Tumor', 'Colônia de baiacus', 'Colônia de corredores', 'Colônia de estaladores', 'Colônia de cuspidores', 'Colônia de escaladores'],
  custo: [70, 140, 60, 90, 100, 100],
  cada: [10, 50, 20, 30, 30, 30],
  leva: [5, 1, 3, 1, 1, 2],
  /** nivel da colonia (1..3): fator no intervalo e preco da subida (fracao do custo) */
  nivel: { cada: [1, 0.75, 0.55], preco: [0.6, 0.9] },
  teto: 2,
  tetoTotal: 8,
  escondidos: 8,
  baiacusVivos: 12,
  limpa: 20,
  expansao: { cada: 75, raio: 90 },
}

/**
 * ARMADILHAS DA HORDA (na rua, fora de zona; preparacao ou combate). O espelho das do exercito.
 *   casulo   escondido: quando um soldado passa a `gatilho` m, soltam `leva` zumbis (emboscada contra
 *            a tropa; civil nao aciona, senao vira foco de graca)
 *   bolsa    escondida: soldado a `gatilho` m (ou o comando detonar) estoura: `dano` na tropa a `raio`
 *            m e corroi barricada, muro e portao (`estrutura`); civil nao infecta
 * Casulo e bolsa so armam `ARMADILHA_H.arma` s depois de postas (as da preparacao, depois do surto),
 * nao podem ficar a menos de `longeTropa` m da tropa e, no surto, cada uma tem `recarga` s.
 *   bile     visivel: civil e soldado a `raio` m andam a `lento` da velocidade por `dur` s
 * Escondidas aparecem para o exercito com drone por cima ou soldado a `ve` m; explosao do exercito
 * (morteiro, obus, bombardeio, C4) a destroi.
 */
export const AH_CASULO = 0, AH_BOLSA = 1, AH_BILE = 2
export const ARMADILHAS_H = [
  { nome: 'Casulo', custo: 40, max: 4, gatilho: 8, leva: 6, raio: 8, descricao: 'Escondido na rua: quando um soldado passa a 8 m, 6 zumbis rompem o casulo. Arma 30 s depois de posto.' },
  { nome: 'Bolsa ácida', custo: 30, max: 6, gatilho: 3, raio: 8, dano: 220, infecta: 0, estrutura: 400, descricao: 'Escondida: estoura com soldado em cima (ou quando você mandar). Fere a tropa a 8 m e corrói barricada e muro. Arma 30 s depois de posta.' },
  { nome: 'Bile', custo: 25, max: 3, raio: 12, dur: 90, lento: 0.45, descricao: 'Poça visível por 90 s: civil e soldado dentro andam a menos da metade da velocidade.' },
]
export const VE_ARMADILHA_H = 12
export const ARMADILHA_H = { arma: 30, longeTropa: 25, recarga: 15 }

/** drone do exercito: varre em circulo e revela emboscadas */
export const DRONE = { custo: 300, vel: 14, raio: 45, duracao: 90, altura: 28 }
/** soldado revela emboscada a esta distancia (m) */
export const RAIO_DESCOBRE_SOLDADO = 20

/** raios em unidades de custo de campo (2 por celula ortogonal) */
/** meta do exercito: civis seguros (zona + resgatados) no fim das 2 h; tambem as tres estrelas */
export const META_SEGUROS = 0.75

export const CAMPO = {
  base: 40, // deslocamento inicial das fontes de perigo (uivador comeca em 0)
  // perigo vai alem do raio de panico: serve de mascara para o campo de alvo (so expande perto de zumbi)
  perigoLimite: 40 + 2 * 26 + 2,
  calma: 40 + 2 * 12, // alem disto o civil pode se acalmar
  panico: 40 + 2 * 6,
  panicoSalvo: 40 + 2 * 1,
  visao: 2 * 26, // zumbi ve alvo a ~78 m
}

// ------------------------------------------------------------------ rodada 4
/** nivel das guarnicoes fixas e do esquadrao (1..4): multiplicadores por nivel e preco da subida (fracao do custo base) */
export const NIVEL = {
  max: 4,
  dano: [1, 1.3, 1.6, 2],
  cadencia: [1, 1.15, 1.3, 1.5],
  alcance: [1, 1.1, 1.2, 1.3],
  pente: [1, 1.25, 1.5, 2],
  preco: [0.6, 0.9, 1.3], // de 1 para 2, 2 para 3, 3 para 4
}
/** reembolso: inteiro na preparacao, metade no surto */
export const REEMBOLSO = { preparacao: 1, combate: 0.5 }
/** reabastecer pentes fora da zona: fracao do custo base por pente */
export const PRECO_PENTE = 0.05

// armadilhas (na rua, guardadas por celula)
export const A_ESPINHOS = 0
export const A_MINAS = 1
export const A_C4 = 2
export const A_HOLOFOTE = 3
export interface StatsArmadilha { nome: string; custo: number; raio: number; dano: number; durabilidade: number; descricao: string }
export const ARMADILHAS: StatsArmadilha[] = [
  { nome: 'Espinhos', custo: 250, raio: 4.5, dano: 30, durabilidade: 4000, descricao: 'Fere e atrasa quem passa (30/s, metade da velocidade). Gasta com o uso.' },
  { nome: 'Campo minado', custo: 450, raio: 9, dano: 350, durabilidade: 7, descricao: 'Sete minas: zumbi que pisa explode tudo a 5 m. Civil nao aciona, mas morre na explosao.' },
  { nome: 'C4', custo: 350, raio: 10, dano: 600, durabilidade: 1, descricao: 'Detone quando quiser: derruba ponte, muro e barricada no raio.' },
  { nome: 'Holofote', custo: 300, raio: 45, dano: 0, durabilidade: 1, descricao: 'A noite, ilumina 45 m: as tropas enxergam o alcance inteiro ali.' },
]
export const MINA = { raioGatilho: 1.6, raioExplosao: 5 }
export const C4 = { estrutura: 1800 }
/** atraso dos espinhos: fator na velocidade do zumbi */
export const ATRASO_ESPINHOS = 0.5

/** ponte: vida para C4, morteiro e bombardeio */
export const HP_PONTE = 1500

/** ciclo de dia e noite (s): dia, entardecer, noite, amanhecer */
export const CICLO = { dia: 600, tarde: 60, noite: 420, manha: 60 }
/** lanterna da tropa (m): a noite cada guarnicao e esquadrao enxerga e ilumina isto em volta */
export const LANTERNA = 24
/** a noite a tropa so enxerga esta fracao do alcance (o resto so onde ha luz) */
export const VISAO_NOITE = 0.35
/** sinalizador: luz no ceu por um tempo */
export const SINALIZADOR = { custo: 150, raio: 70, duracao: 40 }
/** ordem de fogo do morteiro: tiros no ponto mandado e dano em estrutura por granada */
export const FOGO_MORTEIRO = { tiros: 8, estrutura: 220 }
/** muro avulso (barra rua sem zona): $ por metro */
export const MURO_AVULSO = { porM: 5, maxM: 120 }
/** raio do ponto de contencao (m) e preco por metro de raio */
export const HOLD = { min: 12, max: 45, padrao: 28 }

/** melhorias do exercito (tela de loadout): 3 niveis cada, preco por nivel */
export interface StatsMelhoria { nome: string; descricao: string; precos: number[] }
export const MELHORIAS: StatsMelhoria[] = [
  { nome: 'Municao perfurante', descricao: '+12% de dano em toda tropa por nivel.', precos: [1500, 3000, 5000] },
  { nome: 'Pentes extras', descricao: '+2 pentes fora da zona por nivel (vale para tropa nova).', precos: [1000, 2000, 3500] },
  { nome: 'Otica noturna', descricao: '+20% de visao a noite por nivel.', precos: [1200, 2400, 4000] },
  { nome: 'Engenharia', descricao: '+25% de vida em muro, portao e barricada novos por nivel.', precos: [1200, 2500, 4500] },
  { nome: 'Logistica', descricao: '-25% no preco de reabastecer e de subir nivel, por nivel.', precos: [1000, 2000, 3500] },
]
export const U_DANO = 0
export const U_PENTES = 1
export const U_NOITE = 2
export const U_ENGENHARIA = 3
export const U_LOGISTICA = 4

/** celulas a partir das quais o mapa e "muito grande": perigo, alvo e atrator na grade grossa (6 m), agenda e mascaras mais economicas */
export const MAPA_MUITO_GRANDE = 3000000
/** acima disto o atrator (sem limite, o mapa inteiro) vai para a grade grossa em fatias: na Zona Sul (1,9 milhao de celulas) era um pico de 35 ms a cada 16 s */
export const ATRATOR_GROSSO = 1000000

/** bit na cor do ponto: zumbi dentro de predio que o exercito nao ve agora (o cliente do exercito apaga; a horda ve) */
export const OCULTO_EXERCITO = 0x80
