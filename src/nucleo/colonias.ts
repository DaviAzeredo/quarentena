/*
 * COLONIAS DA HORDA (jogador zumbi): o espelho da base militar. Um predio com porta, fora de zona
 * e sem tropa vira colonia de um tipo de mutante:
 *   corredores   (kit base) saem pela porta e cacam
 *   estaladores  (arvore)   nascem escondidos dentro, em emboscada (ate COLONIA.escondidos)
 *   baiacus      (arvore)   saem pela porta (ate COLONIA.baiacusVivos baiacus do jogador)
 *   cuspidores, escaladores (kit) saem pela porta
 *   tumor        (kit, tipo 0) nao gera mutante: rende COLONIA.leva[0] de biomassa a cada leva;
 *                escondido do exercito ate um soldado achar (como a de estaladores); nao se expande
 * Nivel 1..3 (comando `evoluir`): leva mais rapida (COLONIA.nivel.cada), preco em COLONIA.nivel.preco.
 * Acaba com tropa dentro (posto ou esquadrao no predio), soldado a COLONIA.limpa m da porta ou
 * desabamento. Expansao (arvore): a colonia toma um predio vizinho de tempos em tempos.
 * Custo: tudo uma vez a cada 2 s (passo % 5 === 3); a contagem de mutantes e UMA varredura das
 * entidades, so na vez em que alguma colonia solta leva; soldado na porta sai do hash da rua.
 * Nenhum indice de zumbi e guardado (a ordem espacial troca os slots).
 */
import { COLONIA, DRONE, M_BAIACU, M_CORREDOR, M_CUSPIDOR, M_ESCALADOR, M_ESTALADOR, MUTACOES, T_SOLDADO, T_ZUMBI } from './constantes.ts'
import { ARV_H, H_CARAPACA, H_EXPANSAO, H_METABOLISMO, H_NINHADA, NO_COLONIA, liberadoH, temNoH, tetoColonias } from './arvore.ts'
import { esconderEstalador } from './horda.ts'
import { FASE_COMBATE, FASE_FIM, TIME_EXERCITO, TIME_ZUMBI, type Colonia, type Mundo } from './mundo.ts'

/** tumor: a colonia de tipo 0 (biomassa) */
export const COL_TUMOR = 0
export const TIPOS_COLONIA = [M_CORREDOR, M_ESTALADOR, M_BAIACU, M_CUSPIDOR, M_ESCALADOR, COL_TUMOR]
/** colonia que comeca escondida do exercito */
const escondida = (tipo: number) => tipo === M_ESTALADOR || tipo === COL_TUMOR

export function coloniaDe(m: Mundo, p: number): Colonia | undefined { return m.coloniasH.find((c) => c.predio === p) }

/** segundos entre levas (Ninhada: 30% mais rapido; nivel 2 e 3 mais rapido) */
export function cadaColonia(m: Mundo, j: number, tipo: number, nivel = 1): number { return COLONIA.cada[tipo] * (temNoH(m, j, H_NINHADA) ? ARV_H.ninhada : 1) * COLONIA.nivel.cada[nivel - 1] }
/** biomassa para subir a colonia do nivel atual ao proximo (0 = ja no maximo) */
export function precoEvoluir(m: Mundo, c: Colonia): number { return c.nivel >= COLONIA.nivel.cada.length ? 0 : Math.round(custoColonia(m, c.dono, c.tipo) * COLONIA.nivel.preco[c.nivel - 1]) }
export function custoColonia(m: Mundo, j: number, tipo: number): number { return Math.round(COLONIA.custo[tipo] * (temNoH(m, j, H_METABOLISMO) ? ARV_H.metabolismo : 1)) }

