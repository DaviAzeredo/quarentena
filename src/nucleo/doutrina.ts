/*
 * DOUTRINAS DO COMANDANTE DO EXERCITO DA IA (Etapa 3, ordem do dono 2026-12-10).
 *
 *   Contencao             caca a horda na rua: a regra calibrada de antes (4 esquadroes de rua, 2 postos,
 *                         o planejador sem vies; com vies na frente o nivel 2 caiu de 46% para 41% de vivos)
 *   Muralha e Altura      segura a zona e o alto: mais postos em predio alto, sobe os postos primeiro,
 *                         helicoptero mais cedo, o planejador prefere "abrigar" e "zona", nunca a frente longe
 *   Resgate e Mobilidade  tira gente do caminho: mais esquadroes, escolta com menos civis e mais longe,
 *                         resgate de teto com menos gente, bombardeio so com horda grande
 *
 * Avalia a cada 60 s (nota 0..100 de cada uma pelo que o exercito ve), fica no minimo 120 s na atual e
 * so troca com histerese: candidata >= atual x 1,25 e >= 55. Troca avisa pelo radio: o exercito humano
 * aliado ouve o Comando; a horda humana ouve o radio interceptado.
 */
import { C_PANICO, CEL, PASSOS_POR_S, T_CIVIL } from './constantes.ts'
import { luzDoDia } from './armadilhas.ts'
import { TIME_EXERCITO, type Mundo } from './mundo.ts'

export const D_CONTENCAO = 0, D_MURALHA = 1, D_RESGATE = 2

export interface Doutrina {
  nome: string
  /** esquadroes de rua e postos em predio que a IA mantem (reforcar) */
  rua: number
  predio: number
  /** sobe nivel primeiro: postos fixos (true) ou esquadroes moveis (false) */
  postosPrimeiro: boolean
  /** horda minima (densidade no bloco) para helicoptero e bombardeio */
  heliMin: number
  bombaMin: number
  /** gente no teto para pedir resgate */
  resgateMin: number
  /** escolta: civis em panico minimos e distancia maxima da zona (m) */
  escoltaMin: number
  escoltaMax: number
  /** vies na nota dos planos do comandante (mordidas poupadas, a MARGEM e 64; 'ponte' vale para toda ponte) */
  vies: Record<string, number>
}

export const DOUTRINAS: Doutrina[] = [
  { nome: 'Contenção', rua: 4, predio: 2, postosPrimeiro: true, heliMin: 8, bombaMin: 20, resgateMin: 4, escoltaMin: 5, escoltaMax: 350, vies: {} },
  { nome: 'Muralha e Altura', rua: 2, predio: 4, postosPrimeiro: true, heliMin: 6, bombaMin: 20, resgateMin: 4, escoltaMin: 6, escoltaMax: 250, vies: { frente: -64, zona: 16, abrigar: 32, ponte: 16 } },
  { nome: 'Resgate e Mobilidade', rua: 6, predio: 1, postosPrimeiro: false, heliMin: 12, bombaMin: 30, resgateMin: 2, escoltaMin: 3, escoltaMax: 500, vies: { zona: 16, abrigar: -16 } },
]

export const DOUTRINA = { avaliarS: 60, minimoS: 120, margem: 1.25, piso: 55 }

export interface EstadoDoutrina {
  atual: number
  /** passo em que entrou na atual */
  desde: number
  /** passo da proxima avaliacao */
  prox: number
  /** ultimas notas (0..100) */
  notas: number[]
  trocas: number
}

export function novaDoutrina(m: Mundo): EstadoDoutrina {
  return { atual: D_CONTENCAO, desde: m.passo, prox: m.passo + m.emPassos(DOUTRINA.avaliarS), notas: [0, 0, 0], trocas: 0 }
}

/** doutrina em vigor para o jogador (a padrao para humano e para quem ainda nao avaliou) */
export function doutrinaDe(m: Mundo, j: number): Doutrina {
  const d = m.doutrinas[j]
  return DOUTRINAS[d ? d.atual : D_CONTENCAO]
}

