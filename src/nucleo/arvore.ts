/*
 * ARVORE pre-missao do exercito (30 SP, refaz livre ate INICIAR). Tres ramos de cinco nos:
 *   Ramo 1 Engenharia & Fortificacao   Ramo 2 Balistica & Vigilancia   Ramo 3 Operacoes Especiais
 * Cada ramo: raiz, bifurcacao A (A1 -> A2) e bifurcacao B (B1 -> B2). No Ramo 3 o valor do no e o
 * numero de cargas compradas (cada carga custa o SP do no); os outros nos valem 0 ou 1.
 * Kit enxuto: Torreta, C4, Sniper, Morteiro, Obus e Navio so saem daqui. Jogador "livre" (IA de
 * defesa, testes e ferramentas) passa pelos portoes sem gastar SP, mas nao ganha as passivas.
 *
 * A horda tem a sua (ARVORE_HORDA, mesmo formato, mesmos 30 SP, sem cargas): Colonias, Mutacao e
 * Poderes. As duas vivem em `jogador.arvore`; o time diz qual e (temNo/liberado so do exercito,
 * temNoH/liberadoH so da horda).
 */
import { NIVEL_MAX, NIVEL_NO_EXERCITO, NIVEL_NO_HORDA } from './liberacao.ts'
import { FASE_PREP, TIME_EXERCITO, TIME_ZUMBI, type Mundo } from './mundo.ts'
import { COLONIA, M_BAIACU, M_CORREDOR, M_ESTALADOR } from './constantes.ts'

export const SP_MAX = 30
export const N_ARVORE = 15
export const R1 = 0, R1A1 = 1, R1A2 = 2, R1B1 = 3, R1B2 = 4
export const R2 = 5, R2A1 = 6, R2A2 = 7, R2B1 = 8, R2B2 = 9
export const R3 = 10, R3A1 = 11, R3A2 = 12, R3B1 = 13, R3B2 = 14

/** max: cargas por partida da habilidade ativa (ausente = sem limite alem do SP) */
export interface NoArvore { ramo: number; pai: number; tipo: 'passiva' | 'unidade' | 'ativa'; custo: number; nome: string; desc: string; max?: number }

export const RAMOS = ['Engenharia & Fortificação', 'Balística & Vigilância', 'Operações Especiais']
export const ARVORE: NoArvore[] = [
  { ramo: 0, pai: -1, tipo: 'passiva', custo: 2, nome: 'Engenharia de Campo', desc: '+2 zonas seguras e muros 15% mais baratos.' },
  { ramo: 0, pai: R1, tipo: 'passiva', custo: 3, nome: 'Arquitetura Defensiva', desc: 'Postos ganham alcance extra pela área do prédio (prédio largo, mais alcance) e soldados dentro de prédio levam 25% menos dano.' },
  { ramo: 0, pai: R1A1, tipo: 'unidade', custo: 4, nome: 'Torreta Automatizada', desc: 'Libera a Torreta: cadência altíssima, munição finita, não recarrega.' },
  { ramo: 0, pai: R1, tipo: 'unidade', custo: 3, nome: 'C4', desc: 'Libera o C4: carga na rua, detonação manual de alta potência.' },
  { ramo: 0, pai: R1B1, tipo: 'passiva', custo: 4, nome: 'Demolição', desc: 'Explosivos derrubam prédios danificados; os escombros bloqueiam as ruas em volta.' },
  { ramo: 1, pai: -1, tipo: 'passiva', custo: 2, nome: 'Visão Noturna', desc: 'Tropas enxergam 40% mais longe à noite; infectados especiais ficam destacados.' },
  { ramo: 1, pai: R2, tipo: 'unidade', custo: 3, nome: 'Sniper', desc: 'Libera o Sniper: alcance cresce com a altura do prédio; prioriza alvos com mais vida.' },
  { ramo: 1, pai: R2A1, tipo: 'unidade', custo: 5, nome: 'Obus de Telhado', desc: 'Libera o Obus: alcança o mapa inteiro, com zona cega perto.' },
  { ramo: 1, pai: R2, tipo: 'unidade', custo: 3, nome: 'Morteiro', desc: 'Libera o Morteiro: dano em área; arraste sobre prédios para pôr vários.' },
  { ramo: 1, pai: R2B1, tipo: 'unidade', custo: 5, nome: 'Navio de Apoio', desc: 'Libera o Navio: só na água; dispara salvas sobre a maior aglomeração.' },
  { ramo: 2, pai: -1, tipo: 'ativa', custo: 2, max: 3, nome: 'Paraquedistas', desc: 'Pelotão de elite: salta em qualquer ponto no nível máximo, vida em dobro, e caça hordas que a tropa comum evitaria. SP por carga, até 3 por partida.' },
  { ramo: 2, pai: R3, tipo: 'ativa', custo: 2, nome: 'Bombardeio Incendiário', desc: 'Linha de fogo temporária que a horda não atravessa. SP por carga.' },
  { ramo: 2, pai: R3A1, tipo: 'ativa', custo: 3, nome: 'Ataque Aéreo Pesado', desc: 'Demole os prédios numa linha reta e elimina grandes grupos. SP por carga.' },
  { ramo: 2, pai: R3, tipo: 'ativa', custo: 3, nome: 'Blindado (APC)', desc: 'Veículo que patrulha as ruas sozinho com metralhadora. SP por carga.' },
  { ramo: 2, pai: R3B1, tipo: 'ativa', custo: 4, nome: 'A Cura', desc: 'Projétil que cura infectados e se espalha por contato. Exige um Hospital com a pesquisa pronta. SP por carga.' },
]
/** habilidades do Ramo 3 na ordem das teclas 1..5 do combate */
export const HABILIDADES = [R3, R3A1, R3A2, R3B1, R3B2]
/** no que libera cada guarnicao (tipo -> no; -1 = kit base) e cada armadilha */
export const NO_GUARNICAO = [-1, R2A1, R2B1, R1A2, R2A2]
export const NO_ARMADILHA = [-1, -1, R1B1, -1]
/** passivas */
/** passivas (resistencia: fator do dano no soldado dentro de predio com Arquitetura Defensiva, Etapa 3) */
export const ARV = { zonasExtra: 2, muroFator: 0.85, alcancePorRaizArea: 0.25, visaoNoturna: 1.4, resistencia: 0.75 }

