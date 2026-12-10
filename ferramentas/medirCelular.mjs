/**
 * Mede o QUADRO no viewport de celular deitado (812x375, toque, DPR 2-3) num Edge sem janela, via CDP,
 * com o laco de verdade rodando (rAF livre, worker mandando quadros).
 *
 *   intervalo   tempo entre dois rAF (o que o jogador ve): fps, p50/p95, % acima de 16,7 ms
 *   cpu         tempo do laco no thread principal (camera ate o render devolver)
 *   gpu         EXT_disjoint_timer_query_webgl2 em volta de todo o GL do quadro (mapa de luz incluso)
 *   cheio       2 s extras por fase com readPixels no fim do quadro: CPU + placa inteira, sem teto do vsync
 *   msg         tempo da mensagem do worker no thread principal (pontos, estruturas, HUD em DOM)
 *   chamadas    draw calls e triangulos do quadro
 *
 * Fases: dia e noite, vista de abertura (mapa inteiro) e perto inclinada. Salva uma captura por fase.
 * PERFIL=1 perfila o thread principal na primeira fase (tempo proprio por funcao).
 * Uso: node ferramentas/medirCelular.mjs "<url>" [segundos por fase=6] [dpr=2] [cpu x=1] [pasta capturas] [rotulo]
 */
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const url = process.argv[2], seg = Number(process.argv[3] ?? 6), dpr = Number(process.argv[4] ?? 2)
const freio = Number(process.argv[5] ?? 1), pasta = process.argv[6] ?? '', rotulo = process.argv[7] ?? 'medida'
const W = 812, H = 375
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const porta = 9335 + Math.floor(Math.random() * 400)
const perfil = mkdtempSync(join(tmpdir(), 'qrt-cel-'))
const p = spawn(edge, ['--headless=new', `--remote-debugging-port=${porta}`, `--user-data-dir=${perfil}`, `--window-size=${W},${H}`,
  '--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu-rasterization', 'about:blank'], { stdio: 'ignore' })