const lim = (v: number) => Math.max(0, Math.min(100, Math.round(v)))

/**
 * Notas 0..100 pelo que o exercito ve: forca (soldados x 3 contra zumbis de rua), horda perto da zona,
 * noite e civis em panico na rua.
 */
export function notasDoutrinas(m: Mundo, j: number): number[] {
  const e = m.e
  let sold = 0
  for (const g of m.guarnicoes) if (g.ativa && g.dono === j) sold += g.soldados.length
  const d = m.densidadeZumbis()
  let zRua = 0
  for (let k = 0; k < d.length; k++) zRua += d[k]
  // horda a ate 150 m da zona (densidade em blocos de 4 celulas)
  let zZona = 0
  const z = m.zonas.find((zz) => zz.dono === j && !zz.caida)
  if (z) {
    let zx = 0, zy = 0
    for (let k = 0; k < z.pts.length; k += 2) { zx += z.pts[k]; zy += z.pts[k + 1] }
    zx /= z.pts.length / 2; zy /= z.pts.length / 2
    const B = 4 * CEL, bw = Math.ceil(m.W / 4), bh = Math.ceil(m.H / 4), r = Math.ceil(150 / B)
    const bx = Math.floor(zx / B), by = Math.floor(zy / B)
    for (let y = Math.max(0, by - r); y <= Math.min(bh - 1, by + r); y++) for (let x = Math.max(0, bx - r); x <= Math.min(bw - 1, bx + r); x++) zZona += d[y * bw + x]
  }
  let panico = 0
  for (let i = 0; i < e.hi; i++) if (e.tipo[i] === T_CIVIL && e.estado[i] === C_PANICO && e.camada[i] < 0) panico++
  const noite = luzDoDia(m) < 0.3 ? 1 : 0
  const forca = (sold * 3) / Math.max(1, zRua), pressao = zRua / (sold * 3 + 1)
  const contencao = 25 + 55 * Math.min(1, forca / 1.5) + (noite ? 0 : 10)
  const muralha = 20 + 45 * Math.min(1, pressao / 2) + 20 * noite + 15 * Math.min(1, zZona / 40)
  const resgate = 15 + 70 * Math.min(1, panico / Math.max(20, 0.08 * m.civisIniciais)) + (forca >= 1 ? 10 : 0)
  return [lim(contencao), lim(muralha), lim(resgate)]
}

/** a decisao com histerese (pura: testavel sem mundo) */
export function escolherDoutrina(atual: number, notas: readonly number[], segundosNaAtual: number): number {
  if (segundosNaAtual < DOUTRINA.minimoS) return atual
  let melhor = atual
  for (let k = 0; k < notas.length; k++) if (k !== atual && notas[k] >= DOUTRINA.piso && notas[k] >= notas[atual] * DOUTRINA.margem && notas[k] > notas[melhor]) melhor = k
  return melhor
}

/** um passo: so no combate e so para o exercito da IA */
export function passoDoutrina(m: Mundo, j: number): void {
  const jog = m.jogadores[j]
  if (!jog || jog.humano || jog.time !== TIME_EXERCITO) return
  let est = m.doutrinas[j]
  if (!est) { est = novaDoutrina(m); m.doutrinas[j] = est }
  if (m.passo < est.prox) return
  est.prox = m.passo + m.emPassos(DOUTRINA.avaliarS)
  est.notas = notasDoutrinas(m, j)
  const nova = escolherDoutrina(est.atual, est.notas, (m.passo - est.desde) / PASSOS_POR_S)
  if (nova === est.atual) return
  est.atual = nova; est.desde = m.passo; est.trocas++
  const nome = DOUTRINAS[nova].nome
  for (const h of m.jogadores) {
    if (!h.humano) continue
    m.msg(h.id, h.time === TIME_EXERCITO ? `Rádio: o Comando adota ${nome}.` : `Rádio interceptado: o exército muda para ${nome}.`)
  }
}