/** null se o predio pode virar colonia (de qualquer tipo); senao o motivo */
export function predioRecusado(m: Mundo, p: number): string | null {
  const g = m.grade, pr = g.predios[p]
  if (!pr || !pr.portas.length || m.desabado[p]) return 'Colônia precisa de prédio com porta'
  if (g.zona[pr.portas[0]] > 0 || g.zona[g.cel(pr.cx, pr.cy)] > 0) return 'Colônia não pode ficar dentro de zona segura'
  // na preparacao ocSold ainda nao foi contado: a guarnicao posta no predio tambem recusa
  if (m.guarnicaoDe[p] > 0 || m.ocSold[p] > 0 || m.especiais.some((s) => s.predio === p) || m.guarnicoes.some((gu) => gu.ativa && gu.predio === p)) return 'Prédio ocupado pelo exército'
  if (m.ninhos.some((n) => n.predio === p)) return 'Já é ninho'
  if (coloniaDe(m, p)) return 'Já é colônia'
  return null
}

/** comando `colonia [predio, tipo]` (preparacao ou combate) */
export function criarColonia(m: Mundo, j: number, p: number, tipo: number): boolean {
  const jog = m.jogadores[j]
  if (!jog || jog.time !== TIME_ZUMBI) { if (jog) m.msg(j, 'So o comandante da horda'); return false }
  if (m.fase === FASE_FIM || !TIPOS_COLONIA.includes(tipo)) return false
  const nome = COLONIA.nome[tipo]
  if (!liberadoH(m, j, NO_COLONIA[tipo])) { m.msg(j, nome + ': libere na árvore'); return false }
  const erro = predioRecusado(m, p)
  if (erro) { m.msg(j, erro); return false }
  const teto = tetoColonias(m, j)
  if (m.coloniasH.filter((c) => c.dono === j && c.tipo === tipo && !c.filha).length >= teto) { m.msg(j, 'Limite de ' + teto + ' (' + nome + ')'); return false }
  if (m.coloniasH.filter((c) => c.dono === j && c.tipo === tipo).length >= COLONIA.tetoTotal) { m.msg(j, 'Limite de ' + COLONIA.tetoTotal + ' (' + nome + ')'); return false }
  const custo = custoColonia(m, j, tipo)
  if (jog.biomassa < custo) { m.msg(j, 'Biomassa insuficiente (' + custo + ')'); return false }
  jog.biomassa -= custo
  fundar(m, j, p, tipo, false, custo)
  return true
}

function fundar(m: Mundo, j: number, p: number, tipo: number, filha: boolean, pago: number): Colonia {
  const c: Colonia = { id: m.novoId(), predio: p, tipo, dono: j, prox: m.passo + m.emPassos(cadaColonia(m, j, tipo)), expande: m.passo + m.emPassos(COLONIA.expansao.cada), filha, pago, vista: !escondida(tipo), nivel: 1 }
  m.coloniasH.push(c)
  m.versaoEstruturas++
  return c
}

/** comando `evoluir [predio]`: sobe o nivel da colonia do jogador */
export function evoluirColonia(m: Mundo, j: number, p: number): boolean {
  const c = coloniaDe(m, p), jog = m.jogadores[j]
  if (!c || !jog || c.dono !== j || m.fase === FASE_FIM) return false
  const preco = precoEvoluir(m, c)
  if (!preco) { m.msg(j, 'Colônia já no nível máximo'); return false }
  if (jog.biomassa < preco) { m.msg(j, 'Biomassa insuficiente (' + preco + ')'); return false }
  jog.biomassa -= preco
  c.nivel++; c.pago += preco
  c.prox = Math.min(c.prox, m.passo + m.emPassos(cadaColonia(m, j, c.tipo, c.nivel)))
  m.versaoEstruturas++
  return true
}

/** tira a colonia (arvore refeita: devolve o que pagou) */
export function removerColonia(m: Mundo, p: number, devolver: boolean): void {
  const k = m.coloniasH.findIndex((c) => c.predio === p)
  if (k < 0) return
  const c = m.coloniasH[k]
  if (devolver && m.jogadores[c.dono]) m.jogadores[c.dono].biomassa += c.pago
  m.coloniasH.splice(k, 1)
  m.versaoEstruturas++
}

