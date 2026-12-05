/**
 * OSM bruto (Overpass, `out geom`) -> MapaCompacto do jogo (public/mapas/<id>.json).
 * Projecao equirretangular local em metros, origem no canto sudoeste do recorte.
 * Agua vira raster de 3 m (RLE): poligonos de agua, rios/canais com largura e o litoral
 * (OSM: terra a esquerda, agua a direita da linha), classificado por regiao.
 * Dados © OpenStreetMap contributors, ODbL.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { CIDADES } from './cidades.mjs'
import type { MapaCompacto, PredioMapa, RuaMapa, LinhaMapa, PonteMapa } from '../src/nucleo/mapa.ts'
import { mistura } from '../src/nucleo/rng.ts'
import { areaPoligono, pontoNoPoligono } from '../src/nucleo/geom.ts'

const CEL = 3
/** pontes de jogo por mapa (pedido do David: no maximo 20). As outras travessias viram aterro (rua que nao cai). */
const MAX_PONTES = 20
const LARG: Record<string, [number, number]> = { // largura (m), tipo visual
  motorway: [24, 2], trunk: [20, 2], primary: [16, 2], secondary: [13, 1], tertiary: [11, 1],
  motorway_link: [9, 1], trunk_link: [9, 1], primary_link: [9, 1], secondary_link: [8, 1], tertiary_link: [8, 1],
  residential: [8, 0], unclassified: [8, 0], living_street: [6, 0], service: [5, 0], pedestrian: [6, 0],
  footway: [3, 0], path: [2.5, 0], cycleway: [2.5, 0], steps: [2.5, 0], track: [4, 0],
}

interface Geo { lat: number; lon: number }
interface El { type: string; id: number; tags?: Record<string, string>; geometry?: Geo[]; members?: { type: string; role: string; geometry?: Geo[] }[] }

