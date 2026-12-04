/**
 * OSM bruto (Overpass, `out geom`) -> MapaCompacto do jogo (public/mapas/<id>.json).
 * Projecao equirretangular local em metros, origem no canto sudoeste do recorte.
 * Agua vira raster de 3 m (RLE): poligonos de agua, rios/canais com largura e o litoral
 * (OSM: terra a esquerda, agua a direita da linha), classificado por regiao.
 * Dados © OpenStreetMap contributors, ODbL.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { CIDADES } from './cidades.mjs'
import type { MapaCompacto, PredioMapa, RuaMapa, LinhaMapa } from '../src/nucleo/mapa.ts'
import { mistura } from '../src/nucleo/rng.ts'
import { areaPoligono, pontoNoPoligono } from '../src/nucleo/geom.ts'

const CEL = 3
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
    } else if (t.natural === 'coastline' && el.geometry) {
      litoral.push(plano(el.geometry))
    }
  }

  // ---------- agua raster ----------
  const W = Math.ceil(largura / CEL), H = Math.ceil(altura / CEL)
  const agua = new Uint8Array(W * H)
  const centro = (c: number): [number, number] => [((c % W) + 0.5) * CEL, (Math.floor(c / W) + 0.5) * CEL]
  if (litoral.length) {
    // 1) barreira = celulas cortadas pelo litoral
    const bar = new Uint8Array(W * H)
    const segs: number[][] = []
    for (const l of litoral) for (let k = 0; k + 3 < l.length; k += 2) {
      const ax = l[k], ay = l[k + 1], bx = l[k + 2], by = l[k + 3]
      segs.push([ax, ay, bx, by])
      const passos = Math.ceil(Math.hypot(bx - ax, by - ay) / (CEL / 3)) + 1
      for (let s = 0; s <= passos; s++) {
        const x = ax + ((bx - ax) * s) / passos, y = ay + ((by - ay) * s) / passos
        const cx = Math.floor(x / CEL), cy = Math.floor(y / CEL)
        if (cx >= 0 && cy >= 0 && cx < W && cy < H) bar[cy * W + cx] = 1
      }
    }
    // 2) regioes (4-conexas) e voto pelo lado do segmento mais proximo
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
    for (let c = 0; c < W * H; c++) { const [x, y] = centro(c); if (!agua[c] && pontoNoPoligono(x, y, p)) agua[c] = 1 }
  }
  // rios ficam vetoriais (o jogo rasteriza com largura); RLE
  const rle: number[] = []
  let atual = 0, run = 0
  for (let c = 0; c < W * H; c++) { if (agua[c] === atual) run++; else { rle.push(run); atual = agua[c]; run = 1 } }
  rle.push(run)
  // predio dentro d'agua (pier, erro de dado) sai
  const prediosOk = predios.filter((p) => {
    let cx = 0, cy = 0
    for (let k = 0; k < p.pts.length; k += 2) { cx += p.pts[k]; cy += p.pts[k + 1] }
    cx /= p.pts.length / 2; cy /= p.pts.length / 2
    const c = Math.min(H - 1, Math.floor(cy / CEL)) * W + Math.min(W - 1, Math.floor(cx / CEL))
    return !agua[c]
  })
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
    versao: 1, nome: cid.nome, largura, altura, predios: prediosOk, ruas, agua: [], rios, pontes,
    aguaRaster: { cel: CEL, w: W, h: H, rle },
    populacaoSugerida: Math.min(100000, Math.round(areaUtil / 35)),
    focos,
    atribuicao: 'Mapa: © OpenStreetMap contributors (ODbL)',
  }
  mkdirSync('public/mapas', { recursive: true })
  const txt = JSON.stringify(mapa, (_, v) => (typeof v === 'number' ? Math.round(v * 10) / 10 : v))
  writeFileSync(`public/mapas/${cid.id}.json`, txt)
  let nAgua = 0
  for (const v of agua) nAgua += v
  console.log(cid.id, `${largura}x${altura} m`, 'predios', prediosOk.length, 'ruas', ruas.length, 'pontes', pontes.length, 'agua', ((100 * nAgua) / (W * H)).toFixed(1) + '%', 'pop', mapa.populacaoSugerida, (txt.length / 1024).toFixed(0) + ' KB')
}
const indice = CIDADES.filter((c) => existsSync(`public/mapas/${c.id}.json`)).map((c) => {
  const m = JSON.parse(readFileSync(`public/mapas/${c.id}.json`, 'utf8'))
  return { id: c.id, nome: c.nome, populacao: m.populacaoSugerida }
})
writeFileSync('public/mapas/indice.json', JSON.stringify(indice, null, 1))
