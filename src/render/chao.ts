import * as THREE from 'three'
import type { MapaCompacto } from '../nucleo/mapa.ts'
import type { Grade } from '../nucleo/grade.ts'
import { CEL, G_AGUA, PE_DIREITO } from '../nucleo/constantes.ts'

/**
 * Sol fixo de fim de tarde vindo de sudoeste, 50 graus de altura. As sombras projetadas no chao
 * e a luz dos predios usam o mesmo vetor, entao batem.
 */
export const SOL_AZIMUTE = { x: -0.768, y: -0.64 } // de onde vem a luz (mundo x, y)
export const SOL_ALTURA = 50 * (Math.PI / 180)
export const SOL_DIR = new THREE.Vector3(SOL_AZIMUTE.x * Math.cos(SOL_ALTURA), Math.sin(SOL_ALTURA), -SOL_AZIMUTE.y * Math.cos(SOL_ALTURA)).normalize()
const SOMBRA_POR_M = 1 / Math.tan(SOL_ALTURA)

/** ruido de valor simples (deterministico), para nao ter chapado */
function ruido(x: number, y: number): number {
  const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453
  return s - Math.floor(s)
}

/** distancia (em celulas) de cada celula de agua ate a terra: da a profundidade aparente */
function profundidade(g: Grade): Float32Array {
  const W = g.W, H = g.H, n = W * H
  const d = new Float32Array(n).fill(1e9)
  const fila = new Int32Array(n)
  let a = 0, b = 0
  for (let c = 0; c < n; c++) if (g.tipo[c] !== G_AGUA) { d[c] = 0; fila[b++] = c }
  while (a < b) {
    const c = fila[a++], x = c % W, y = (c - x) / W, v = d[c] + 1
    if (x > 0 && d[c - 1] > v) { d[c - 1] = v; fila[b++] = c - 1 }
    if (x < W - 1 && d[c + 1] > v) { d[c + 1] = v; fila[b++] = c + 1 }
    if (y > 0 && d[c - W] > v) { d[c - W] = v; fila[b++] = c - W }
    if (y < H - 1 && d[c + W] > v) { d[c + W] = v; fila[b++] = c + W }
  }
  return d
}

/**
 * Chao inteiro numa textura desenhada em Canvas 2D: terreno com grao, parques, praia, agua com
 * profundidade e espuma, calcadas, asfalto com faixa, pontes e sombra projetada dos predios.
 * Uma draw call. Resolucao ate 1,6 px/m, limitada a 2048 no celular e 4096 no PC.
 */