for (const cid of CIDADES) {
  const arq = `fontes/osm-bruto/${cid.id}.json`
  if (!existsSync(arq)) { console.log('sem', arq); continue }
  const dados = JSON.parse(readFileSync(arq, 'utf8')) as { elements: El[] }
  const [S, Wl, N, E] = cid.bbox
  const lat0 = ((S + N) / 2) * Math.PI / 180
  const kx = 111320 * Math.cos(lat0), ky = 110540
  const largura = Math.round((E - Wl) * kx), altura = Math.round((N - S) * ky)
  const P = (g: Geo): [number, number] => [Math.round((g.lon - Wl) * kx * 10) / 10, Math.round((g.lat - S) * ky * 10) / 10]
  const dentro = (x: number, y: number, m = 0) => x >= -m && y >= -m && x <= largura + m && y <= altura + m
  const plano = (gs: Geo[]) => gs.flatMap(P)

  const predios: PredioMapa[] = []
  const ruas: RuaMapa[] = []
  const pontes: LinhaMapa[] = []
  const rios: LinhaMapa[] = []
  const aguaPol: number[][] = []
  const litoral: number[][] = []
  const verde: number[][] = []
  const areia: number[][] = []
  let areaUtil = 0

  for (const el of dados.elements) {
    const t = el.tags ?? {}
    // aneis: way direto ou membros "outer" da relacao
    const aneis: Geo[][] = el.type === 'way' ? (el.geometry ? [el.geometry] : []) : (el.members ?? []).filter((m) => m.role === 'outer' && m.geometry).map((m) => m.geometry!)
    if (t.building) {
      for (const g of aneis) {
        let pts = plano(g)
        if (pts.length >= 4 && pts[0] === pts[pts.length - 2] && pts[1] === pts[pts.length - 1]) pts = pts.slice(0, -2)
        if (pts.length < 6) continue
        let cx = 0, cy = 0
        for (let k = 0; k < pts.length; k += 2) { cx += pts[k]; cy += pts[k + 1] }
        cx /= pts.length / 2; cy /= pts.length / 2
        if (!dentro(cx, cy)) continue
        // corta o que sai do recorte
        pts = pts.map((v, k) => (k % 2 === 0 ? Math.min(largura, Math.max(0, v)) : Math.min(altura, Math.max(0, v))))
        const area = areaPoligono(pts)
        if (area < 12) continue
        let andares = 0
        const lv = parseFloat(t['building:levels'] ?? '')
        const h = parseFloat(t.height ?? '')
        if (Number.isFinite(lv) && lv > 0) andares = Math.round(lv)
        else if (Number.isFinite(h) && h > 0) andares = Math.max(1, Math.round(h / 3))
        else {
          // sem dado: semeado pelo id, maior para footprint maior
          const r = (mistura(el.id) % 1000) / 1000
          andares = area < 80 ? 2 + Math.floor(r * 3) : area < 300 ? 3 + Math.floor(r * 7) : 6 + Math.floor(r * 9)
        }
        if (t.building === 'roof' || t.building === 'garage' || t.building === 'shed') andares = 1
        andares = Math.min(45, andares)
        predios.push({ pts, andares })
        areaUtil += area * andares
      }
    } else if (t.highway && el.geometry) {
      const l = LARG[t.highway]
      if (!l) continue
      const pts = plano(el.geometry)
      let algum = false
      for (let k = 0; k < pts.length; k += 2) if (dentro(pts[k], pts[k + 1], 50)) { algum = true; break }
      if (!algum) continue
      if (t.bridge && t.bridge !== 'no') pontes.push({ pts, largura: l[0] + 2 })
      if (t.tunnel && t.tunnel !== 'no') continue
      ruas.push({ pts, largura: l[0], tipo: l[1] })
    } else if (t.natural === 'water' || t.waterway === 'riverbank') {
      for (const g of aneis) { const pts = plano(g); if (pts.length >= 6) aguaPol.push(pts) }
    } else if (t.waterway && el.geometry) {
      const w = t.waterway === 'river' ? 25 : t.waterway === 'canal' ? 14 : 4
      rios.push({ pts: plano(el.geometry), largura: parseFloat(t.width ?? '') || w })
    } else if (t.leisure || ['grass', 'recreation_ground', 'forest', 'meadow'].includes(t.landuse) || ['wood', 'scrub', 'grassland'].includes(t.natural)) {
      for (const g of aneis) { const pts = plano(g); if (pts.length >= 6) verde.push(pts) }
    } else if (t.natural === 'beach' || t.natural === 'sand') {
      for (const g of aneis) { const pts = plano(g); if (pts.length >= 6) areia.push(pts) }
    } else if (t.natural === 'coastline' && el.geometry) {
      litoral.push(plano(el.geometry))
    }
  }

  // ---------- agua raster ----------
  const W = Math.ceil(largura / CEL), H = Math.ceil(altura / CEL)
  const agua = rasterAgua(CEL, 0, 0, W, H, litoral, aguaPol)
  // rios ficam vetoriais (o jogo rasteriza com largura); RLE
  const rleAgua = rle(agua)
  const { pontesJogo, aterros, trechos } = juntarPontes(pontes, rios, agua, W, H)
  // predio dentro de predio (contorno duplicado, parte de shopping, relacao + way): o maior fica,
  // quem ja esta >= 30% coberto por um maior sai. Grade de ocupacao de 1,5 m.
  const OC = 1.5, ow = Math.ceil(largura / OC), oh = Math.ceil(altura / OC)
  const ocupado = new Uint8Array(ow * oh)
  const ordem = predios.map((p, k) => [areaPoligono(p.pts), k] as [number, number]).sort((a, b) => b[0] - a[0] || a[1] - b[1])
  const manter = new Uint8Array(predios.length)
  let sobrepostos = 0
  for (const [, k] of ordem) {
    const p = predios[k]
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (let q = 0; q < p.pts.length; q += 2) { x0 = Math.min(x0, p.pts[q]); x1 = Math.max(x1, p.pts[q]); y0 = Math.min(y0, p.pts[q + 1]); y1 = Math.max(y1, p.pts[q + 1]) }
    const cels: number[] = []
    for (let cy = Math.max(0, Math.floor(y0 / OC)); cy <= Math.min(oh - 1, Math.floor(y1 / OC)); cy++)
      for (let cx = Math.max(0, Math.floor(x0 / OC)); cx <= Math.min(ow - 1, Math.floor(x1 / OC)); cx++)
        if (pontoNoPoligono((cx + 0.5) * OC, (cy + 0.5) * OC, p.pts)) cels.push(cy * ow + cx)
    let ja = 0
    for (const c of cels) ja += ocupado[c]
    if (cels.length && ja >= cels.length * 0.3) { sobrepostos++; continue }
    for (const c of cels) ocupado[c] = 1
    manter[k] = 1
  }
  // predio dentro d'agua (pier, erro de dado) sai
  const prediosAgua = predios.filter((p, k) => {
    if (!manter[k]) return false
    let cx = 0, cy = 0
    for (let k = 0; k < p.pts.length; k += 2) { cx += p.pts[k]; cy += p.pts[k + 1] }
    cx /= p.pts.length / 2; cy /= p.pts.length / 2
    const c = Math.min(H - 1, Math.floor(cy / CEL)) * W + Math.min(W - 1, Math.floor(cx / CEL))
    return !agua[c]
  })
  // quarteirao de vinte casinhas vira poucos predios (custo de simulacao e de desenho sem ganho de jogo)
  const antesJuntar = prediosAgua.length
  const prediosOk = juntarPequenos(prediosAgua, ruas, largura, altura)
  // focos: tres ruas residenciais bem separadas, escolha deterministica
  const cand = ruas.filter((r) => r.tipo === 0 && r.largura >= 6).map((r) => [r.pts[0], r.pts[1]]).filter(([x, y]) => dentro(x, y, -60))
  cand.sort((a, b) => (mistura(Math.round(a[0] * 7 + a[1])) - mistura(Math.round(b[0] * 7 + b[1]))))
  const focos: number[] = []
  for (const [x, y] of cand) {
    const c = Math.min(H - 1, Math.floor(y / CEL)) * W + Math.min(W - 1, Math.floor(x / CEL))
    if (agua[c]) continue
    let longe = true
    for (let k = 0; k < focos.length; k += 2) if (Math.hypot(focos[k] - x, focos[k + 1] - y) < Math.min(largura, altura) * 0.35) longe = false
    if (longe) focos.push(x, y)
    if (focos.length >= 6) break
  }

  const mapa: MapaCompacto = {
    versao: 1, nome: cid.nome, largura, altura, predios: prediosOk, ruas, agua: [], rios, pontes: pontesJogo, aterros,
    aguaRaster: { cel: CEL, w: W, h: H, rle: rleAgua },
    verde, areia,
    populacaoSugerida: Math.min(100000, Math.round(areaUtil / 35)),
    focos,
    atribuicao: 'Mapa: © OpenStreetMap contributors (ODbL)',
  }
  // ---------- cidade em volta (so desenho) ----------
  const arqC = `fontes/osm-bruto/${cid.id}-contexto.json`
  if (cid.contexto && existsSync(arqC)) mapa.contexto = contexto(cid.contexto, JSON.parse(readFileSync(arqC, 'utf8')).elements as El[], P, largura, altura, kx, ky, Wl, S)
  mkdirSync('public/mapas', { recursive: true })
  const txt = JSON.stringify(mapa, (_, v) => (typeof v === 'number' ? Math.round(v * 10) / 10 : v))
  writeFileSync(`public/mapas/${cid.id}.json`, txt)
  let nAgua = 0
  for (const v of agua) nAgua += v
  if (mapa.contexto) console.log('  contexto', mapa.contexto.predios.length, 'predios', mapa.contexto.ruas.length, 'avenidas', `${Math.round(mapa.contexto.x1 - mapa.contexto.x0)}x${Math.round(mapa.contexto.y1 - mapa.contexto.y0)} m`)
  console.log(cid.id, `${largura}x${altura} m`, 'predios', antesJuntar, '->', prediosOk.length, 'sobrepostos fora', sobrepostos, 'ruas', ruas.length, 'pontes', trechos, 'trechos ->', pontesJogo.length, 'pontes +', aterros.length, 'aterros', 'agua', ((100 * nAgua) / (W * H)).toFixed(1) + '%', 'verde', verde.length, 'areia', areia.length, 'pop', mapa.populacaoSugerida, (txt.length / 1024).toFixed(0) + ' KB')
}
const indice = CIDADES.filter((c) => existsSync(`public/mapas/${c.id}.json`)).map((c) => {
  const m = JSON.parse(readFileSync(`public/mapas/${c.id}.json`, 'utf8'))
  return { id: c.id, nome: c.nome, populacao: m.populacaoSugerida }
})
writeFileSync('public/mapas/indice.json', JSON.stringify(indice, null, 1))

