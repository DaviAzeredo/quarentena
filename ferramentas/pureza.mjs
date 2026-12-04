/* Portao de pureza do nucleo (padrao herdado de republica-nucleo).
 * O nucleo roda igual em Node, no Worker e em cada par do lockstep. Por isso:
 * sem DOM, sem three, sem relogio, sem Math.random e sem funcao transcendental
 * nativa nem ** (sin/cos/exp/pow variam entre motores JS e quebram o determinismo). */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve, relative } from 'node:path'

const RAIZ = resolve(process.argv[2] ?? 'src/nucleo')
const IMPORT_PROIBIDO = /from\s+['"](react|react-dom|three|peerjs|@react-three\/[\w-]+)|from\s+['"][^'"]*\.css['"]/
const GLOBAL_PROIBIDO =
  /\b(document|window|navigator|localStorage|requestAnimationFrame|HTMLElement|HTMLCanvasElement|postMessage)\b|performance\.now|Date\.now|import\.meta\.env|Math\.random|Math\.(sin|cos|tan|atan2|atan|asin|acos|exp|log|pow|hypot|cbrt)\b|\s\*\*\s/

function varrer(dir, saida = []) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n)
    if (statSync(p).isDirectory()) varrer(p, saida)
    else if (n.endsWith('.ts') && !n.endsWith('.test.ts')) saida.push(p)
  }
  return saida
}

const faltas = []
let arquivos = 0, linhas = 0
for (const arq of varrer(RAIZ)) {
  const rel = relative(RAIZ, arq).split(String.fromCharCode(92)).join('/')
  const txt = readFileSync(arq, 'utf8')
  arquivos++
  linhas += txt.split('\n').length
  txt.split('\n').forEach((l, i) => {
    const s = l.trim()
    if (s.startsWith('*') || s.startsWith('//') || s.startsWith('/*')) return
    const a = IMPORT_PROIBIDO.exec(l)
    if (a) faltas.push([rel, i + 1, 'importa ' + a[0].slice(-26)])
    const b = GLOBAL_PROIBIDO.exec(l)
    if (b) faltas.push([rel, i + 1, 'proibido: ' + b[0]])
  })
}
console.log('arquivos  :', arquivos)
console.log('linhas    :', linhas)
console.log('violacoes :', faltas.length)
for (const [f, n, m] of faltas.slice(0, 40)) console.log('   ' + f + ':' + n + ' -> ' + m)
if (faltas.length) process.exit(1)
