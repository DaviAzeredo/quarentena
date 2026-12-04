/**
 * Mede o passo da simulacao no Worker de um navegador de verdade (Edge sem janela, via CDP).
 * O painel do app fica oculto e estrangula o tempo; aqui a pagina roda em primeiro plano.
 * Uso: node ferramentas/medirNavegador.mjs "http://localhost:5192/?auto=exercito&mapa=copacabana&pop=100000" [segundos] [semrender]
 */
import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const url = process.argv[2], dur = Number(process.argv[3] ?? 24)
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const porta = 9333
const perfil = mkdtempSync(join(tmpdir(), 'qrt-edge-'))
const p = spawn(edge, ['--headless=new', `--remote-debugging-port=${porta}`, `--user-data-dir=${perfil}`, '--window-size=1280,640', '--enable-unsafe-swiftshader', 'about:blank'], { stdio: 'ignore' })
const espera = (ms) => new Promise((r) => setTimeout(r, ms))
let alvos
for (let k = 0; k < 40; k++) { try { alvos = await (await fetch(`http://127.0.0.1:${porta}/json`)).json(); break } catch { await espera(250) } }
const pagina = alvos.find((t) => t.type === 'page')
const ws = new WebSocket(pagina.webSocketDebuggerUrl)
await new Promise((r) => ws.addEventListener('open', r))
let id = 0
const pend = new Map()
ws.addEventListener('message', (ev) => { const m = JSON.parse(ev.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id) } })
const cdp = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })) })
const avaliar = async (expr) => (await cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value
await cdp('Page.navigate', { url })
for (let k = 0; k < 60 && !(await avaliar('!!(window.quarentena && window.quarentena.relogio && window.quarentena.relogio())')); k++) await espera(500)
if (process.argv[4] === 'semrender') await avaliar('window.quarentena.jogo.cena.renderer.setAnimationLoop(null); 1')
await avaliar("window.quarentena.relogio().enfileirar({j:0,k:'pronto',a:[]}); 1")
const amostras = []
for (let s = 0; s < dur; s += 3) { await espera(3000); amostras.push(await avaliar('[window.quarentena.jogo.msPasso, window.quarentena.jogo.hud.segundos, window.quarentena.jogo.hud.zumbis, window.quarentena.jogo.fps]')) }
console.log('ms/passo  seg-de-jogo  zumbis  fps')
for (const [ms, sg, z, f] of amostras) console.log(ms.toFixed(1).padStart(8), String(sg).padStart(12), String(z).padStart(7), f.toFixed(0).padStart(5))
const ult = amostras.slice(-4).map((a) => a[0])
console.log('media ultimas 4:', (ult.reduce((a, b) => a + b, 0) / ult.length).toFixed(1), 'ms')
ws.close(); p.kill()
