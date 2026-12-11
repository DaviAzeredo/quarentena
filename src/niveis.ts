import { TIME_EXERCITO, TIME_ZUMBI, type ConfigPartida } from './nucleo/mundo.ts'
import type { ConfigSala, MembroSala } from './rede/sala.ts'

/*
 * NIVEIS (ordem do dono, 2026-12-10): cada mapa e um nivel, do 1 ao 5, com escada separada para
 * exercito e horda. Vencer o N libera o N+1 do mesmo lado. Cada nivel libera mais SP na arvore.
 * O SP e a duracao entram na ConfigPartida (deterministica, igual em todos os aparelhos);
 * o perfil local so decide o que o menu deixa escolher.
 */
export interface Nivel {
  n: number
  mapa: string
  nome: string
  /** frase curta do cartao */
  resumo: string
  populacao: number
  sp: number
  duracaoS: number
  /**
   * fim por tempo: o exercito vence com esta fracao dos civis vivos. Calibrada na partida IA contra IA
   * do nivel com a semente dele (ferramentas/niveis.ts, 2026-12-10): quem joga como a IA fica perto
   * da meta, o exercito parado fica abaixo e a horda parada fica acima. No fim do tempo dos mapas
   * grandes quase todos morrem com ou sem jogador; por isso os niveis 3 e 4 duram 30 min.
   */
  metaVivos: number
  /** semente fixa: o nivel e sempre a mesma cidade com os mesmos focos (a calibracao vale) */
  semente: number
  /** Operacao Extracao na janela final (so o nivel 5; nucleo/extracao.ts) */
  extracao?: boolean
}

export const NIVEIS: Nivel[] = [
  { n: 1, mapa: 'fundao', nome: 'Ilha do Fundão', resumo: 'Campus e pontes. O primeiro contato.', populacao: 10000, sp: 10, duracaoS: 20 * 60, metaVivos: 0.2, semente: 4242 },
  { n: 2, mapa: 'procedural', nome: 'Cidade do rio', resumo: 'Bairros cortados por um rio; as pontes decidem.', populacao: 30000, sp: 15, duracaoS: 30 * 60, metaVivos: 0.45, semente: 7 },
  { n: 3, mapa: 'copacabana', nome: 'Copacabana', resumo: 'Prédios colados e ruas estreitas.', populacao: 50000, sp: 20, duracaoS: 30 * 60, metaVivos: 0.28, semente: 7 },
  { n: 4, mapa: 'zonasul', nome: 'Zona Sul', resumo: 'Leme, Copacabana, Ipanema e Lagoa.', populacao: 100000, sp: 25, duracaoS: 30 * 60, metaVivos: 0.2, semente: 11 },
  { n: 5, mapa: 'ilhas', nome: 'Ilhas', resumo: 'Fundão e Governador: 60 km² e 200 mil pessoas.', populacao: 200000, sp: 30, duracaoS: 120 * 60, metaVivos: 0.04, semente: 7, extracao: true },
]

/*
 * SURTO CURTO (Etapa 2, ordem do dono 2026-12-10): 12 min de combate num setor do mapa do nivel, com
 * 3 a 15 mil civis, preparacao com relogio, dia e noite condensados (um ciclo inteiro em 9,5 min:
 * 5 de dia, 3,5 de noite) e economia mais rapida. Nao sobe a escada (o perfil nao grava).
 */
export interface Surto { populacao: number; setor: number; prepS: number; metaVivos: number }
export const SURTO_DURACAO_S = 12 * 60
/** escala do ciclo: CICLO x 0,5 = 300 s de dia, 30 de tarde, 210 de noite e 30 de manha */
export const SURTO_CICLO = 0.5
/** renda x1,5 (exercito por segundo e por abate; biomassa da horda) e caixa maior: 12 min nao esperam juntar */
export const SURTO_RENDA = 1.5
export const SURTO_DINHEIRO = 15000
export const SURTO_BIOMASSA = 80
/** por nivel: civis, raio do setor (m), preparacao (s) e meta de vivos (calibrada IA x IA, ferramentas/niveis.ts) */
export const SURTOS: Surto[] = [
  { populacao: 3000, setor: 450, prepS: 60, metaVivos: 0.1 },
  { populacao: 6000, setor: 450, prepS: 75, metaVivos: 0.4 },
  { populacao: 9000, setor: 400, prepS: 75, metaVivos: 0.55 },
  { populacao: 12000, setor: 550, prepS: 90, metaVivos: 0.43 },
  { populacao: 15000, setor: 500, prepS: 90, metaVivos: 0.38 },
]
// Medido 2026-12-10 (CURTO=1 ferramentas/niveis.ts, semente do nivel), vivos aos 12 min
// (exercito parado / IA x IA / horda parada): 1: 0 / 13 / 89; 2: 29 / 48 / 97; 3: 22 / 64 / 96;
// 4: 26 / 57 / 96; 5 com setor de 650 m: 57 / 64 / 98 (ralo, quase sem separacao), com 500 m: 31 / 44.
// Meta ~0,85 da IA x IA: quem joga como a IA vence por pouco, o parado perde.
// Etapa 3 (doutrinas e economia por faixas, 2026-12-10), de novo: 1: 0 / 12; 2: 29 / 53; 3: 22 / 65;
// 4: 26 / 51; 5: 31 / 45. So a meta do 4 desce (0,5 -> 0,43: a IA ficava em cima dela).
export function surto(n: number): Surto { return SURTOS[Math.max(1, Math.min(SURTOS.length, n | 0)) - 1] }