const espera = (ms) => new Promise((r) => setTimeout(r, ms))
let alvos
for (let k = 0; k < 40; k++) { try { alvos = await (await fetch(`http://127.0.0.1:${porta}/json`)).json(); break } catch { await espera(250) } }
const pagina = alvos.find((t) => t.type === 'page')
const ws = new WebSocket(pagina.webSocketDebuggerUrl)
await new Promise((r) => ws.addEventListener('open', r))
let id = 0
const pend = new Map()
const traco = []
let fimTraco = null
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data)
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id) }
  else if (m.method === 'Tracing.dataCollected') traco.push(...m.params.value)
  else if (m.method === 'Tracing.tracingComplete' && fimTraco) fimTraco()
})
const cdp = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })) })
const avaliar = async (expr) => {
  const m = await cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })
  if (m.result?.exceptionDetails) console.error(JSON.stringify(m.result.exceptionDetails).slice(0, 600))
  return m.result?.result?.value
}
await cdp('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: dpr, mobile: true, screenOrientation: { type: 'landscapePrimary', angle: 90 } })
await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
await cdp('Emulation.setEmitTouchEventsForMouse', { enabled: true, configuration: 'mobile' })
const tNav = Date.now()
await cdp('Page.navigate', { url })
for (let k = 0; k < 480 && !(await avaliar('!!(window.quarentena && window.quarentena.relogio && window.quarentena.relogio())')); k++) await espera(500)
console.log(`[${rotulo}] carregou em ${((Date.now() - tNav) / 1000).toFixed(1)} s`)
await avaliar("window.quarentena.relogio().enfileirar({j:0,k:'pronto',a:[]}); 1")
if (freio > 1) await cdp('Emulation.setCPUThrottlingRate', { rate: freio })
// horda espalha um pouco antes de medir
await espera(10000)

const instalar = `(() => {
  const j = window.quarentena.jogo, c = j.cena, r = c.renderer, gl = r.getContext()
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2')
  const M = window.__med = { ext: !!ext, iv: [], cpu: [], gpu: [], msg: [], cheio: [], calls: 0, tris: 0, ativo: false, sinc: false, luz: -1 }
  const px = new Uint8Array(4)
  const cam = c.atualizarCamera.bind(c), des = c.desenhar.bind(c)
  let t0 = 0, q = null
  const fila = []
  c.atualizarCamera = () => {
    t0 = performance.now()
    if (ext && !q) { q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q) }
    cam()
  }
  c.desenhar = () => {
    des()
    if (q) { gl.endQuery(ext.TIME_ELAPSED_EXT); fila.push(q); q = null }
    if (M.ativo) { M.cpu.push(performance.now() - t0); M.calls = r.info.render.calls; M.tris = r.info.render.triangles }
    // quadro cheio: espera a placa (readPixels resolve o MSAA do canvas). Sem o teto do vsync
    if (M.sinc) { gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); M.cheio.push(performance.now() - t0) }
    while (fila.length && gl.getQueryParameter(fila[0], gl.QUERY_RESULT_AVAILABLE)) {
      const f = fila.shift()
      const disj = gl.getParameter(ext.GPU_DISJOINT_EXT)
      if (!disj && M.ativo) M.gpu.push(gl.getQueryParameter(f, gl.QUERY_RESULT) / 1e6)
      gl.deleteQuery(f)
    }
  }
  const w = j.worker, om = w.onmessage
  w.onmessage = (ev) => { const a = performance.now(); om.call(w, ev); if (M.luz >= 0) j.luzAlvo = M.luz; if (M.ativo && ev.data.tipo === 'quadro') M.msg.push(performance.now() - a) }
  let ta = 0
  const raf = (t) => { if (M.ativo && ta) M.iv.push(t - ta); ta = t; requestAnimationFrame(raf) }
  requestAnimationFrame(raf)
  return {
    ext: !!ext, coarse: matchMedia('(pointer: coarse)').matches, dpr: devicePixelRatio,
    aa: gl.getContextAttributes().antialias, densidade: r.getPixelRatio(), canvas: [r.domElement.width, r.domElement.height],
    placa: (() => { const e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : '?' })(),
  }
})()`
const info = await avaliar(instalar)
// AVALIAR='<expressao>': diagnostico livre, impresso em JSON
if (process.env.AVALIAR) console.log(`[${rotulo}] avaliar:`, JSON.stringify(await avaliar(process.env.AVALIAR)))
console.log(`[${rotulo}] placa: ${info.placa}`)
console.log(`[${rotulo}] viewport ${W}x${H} dpr ${info.dpr} toque=${info.coarse} | canvas ${info.canvas.join('x')} densidade ${info.densidade} msaa=${info.aa} | timer query=${info.ext} | cpu x${freio}`)

const fases = [
  ['dia abertura', 1, null],
  ['dia perto', 1, [320, 0.85]],
  ['noite perto', 0, [320, 0.85]],
  ['noite abertura', 0, null],
]
const pct = (a, k) => { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(k * s.length))] }
const f1 = (v) => (Number.isFinite(v) ? v.toFixed(1) : '  -')
const linhas = []
await avaliar('window.__abertura = [window.quarentena.jogo.cena.dist, window.quarentena.jogo.cena.inclinacao]; 1')
for (const [nome, luz, vista] of fases) {
  await avaliar(`(() => { const j = window.quarentena.jogo, c = j.cena
    window.__med.luz = ${luz}; j.luzAlvo = ${luz}; j.luz = ${luz}; j.luzOk = false
    const v = ${JSON.stringify(vista)} ?? window.__abertura
    c.dist = v[0]; c.inclinacao = v[1]; return 1 })()`)
  await espera(1500) // qualidade dinamica assenta
  await avaliar('(() => { const M = window.__med; M.iv.length = M.cpu.length = M.gpu.length = M.msg.length = 0; M.ativo = true; return 1 })()')
  const perfilar = process.env.PERFIL && nome === 'dia abertura'
  const tracar = process.env.TRACO && nome === 'dia abertura'
  // FUNCOES=1: ms por segundo gastos em cada funcao do laco e da mensagem (embrulho em volta)
  const funcoes = process.env.FUNCOES && nome === 'dia abertura'
  if (funcoes) await avaliar(`(() => {
    const Q = window.quarentena, j = Q.jogo, F = window.__fn = new Map()
    const embrulhar = (obj, nomeObj, k) => { if (!obj || typeof obj[k] !== 'function') return; const f = obj[k]; obj[k] = function (...a) { const t = performance.now(); try { return f.apply(this, a) } finally { F.set(nomeObj + '.' + k, (F.get(nomeObj + '.' + k) ?? 0) + performance.now() - t) } } }
    for (const k of ['quadro', 'reordenar', 'interpolar', 'luzes']) embrulhar(j.pontos, 'pontos', k)
    for (const k of ['atualizar', 'hp', 'portas', 'pulsar']) embrulhar(j.estruturas, 'estruturas', k)
    for (const k of ['animar', 'eventos', 'naves']) embrulhar(j.efeitos, 'efeitos', k)
    for (const k of ['animar', 'atualizar', 'origemDosTiros']) embrulhar(j.postos, 'postos', k)
    for (const k of ['detalhe', 'desabados']) embrulhar(j.predios, 'predios', k)
    for (const k of ['juntarLuzes', 'aplicarLuz']) embrulhar(j, 'jogo', k)
    embrulhar(j.mapaLuz, 'mapaLuz', 'desenhar'); embrulhar(j.cena.renderer, 'renderer', 'render')
    embrulhar(Q.ui, 'ui', 'atualizar'); embrulhar(Q.ui, 'ui', 'rodarFatia'); for (const k of ['atualizarTopo', 'atualizarBotoes', 'atualizarArvore', 'atualizarInspetor', 'desenharAlcances']) embrulhar(Q.ui, 'ui', k); embrulhar(Q.guia, 'guia', 'atualizar')
    window.__fnT = performance.now(); return 1 })()`)
  if (tracar) await cdp('Tracing.start', { categories: 'devtools.timeline,disabled-by-default-devtools.timeline,v8,blink,gpu,toplevel', transferMode: 'ReportEvents' })
  if (perfilar) { await cdp('Profiler.enable'); await cdp('Profiler.setSamplingInterval', { interval: 200 }); await cdp('Profiler.start') }
  await espera(seg * 1000)
  if (perfilar) {
    const pr = (await cdp('Profiler.stop')).result.profile
    const dt = new Map(), tot = pr.timeDeltas.reduce((a, b) => a + b, 0)
    pr.samples.forEach((sid, k) => dt.set(sid, (dt.get(sid) ?? 0) + (pr.timeDeltas[k] ?? 0)))
    const por = new Map()
    for (const n of pr.nodes) {
      const f = n.callFrame, chave = `${f.functionName || '(anon)'} ${f.url.split('/').pop()}:${f.lineNumber + 1}`
      por.set(chave, (por.get(chave) ?? 0) + (dt.get(n.id) ?? 0))
    }
    console.log(`[${rotulo}] perfil do thread principal (${(tot / 1000).toFixed(0)} ms), proprio:`)
    for (const [k, v] of [...por].sort((a, b) => b[1] - a[1]).slice(0, 22)) console.log(`   ${(100 * v / tot).toFixed(1).padStart(5)}%  ${k}`)
    // inclusivo (com os filhos) das funcoes do jogo: onde o tempo nasce
    const filhos = new Map(pr.nodes.map((n) => [n.id, n.children ?? []]))
    const noPor = new Map(pr.nodes.map((n) => [n.id, n]))
    const incl = new Map()
    const total = (id) => { let t = dt.get(id) ?? 0; for (const c of filhos.get(id)) t += total(c); return t }
    for (const n of pr.nodes) {
      const f = n.callFrame
      if (!/\/src\/|index-/.test(f.url)) continue
      const chave = `${f.functionName || '(anon)'} ${f.url.split('/').pop().split('?')[0]}:${f.lineNumber + 1}`
      incl.set(chave, (incl.get(chave) ?? 0) + total(n.id))
    }
    void noPor
    console.log(`[${rotulo}] inclusivo (codigo do jogo):`)
    for (const [k, v] of [...incl].sort((a, b) => b[1] - a[1]).slice(0, 45)) console.log(`   ${(100 * v / tot).toFixed(1).padStart(5)}%  ${k}`)
  }
  if (tracar) {
    const pronto = new Promise((r) => { fimTraco = r })
    await cdp('Tracing.end'); await pronto
    // thread principal da pagina: soma do tempo proprio (dur menos filhos) por nome de evento
    const nomes = traco.filter((e) => e.ph === 'M' && e.name === 'thread_name' && e.args?.name === 'CrRendererMain')
    const tid = nomes.length ? nomes[nomes.length - 1].tid : -1
    const ev = traco.filter((e) => e.tid === tid && e.ph === 'X' && e.dur).sort((a, b) => a.ts - b.ts || b.dur - a.dur)
    const pilha = [], proprio = new Map()
    let t0 = Infinity, t1 = 0
    for (const e of ev) {
      t0 = Math.min(t0, e.ts); t1 = Math.max(t1, e.ts + e.dur)
      while (pilha.length && pilha[pilha.length - 1].ts + pilha[pilha.length - 1].dur <= e.ts) pilha.pop()
      const pai = pilha[pilha.length - 1]
      if (pai) proprio.set(pai.name, (proprio.get(pai.name) ?? 0) - e.dur)
      proprio.set(e.name, (proprio.get(e.name) ?? 0) + e.dur)
      pilha.push(e)
    }
    const tot = t1 - t0
    // tarefas longas (> 30 ms): o que tem dentro (filhos diretos mais caros)
    const longas = ev.filter((e) => e.name === 'RunTask' && e.dur > 30000)
    console.log(`[${rotulo}] tarefas > 30 ms: ${longas.length} em ${(tot / 1e6).toFixed(1)} s`)
    for (const l of longas.slice(0, 12)) {
      const filhos = new Map()
      for (const e of ev) if (e !== l && e.ts >= l.ts && e.ts + e.dur <= l.ts + l.dur && e.dur > 2000 && e.name !== 'RunTask' && e.name !== 'ThreadControllerImpl::RunTask') {
        const k = e.name + (e.args?.data?.functionName ? ':' + e.args.data.functionName : '') + (e.args?.data?.url ? '@' + String(e.args.data.url).split('/').pop() + ':' + (e.args.data.lineNumber ?? '') : '')
        filhos.set(k, Math.max(filhos.get(k) ?? 0, e.dur))
      }
      console.log(`   ${(l.dur / 1000).toFixed(0)} ms: ` + [...filhos].sort((x, y) => y[1] - x[1]).slice(0, 6).map(([k, v]) => `${k} ${(v / 1000).toFixed(0)}`).join(' | '))
    }
    console.log(`[${rotulo}] traco do thread principal (${(tot / 1000).toFixed(0)} ms), tempo proprio por evento:`)
    for (const [k, v] of [...proprio].sort((a, b) => b[1] - a[1]).slice(0, 18)) console.log(`   ${(100 * v / tot).toFixed(1).padStart(5)}%  ${k}`)
  }
  if (funcoes) {
    const f = await avaliar('(() => { const s = (performance.now() - window.__fnT) / 1000; return [...window.__fn].map(([k, v]) => [k, v / s]).sort((a, b) => b[1] - a[1]) })()')
    console.log(`[${rotulo}] ms de thread principal por segundo, por funcao:`)
    for (const [k, v] of f) if (v > 0.05) console.log(`   ${v.toFixed(1).padStart(6)}  ${k}`)
  }
  await avaliar('(() => { const M = window.__med; M.cheio.length = 0; M.sinc = true; return 1 })()')
  await espera(2000)
  const m = await avaliar(`(() => { const M = window.__med, j = window.quarentena.jogo; M.ativo = false; M.sinc = false
    return { cheio: M.cheio, luz: j.luz, iv: M.iv, cpu: M.cpu, gpu: M.gpu, msg: M.msg, calls: M.calls, tris: M.tris, dens: j.cena.renderer.getPixelRatio(), nivel: j.cena.qualidade.nivel, passo: j.msPasso, n: j.hud ? j.hud.civis + j.hud.zumbis : 0 } })()`)
  if (pasta) {
    mkdirSync(pasta, { recursive: true })
    const shot = await cdp('Page.captureScreenshot', { format: 'png' })
    if (shot.result?.data) writeFileSync(join(pasta, `${rotulo}-${nome.replace(' ', '-')}.png`), Buffer.from(shot.result.data, 'base64'))
  }
  const soma = m.iv.reduce((a, b) => a + b, 0)
  const lentos = m.iv.filter((v) => v > 17.5).length
  linhas.push({
    fase: nome, fps: (m.iv.length * 1000) / Math.max(1, soma), p50: pct(m.iv, 0.5), p95: pct(m.iv, 0.95), p99: pct(m.iv, 0.99),
    lentos: (100 * lentos) / Math.max(1, m.iv.length), cpu50: pct(m.cpu, 0.5), cpu95: pct(m.cpu, 0.95),
    gpu50: pct(m.gpu, 0.5), gpu95: pct(m.gpu, 0.95), msg50: pct(m.msg, 0.5), msg95: pct(m.msg, 0.95), msgMax: Math.max(0, ...m.msg),
    calls: m.calls, tris: m.tris, dens: m.dens, nivel: m.nivel, passo: m.passo, cheio50: pct(m.cheio, 0.5), cheio95: pct(m.cheio, 0.95),
    luz: m.luz, cpuMax: Math.max(0, ...m.cpu),
  })
}
console.log(`[${rotulo}] fase            fps  quadro p50/p95/p99  >17,5ms   cpu p50/p95/max  gpu p50/p95  cheio p50/p95  msg p50/p95/max  chamadas triang.  dens niv  passo  luz`)
for (const l of linhas) {
  console.log(`[${rotulo}] ${l.fase.padEnd(15)} ${f1(l.fps).padStart(5)}  ${f1(l.p50).padStart(5)}/${f1(l.p95).padStart(5)}/${f1(l.p99).padStart(5)}  ${f1(l.lentos).padStart(6)}%  ${f1(l.cpu50).padStart(5)}/${f1(l.cpu95).padStart(5)}/${f1(l.cpuMax).padStart(5)}  ${f1(l.gpu50).padStart(5)}/${f1(l.gpu95).padStart(5)}  ${f1(l.cheio50).padStart(5)}/${f1(l.cheio95).padStart(5)}  ${f1(l.msg50).padStart(5)}/${f1(l.msg95).padStart(5)}/${f1(l.msgMax).padStart(5)}  ${String(l.calls).padStart(8)} ${String(l.tris).padStart(8)}  ${l.dens.toFixed(2)} ${l.nivel}  ${f1(l.passo).padStart(5)}  ${l.luz.toFixed(2)}`)
}
// capturas do surto: camera no zumbi mais perto do centro da horda (dia e noite), para ver a paleta
if (pasta) {
  for (const [nome, luz] of [['surto-dia', 1], ['surto-noite', 0]]) {
    await avaliar(`(() => { const j = window.quarentena.jogo, c = j.cena, p = j.pontos, n = p.obj.geometry.drawRange.count
      let sx = 0, sy = 0, k = 0
      for (let i = 0; i < n; i++) { const cd = p.codigo(i); if (cd >= 5 && cd <= 11) { sx += p.b[i * 3]; sy += p.b[i * 3 + 1]; k++ } }
      if (k) { const mx = sx / k, my = sy / k; let best = -1, bd = Infinity
        for (let i = 0; i < n; i++) { const cd = p.codigo(i); if (cd >= 5 && cd <= 11) { const d = (p.b[i * 3] - mx) ** 2 + (p.b[i * 3 + 1] - my) ** 2; if (d < bd) { bd = d; best = i } } }
        c.alvoX = p.b[best * 3] / 4; c.alvoY = p.b[best * 3 + 1] / 4 }
      window.__med.luz = ${luz}; j.luzAlvo = ${luz}; j.luz = ${luz}; j.luzOk = false
      c.dist = 140; c.inclinacao = 0.75; return k })()`)
    await espera(1500)
    const shot = await cdp('Page.captureScreenshot', { format: 'png' })
    if (shot.result?.data) writeFileSync(join(pasta, `${rotulo}-${nome}.png`), Buffer.from(shot.result.data, 'base64'))
  }
}
if (pasta) writeFileSync(join(pasta, `${rotulo}.json`), JSON.stringify({ info, freio, linhas }, null, 1))
// fecha o navegador inteiro: p.kill() so matava o lancador e deixava ~40 processos por rodada
// (eles roubavam CPU das medidas seguintes)
await Promise.race([cdp('Browser.close'), espera(3000)])
ws.close()
if (process.platform === 'win32') spawn('taskkill', ['/pid', String(p.pid), '/T', '/F'], { stdio: 'ignore' })
else p.kill()