/**
 * Agua em raster de `cel` m a partir de (x0, y0): litoral classificado por regiao (OSM: terra a
 * esquerda, agua a direita) e poligonos de agua (com teste de caixa: a Lagoa nao varre o mapa todo).
 */
function rasterAgua(cel: number, x0: number, y0: number, W: number, H: number, litoral: number[][], aguaPol: number[][]): Uint8Array {
  const agua = new Uint8Array(W * H)
  const centro = (c: number): [number, number] => [x0 + ((c % W) + 0.5) * cel, y0 + (Math.floor(c / W) + 0.5) * cel]
  if (litoral.length) {
    const bar = new Uint8Array(W * H)
    const segs: number[][] = []
    for (const l of litoral) for (let k = 0; k + 3 < l.length; k += 2) {
      const ax = l[k], ay = l[k + 1], bx = l[k + 2], by = l[k + 3]
      segs.push([ax, ay, bx, by])
      const passos = Math.ceil(Math.hypot(bx - ax, by - ay) / (cel / 3)) + 1
      for (let s = 0; s <= passos; s++) {
        const x = ax + ((bx - ax) * s) / passos, y = ay + ((by - ay) * s) / passos
        const cx = Math.floor((x - x0) / cel), cy = Math.floor((y - y0) / cel)
        if (cx >= 0 && cy >= 0 && cx < W && cy < H) bar[cy * W + cx] = 1
      }
    }
    const reg = new Int32Array(W * H).fill(-1)
    const fila = new Int32Array(W * H)
    let nr = 0
    const ehAgua: boolean[] = []
    for (let c0 = 0; c0 < W * H; c0++) {
      if (bar[c0] || reg[c0] >= 0) continue
      let a = 0, b = 0, votoA = 0, votoT = 0
      fila[b++] = c0; reg[c0] = nr
      while (a < b) {
        const c = fila[a++], x = c % W, y = (c - x) / W
        let encosta = false
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx, ny = y + dy
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue
          const n = ny * W + nx
          if (bar[n]) { encosta = true; continue }
          if (reg[n] < 0) { reg[n] = nr; fila[b++] = n }
        }
        if (encosta && (votoA + votoT) < 400) {
          const [px, py] = centro(c)
          let dm = Infinity, lado = 0
          for (const [ax, ay, bx, by] of segs) {
            const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1
            const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2))
            const qx = ax + t * dx - px, qy = ay + t * dy - py, d = qx * qx + qy * qy
            if (d < dm) { dm = d; lado = dx * (py - ay) - dy * (px - ax) }
          }
          if (lado < 0) votoA++; else votoT++
        }
      }
      ehAgua.push(votoA > votoT)
      nr++
    }
    for (let c = 0; c < W * H; c++) if (!bar[c] && reg[c] >= 0 && ehAgua[reg[c]]) agua[c] = 1
  }
  for (const p of aguaPol) {
    let px0 = Infinity, py0 = Infinity, px1 = -Infinity, py1 = -Infinity
    for (let k = 0; k < p.length; k += 2) { px0 = Math.min(px0, p[k]); px1 = Math.max(px1, p[k]); py0 = Math.min(py0, p[k + 1]); py1 = Math.max(py1, p[k + 1]) }
    const cx0 = Math.max(0, Math.floor((px0 - x0) / cel)), cx1 = Math.min(W - 1, Math.floor((px1 - x0) / cel))
    const cy0 = Math.max(0, Math.floor((py0 - y0) / cel)), cy1 = Math.min(H - 1, Math.floor((py1 - y0) / cel))
    for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) {
      const c = cy * W + cx
      if (agua[c]) continue
      const [x, y] = centro(c)
      if (pontoNoPoligono(x, y, p)) agua[c] = 1
    }
  }
  return agua
}

