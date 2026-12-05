/**
 * Custo de uma rede pequena no nucleo (estudo rede neural x contadores):
 *   node --experimental-strip-types ferramentas/mlp_custo.ts
 * MLP 32 -> 64 -> 16 em inteiro (pesos int8 em Int32Array, ponto fixo Q8, ReLU): so soma,
 * multiplicacao e deslocamento, como a pureza exige. Mede uma decisao (comandante) e o custo se
 * fosse por entidade (50 mil por passo), e confere que o resultado e o mesmo bit a bit em toda rodada.
 */
const E = 32, O = 64, S = 16
function rng(seed: number) { let x = seed | 0; return () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return x } }
const r = rng(12345)
const w1 = new Int32Array(E * O), b1 = new Int32Array(O), w2 = new Int32Array(O * S), b2 = new Int32Array(S)
for (let k = 0; k < w1.length; k++) w1[k] = (r() % 128)
for (let k = 0; k < w2.length; k++) w2[k] = (r() % 128)
for (let k = 0; k < O; k++) b1[k] = r() % 4096
for (let k = 0; k < S; k++) b2[k] = r() % 4096
const h = new Int32Array(O), saida = new Int32Array(S)
function inferir(x: Int32Array): number {
  for (let o = 0; o < O; o++) {
    let a = b1[o]
    const base = o * E
    for (let i = 0; i < E; i++) a += w1[base + i] * x[i]
    a >>= 8
    h[o] = a > 0 ? a : 0
  }
  let melhor = 0
  for (let s = 0; s < S; s++) {
    let a = b2[s]
    const base = s * O
    for (let o = 0; o < O; o++) a += w2[base + o] * h[o]
    saida[s] = a >> 8
    if (saida[s] > saida[melhor]) melhor = s
  }
  return melhor
}
const x = new Int32Array(E)
for (let i = 0; i < E; i++) x[i] = r() % 256
// aquece o JIT
let acc = 0
for (let k = 0; k < 20000; k++) { x[k & 31] = (k * 7) & 255; acc += inferir(x) }
const N = 200000
let t = performance.now()
for (let k = 0; k < N; k++) { x[k & 31] = (k * 7) & 255; acc += inferir(x) }
const us = ((performance.now() - t) * 1000) / N
// mesmo resultado em duas rodadas (determinismo de inteiro)
const rodada = () => { let hh = 0; x.fill(0); for (let k = 0; k < 1000; k++) { x[k & 31] = (k * 13) & 255; hh = (hh * 31 + inferir(x)) | 0 } return hh }
const h1 = rodada(), h2 = rodada()
const pesosKB = ((w1.length + w2.length) * 1 + (b1.length + b2.length) * 2) / 1024
console.log(`MLP ${E}->${O}->${S} inteiro: ${us.toFixed(2)} us por decisao (${(E * O + O * S)} multiplicacoes)`)
console.log(`por entidade (50 mil por passo): ${((us * 50000) / 1000).toFixed(1)} ms por passo`)
console.log(`comandante (1 decisao por esquadrao a cada 0,8 s, 10 esquadroes + 1 horda): ${((us * 11) / 1000).toFixed(4)} ms por passo`)
console.log(`pesos int8: ${pesosKB.toFixed(1)} KB | determinismo: ${h1 === h2 ? 'sim' : 'NAO'} (${acc & 1})`)
