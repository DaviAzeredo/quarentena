/*
 * ECONOMIA POR FAIXAS DA PARTIDA (Etapa 3, ordem do dono 2026-12-10). A fracao do tempo da partida
 * (segundos / duracao do nivel) decide a faixa:
 *   Inicio 0-35%   passiva do exercito x1,1 (monta a defesa antes da horda crescer); a horda segue x1
 *   Meio  35-75%   x1 (os numeros de sempre)
 *   Fim   75-100%  passiva x0,9 e o ganho (abate, mordida) cai suave de x1 a x0,7 ate o fim: o pico
 *                  tardio (horda enorme dando abate e mordida sem parar) nao vira bola de neve
 * Piso final anti-travamento: no Fim, quem esta sem saldo (exercito abaixo de 1.200, o preco de um
 * esquadrao e troco; horda abaixo de 30 de biomassa) volta a passiva cheia (x1), sem o corte.
 * Medido IA x IA (ferramentas/niveis.ts, 2026-12-10): a 1a versao (Inicio x1,2, piso x1,5 em toda faixa)
 * derrubou o nivel 3 de 32% para 10% de vivos: a horda da IA gasta tudo, vivia abaixo do piso e ganhava
 * x1,5 o jogo todo. E o Inicio x1,1 nos dois lados deixou o nivel 3 em 20%: a horda da IA cresce mais com
 * a mesma ajuda; so no exercito, 31% (perto dos 32% de antes).
 * Vale para o exercito (renda por segundo e por abate) e para a horda (biomassa por segundo e por
 * mordida), em todos os niveis e no Surto Curto (que ainda multiplica pela renda dele).
 */
import { TIME_EXERCITO, type Jogador, type Mundo } from './mundo.ts'

/** a duracao sem nivel (DURACAO_MAX_S em sim.ts; aqui sem importar o sim) */
const DURACAO_PADRAO_S = 7200

export const FAIXAS = [
  { ate: 0.35, nome: 'Início', passiva: 1.1, passivaHorda: 1, ganho: 1 },
  { ate: 0.75, nome: 'Meio', passiva: 1, passivaHorda: 1, ganho: 1 },
  { ate: 1, nome: 'Fim', passiva: 0.9, passivaHorda: 0.9, ganho: 1 },
]
/** no fim o ganho por abate e mordida desce linear ate isto */
export const GANHO_FINAL = 0.7
export const PISO = { dinheiro: 1200, biomassa: 30, passiva: 1 }

export function progresso(m: Mundo): number {
  return Math.max(0, Math.min(1, m.segundos() / (m.cfg.duracaoS ?? DURACAO_PADRAO_S)))
}

export function faixa(m: Mundo): number {
  const p = progresso(m)
  return p < FAIXAS[0].ate ? 0 : p < FAIXAS[1].ate ? 1 : 2
}

/** fator da renda passiva do jogador (no Fim, com o piso de quem esta sem saldo) */
export function fatorPassiva(m: Mundo, jog: Jogador): number {
  const k = faixa(m), ex = jog.time === TIME_EXERCITO, f = ex ? FAIXAS[k].passiva : FAIXAS[k].passivaHorda
  if (k < 2) return f
  const semSaldo = ex ? jog.dinheiro < PISO.dinheiro : jog.biomassa < PISO.biomassa
  return semSaldo ? Math.max(f, PISO.passiva) : f
}

/** fator do ganho por abate (exercito) e por mordida (horda) */
export function fatorGanho(m: Mundo): number {
  const k = faixa(m)
  if (k < 2) return FAIXAS[k].ganho
  const t = (progresso(m) - FAIXAS[1].ate) / (1 - FAIXAS[1].ate)
  return 1 + (GANHO_FINAL - 1) * t
}
