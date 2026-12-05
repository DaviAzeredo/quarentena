/** Unidades: metros, segundos. Mundo em x (leste), y (norte), z (altura). */
export const CEL = 3 // celula da grade da rua (m)
export const CEL_INT = 1.5 // celula da laje dentro do predio (m)
export const PE_DIREITO = 3 // m por andar
export const DEGRAUS = 18 // degraus por andar (2 lances de 9)
/** Um passo do mundo vale 0,4 s de jogo: a 1x o jogo anda no ritmo que o David pediu
 * (o antigo 4x) sem custar 4 passos por tick. Tudo que conta tempo usa segundos -> emPassos. */
export const DT = 0.4 // s por passo do mundo
export const PASSOS_POR_S = 1 / DT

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

// guarnicoes (sub do soldado)
export const G_INFANTARIA = 0
export const G_ATIRADOR = 1
export const G_MORTEIRO = 2
export const G_METRALHADORA = 3

// celulas da grade
export const G_LIVRE = 0
export const G_PREDIO = 1
export const G_AGUA = 2
export const G_MURO = 3
export const G_PORTAO = 4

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
]

export interface StatsZumbi { nome: string; hp: number; vel: number; degrausPorS: number; danoMuro: number; ataque: number; custo: number; descricao: string }
export const MUTACOES: StatsZumbi[] = [
  { nome: 'Comum', hp: 100, vel: 2.9, degrausPorS: 4, danoMuro: 4, ataque: 25, custo: 0, descricao: 'Persegue o alvo visivel mais perto.' },
  { nome: 'Baiacu', hp: 1200, vel: 1.6, degrausPorS: 2.5, danoMuro: 24, ataque: 80, custo: 40, descricao: 'Muita vida e ataque. Arromba muro e barricada.' },
  { nome: 'Corredor', hp: 70, vel: 4.6, degrausPorS: 8, danoMuro: 3, ataque: 20, custo: 15, descricao: 'Rapido: alcanca quem foge.' },
  { nome: 'Estalador', hp: 160, vel: 3.8, degrausPorS: 6, danoMuro: 6, ataque: 45, custo: 30, descricao: 'Se esconde num predio e embosca quem passa. Invisivel ao exercito ate um soldado ou drone achar.' },
]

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
  zonaBase: 1000,
  muroPorM: 8,
  portao: 300,
  barricadaPorta: 250,
  barricadaPatamar: 150,
  corredorPor10m: 40,
  hold: 400,
}

export const LIMITE = {
  zonasPorJogador: 3,
  areaZona: 60000, // m2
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

/** drone do exercito: varre em circulo e revela emboscadas */
export const DRONE = { custo: 300, vel: 14, raio: 45, duracao: 90, altura: 28 }
/** soldado revela emboscada a esta distancia (m) */
export const RAIO_DESCOBRE_SOLDADO = 20

/** raios em unidades de custo de campo (2 por celula ortogonal) */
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
export const MURO_AVULSO = { porM: 12, maxM: 120 }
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

/** bit na cor do ponto: zumbi dentro de predio que o exercito nao ve agora (o cliente do exercito apaga; a horda ve) */
export const OCULTO_EXERCITO = 0x80