/** sala do Surto Curto no mapa do nivel n */
export function salaDoSurto(n: number): ConfigSala {
  const nv = nivel(n)
  return { mapa: nv.mapa, populacao: surto(n).populacao, semente: nv.semente, nivel: nv.n, curto: true }
}

/** semente fixa do nivel 1: o guia aponta sempre os mesmos predios */
export const SEMENTE_NIVEL1 = 4242
// Medido 2026-12-10, vivos no fim (exercito parado / IA x IA / horda parada):
//   2: 35 / 54 / 98 (semente 7; com 11 e 23 a IA x IA cai a 33-35: por isso a semente e fixa)
//   3: 0 / 32 / 55 em 30 min (em 45 min: 0 / 7 / 14, sem separacao)
//   4: 15 / 23 / 79 em 30 min, semente 11 (em 60 min: 0 / 2 / 2)
//   5: 3 / 4 / 100 em 2 h (a horda parada e contida em 7 min); o 5 nao libera nada, fica com as 2 h do dono
// Etapa 3 (doutrinas e economia por faixas, 2026-12-10), 30 min: 1: 11 / 59 / 41 (20 min); 2: 35 / 53 / 97;
//   3: 0 / 33 / 53; 4: 15 / 25 / 66. Metas mantidas. 5: IA x IA 4% em 2 h (75/39/22/4 a cada 30 min), igual a antes.
// Etapa 4 (Operacao Extracao no 5): IA x IA abre aos 97 min, evacua 4.581 (15% da base, 2 estrelas) e vence;
//   o exercito parado abre aos 55 min, evacua 3.801 e perde com 3,9% vivos (meta 4%).

export function nivel(n: number): Nivel { return NIVEIS[Math.max(1, Math.min(NIVEIS.length, n | 0)) - 1] }

/** sala de um nivel (o que viaja na rede) */
export function salaDoNivel(n: number): ConfigSala {
  const nv = nivel(n)
  return { mapa: nv.mapa, populacao: nv.populacao, semente: nv.semente, nivel: nv.n }
}

/**
 * Lista de jogadores e regras da simulacao. Nivel 1 e manso (sem comandante nem aprendizado; na
 * horda, defesa so nos postos e biomassa 300). Sala sem nivel (atalhos de teste): 30 SP e 2 h.
 */
export function configDe(membros: MembroSala[], cfg: ConfigSala): ConfigPartida {
  // cada humano leva o nivel que o perfil DELE liberou no lado em que esta (liberacao.ts)
  const jogadores = membros.map((m) => ({ time: m.time, humano: true, ...(m.lib ? { liberado: m.lib[m.time === TIME_ZUMBI ? 1 : 0] } : {}) }))
  const nv = cfg.nivel ? nivel(cfg.nivel) : null
  if (nv && cfg.curto) {
    const s = surto(nv.n)
    if (!jogadores.some((j) => j.time === TIME_EXERCITO)) jogadores.push({ time: TIME_EXERCITO, humano: false })
    if (!jogadores.some((j) => j.time === TIME_ZUMBI)) jogadores.push({ time: TIME_ZUMBI, humano: false })
    return {
      semente: cfg.semente, populacao: cfg.populacao, jogadores, zumbisPorFoco: 10, arvore: true,
      sp: nv.sp, duracaoS: SURTO_DURACAO_S, metaVivos: s.metaVivos, setor: s.setor, prepS: s.prepS,
      ciclo: SURTO_CICLO, renda: SURTO_RENDA, dinheiro: SURTO_DINHEIRO, biomassa: SURTO_BIOMASSA,
    }
  }
  const extra = nv ? { sp: nv.sp, duracaoS: nv.duracaoS, metaVivos: nv.metaVivos, ...(nv.extracao ? { extracao: true } : {}) } : {}
  // nivel 1 manso so para quem joga sozinho; online o nivel 1 e partida normal com os numeros dele
  if (nv?.n === 1 && membros.length === 1) {
    if (jogadores[0]?.time === TIME_ZUMBI) return { semente: cfg.semente, populacao: cfg.populacao, jogadores: [...jogadores, { time: TIME_EXERCITO, humano: false }], zumbisPorFoco: 6, arvore: true, comandante: false, aprender: false, biomassa: 300, tutorial: true, ...extra }
    // exercito no nivel 1 e o tutorial e abre a escada: quem fez o que a Ines pediu nao pode perder.
    // Medido (ferramentas/niveis.ts, semente 4242, 1 zumbi por foco): so o roteiro 11 a 19% (varia com
    // onde caem os esquadroes; no navegador 14%), parado 11%, a defesa da IA 55%. Meta 8%: abaixo do
    // pior seguidor; quase vitoria certa, o parado tambem passa (escolha consciente, 2026-12-10)
    return { semente: cfg.semente, populacao: cfg.populacao, jogadores, zumbisPorFoco: 1, arvore: true, comandante: false, aprender: false, ...extra, metaVivos: 0.08 }
  }
  if (!jogadores.some((j) => j.time === TIME_EXERCITO)) jogadores.push({ time: TIME_EXERCITO, humano: false })
  // sem horda humana: a horda da IA e um jogador (biomassa, colonias e poderes; iaHorda.ts)
  if (!jogadores.some((j) => j.time === TIME_ZUMBI)) jogadores.push({ time: TIME_ZUMBI, humano: false })
  // o exercito humano comeca com o kit enxuto e libera o resto pela arvore
  return { semente: cfg.semente, populacao: cfg.populacao, jogadores, zumbisPorFoco: 10, arvore: true, ...extra }
}
