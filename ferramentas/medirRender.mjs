/**
 * Mede o DESENHO (nao a simulacao) num Edge sem janela, via CDP: para cada vista de camera,
 * chamadas, triangulos e ms por quadro com a placa sincronizada (le 1 pixel: espera a GPU).
 * A/B: rode contra duas URLs (dois builds) com o mesmo tamanho de janela.
 * Uso: node ferramentas/medirRender.mjs "http://localhost:5192/?auto=exercito&mapa=copacabana&pop=100000&densidade=1" [quadros] [dpr]
 */
import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const url = process.argv[2], quadros = Number(process.argv[3] ?? 60), dpr = Number(process.argv[4] ?? 1)
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const porta = 9334
const perfil = mkdtempSync(join(tmpdir(), 'qrt-render-'))
const p = spawn(edge, ['--headless=new', `--remote-debugging-port=${porta}`, `--user-data-dir=${perfil}`, '--window-size=1280,640', '--use-angle=d3d11', '--ignore-gpu-blocklist', 'about:blank'], { stdio: 'ignore' })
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
const avaliar = async (expr) => { const m = await cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (m.result?.exceptionDetails) console.error(JSON.stringify(m.result.exceptionDetails).slice(0, 600)); return m.result?.result?.value }
// densidade de tela de celular (dpr 2+) sem celular: so muda a escala do canvas
if (dpr !== 1) await cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 640, deviceScaleFactor: dpr, mobile: false })
await cdp('Page.navigate', { url })
for (let k = 0; k < 60 && !(await avaliar('!!(window.quarentena && window.quarentena.relogio && window.quarentena.relogio())')); k++) await espera(500)
// deixa a horda espalhar um pouco: zumbis e brilho na tela
await avaliar("window.quarentena.relogio().enfileirar({j:0,k:'pronto',a:[]}); 1")
await espera(8000)
const res = await avaliar(`(async () => {
  const j = window.quarentena.jogo, c = j.cena, r = c.renderer, gl = r.getContext()
  r.setAnimationLoop(null)
  const px = new Uint8Array(4)
  const vistas = [['longe', 2100, 0.35], ['meio', 900, 0.6], ['perto inclinado', 300, 0.9], ['rente', 150, 1.0]]
  const out = []
  for (const [nome, d, i] of vistas) {
    c.dist = d; c.inclinacao = i; c.atualizarCamera()
    const olho = c.camera.position, nv = c.qualidade ? c.qualidade.nivel : 2
    if (j.predios.detalhe) { j.predios.detalhe(olho, nv); j.pontos.nivel(nv) }
    for (let k = 0; k < 5; k++) c.desenhar()
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px)
    const t0 = performance.now()
    for (let k = 0; k < ${quadros}; k++) { c.desenhar(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px) }
    const ms = (performance.now() - t0) / ${quadros}
    out.push([nome, r.info.render.calls, r.info.render.triangles, ms])
  }
  return { out, dens: r.getPixelRatio(), w: r.domElement.width, h: r.domElement.height, placa: (() => { const e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : '?' })() }
})()`)
console.log(`placa: ${res.placa}  canvas ${res.w}x${res.h}  densidade ${res.dens}`)
console.log('vista              chamadas  triangulos   ms/quadro')
for (const [n, ch, tr, ms] of res.out) console.log(n.padEnd(18), String(ch).padStart(8), String(tr).padStart(11), ms.toFixed(2).padStart(11))
ws.close(); p.kill()
