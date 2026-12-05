import { Setores, type Influencia } from './setores.ts'

/*
 * JOGO DE GUERRA ABSTRATO (o comandante testa planos aqui antes de dar ordem)
 *
 *   Estado por setor de 96 m, em inteiros x16: zumbis (em comuns equivalentes), civis, moradores,
 *   soldados. Rodada de 10 s:
 *     1. fluxo: um terco dos zumbis de cada setor anda para o vizinho mais perto da ordem dele (ou
 *        dos civis, se o setor nao tem ordem); quem espera fica.
 *     2. esquadroes de rua reagem: andam um setor para a maior horda perto que aguentam (ate 4x).
 *     3. fogo: postos (pelo alcance) e esquadroes (no setor) matam zumbis; a noite fora da luz, menos.
 *     4. contato: horda maior que a tropa no setor derruba soldado (a 4x perde ~25% por rodada, como
 *        mediu ferramentas/letalidade.ts); o soldado mordido vira zumbi.
 *     5. mordida: zumbi pega civil na rua (min(z, civis)/4) e, devagar, morador.
 *   Tudo inteiro e sem sorteio: o mesmo em todo par do lockstep.
 */

export const RODADA_S = 10
/** destino de esquadrao: abrigar no predio alto do setor (atira, nao e mordido na rua por 90 s) */
export const ABRIGAR = -2
/**
 * a horda anda em bloco: os zumbis de um setor passam juntos para o vizinho a cada 3 rodadas (96 m
 * em 30 s, ~3 m/s). Antes passava 1/3 por rodada: a horda chegava aos pingos e a tropa a matava aos
 * poucos (o jogo de guerra achava que o esquadrao aguentava 5x; ferramentas/letalidade.ts diz que nao)
 */
const RODADAS_POR_SETOR = 3

export interface Ordem {
  /** distancia (custo de setor) de cada setor ate o alvo da ordem; INF = nao chega */
  dist: Int32Array
  /** setores cujos zumbis seguem esta ordem */
  setores: Uint8Array
  /** espera: os zumbis da ordem so andam ate a reuniao (dist <= 0) e param */
  parada?: boolean
}

export interface Resultado { /** avanco dos zumbis com ordem rumo ao alvo (zumbi x16 x custo de setor) */ avanco: number; mordidas: number; moradores: number; soldados: number; zumbisPerdidos: number; abates: number; /** mordidas por setor (onde a horda vai morder) */ porSetor: Map<number, number> }

export const INF32 = 0x3fffffff

/** distancias de setor (Dial simples: custos 64 e 90) a partir das fontes; pontes caidas (indices) nao passam */
export function distSetores(st: Setores, fontes: number[], out: Int32Array, semPonte: Set<number> | null = null, limite = INF32): void {
  out.fill(INF32)
  // fila por custo (os custos sao poucos e grandes: lista ordenada por insercao em baldes de 64)
  const baldes: number[][] = []
  for (const s of fontes) if (s >= 0 && st.area[s] && out[s] !== 0) { out[s] = 0; (baldes[0] ??= []).push(s) }
  for (let b = 0; b < baldes.length; b++) {
    const lista = baldes[b]
    if (!lista) continue
    for (let i = 0; i < lista.length; i++) {
      const s = lista[i], d = out[s]
      if (Math.floor(d / 32) !== b || d >= limite) continue
      const v = st.viz[s]
      if (!v) continue
      for (let bit = 0; bit < 32; bit++) {
        if (!((v >>> bit) & 1)) continue
        if (semPonte) { const p = st.ponte.get(s * 32 + bit); if (p !== undefined && semPonte.has(p)) continue }
        const n = st.vizinho(s, bit), nd = d + Setores.custo(bit)
        if (nd < out[n]) { out[n] = nd; (baldes[Math.floor(nd / 32)] ??= []).push(n) }
      }
    }
  }
}

/** um passo para baixo na distancia (o vizinho de menor distancia, menor indice no empate); -1 se nada melhora */
export function proximoSetor(st: Setores, s: number, dist: Int32Array, semPonte: Set<number> | null = null): number {
  const v = st.viz[s]
  let melhor = -1, dm = dist[s]
  for (let bit = 0; bit < 32; bit++) {
    if (!((v >>> bit) & 1)) continue
    if (semPonte) { const p = st.ponte.get(s * 32 + bit); if (p !== undefined && semPonte.has(p)) continue }
    const n = st.vizinho(s, bit)
    if (dist[n] < dm) { dm = dist[n]; melhor = n }
  }
  return melhor
}