export function criarChao(mapa: MapaCompacto, grade: Grade, celular: boolean): THREE.Mesh {
  const max = celular ? 2048 : 4096
  const esc = Math.min(1.6, max / Math.max(mapa.largura, mapa.altura))
  const w = Math.ceil(mapa.largura * esc), h = Math.ceil(mapa.altura * esc)
  const cv = document.createElement('canvas')
  cv.width = w; cv.height = h
  const g = cv.getContext('2d')!
  const X = (x: number) => x * esc, Y = (y: number) => h - y * esc
  const caminho = (pts: ArrayLike<number>, dx = 0, dy = 0) => {
    g.beginPath()
    for (let k = 0; k < pts.length; k += 2) k ? g.lineTo(X(pts[k] + dx), Y(pts[k + 1] + dy)) : g.moveTo(X(pts[k] + dx), Y(pts[k + 1] + dy))
    g.closePath()
  }
  const linha = (pts: number[], larg: number, cor: string, traco: number[] = []) => {
    g.strokeStyle = cor; g.lineWidth = Math.max(1, larg * esc); g.lineCap = traco.length ? 'butt' : 'round'; g.lineJoin = 'round'
    g.setLineDash(traco.map((v) => v * esc))
    g.beginPath()
    for (let k = 0; k < pts.length; k += 2) k ? g.lineTo(X(pts[k]), Y(pts[k + 1])) : g.moveTo(X(pts[k]), Y(pts[k + 1]))
    g.stroke()
    g.setLineDash([])
  }

  // 1) terreno urbano (terra batida/pavimento claro) com grao
  g.fillStyle = '#4a4740'
  g.fillRect(0, 0, w, h)

  // 2) praia e verde (dados do OSM; a procedural traz pracas). Antes da agua: o poligono de praia
  //    do OSM as vezes entra no mar, e a agua pinta por cima
  for (const p of mapa.areia ?? []) { caminho(p); g.fillStyle = '#b9a47c'; g.fill() }
  for (const p of mapa.verde ?? []) {
    caminho(p)
    g.fillStyle = '#3d4a33'; g.fill() // verde levemente dessaturado (o tema e frio; o verde vivo brigava com o ciano)
    g.strokeStyle = 'rgba(20,30,15,0.5)'; g.lineWidth = 1; g.stroke()
  }

  // 3) agua: profundidade pela distancia ate a terra (raso esverdeado -> fundo azul petroleo)
  const prof = profundidade(grade)
  const img = g.getImageData(0, 0, w, h)
  const px = img.data
  const raso = [58, 122, 128], medio = [24, 74, 102], fundo = [10, 34, 58]
  for (let py = 0; py < h; py++) {
    const my = (h - py - 0.5) / esc
    const cy = Math.min(grade.H - 1, Math.floor(my / CEL))
    for (let pxx = 0; pxx < w; pxx++) {
      const mx = (pxx + 0.5) / esc
      const cx = Math.min(grade.W - 1, Math.floor(mx / CEL))
      const c = cy * grade.W + cx
      const o = (py * w + pxx) * 4
      const r = ruido(pxx, py)
      if (grade.tipo[c] === G_AGUA) {
        const d = Math.min(1, prof[c] / 45)
        const t1 = Math.min(1, d * 2), t2 = Math.max(0, d * 2 - 1)
        const cor = [0, 1, 2].map((k) => (raso[k] * (1 - t1) + medio[k] * t1) * (1 - t2) + fundo[k] * t2)
        // ondulacao suave e espuma na beira
        const onda = 0.94 + 0.08 * Math.sin(mx * 0.08 + my * 0.05) * Math.sin(my * 0.11)
        const espuma = prof[c] <= 1.2 ? 0.35 + 0.25 * r : 0
        px[o] = cor[0] * onda + (200 - cor[0]) * espuma; px[o + 1] = cor[1] * onda + (225 - cor[1]) * espuma; px[o + 2] = cor[2] * onda + (230 - cor[2]) * espuma
      } else {
        const v = 0.92 + 0.12 * r
        px[o] = px[o] * v; px[o + 1] = px[o + 1] * v; px[o + 2] = px[o + 2] * v
      }
    }
  }
  g.putImageData(img, 0, 0)

  // 4) ruas: calcada clara, meio-fio, asfalto, faixa das avenidas
  for (const r of mapa.ruas) linha(r.pts, r.largura + 4.5, '#5b5852')
  for (const r of mapa.ruas) linha(r.pts, r.largura + 0.6, '#26272a')
  for (const r of mapa.ruas) linha(r.pts, r.largura, r.tipo === 2 ? '#2f3034' : '#323337')
  for (const r of mapa.ruas) if (r.tipo === 2) linha(r.pts, 0.35, 'rgba(225,190,90,0.55)')
  for (const r of mapa.ruas) if (r.tipo === 1) linha(r.pts, 0.25, 'rgba(230,230,230,0.35)', [3, 4])
  for (const pp of mapa.pontes) for (const p of [pp, ...(pp.partes ?? [])]) { linha(p.pts, p.largura + 3, '#1a1c1f'); linha(p.pts, p.largura, '#55565a'); linha(p.pts, 0.3, 'rgba(230,230,230,0.4)', [3, 4]) }

  // 5) sombra projetada dos predios (canvas a parte, composta uma vez: sobreposicao nao escurece em dobro)
  const sv = document.createElement('canvas')
  sv.width = w; sv.height = h
  const s = sv.getContext('2d')!
  s.fillStyle = '#000'
  const ox = -SOL_AZIMUTE.x * SOMBRA_POR_M, oy = -SOL_AZIMUTE.y * SOMBRA_POR_M
  for (const p of mapa.predios) {
    const hm = p.andares * PE_DIREITO, dx = ox * hm, dy = oy * hm
    const n = p.pts.length >> 1
    s.beginPath()
    for (let k = 0; k < n; k++) {
      const j = (k + 1) % n
      const ax = X(p.pts[k * 2]), ay = Y(p.pts[k * 2 + 1]), bx = X(p.pts[j * 2]), by = Y(p.pts[j * 2 + 1])
      s.moveTo(ax, ay); s.lineTo(bx, by); s.lineTo(bx + dx * esc, by - dy * esc); s.lineTo(ax + dx * esc, ay - dy * esc); s.closePath()
    }
    s.fill()
    s.beginPath()
    for (let k = 0; k < n; k++) k ? s.lineTo(X(p.pts[k * 2] + dx), Y(p.pts[k * 2 + 1] + dy)) : s.moveTo(X(p.pts[0] + dx), Y(p.pts[1] + dy))
    s.closePath(); s.fill()
  }
  g.globalAlpha = 0.5
  g.drawImage(sv, 0, 0)
  g.globalAlpha = 1

  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  tex.generateMipmaps = true
  tex.minFilter = THREE.LinearMipmapLinearFilter
  const geo = new THREE.PlaneGeometry(mapa.largura, mapa.altura)
  geo.rotateX(-Math.PI / 2)
  geo.translate(mapa.largura / 2, 0, -mapa.altura / 2)
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex }))
  mesh.renderOrder = -10
  // em volta do mapa: cidade apagada na neblina
  const fora = new THREE.Mesh(new THREE.PlaneGeometry(mapa.largura * 8, mapa.altura * 8).rotateX(-Math.PI / 2).translate(mapa.largura / 2, -0.5, -mapa.altura / 2), new THREE.MeshBasicMaterial({ color: 0x23252a }))
  mesh.add(fora)
  return mesh
}