/*
 * ARVORE DA HORDA (paridade com o exercito: 3 ramos x 5 nos, 30 SP, refaz livre ate INICIAR).
 *   Ramo 1 Colonias   Ramo 2 Mutacao   Ramo 3 Poderes
 * A colonia de corredores e do kit base; estaladores e baiacus saem do Ramo 1, e a Expansao
 * espalha as colonias para os predios vizinhos como infeccao.
 */
export const H_COLMEIA = 0, H_ESTALADORES = 1, H_BAIACUS = 2, H_NINHADA = 3, H_EXPANSAO = 4
export const H_CARAPACA = 5, H_METABOLISMO = 6, H_SIMBIOSE = 7, H_CONTAGIO = 8, H_VORACIDADE = 9
export const H_INSTINTO = 10, H_FRENESI = 11, H_ACIDO = 12, H_NEVOA = 13, H_ESPOROS = 14
export const RAMOS_HORDA = ['Colônias', 'Mutação', 'Poderes']
export const ARVORE_HORDA: NoArvore[] = [
  { ramo: 0, pai: -1, tipo: 'passiva', custo: 2, nome: 'Colmeia', desc: '+1 colônia fundada de cada tipo.' },
  { ramo: 0, pai: H_COLMEIA, tipo: 'unidade', custo: 3, nome: 'Colônia de Estaladores', desc: 'Libera a colônia de estaladores: gera estaladores que ficam escondidos no prédio, em emboscada.' },
  { ramo: 0, pai: H_ESTALADORES, tipo: 'unidade', custo: 5, nome: 'Colônia de Baiacus', desc: 'Libera a colônia de baiacus: gera baiacus, lentos e fortes, que arrombam muro.' },
  { ramo: 0, pai: H_COLMEIA, tipo: 'passiva', custo: 2, nome: 'Ninhada', desc: 'Colônias e ninhos geram 25% mais rápido.' },
  { ramo: 0, pai: H_NINHADA, tipo: 'passiva', custo: 4, nome: 'Expansão', desc: 'As colônias se espalham sozinhas para prédios vizinhos, como infecção (uma a cada 75 s).' },
  { ramo: 1, pai: -1, tipo: 'passiva', custo: 2, nome: 'Carapaça', desc: 'Mutantes (mutação e colônia) nascem com 30% mais vida.' },
  { ramo: 1, pai: H_CARAPACA, tipo: 'passiva', custo: 3, nome: 'Metabolismo', desc: 'Mutações e colônias 30% mais baratas.' },
  { ramo: 1, pai: H_METABOLISMO, tipo: 'passiva', custo: 4, nome: 'Simbiose', desc: 'Biomassa passiva dobrada.' },
  { ramo: 1, pai: H_CARAPACA, tipo: 'passiva', custo: 2, nome: 'Contágio', desc: 'Novo foco pela metade da biomassa e da recarga.' },
  { ramo: 1, pai: H_CONTAGIO, tipo: 'passiva', custo: 4, nome: 'Voracidade', desc: 'Cada mordida rende 60% mais biomassa.' },
  { ramo: 2, pai: -1, tipo: 'passiva', custo: 2, nome: 'Instinto', desc: 'Recarga dos poderes, do grito e do novo foco 20% menor.' },
  { ramo: 2, pai: H_INSTINTO, tipo: 'passiva', custo: 3, nome: 'Frenesi Sangrento', desc: 'Frenesi com raio 50% maior e o dobro da duração.' },
  { ramo: 2, pai: H_FRENESI, tipo: 'passiva', custo: 4, nome: 'Ácido Concentrado', desc: 'Ácido com o dobro do dano e raio 50% maior.' },
  { ramo: 2, pai: H_INSTINTO, tipo: 'passiva', custo: 3, nome: 'Névoa Densa', desc: 'Névoa com raio 40% maior e 75% mais duração.' },
  { ramo: 2, pai: H_NEVOA, tipo: 'passiva', custo: 5, nome: 'Esporos Virulentos', desc: 'Esporos com o dobro do raio e de civis infectados.' },
]
/** no que libera cada colonia (indice = mutacao; -1 = kit base) */
export const NO_COLONIA: number[] = []
NO_COLONIA[0] = -1; NO_COLONIA[M_BAIACU] = H_BAIACUS; NO_COLONIA[M_CORREDOR] = -1; NO_COLONIA[M_ESTALADOR] = H_ESTALADORES; NO_COLONIA[4] = -1; NO_COLONIA[5] = -1
/** passivas da horda */
/*
 * Etapa 3 (2026-12-10), builds variadas: Ninhada 2 SP e 25% (abre a linha de colonias mais cedo);
 * Expansao 4 SP mas uma colonia a cada 75 s (COLONIA.expansao.cada); Voracidade 1,6 por mordida (com o fim da
 * partida cortando o ganho, nao vira bola de neve); Instinto 20% (raiz barata nao e mais compra
 * obrigatoria); Nevoa Densa raio x1,4 e duracao x1,75 (a massa escondida ainda pesa, sem ficar invisivel).
 */