function rle(v: Uint8Array): number[] {
  const out: number[] = []
  let atual = 0, run = 0
  for (let c = 0; c < v.length; c++) { if (v[c] === atual) run++; else { out.push(run); atual = v[c]; run = 1 } }
  out.push(run)
  return out
}

/** cidade em volta da area jogavel: predios simplificados (ate 8 cantos), agua a 15 m e avenidas */
function contexto(bb: number[], els: El[], P: (g: Geo) => [number, number], largura: number, altura: number, kx: number, ky: number, Wl: number, S: number): NonNullable<MapaCompacto['contexto']> {
  const [cs, cw, cn, ce] = bb
  const x0 = Math.round((cw - Wl) * kx), y0 = Math.round((cs - S) * ky), x1 = Math.round((ce - Wl) * kx), y1 = Math.round((cn - S) * ky)
  const plano = (gs: Geo[]) => gs.flatMap(P)
  const predios: PredioMapa[] = [], ruas: RuaMapa[] = [], litoral: number[][] = [], aguaPol: number[][] = [], verde: number[][] = []
  const naArea = (x: number, y: number) => x >= -2 && y >= -2 && x <= largura + 2 && y <= altura + 2
  for (const el of els) {
    const t = el.tags ?? {}
    const aneis: Geo[][] = el.type === 'way' ? (el.geometry ? [el.geometry] : []) : (el.members ?? []).filter((m) => m.role === 'outer' && m.geometry).map((m) => m.geometry!)
    if (t.building) {
      for (const g of aneis) {
        let pts = plano(g)
        if (pts.length >= 4 && pts[0] === pts[pts.length - 2] && pts[1] === pts[pts.length - 1]) pts = pts.slice(0, -2)
        if (pts.length < 6) continue
        let cx = 0, cy = 0
        for (let k = 0; k < pts.length; k += 2) { cx += pts[k]; cy += pts[k + 1] }
        cx /= pts.length / 2; cy /= pts.length / 2
        if (naArea(cx, cy) || cx < x0 || cy < y0 || cx > x1 || cy > y1) continue
        const area = areaPoligono(pts)
        if (area < 60) continue
        // ate 8 cantos: de longe ninguem conta quina
        const n = pts.length / 2
        if (n > 8) { const passo = n / 8, q: number[] = []; for (let k = 0; k < 8; k++) { const i = Math.floor(k * passo); q.push(pts[i * 2], pts[i * 2 + 1]) } pts = q }
        let andares = 0
        const lv = parseFloat(t['building:levels'] ?? ''), h = parseFloat(t.height ?? '')
        if (Number.isFinite(lv) && lv > 0) andares = Math.round(lv)
        else if (Number.isFinite(h) && h > 0) andares = Math.max(1, Math.round(h / 3))
        else { const r = (mistura(el.id) % 1000) / 1000; andares = area < 150 ? 2 + Math.floor(r * 3) : area < 400 ? 3 + Math.floor(r * 6) : 5 + Math.floor(r * 8) }
        predios.push({ pts: pts.map((v) => Math.round(v)), andares: Math.min(45, andares) })
      }
    } else if (t.highway && el.geometry) {
      const l = LARG[t.highway]
      if (!l) continue
      const pts = plano(el.geometry)
      const q: number[] = []
      for (let k = 0; k < pts.length; k += 2) if (k === 0 || k === pts.length - 2 || k % 6 === 0) q.push(Math.round(pts[k]), Math.round(pts[k + 1]))
      ruas.push({ pts: q, largura: l[0], tipo: l[1] })
    } else if (t.natural === 'coastline' && el.geometry) litoral.push(plano(el.geometry))
    else if (t.natural === 'water') for (const g of aneis) { const pts = plano(g); if (pts.length >= 6) aguaPol.push(pts) }
    else if (t.natural === 'wood' || t.leisure === 'park') for (const g of aneis) { const pts = plano(g); if (pts.length >= 6 && areaPoligono(pts) > 4000) verde.push(pts.map((v) => Math.round(v))) }
  }
  const CC = 15, w = Math.ceil((x1 - x0) / CC), h = Math.ceil((y1 - y0) / CC)
  const agua = rasterAgua(CC, x0, y0, w, h, litoral, aguaPol)
  return { x0, y0, x1, y1, predios, ruas, verde, agua: { cel: CC, w, h, rle: rle(agua) } }
}

