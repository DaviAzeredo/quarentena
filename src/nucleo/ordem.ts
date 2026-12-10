import { CEL, T_ZUMBI } from './constantes.ts'
import type { Mundo } from './mundo.ts'

/*
 * ORDEM ESPACIAL DOS ZUMBIS DA RUA. Com 200 mil zumbis espalhados num mapa de 6,7 milhoes de celulas,
 * o laco por slot le a grade (tipo, campo grosso, memoria da descida) em lugares aleatorios: uma falta
 * de cache por leitura. A cada ORDEM.cada passos os zumbis da rua trocam de slot entre si (so entre
 * os slots que ja sao deles: livres, hi e as outras entidades nao mudam), em ordem de bloco de
 * ORDEM.bloco celulas. Vizinho no mapa vira vizinho no laco.
 * Quem guarda indice de zumbi e remapeado aqui: mira (soldado no zumbi, zumbi no baiacu), curando,
 * baiacus, caches por slot. `m.origem` diz ao render de que slot veio cada um (o ponto nao pula).
 */
export const ORDEM = { cada: 25, minimo: 20000, bloco: 16 }

let chave = new Int32Array(0), lista = new Int32Array(0), ord = new Int32Array(0), mapa = new Int32Array(0), cont = new Int32Array(0)
let r32 = new Int32Array(0), rF = new Float32Array(0), r16 = new Int16Array(0), rU16 = new Uint16Array(0), r8 = new Uint8Array(0), rI8 = new Int8Array(0)
function pF32(a: Float32Array, n: number): void { for (let k = 0; k < n; k++) rF[k] = a[ord[k]]; for (let k = 0; k < n; k++) a[lista[k]] = rF[k] }
function pI32(a: Int32Array, n: number): void { for (let k = 0; k < n; k++) r32[k] = a[ord[k]]; for (let k = 0; k < n; k++) a[lista[k]] = r32[k] }
function pI16(a: Int16Array, n: number): void { for (let k = 0; k < n; k++) r16[k] = a[ord[k]]; for (let k = 0; k < n; k++) a[lista[k]] = r16[k] }
function pU16(a: Uint16Array, n: number): void { for (let k = 0; k < n; k++) rU16[k] = a[ord[k]]; for (let k = 0; k < n; k++) a[lista[k]] = rU16[k] }
function pU8(a: Uint8Array, n: number): void { for (let k = 0; k < n; k++) r8[k] = a[ord[k]]; for (let k = 0; k < n; k++) a[lista[k]] = r8[k] }
function pI8(a: Int8Array, n: number): void { for (let k = 0; k < n; k++) rI8[k] = a[ord[k]]; for (let k = 0; k < n; k++) a[lista[k]] = rI8[k] }

export function ordenarZumbis(m: Mundo): void {
  const e = m.e, hi = e.hi, tp = e.tipo, cam = e.camada, g = m.grade
  if (lista.length < hi) { const t = Math.ceil(hi * 1.25); chave = new Int32Array(t); lista = new Int32Array(t); ord = new Int32Array(t); mapa = new Int32Array(t); r32 = new Int32Array(t); rF = new Float32Array(t); r16 = new Int16Array(t); rU16 = new Uint16Array(t); r8 = new Uint8Array(t); rI8 = new Int8Array(t) }
  const B = ORDEM.bloco, bw = Math.ceil(g.W / B), nb = bw * Math.ceil(g.H / B)
  if (cont.length < nb + 1) cont = new Int32Array(nb + 1)
  // slots da rua (em ordem) e o bloco de cada um
  let n = 0
  const lado = CEL * B
  for (let i = 0; i < hi; i++) {
    if (tp[i] !== T_ZUMBI || cam[i] >= 0) continue
    let bx = Math.floor(e.x[i] / lado), by = Math.floor(e.y[i] / lado)
    if (bx < 0) bx = 0; else if (bx >= bw) bx = bw - 1
    if (by < 0) by = 0
    const k = Math.min(nb - 1, by * bw + bx)
    lista[n] = i; chave[n] = k; n++
  }
  if (n < 2) return
  // contagem estavel por bloco: ord[k] = slot antigo que vai para lista[k]
  cont.fill(0, 0, nb + 1)
  for (let k = 0; k < n; k++) cont[chave[k] + 1]++
  for (let b = 1; b <= nb; b++) cont[b] += cont[b - 1]
  for (let k = 0; k < n; k++) ord[cont[chave[k]]++] = lista[k]
  let mudou = false
  for (let k = 0; k < n; k++) if (ord[k] !== lista[k]) { mudou = true; break }
  if (!mudou) return
  // novo slot de cada slot antigo (-1 = nao mudou de dono)
  mapa.fill(-1, 0, hi)
  for (let k = 0; k < n; k++) mapa[ord[k]] = lista[k]
  // uma funcao por tipo de array: um laco so para 22 arrays de 6 tipos ficava megamorfico (250 ms)
  for (const a of [...e.campos(), m.alvoCel, m.alvoVal, ...(m.cmdHorda ? m.cmdHorda.porEntidade() : [])]) {
    if (a instanceof Float32Array) pF32(a, n)
    else if (a instanceof Int32Array) pI32(a, n)
    else if (a instanceof Uint8Array) pU8(a, n)
    else if (a instanceof Int16Array) pI16(a, n)
    else if (a instanceof Uint16Array) pU16(a, n)
    else if (a instanceof Int8Array) pI8(a, n)
    else throw new Error('ordem: tipo de array sem permutacao')
  }
  // o render: de que slot (no ultimo quadro lido) veio quem esta em cada slot
  let o = m.origem
  if (!o) { o = m.origem = new Int32Array(e.cap); for (let i = 0; i < o.length; i++) o[i] = i }
  pI32(o, n)
  // indices guardados
  const mira = e.mira
  for (let i = 0; i < hi; i++) { const a = mira[i]; if (a >= 0 && a < hi && mapa[a] >= 0) mira[i] = mapa[a] }
  for (let k = 0; k < m.curando.length; k++) { const a = m.curando[k]; if (mapa[a] >= 0) m.curando[k] = mapa[a] }
  for (let k = 0; k < m.nBaiacus; k++) { const a = m.baiacus[k]; if (mapa[a] >= 0) m.baiacus[k] = mapa[a] }
}