/** soldado de rua a COLONIA.limpa m da porta (hash da rua, so as celulas em volta) */
function soldadoNaPorta(m: Mundo, p: number): boolean {
  const g = m.grade, e = m.e, cab = m.hashAlvo.cabeca, prox = m.hashAlvo.prox
  const c = g.predios[p].portas[0], px = g.centroX(c), py = g.centroY(c), r = COLONIA.limpa, r2 = r * r
  const cx0 = c % g.W, cy0 = (c - cx0) / g.W, rc = Math.ceil(r / 3)
  for (let cy = Math.max(0, cy0 - rc); cy <= Math.min(g.H - 1, cy0 + rc); cy++) for (let cx = Math.max(0, cx0 - rc); cx <= Math.min(g.W - 1, cx0 + rc); cx++) {
    for (let i = cab[cy * g.W + cx]; i >= 0; i = prox[i]) {
      if (e.tipo[i] !== T_SOLDADO) continue
      const dx = e.x[i] - px, dy = e.y[i] - py
      if (dx * dx + dy * dy < r2) return true
    }
  }
  return false
}

function aviso(m: Mundo, c: Colonia, txt: string): void {
  const nome = COLONIA.nome[c.tipo]
  m.msg(c.dono, nome + ': ' + txt)
  // a colonia de estaladores escondida some sem o exercito saber o que era
  if (c.vista) for (const jog of m.jogadores) if (jog.time === TIME_EXERCITO) m.msg(jog.id, nome + ' da horda: ' + txt)
}

/** a colonia so trabalha nos passos com passo % 5 === 3 (a cada 2 s) */
const VEZ = 3, JANELA = 5
/** passo em que a proxima leva sai de fato: o primeiro passo da janela a partir de c.prox */
export function passoDaLeva(c: Colonia): number { return c.prox + (((VEZ - (c.prox % JANELA)) % JANELA) + JANELA) % JANELA }