/**
 * Junta predios pequenos colados (vao ate 1,5 m) num predio so: o contorno convexo do grupo,
 * altura media pela area. So junta se nenhuma rua cruza o contorno (senao o predio fecharia a rua)
 * e se o contorno nao passa de 2,2x a area somada (patio interno vira predio; esquina nao). Os
 * minusculos que sobram (abaixo de 40 m2) saem.
 */
function juntarPequenos(ps: PredioMapa[], ruas: RuaMapa[], largura: number, altura: number): PredioMapa[] {
  const PEQ = 300, OC = 1.5, ow = Math.ceil(largura / OC), oh = Math.ceil(altura / OC)
  const dono = new Int32Array(ow * oh).fill(-1)
  const areas = ps.map((p) => areaPoligono(p.pts))
  const pai = ps.map((_, k) => k)
  const raiz = (k: number): number => { while (pai[k] !== k) { pai[k] = pai[pai[k]]; k = pai[k] } return k }
  const unir = (a: number, b: number) => { const ra = raiz(a), rb = raiz(b); if (ra !== rb) pai[Math.max(ra, rb)] = Math.min(ra, rb) }
  ps.forEach((p, k) => {
    if (areas[k] >= PEQ) return
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (let q = 0; q < p.pts.length; q += 2) { x0 = Math.min(x0, p.pts[q]); x1 = Math.max(x1, p.pts[q]); y0 = Math.min(y0, p.pts[q + 1]); y1 = Math.max(y1, p.pts[q + 1]) }
    for (let cy = Math.max(0, Math.floor(y0 / OC) - 1); cy <= Math.min(oh - 1, Math.floor(y1 / OC) + 1); cy++)
      for (let cx = Math.max(0, Math.floor(x0 / OC) - 1); cx <= Math.min(ow - 1, Math.floor(x1 / OC) + 1); cx++) {
        // celula do predio ou colada nele (1 celula de folga = vao de ate 1,5 m)
        let perto = pontoNoPoligono((cx + 0.5) * OC, (cy + 0.5) * OC, p.pts)
        if (!perto) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (pontoNoPoligono((cx + 0.5 + dx) * OC, (cy + 0.5 + dy) * OC, p.pts)) { perto = true; break }
        if (!perto) continue
        const c = cy * ow + cx
        if (dono[c] >= 0) unir(dono[c], k); else dono[c] = k
      }
  })
  const grupos = new Map<number, number[]>()
  ps.forEach((_, k) => { if (areas[k] < PEQ) { const r = raiz(k); const l = grupos.get(r); if (l) l.push(k); else grupos.set(r, [k]) } })
  // segmentos de rua (filtro por caixa)
  const segs: number[][] = []
  for (const r of ruas) for (let k = 0; k + 3 < r.pts.length; k += 2) segs.push([r.pts[k], r.pts[k + 1], r.pts[k + 2], r.pts[k + 3]])
  const cruza = (h: number[]): boolean => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (let q = 0; q < h.length; q += 2) { x0 = Math.min(x0, h[q]); x1 = Math.max(x1, h[q]); y0 = Math.min(y0, h[q + 1]); y1 = Math.max(y1, h[q + 1]) }
    for (const [ax, ay, bx, by] of segs) {
      if (Math.max(ax, bx) < x0 || Math.min(ax, bx) > x1 || Math.max(ay, by) < y0 || Math.min(ay, by) > y1) continue
      if (pontoNoPoligono(ax, ay, h) || pontoNoPoligono(bx, by, h) || pontoNoPoligono((ax + bx) / 2, (ay + by) / 2, h)) return true
      const n = h.length / 2
      for (let i = 0; i < n; i++) { const j = (i + 1) % n; if (corta(ax, ay, bx, by, h[i * 2], h[i * 2 + 1], h[j * 2], h[j * 2 + 1])) return true }
    }
    return false
  }
  const out: PredioMapa[] = ps.filter((_, k) => areas[k] >= PEQ)
  for (const l of grupos.values()) {
    const soma = l.reduce((a, k) => a + areas[k], 0)
    if (l.length > 1) {
      const pts: [number, number][] = []
      for (const k of l) for (let q = 0; q < ps[k].pts.length; q += 2) pts.push([ps[k].pts[q], ps[k].pts[q + 1]])
      const h = casca(pts)
      if (h.length >= 6 && areaPoligono(h) <= soma * 2.2 && !cruza(h)) {
        const andares = Math.max(1, Math.round(l.reduce((a, k) => a + areas[k] * ps[k].andares, 0) / soma))
        out.push({ pts: h, andares })
        continue
      }
    }
    for (const k of l) if (areas[k] >= 40) out.push(ps[k])
  }
  return out
}

