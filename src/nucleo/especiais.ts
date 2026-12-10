/*
 * PREDIOS ESPECIAIS: o exercito converte um predio comum (com porta, de pe) em
 *   base militar  a cada ESPECIAL.base.cada s de combate, um esquadrao de 8 sai pela porta (paga o
 *                 preco da base) se ela tem menos de ESPECIAL.base.vivos esquadroes vivos; sai patrulhando.
 *   hospital      pesquisa a cura: 100% em ESPECIAL.hospital.segundos com um hospital; cada hospital a
 *                 mais rende `extra`. Para com zumbi dentro. Desabou: a parte que ele fez se perde.
 * Os dois chamam a horda (porta = fonte do atrator, ver campos.ts). Zumbi dentro ou na porta tira
 * vida do predio; com vida 0 ele desaba (desabamento.ts), com ou sem Demolicao.
 */
import { DT, E_BASE, E_HOSPITAL, ESPECIAL, T_ZUMBI } from './constantes.ts'
import { FASE_COMBATE, TIME_EXERCITO, type Especial, type Mundo } from './mundo.ts'
import { cobrar } from './estruturas.ts'
import { ferirPredio } from './desabamento.ts'
import { esquadraoNaRua } from './esquadroes.ts'

export function especialDe(m: Mundo, b: number): Especial | undefined { return m.especiais.find((s) => s.predio === b) }

/** comando `especial [predio, tipo]` */
export function criarEspecial(m: Mundo, j: number, b: number, tipo: number): boolean {
  const jog = m.jogadores[j], pr = m.grade.predios[b]
  if (!jog || jog.time !== TIME_EXERCITO || !pr) return false
  if (tipo !== E_BASE && tipo !== E_HOSPITAL) return false
  const nome = ESPECIAL.nome[tipo]
  if (m.desabado[b]) { m.msg(j, 'Prédio desabado'); return false }
  if (!pr.portas.length) { m.msg(j, nome + ': o prédio precisa de porta'); return false }
  if (especialDe(m, b)) { m.msg(j, 'Este prédio já é especial'); return false }
  // dentro de zona que caiu (zumbi la dentro): nao converte
  const zn = m.grade.zona[m.grade.cel(pr.cx, pr.cy)]
  if (zn > 0 && m.zonas[zn - 1]?.caida) { m.msg(j, nome + ': a zona deste prédio caiu'); return false }
  if (m.especiais.filter((s) => s.dono === j && s.tipo === tipo).length >= ESPECIAL.maxPorTipo) { m.msg(j, 'Limite de ' + ESPECIAL.maxPorTipo + ' (' + nome + ')'); return false }
  if (!cobrar(m, j, ESPECIAL.custo[tipo])) return false
  m.especiais.push({ id: m.novoId(), predio: b, tipo, dono: j, prox: 0, feito: 0, parado: false, esquadroes: [] })
  m.versaoEstruturas++
  return true
}

/** zumbis na porta do predio (o hash da celula) */
function zumbisNaPorta(m: Mundo, b: number): number {
  const e = m.e, cab = m.hash.cabeca, prox = m.hash.prox
  let n = 0
  for (const c of m.grade.predios[b].portas) for (let i = cab[c]; i >= 0; i = prox[i]) if (e.tipo[i] === T_ZUMBI && e.camada[i] < 0) n++
  return n
}

/** por passo (so no combate): vida, esquadroes da base, pesquisa dos hospitais */
export function passoEspeciais(m: Mundo): void {
  if (m.fase !== FASE_COMBATE || !m.especiais.length) return
  const H = ESPECIAL.hospital, taxa = DT / H.segundos
  // hospitais ativos por dono: o primeiro rende 1, os outros `extra` (ordem de criacao)
  const rendeu = new Map<number, number>()
  for (let k = 0; k < m.especiais.length; k++) {
    const s = m.especiais[k], b = s.predio
    const z = m.ocZumb[b] + zumbisNaPorta(m, b)
    if (z > 0 && ferirPredio(m, b, z * ESPECIAL.danoZumbi * DT, -1, true)) {
      // desabou: o hospital perde o que fez (a cura pronta fica)
      const jog = m.jogadores[s.dono]
      if (s.tipo === E_HOSPITAL && jog && !jog.curaPronta) jog.cura = Math.max(0, jog.cura - s.feito)
      m.msg(s.dono, ESPECIAL.nome[s.tipo] + ' desabou')
      m.especiais.splice(k--, 1)
      m.versaoEstruturas++
      continue
    }
    if (s.tipo === E_BASE) {
      if (m.passo < s.prox) continue
      s.esquadroes = s.esquadroes.filter((id) => m.guarnicoes.some((g) => g.id === id && g.ativa))
      if (s.esquadroes.length < ESPECIAL.base.vivos) {
        const c = m.grade.predios[b].portas[0]
        const gu = esquadraoNaRua(m, s.dono, m.grade.centroX(c), m.grade.centroY(c), ESPECIAL.base.custo, false)
        if (gu) s.esquadroes.push(gu.id)
      }
      s.prox = m.passo + m.emPassos(ESPECIAL.base.cada)
    } else {
      const jog = m.jogadores[s.dono]
      s.parado = m.ocZumb[b] > 0
      if (!jog || jog.curaPronta || s.parado) continue
      const n = rendeu.get(s.dono) ?? 0
      rendeu.set(s.dono, n + 1)
      const d = taxa * (n === 0 ? 1 : H.extra)
      s.feito += d; jog.cura += d
      if (jog.cura >= 1) { jog.cura = 1; jog.curaPronta = true; m.msg(s.dono, 'A cura está pronta: A Cura liberada') }
    }
  }
}