/** por passo do combate (trabalho so a cada 2 s) */
export function passoColonias(m: Mundo): void {
  if (m.fase !== FASE_COMBATE || !m.coloniasH.length || m.passo % JANELA !== VEZ) return
  const g = m.grade
  // 1) fim: desabou, tropa dentro, soldado na porta
  const fica = m.coloniasH.filter((c) => {
    const p = c.predio
    if (m.desabado[p]) { aviso(m, c, 'destruída, o prédio desabou'); return false }
    if (m.guarnicaoDe[p] > 0 || m.ocSold[p] > 0) { aviso(m, c, 'limpa, a tropa ocupou o prédio'); return false }
    if (soldadoNaPorta(m, p)) { aviso(m, c, 'limpa, soldado na porta'); return false }
    return true
  })
  if (fica.length !== m.coloniasH.length) { m.coloniasH = fica; m.versaoEstruturas++ }
  // tumor escondido: drone por cima o mostra ao exercito
  for (const c of m.coloniasH) {
    if (c.vista || c.tipo !== COL_TUMOR) continue
    const p = g.predios[c.predio]
    for (const a of m.aeronaves) {
      if (a.tipo !== 'drone') continue
      const dx = a.x - p.cx, dy = a.y - p.cy
      if (dx * dx + dy * dy <= DRONE.raio * DRONE.raio) { c.vista = true; m.versaoEstruturas++; for (const jog of m.jogadores) if (jog.time === TIME_EXERCITO) m.msg(jog.id, 'Tumor da horda descoberto no prédio ' + c.predio); break }
    }
  }
  // 2) levas: contagem numa varredura so, quando alguma colonia solta
  if (m.coloniasH.some((c) => m.passo >= c.prox)) {
    const e = m.e, estal = new Map<number, number>(), baiacus = new Map<number, number>()
    for (let i = 0; i < e.hi; i++) {
      if (e.tipo[i] !== T_ZUMBI) continue
      if (e.sub[i] === M_ESTALADOR && e.alvo[i] >= 0) estal.set(e.alvo[i], (estal.get(e.alvo[i]) ?? 0) + 1)
      else if (e.sub[i] === M_BAIACU) baiacus.set(e.dono[i], (baiacus.get(e.dono[i]) ?? 0) + 1)
    }
    for (const c of m.coloniasH) {
      if (m.passo < c.prox) continue
      c.prox = m.passo + m.emPassos(cadaColonia(m, c.dono, c.tipo, c.nivel))
      if (c.tipo === COL_TUMOR) { if (m.jogadores[c.dono]) m.jogadores[c.dono].biomassa += COLONIA.leva[COL_TUMOR]; continue }
      const vida = temNoH(m, c.dono, H_CARAPACA) ? ARV_H.carapaca : 1
      const porta = g.predios[c.predio].portas[0], px = g.centroX(porta), py = g.centroY(porta)
      for (let k = 0; k < COLONIA.leva[c.tipo]; k++) {
        if (c.tipo === M_ESTALADOR) {
          const n = estal.get(c.predio) ?? 0
          if (n >= COLONIA.escondidos) break
          const i = esconderEstalador(m, c.predio, c.dono)
          if (i < 0) break
          m.e.hp[i] = MUTACOES[M_ESTALADOR].hp * vida
          estal.set(c.predio, n + 1)
        } else {
          if (c.tipo === M_BAIACU) {
            const n = baiacus.get(c.dono) ?? 0
            if (n >= COLONIA.baiacusVivos) break
            baiacus.set(c.dono, n + 1)
          }
          const i = m.criarZumbi(px + m.rng.entre(-2, 2), py + m.rng.entre(-2, 2), c.dono, c.tipo)
          if (i < 0) break
          m.e.hp[i] = MUTACOES[c.tipo].hp * vida
        }
      }
    }
  }
  // 3) expansao: no maximo uma colonia nova por vez no mapa todo
  for (const c of m.coloniasH) {
    if (m.passo < c.expande) continue
    c.expande = m.passo + m.emPassos(COLONIA.expansao.cada)
    if (c.tipo === COL_TUMOR || !temNoH(m, c.dono, H_EXPANSAO)) continue
    if (m.coloniasH.filter((o) => o.dono === c.dono && o.tipo === c.tipo).length >= COLONIA.tetoTotal) continue
    const alvo = vizinhoLivre(m, c.predio)
    if (alvo < 0) continue
    const nova = fundar(m, c.dono, alvo, c.tipo, true, 0)
    nova.vista = c.vista && !escondida(c.tipo)
    m.msg(c.dono, COLONIA.nome[c.tipo] + ' se espalhou para o prédio ' + alvo)
    break
  }
}

/** predio vizinho que pode virar colonia: o mais perto (centro a centro) ate o raio da Expansao; empate pelo id */
export function vizinhoLivre(m: Mundo, p: number): number {
  const g = m.grade, pr = g.predios[p], r2 = COLONIA.expansao.raio * COLONIA.expansao.raio
  let melhor = -1, dm = Infinity
  for (const q of g.predios) {
    if (q.id === p || !q.portas.length) continue
    const dx = q.cx - pr.cx, dy = q.cy - pr.cy, d = dx * dx + dy * dy
    if (d > r2 || d > dm || (d === dm && q.id > melhor)) continue
    if (predioRecusado(m, q.id)) continue
    dm = d; melhor = q.id
  }
  return melhor
}


/** colonias vivas do jogador (contam como horda de pe no fim da partida) */
/** o tumor nao gera zumbi e fica escondido: nao segura o fim (senao a partida empacava ate as 2 h) */
export function geradoresVivos(m: Mundo): boolean { return m.coloniasH.some((c) => c.tipo !== COL_TUMOR) || m.ninhos.length > 0 }