export interface Rolagem {
  st: Setores
  inf: Influencia
  noite: boolean
  /** ordens da horda (no maximo 3) */
  ordens: Ordem[]
  /** distancia ate os civis (para zumbi sem ordem) */
  distCiv: Int32Array
  /** pontes derrubadas no inicio (plano do exercito) */
  semPonte: Set<number> | null
  /** destino de cada esquadrao (setor) no plano do exercito; -1 = reage a horda; ABRIGAR = sobe no predio e atira de la */
  destinoEsq: Map<number, number> | null
  rodadas: number
  /**
   * como a horda anda: 'bloco' (o setor inteiro a cada 3 rodadas, calibrado em letalidade.ts; o do
   * exercito) ou 'gotas' (1/3 por rodada: o do comandante da horda, que foi medido assim e rendeu)
   */
  fluxo?: 'bloco' | 'gotas'
}

/** roda o jogo de guerra; nada do mundo e alterado */
export function rolar(r: Rolagem): Resultado {
  const { st, inf } = r, n = st.n
  const Z = Int32Array.from(inf.zum), C = Int32Array.from(inf.civ), M = Int32Array.from(inf.mor)
  // a ordem segue os zumbis no rollout: copia, para nao mexer na ordem de quem chamou
  const ordens = r.ordens.map((o) => ({ ...o, setores: Uint8Array.from(o.setores) }))
  const fogoP = r.noite ? inf.fogoNoite : inf.fogoDia
  const esq = inf.esq.map((e) => ({ ...e, dest: r.destinoEsq?.get(e.id) ?? -1 }))
  // soldados em predio (postos e quem o plano manda abrigar): o cerco derruba (ferramentas/letalidade.ts:
  // posto de 4 com 60 na porta cai em 60-110 s)
  const SP = Int32Array.from(inf.sold)
  for (const q of esq) if (q.dest === ABRIGAR) SP[q.s] += q.n
  const gotas = r.fluxo === 'gotas'
  const res: Resultado = { avanco: 0, mordidas: 0, moradores: 0, soldados: 0, zumbisPerdidos: 0, abates: 0, porSetor: new Map() }
  const novo = new Int32Array(n)
  // setores com zumbi (lista ativa, cresce com o fluxo)
  let ativos: number[] = []
  for (let s = 0; s < n; s++) if (Z[s] > 0) ativos.push(s)
  const marcado = new Uint8Array(n)
  for (let rd = 0; rd < r.rodadas; rd++) {
    // 1) fluxo
    novo.fill(0)
    const prox: number[] = []
    for (const s of ativos) {
      const z = Z[s]
      if (z <= 0) continue
      let o = -1
      for (let k = 0; k < ordens.length; k++) if (ordens[k].setores[s]) { o = k; break }
      let alvo = -1
      if (o >= 0) {
        const ord = ordens[o]
        if (!(ord.parada && ord.dist[s] <= 0)) alvo = proximoSetor(st, s, ord.dist, r.semPonte)
      } else if (r.distCiv[s] > 0 && r.distCiv[s] <= 3 * 64) alvo = proximoSetor(st, s, r.distCiv, r.semPonte)
      if (alvo >= 0 && (gotas || (rd % RODADAS_POR_SETOR) === RODADAS_POR_SETOR - 1)) {
        const vai = gotas ? Math.floor(z / 3) || z : z
        novo[alvo] += vai; novo[s] += z - vai
        if (o >= 0) res.avanco += vai * (ordens[o].dist[s] - ordens[o].dist[alvo])
        // a ordem segue o zumbi: o setor de chegada herda a ordem (so dentro do rollout)
        if (o >= 0) ordens[o].setores[alvo] = 1
      } else novo[s] += z
    }
    for (let s = 0; s < n; s++) if (novo[s] !== 0 || Z[s] !== 0) { Z[s] = novo[s]; if (Z[s] > 0 && !marcado[s]) { marcado[s] = 1; prox.push(s) } }
    for (const s of ativos) if (Z[s] > 0 && !marcado[s]) { marcado[s] = 1; prox.push(s) }
    for (const s of prox) marcado[s] = 0
    ativos = prox
    // 2) esquadroes: destino do plano ou a maior horda que aguentam num raio de 2 setores
    for (const q of esq) {
      if (q.n <= 0 || q.dest === ABRIGAR) continue
      let alvo = -1
      if (q.dest >= 0 && q.dest !== q.s) {
        // um setor por rodada na direcao do destino (pela reta entre centros, entre vizinhos)
        alvo = vizinhoRumo(st, q.s, st.cx[q.dest], st.cy[q.dest], r.semPonte)
      } else if (q.dest < 0) {
        let zm = Z[q.s]
        const v = st.viz[q.s]
        for (let bit = 0; bit < 32; bit++) if ((v >>> bit) & 1) { const nb = st.vizinho(q.s, bit); if (Z[nb] > zm && Z[nb] <= q.n * 4) { zm = Z[nb]; alvo = nb } }
      }
      if (alvo >= 0) q.s = alvo
    }
    // 3-5) fogo, contato e mordida por setor ativo
    for (const s of ativos) {
      let z = Z[s]
      if (z <= 0) continue
      const luz = inf.luz[s] === 1
      let fogo = fogoP[s], sold = 0
      for (const q of esq) if (q.s === s && q.n > 0) { fogo += r.noite && !luz ? q.fogoNoite : q.fogoDia; if (q.dest !== ABRIGAR) sold += q.n }
      if (r.noite && luz) fogo = Math.max(fogo, inf.fogoDia[s])
      const mortos = Math.min(z, fogo)
      z -= mortos; res.abates += mortos; res.zumbisPerdidos += mortos
      if (sold > 0 && z > sold) {
        // razao z/soldados: 1 -> nada, 2 -> 12%, 4 -> 37% por rodada; de noite sem luz x2 (letalidade.ts:
        // isolado de dia contra 4x perde 6 de 8; de noite contra 2x, quase todos)
        const razao16 = Math.floor((z * 16) / sold)
        let frac16 = Math.max(0, Math.min(8, Math.floor((razao16 - 16) / 8)))
        if (r.noite && !luz) frac16 = Math.min(12, frac16 * 2)
        let perde = Math.floor((sold * frac16) / 16)
        for (const q of esq) if (q.s === s && q.n > 0 && q.dest !== ABRIGAR && perde > 0) { const p = Math.min(q.n, perde); q.n -= p; perde -= p; res.soldados += p; z += p }
      }
      // cerco: horda de mais de 1,5x os soldados do predio sobe a escada e derruba (4x -> 31%, 5x+ -> 50% por
      // rodada). Medido em Copacabana: quase todo soldado perdido morre abrigado ou limpando predio com 8+
      // zumbis em volta; o modelo de antes (so acima de 4x) previa 0,5 soldado por 90 s contra 3,6-6,3
      if (SP[s] > 0 && z * 2 > 3 * SP[s]) {
        const razao16 = Math.floor((z * 16) / SP[s])
        const frac16 = Math.max(0, Math.min(8, Math.floor((razao16 - 24) / 8)))
        let p = Math.floor((SP[s] * frac16) / 16)
        SP[s] -= p; res.soldados += p; z += p
        // a perda sai primeiro dos esquadroes abrigados ali (que param de atirar ao cair)
        for (const q of esq) if (q.s === s && q.dest === ABRIGAR && q.n > 0 && p > 0) { const t = Math.min(q.n, p); q.n -= t; p -= t }
      }
      const civ = C[s]
      if (civ > 0) { const m = Math.min(Math.floor(Math.min(z, civ) / 4), civ); C[s] -= m; z += m; res.mordidas += m; if (m) res.porSetor.set(s, (res.porSetor.get(s) ?? 0) + m) }
      const mor = M[s]
      if (mor > 0) { const m = Math.min(Math.floor(Math.min(z, mor) / 32), mor); M[s] -= m; z += m; res.moradores += m }
      Z[s] = z
    }
  }
  return res
}

/** vizinho cujo centro mais se aproxima do ponto (x, y); -1 se nenhum aproxima */
export function vizinhoRumo(st: Setores, s: number, x: number, y: number, semPonte: Set<number> | null): number {
  const v = st.viz[s]
  let melhor = -1, dm = (st.cx[s] - x) * (st.cx[s] - x) + (st.cy[s] - y) * (st.cy[s] - y)
  for (let bit = 0; bit < 32; bit++) {
    if (!((v >>> bit) & 1)) continue
    if (semPonte) { const p = st.ponte.get(s * 32 + bit); if (p !== undefined && semPonte.has(p)) continue }
    const n = st.vizinho(s, bit), d = (st.cx[n] - x) * (st.cx[n] - x) + (st.cy[n] - y) * (st.cy[n] - y)
    if (d < dm) { dm = d; melhor = n }
  }
  return melhor
}
