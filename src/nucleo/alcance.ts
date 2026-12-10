import { GUARNICOES, NIVEL } from './constantes.ts'
import { ARV } from './arvore.ts'

/**
 * Alcance (m) de uma guarnicao do tipo, atirando de z metros de altura, no nivel 1..4.
 * O combate e a tela (anel do alcance, arraste) usam esta mesma conta.
 */
export function alcanceDe(tipo: number, z: number, nivel: number, area = 0): number {
  const st = GUARNICOES[tipo]
  // Arquitetura Defensiva (arvore R1-A1): o dono passa a area do predio; predio largo, mais alcance
  return (st.alcanceBase + st.alcancePorM * (z + 1.5)) * NIVEL.alcance[nivel - 1] + (area > 0 ? ARV.alcancePorRaizArea * Math.sqrt(area) : 0)
}