/** contorno convexo (cadeia monotona), anti-horario */
function casca(p: [number, number][]): number[] {
  p.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const cruz = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const lo: [number, number][] = [], hi: [number, number][] = []
  for (const q of p) { while (lo.length >= 2 && cruz(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q) }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (hi.length >= 2 && cruz(hi[hi.length - 2], hi[hi.length - 1], q) <= 0) hi.pop(); hi.push(q) }
  const h = lo.slice(0, -1).concat(hi.slice(0, -1))
  return h.flat().map((v) => Math.round(v * 10) / 10)
}

function corta(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number): boolean {
  const o = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) => Math.sign((qx - px) * (ry - py) - (qy - py) * (rx - px))
  return o(ax, ay, bx, by, cx, cy) !== o(ax, ay, bx, by, dx, dy) && o(cx, cy, dx, dy, ax, ay) !== o(cx, cy, dx, dy, bx, by)
}

/** celulas (grade de 3 m) cobertas por uma linha com largura */
function celulasDaLinha(pts: number[], largura: number, W: number, H: number, f: (c: number) => void): void {
  const r = largura / 2
  for (let k = 0; k + 3 < pts.length; k += 2) {
    const ax = pts[k], ay = pts[k + 1], bx = pts[k + 2], by = pts[k + 3]
    const x0 = Math.max(0, Math.floor((Math.min(ax, bx) - r) / CEL)), x1 = Math.min(W - 1, Math.floor((Math.max(ax, bx) + r) / CEL))
    const y0 = Math.max(0, Math.floor((Math.min(ay, by) - r) / CEL)), y1 = Math.min(H - 1, Math.floor((Math.max(ay, by) + r) / CEL))
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1
    for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) {
      const px = (cx + 0.5) * CEL, py = (cy + 0.5) * CEL
      const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2))
      const qx = ax + t * dx - px, qy = ay + t * dy - py
      if (qx * qx + qy * qy <= r * r) f(cy * W + cx)
    }
  }
}

