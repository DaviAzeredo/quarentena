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
}

export const NIVEIS: Nivel[] = [
  { n: 1, mapa: 'fundao', nome: 'Ilha do Fundão', resumo: 'Campus e pontes. O primeiro contato.', populacao: 10000, sp: 10, duracaoS: 20 * 60, metaVivos: 0.2, semente: 4242 },
  { n: 2, mapa: 'procedural', nome: 'Cidade do rio', resumo: 'Bairros cortados por um rio; as pontes decidem.', populacao: 30000, sp: 15, duracaoS: 30 * 60, metaVivos: 0.45, semente: 7 },
  { n: 3, mapa: 'copacabana', nome: 'Copacabana', resumo: 'Prédios colados e ruas estreitas.', populacao: 50000, sp: 20, duracaoS: 30 * 60, metaVivos: 0.28, semente: 7 },
  { n: 4, mapa: 'zonasul', nome: 'Zona Sul', resumo: 'Leme, Copacabana, Ipanema e Lagoa.', populacao: 100000, sp: 25, duracaoS: 30 * 60, metaVivos: 0.2, semente: 11 },
  { n: 5, mapa: 'ilhas', nome: 'Ilhas', resumo: 'Fundão e Governador: 60 km² e 200 mil pessoas.', populacao: 200000, sp: 30, duracaoS: 120 * 60, metaVivos: 0.04, semente: 7 },
]

/** semente fixa do nivel 1: o guia aponta sempre os mesmos predios */
export const SEMENTE_NIVEL1 = 4242
// Medido 2026-12-10, vivos no fim (exercito parado / IA x IA / horda parada):
//   2: 35 / 54 / 98 (semente 7; com 11 e 23 a IA x IA cai a 33-35: por isso a semente e fixa)
//   3: 0 / 32 / 55 em 30 min (em 45 min: 0 / 7 / 14, sem separacao)
//   4: 15 / 23 / 79 em 30 min, semente 11 (em 60 min: 0 / 2 / 2)
//   5: 3 / 4 / 100 em 2 h (a horda parada e contida em 7 min); o 5 nao libera nada, fica com as 2 h do dono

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
  const jogadores = membros.map((m) => ({ time: m.time, humano: true }))
  const nv = cfg.nivel ? nivel(cfg.nivel) : null
  const extra = nv ? { sp: nv.sp, duracaoS: nv.duracaoS, metaVivos: nv.metaVivos } : {}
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
