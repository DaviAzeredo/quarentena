/**
 * Gestos de toque e mouse num so lugar:
 * 1 dedo arrasta = mover mapa (ou desenhar, se a ferramenta pede), pinca = zoom,
 * 2 dedos juntos na vertical = inclinar, 2 dedos juntos de lado = mover,
 * toque = acao, toque longo = informacao.
 * Com 2 dedos o gesto e classificado uma vez (pelo deslocamento acumulado) e fica travado
 * ate soltar: pinca nao inclina e inclinar nao da zoom.
 * Mouse: arrastar = mover, roda = zoom, botao direito/shift = inclinar.
 */
export interface Ouvintes {
  mover(dxPx: number, dyPx: number): void
  zoom(fator: number, px: number, py: number): void
  inclinar(dPx: number): void
  toque(px: number, py: number): void
  longo(px: number, py: number): void
  desenhaInicio?(px: number, py: number): boolean // true = a ferramenta quer o arraste
  desenhaMove?(px: number, py: number): void
  desenhaFim?(px: number, py: number): void
}

const LIMIAR = 12 // px acumulados para decidir o gesto de 2 dedos

export function ligarGestos(el: HTMLElement, o: Ouvintes): void {
  const ptrs = new Map<number, { x: number; y: number; x0: number; y0: number; t0: number }>()
  let modo: 'nada' | 'mover' | 'desenho' | 'dois' = 'nada'
  let dois: 'decidir' | 'pinca' | 'inclinar' | 'mover' = 'decidir'
  let dist0 = 0, distAnt = 0, meio0x = 0, meio0y = 0, meioAntX = 0, meioAntY = 0
  let timerLongo = 0
  let incl = false

  const limparLongo = () => { if (timerLongo) { clearTimeout(timerLongo); timerLongo = 0 } }
  const par = () => { const [a, b] = [...ptrs.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 } }

  el.addEventListener('pointerdown', (ev) => {
    try { el.setPointerCapture(ev.pointerId) } catch { /* ponteiro sintetico */ }
    ptrs.set(ev.pointerId, { x: ev.clientX, y: ev.clientY, x0: ev.clientX, y0: ev.clientY, t0: performance.now() })
    incl = ev.button === 2 || ev.shiftKey
    if (ptrs.size === 1) {
      modo = 'nada'
      limparLongo()
      timerLongo = window.setTimeout(() => {
        const p = ptrs.get(ev.pointerId)
        if (p && modo === 'nada' && Math.hypot(p.x - p.x0, p.y - p.y0) < 10) { modo = 'mover'; o.longo(p.x, p.y) }
      }, 550)
    } else if (ptrs.size === 2) {
      limparLongo()
      if (modo === 'desenho') o.desenhaFim?.(ev.clientX, ev.clientY)
      modo = 'dois'; dois = 'decidir'
      const p = par()
      dist0 = distAnt = p.d; meio0x = meioAntX = p.mx; meio0y = meioAntY = p.my
    }
  })

  el.addEventListener('pointermove', (ev) => {
    const p = ptrs.get(ev.pointerId)
    if (!p) return
    const dx = ev.clientX - p.x, dy = ev.clientY - p.y
    p.x = ev.clientX; p.y = ev.clientY
    if (ptrs.size === 1) {
      if (modo === 'nada' && Math.hypot(p.x - p.x0, p.y - p.y0) > 8) {
        limparLongo()
        modo = !incl && o.desenhaInicio?.(p.x0, p.y0) ? 'desenho' : 'mover'
      }
      if (modo === 'mover') { if (incl) o.inclinar(dy); else o.mover(dx, dy) }
      else if (modo === 'desenho') o.desenhaMove?.(p.x, p.y)
    } else if (ptrs.size === 2 && modo === 'dois') {
      const { d, mx, my } = par()
      if (dois === 'decidir') {
        const dd = Math.abs(d - dist0), dmx = Math.abs(mx - meio0x), dmy = Math.abs(my - meio0y)
        if (Math.max(dd, dmx, dmy) >= LIMIAR) dois = dd >= Math.max(dmx, dmy) ? 'pinca' : dmy > dmx * 1.5 ? 'inclinar' : 'mover'
      }
      if (dois === 'pinca' && distAnt > 0 && d > 0) o.zoom(distAnt / d, mx, my)
      else if (dois === 'inclinar') o.inclinar(my - meioAntY)
      else if (dois === 'mover') o.mover(mx - meioAntX, my - meioAntY)
      distAnt = d; meioAntX = mx; meioAntY = my
    }
  })

  const fim = (ev: PointerEvent) => {
    const p = ptrs.get(ev.pointerId)
    ptrs.delete(ev.pointerId)
    limparLongo()
    if (!p) return
    if (modo === 'nada' && ptrs.size === 0 && performance.now() - p.t0 < 500) o.toque(p.x, p.y)
    if (modo === 'desenho' && ptrs.size === 0) o.desenhaFim?.(p.x, p.y)
    if (ptrs.size === 1 && modo === 'dois') {
      // sobrou um dedo: continua movendo a partir de onde ele esta, sem tocar/desenhar
      modo = 'mover'
      for (const q of ptrs.values()) { q.x0 = q.x; q.y0 = q.y }
    }
    if (ptrs.size === 0) modo = 'nada'
  }
  el.addEventListener('pointerup', fim)
  el.addEventListener('pointercancel', fim)
  el.addEventListener('contextmenu', (ev) => ev.preventDefault())
  el.addEventListener('wheel', (ev) => { ev.preventDefault(); o.zoom(Math.exp(ev.deltaY * 0.0012), ev.clientX, ev.clientY) }, { passive: false })
}