/**
 * Pontes do jogo: o OSM tem um trecho por pista e por vao (231 nas ilhas). So conta o trecho que passa
 * sobre agua (viaduto em terra e so rua); trechos a ate 12 m um do outro sobre a agua sao a mesma
 * travessia (as duas pistas e os vaos), que cai inteira. Ficam as MAX_PONTES travessias mais longas
 * sobre a agua; as outras viram aterro (rua comum sobre a agua, nao cai), para nao ilhar bairro.
 */
function juntarPontes(pontes: LinhaMapa[], rios: LinhaMapa[], agua: Uint8Array, W: number, H: number): { pontesJogo: PonteMapa[]; aterros: LinhaMapa[]; trechos: number } {
  const molhado = Uint8Array.from(agua)
  for (const r of rios) celulasDaLinha(r.pts, r.largura, W, H, (c) => { molhado[c] = 1 })
  // celulas molhadas de cada trecho
  const cels: number[][] = pontes.map((p) => { const out: number[] = []; celulasDaLinha(p.pts, p.largura, W, H, (c) => { if (molhado[c]) out.push(c) }); return out })
  const sobre = pontes.map((_, k) => k).filter((k) => cels[k].length > 0)
  // uniao por proximidade (12 m = 4 celulas) sobre a agua
  const pai = pontes.map((_, k) => k)
  const raiz = (k: number): number => { while (pai[k] !== k) { pai[k] = pai[pai[k]]; k = pai[k] } return k }
  const dono = new Int32Array(W * H).fill(-1)
  for (const k of sobre) for (const c of cels[k]) {
    const x = c % W, y = (c - x) / W
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const nx = x + dx, ny = y + dy
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue
      const o = dono[ny * W + nx]
      if (o >= 0 && raiz(o) !== raiz(k)) pai[raiz(o)] = raiz(k)
    }
    dono[c] = k
  }
  const grupos = new Map<number, number[]>()
  for (const k of sobre) { const r = raiz(k); if (!grupos.has(r)) grupos.set(r, []); grupos.get(r)!.push(k) }
  // tamanho da travessia: celulas molhadas distintas do grupo
  const lista = [...grupos.values()].map((ks) => { const u = new Set<number>(); for (const k of ks) for (const c of cels[k]) u.add(c); return { ks, n: u.size, min: Math.min(...ks) } })
  lista.sort((a, b) => b.n - a.n || a.min - b.min)
  const pontesJogo: PonteMapa[] = [], aterros: LinhaMapa[] = []
  lista.forEach((g, i) => {
    const ks = g.ks.slice().sort((a, b) => cels[b].length - cels[a].length || a - b)
    if (i < MAX_PONTES) {
      const [p0, ...resto] = ks
      const pt: PonteMapa = { pts: pontes[p0].pts, largura: pontes[p0].largura }
      if (resto.length) pt.partes = resto.map((k) => ({ pts: pontes[k].pts, largura: pontes[k].largura }))
      pontesJogo.push(pt)
    } else for (const k of ks) aterros.push({ pts: pontes[k].pts, largura: pontes[k].largura })
  })
  return { pontesJogo, aterros, trechos: pontes.length }
}
