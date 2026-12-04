/** Unidades: metros, segundos. Mundo em x (leste), y (norte), z (altura). */
export const CEL = 3 // celula da grade da rua (m)
export const CEL_INT = 1.5 // celula da laje dentro do predio (m)
export const PE_DIREITO = 3 // m por andar
export const DEGRAUS = 18 // degraus por andar (2 lances de 9)
export const DT = 0.1 // s por passo do mundo
export const PASSOS_POR_S = 10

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

// estados do soldado
export const S_SUBINDO = 0
export const S_POSTO = 1

// mutacoes do zumbi (sub)
export const M_COMUM = 0
export const M_BRUTAMONTE = 1
export const M_CORREDOR = 2
export const M_UIVADOR = 3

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
  { nome: 'Infantaria', soldados: 4, custo: 800, alcanceBase: 32, alcancePorM: 0.9, alcanceMin: 0, cadencia: 1.6, dano: 45, acerto: 0.55, pente: 30, pentes: 6, recarga: 2.5, area: 0 },
  { nome: 'Atirador', soldados: 1, custo: 1000, alcanceBase: 70, alcancePorM: 2.2, alcanceMin: 0, cadencia: 0.6, dano: 400, acerto: 0.92, pente: 5, pentes: 6, recarga: 3, area: 0 },
  { nome: 'Morteiro', soldados: 2, custo: 1500, alcanceBase: 110, alcancePorM: 1, alcanceMin: 18, cadencia: 0.2, dano: 220, acerto: 1, pente: 4, pentes: 3, recarga: 5, area: 7 },
  { nome: 'Metralhadora', soldados: 2, custo: 1200, alcanceBase: 28, alcancePorM: 0.6, alcanceMin: 0, cadencia: 7, dano: 30, acerto: 0.45, pente: 100, pentes: 4, recarga: 4, area: 0 },
]

export interface StatsZumbi { nome: string; hp: number; vel: number; degrausPorS: number; danoMuro: number; custo: number }
export const MUTACOES: StatsZumbi[] = [
  { nome: 'Comum', hp: 100, vel: 2.6, degrausPorS: 4, danoMuro: 4, custo: 0 },
  { nome: 'Brutamonte', hp: 600, vel: 1.7, degrausPorS: 2.5, danoMuro: 20, custo: 40 },
  { nome: 'Corredor', hp: 60, vel: 4.2, degrausPorS: 7, danoMuro: 3, custo: 15 },
  { nome: 'Uivador', hp: 120, vel: 2.6, degrausPorS: 4, danoMuro: 4, custo: 25 },
]

export const VEL = {
  civilCalmo: 1.1,
  civilPanicoMax: 3.2,
  civilPanicoMin: 1.7,
  soldado: 2.6,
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
  helicoptero: 50,
  resgate: 45,
  grito: 25,
  novoFoco: 120,
}

export const BIOMASSA = { marca: 20, novoFoco: 30, porSegundo: 1 }

/** raios em unidades de custo de campo (2 por celula ortogonal) */
export const CAMPO = {
  base: 40, // deslocamento inicial das fontes de perigo (uivador comeca em 0)
  perigoLimite: 40 + 2 * 12,
  panico: 40 + 2 * 6,
  panicoSalvo: 40 + 2 * 1,
  visao: 2 * 26, // zumbi ve alvo a ~78 m
}
