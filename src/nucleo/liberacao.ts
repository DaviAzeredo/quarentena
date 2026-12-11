/*
 * LIBERACAO POR NIVEL DO PERFIL (Etapa 2, ordem do dono 2026-12-10). Cada ferramenta abre num
 * nivel da escada do lado (1..5). O jogador humano leva na ConfigPartida o maior nivel que o PERFIL
 * DELE ja liberou naquele lado (`JogadorCfg.liberado`): na mesma sala online cada um usa o seu, sem
 * travar o PRONTO de ninguem. A config viaja igual para todos, entao a validacao aqui no nucleo e
 * deterministica. Sem `liberado` (IA, testes, atalhos ?auto) tudo esta aberto.
 *
 * A tabela segue as licoes dos briefings: o que a Capita ou a Matriz ensinam no nivel N abre no N.
 * Tudo que o tutorial do nivel 1 usa (Sniper, Paraquedistas, Hospital; Grito, Frenesi, Nevoa,
 * Esporos, Corredor, colonia de estaladores) abre no 1.
 */
import { E_BASE, E_HOSPITAL } from './constantes.ts'

export const NIVEL_MAX = 5

/** nivel em que cada ferramenta (id do botao da barra) abre; a que nao esta aqui abre no 1 */
export const NIVEL_FERRAMENTA: Readonly<Record<string, number>> = {
  // exercito
  morteiro: 2, c4: 2, minas: 2,
  torreta: 3, op1: 3,
  base: 4, obus: 4, op2: 4, op3: 4,
  navio: 5, op4: 5,
  // horda
  baiacu: 2, colBaiacu: 2, bolsa: 2, ninho: 2,
  escalador: 3, colEscalador: 3, bile: 3,
  cuspidor: 4, colCuspidor: 4,
  pustulento: 5,
}

/**
 * nivel de cada no da arvore (indice do no). Exercito: R1 Engenharia, R1A1 Arquitetura, R1A2 Torreta,
 * R1B1 C4, R1B2 Demolicao | R2 Visao, R2A1 Sniper, R2A2 Obus, R2B1 Morteiro, R2B2 Navio | R3 Para,
 * R3A1 Incendiario, R3A2 Pesado, R3B1 Blindado, R3B2 Cura.
 */
export const NIVEL_NO_EXERCITO: readonly number[] = [1, 3, 3, 2, 3, 1, 1, 4, 2, 5, 1, 3, 4, 4, 5]
/**
 * Horda: Colmeia, Estaladores, Baiacus, Ninhada, Expansao | Carapaca, Metabolismo, Simbiose,
 * Contagio, Voracidade | Instinto, Frenesi Sangrento, Acido Concentrado, Nevoa Densa, Esporos Virulentos.
 */
export const NIVEL_NO_HORDA: readonly number[] = [1, 1, 2, 2, 3, 1, 2, 3, 4, 5, 1, 4, 4, 4, 5]

export function nivelDaFerramenta(f: string): number { return NIVEL_FERRAMENTA[f] ?? 1 }

const GUARNICAO = ['tropa', 'sniper', 'morteiro', 'torreta', 'obus']
const ARMADILHA = ['espinhos', 'minas', 'c4', 'holofote']
/** indice = mutacao (M_BAIACU 1 .. M_PUSTULENTO 6) */
const MUTACAO = ['', 'baiacu', 'corredorZ', 'estalador', 'cuspidor', 'escalador', 'pustulento']
/** indice = tipo de colonia (0 tumor, depois a mutacao que gera) */
const COLONIA = ['tumor', 'colBaiacu', 'colCorredor', 'colEstalador', 'colCuspidor', 'colEscalador']
const ARMADILHA_H = ['casulo', 'bolsa', 'bile']

/** ferramenta que um comando usa ('' = nenhuma que tranque) */
export function ferramentaDoComando(k: string, a: readonly number[]): string {
  switch (k) {
    case 'guarnicao': return GUARNICAO[a[1] | 0] ?? ''
    case 'armadilha': return ARMADILHA[a[0] | 0] ?? ''
    case 'especial': return a[1] === E_BASE ? 'base' : a[1] === E_HOSPITAL ? 'hospital' : ''
    case 'navio': return 'navio'
    case 'ops': return 'op' + (a[0] | 0)
    case 'mutar': return MUTACAO[a[2] | 0] ?? ''
    case 'colonia': return COLONIA[a[1] | 0] ?? ''
    case 'armadilhaH': return ARMADILHA_H[a[0] | 0] ?? ''
    case 'ninho': return 'ninho'
    default: return ''
  }
}

/** nivel que o comando exige (1 = livre) */
export function nivelDoComando(k: string, a: readonly number[]): number {
  const f = ferramentaDoComando(k, a)
  return f ? nivelDaFerramenta(f) : 1
}

/** nivel liberado valido (1..5); ausente ou invalido = tudo aberto */
export function nivelLiberado(v: number | undefined): number {
  return v !== undefined && Number.isFinite(v) ? Math.max(1, Math.min(NIVEL_MAX, v | 0)) : NIVEL_MAX
}