export const ARV_H = { colmeia: 1, ninhada: 0.75, carapaca: 1.3, metabolismo: 0.7, simbiose: 2, contagio: 0.5, voracidade: 1.6, instinto: 0.8, frenesi: [1.5, 2], acido: [2, 1.5], nevoa: [1.4, 1.75], esporos: [2, 2] }

/** a arvore do time */
export function arvoreDe(time: number): NoArvore[] { return time === TIME_ZUMBI ? ARVORE_HORDA : ARVORE }

export function spGasto(v: ArrayLike<number>, arv: NoArvore[] = ARVORE): number {
  let s = 0
  for (let k = 0; k < N_ARVORE; k++) s += (v[k] | 0) * arv[k].custo
  return s
}

/** null se a arvore vale; senao o motivo */
export function validarArvore(v: ArrayLike<number>, arv: NoArvore[] = ARVORE, sp = SP_MAX, liberado = NIVEL_MAX): string | null {
  const niv = arv === ARVORE_HORDA ? NIVEL_NO_HORDA : NIVEL_NO_EXERCITO
  if (v.length !== N_ARVORE) return 'Árvore inválida'
  for (let k = 0; k < N_ARVORE; k++) {
    const x = v[k]
    if (!(x >= 0) || x !== (x | 0)) return 'Árvore inválida'
    if (arv[k].tipo !== 'ativa' && x > 1) return 'Árvore inválida'
    if (arv[k].max !== undefined && x > arv[k].max!) return arv[k].nome + ': no máximo ' + arv[k].max + ' cargas'
    if (x > 0 && arv[k].pai >= 0 && !(v[arv[k].pai] > 0)) return arv[k].nome + ' exige ' + arv[arv[k].pai].nome
    if (x > 0 && niv[k] > liberado) return arv[k].nome + ': liberado no nível ' + niv[k]
  }
  if (spGasto(v, arv) > sp) return 'Só ' + sp + ' SP'
  return null
}

