import * as THREE from 'three'
import type { MapaCompacto } from '../nucleo/mapa.ts'
import type { Grade } from '../nucleo/grade.ts'
import { G_AGUA } from '../nucleo/constantes.ts'

/**
 * Chao inteiro numa textura desenhada em Canvas 2D: terreno, agua, ruas, calcadas e pontes.
 * Uma draw call, sem geometria de rua. Resolucao ~1 px/m, limitada a 2048 no celular.
 */
export function criarChao(mapa: MapaCompacto, grade: Grade, celular: boolean): THREE.Mesh {
  const max = celular ? 2048 : 4096
  const esc = Math.min(2, max / Math.max(mapa.largura, mapa.altura))
  const w = Math.ceil(mapa.largura * esc), h = Math.ceil(mapa.altura * esc)
  const cv = document.createElement('canvas')
  cv.width = w; cv.height = h
  const g = cv.getContext('2d')!
  g.fillStyle = '#1a2128'
  g.fillRect(0, 0, w, h)
  const X = (x: number) => x * esc, Y = (y: number) => h - y * esc
  // agua da grade (cobre raster, poligonos e rios do mesmo jeito que a simulacao)
  g.fillStyle = '#0d2a3f'
  const c = 3 * esc
  for (let k = 0; k < grade.tipo.length; k++) if (grade.tipo[k] === G_AGUA) {
    const cx = k % grade.W, cy = Math.floor(k / grade.W)
    g.fillRect(cx * c, h - (cy + 1) * c, c + 0.6, c + 0.6)
  }
  const linha = (pts: number[], larg: number, cor: string) => {
    g.strokeStyle = cor; g.lineWidth = Math.max(1, larg * esc); g.lineCap = 'round'; g.lineJoin = 'round'
    g.beginPath()
    for (let k = 0; k < pts.length; k += 2) k ? g.lineTo(X(pts[k]), Y(pts[k + 1])) : g.moveTo(X(pts[k]), Y(pts[k + 1]))
    g.stroke()
  }
  // calcada (mais larga) e leito
  for (const r of mapa.ruas) linha(r.pts, r.largura + 4, '#2a333c')
  for (const r of mapa.ruas) linha(r.pts, r.largura, r.tipo === 2 ? '#3a434d' : '#333b44')
  for (const r of mapa.ruas) if (r.tipo === 2) linha(r.pts, 0.4, '#5b6470')
  for (const p of mapa.pontes) linha(p.pts, p.largura + 2, '#4a525c')
  // base dos predios (sombra)
  g.fillStyle = '#10151b'
  for (const p of mapa.predios) {
    g.beginPath()
    for (let k = 0; k < p.pts.length; k += 2) k ? g.lineTo(X(p.pts[k]) + 1.5, Y(p.pts[k + 1]) + 1.5) : g.moveTo(X(p.pts[k]) + 1.5, Y(p.pts[k + 1]) + 1.5)
    g.closePath(); g.fill()
  }
  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  tex.generateMipmaps = true
  tex.minFilter = THREE.LinearMipmapLinearFilter
  const geo = new THREE.PlaneGeometry(mapa.largura, mapa.altura)
  geo.rotateX(-Math.PI / 2)
  geo.translate(mapa.largura / 2, 0, -mapa.altura / 2)
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex }))
  mesh.renderOrder = -10
  // borda escura fora do mapa
  const fora = new THREE.Mesh(new THREE.PlaneGeometry(mapa.largura * 6, mapa.altura * 6).rotateX(-Math.PI / 2).translate(mapa.largura / 2, -0.5, -mapa.altura / 2), new THREE.MeshBasicMaterial({ color: 0x080b0f }))
  mesh.add(fora)
  return mesh
}
