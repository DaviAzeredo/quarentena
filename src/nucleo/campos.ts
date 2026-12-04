import { CAMPO, G_LIVRE, G_MURO, G_PORTAO, M_UIVADOR, T_CIVIL, T_SOLDADO, T_ZUMBI } from './constantes.ts'
import { PASSA_CIVIL, PASSA_ZUMBI, type Mundo } from './mundo.ts'

/**
 * Agenda dos campos por passo do mundo (nunca por relogio: lockstep).
 * Cada campo roda a cada 10 passos (1 s), em passos diferentes, para dividir o custo.
 */
export function atualizarCampos(m: Mundo, forcar = false): void {
  const f = m.passo % 10
  if (forcar || f === 0) campoPerigo(m)
  if (forcar || f === 3) campoAlvo(m)
  if (forcar || (m.passo % 30 === 6) || (f === 6 && m.versaoAtrator !== m.versaoEstruturas)) campoAtrator(m)
  if (forcar || (f === 8 && m.versaoSeguranca !== m.grade.versao)) campoSeguranca(m)
}

/** perigo: distancia ate o zumbi de rua mais proximo; uivador comeca mais perto */
export function campoPerigo(m: Mundo): void {
  const e = m.e, F = m.fontes, I = m.iniciais
  let n = 0
  for (let i = 0; i < e.hi; i++) {
    if (e.tipo[i] !== T_ZUMBI || e.camada[i] >= 0) continue
    const c = m.celDe[i]
    if (c < 0) continue
    F[n] = c; I[n] = e.sub[i] === M_UIVADOR ? 0 : CAMPO.base; n++
  }
  m.calc.calcular(m.perigo, m.grade.tipo, PASSA_ZUMBI, F, I, n, CAMPO.perigoLimite)
}

/** alvo dos zumbis: civis e soldados na rua + portas de predio ocupado. Limitado a visao. */
export function campoAlvo(m: Mundo): void {
  const e = m.e, F = m.fontes, g = m.grade
  let n = 0
  for (let i = 0; i < e.hi; i++) {
    const t = e.tipo[i]
    if ((t !== T_CIVIL && t !== T_SOLDADO) || e.camada[i] >= 0) continue
    const c = m.celDe[i]
    if (c >= 0 && g.tipo[c] === G_LIVRE) F[n++] = c
  }
  for (const p of g.predios) if (m.ocCiv[p.id] + m.ocSold[p.id] > 0) for (const c of p.portas) F[n++] = c
  m.calc.calcular(m.alvoZ, g.tipo, PASSA_ZUMBI, F, null, n, CAMPO.visao)
}

/** atrator: muros, portoes, portas ocupadas e marcas de horda. Sem limite. */
export function campoAtrator(m: Mundo): void {
  const g = m.grade, F = m.fontes, W = g.W
  let n = 0
  for (const s of m.segmentos) {
    if (s.rompido) continue
    for (const c of s.celulas) {
      const x = c % W
      const viz = [x > 0 ? c - 1 : -1, x < W - 1 ? c + 1 : -1, c - W, c + W]
      for (const v of viz) if (v >= 0 && v < g.tipo.length && g.tipo[v] === G_LIVRE && g.zona[v] === 0) F[n++] = v
    }
  }
  for (const p of g.predios) if (m.ocCiv[p.id] + m.ocSold[p.id] > 0) for (const c of p.portas) F[n++] = c
  for (const mk of m.marcas) F[n++] = g.cel(mk.x, mk.y)
  m.temAtrator = n > 0
  m.versaoAtrator = m.versaoEstruturas
  m.calc.calcular(m.atrator, g.tipo, PASSA_ZUMBI, F, null, n, 60000)
}

/** seguranca: distancia ate o portao mais proximo, andando como civil */
export function campoSeguranca(m: Mundo): void {
  const g = m.grade, F = m.fontes
  let n = 0
  for (const s of m.segmentos) if (s.portao && !s.rompido) for (const c of s.celulas) if (g.tipo[c] === G_PORTAO) F[n++] = c
  m.temSeguranca = n > 0
  m.calc.calcular(m.seguranca, g.tipo, PASSA_CIVIL, F, null, n, 60000)
  m.versaoSeguranca = g.versao
  void G_MURO
}