/** o no do exercito esta comprado (passivas e cargas: so a arvore conta, nunca o "livre") */
export function temNo(m: Mundo, j: number, no: number): boolean { const jog = m.jogadores[j]; return !!jog && jog.time === TIME_EXERCITO && jog.arvore[no] > 0 }

/** pode usar o que o no do exercito libera (unidade): comprado ou jogador livre */
export function liberado(m: Mundo, j: number, no: number): boolean {
  if (no < 0) return true
  const jog = m.jogadores[j]
  return !!jog && jog.time === TIME_EXERCITO && (jog.livre || jog.arvore[no] > 0)
}

/** o no da horda esta comprado (passiva; o "livre" nao ganha) */
export function temNoH(m: Mundo, j: number, no: number): boolean { const jog = m.jogadores[j]; return !!jog && jog.time === TIME_ZUMBI && jog.arvore[no] > 0 }

/** pode usar o que o no da horda libera: comprado ou jogador livre */
export function liberadoH(m: Mundo, j: number, no: number): boolean {
  if (no < 0) return true
  const jog = m.jogadores[j]
  return !!jog && jog.time === TIME_ZUMBI && (jog.livre || jog.arvore[no] > 0)
}

/** cargas restantes da habilidade h (0..4) no combate */
export function cargas(m: Mundo, j: number, h: number): number {
  const jog = m.jogadores[j]
  if (!jog || jog.time !== TIME_EXERCITO) return 0
  return Math.max(0, jog.arvore[HABILIDADES[h]] - jog.cargasUsadas[h])
}

/** gasta uma carga; false (com aviso) se nao ha */
export function gastarCarga(m: Mundo, j: number, h: number): boolean {
  if (cargas(m, j, h) <= 0) { m.msg(j, ARVORE[HABILIDADES[h]].nome + ': sem cargas'); return false }
  m.jogadores[j].cargasUsadas[h]++
  return true
}

/**
 * Comando `arvore`: o vetor inteiro, so na preparacao. O que perdeu o no volta com reembolso
 * integral (as guarnicoes e o C4 ja postos daquele tipo saem do mapa).
 */
export function aplicarArvore(m: Mundo, j: number, v: number[], devolver: (tipo: 'guarnicao' | 'armadilha' | 'colonia', id: number) => void): boolean {
  const jog = m.jogadores[j]
  if (!jog || (jog.time !== TIME_EXERCITO && jog.time !== TIME_ZUMBI)) return false
  if (m.fase !== FASE_PREP) { m.msg(j, 'A árvore só muda na preparação'); return false }
  const horda = jog.time === TIME_ZUMBI
  const erro = validarArvore(v, horda ? ARVORE_HORDA : ARVORE, m.cfg.sp ?? SP_MAX, jog.livre ? NIVEL_MAX : jog.liberado)
  if (erro) { m.msg(j, erro); return false }
  for (let k = 0; k < N_ARVORE; k++) jog.arvore[k] = v[k]
  if (!jog.livre && horda) {
    // colonia cujo no saiu volta com a biomassa (e o teto da Colmeia: as que sobram do teto tambem)
    const teto = m.coloniasH.length ? tetoColonias(m, j) : 0
    const cont = new Map<number, number>()
    for (const c of m.coloniasH.slice()) {
      if (c.dono !== j || c.filha) continue
      const n = (cont.get(c.tipo) ?? 0) + 1
      cont.set(c.tipo, n)
      if (!liberadoH(m, j, NO_COLONIA[c.tipo] ?? -1) || n > teto) devolver('colonia', c.predio)
    }
  } else if (!jog.livre) {
    for (const gu of m.guarnicoes) if (gu.ativa && gu.dono === j && !liberado(m, j, NO_GUARNICAO[gu.tipo] ?? -1)) devolver('guarnicao', gu.id)
    for (const a of m.armadilhas) if (a.ativa && a.dono === j && !liberado(m, j, NO_ARMADILHA[a.tipo] ?? -1)) devolver('armadilha', a.id)
  }
  m.versaoEstruturas++
  return true
}

/** colonias que o jogador pode fundar de cada tipo (as da Expansao nao contam) */
export function tetoColonias(m: Mundo, j: number): number { return COLONIA.teto + (temNoH(m, j, H_COLMEIA) ? ARV_H.colmeia : 0) }
