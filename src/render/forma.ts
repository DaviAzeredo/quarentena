import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

/*
 * FORMA CHAPADA (estilo militar minimalista, silhueta lida de cima):
 * cor solida por peca, sem luz (MeshBasic), so os lados um pouco mais escuros para dar volume.
 * Cada modelo vira UMA geometria com cor por vertice (1 draw call), montada uma vez e compartilhada.
 * Eixos do modelo: x para a direita, y para cima, z para a frente (nariz / boca do posto).
 */

/** material unico de todas as pecas chapadas (cor vem do vertice) */
export const MAT_CHAPADO = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })

/** placa plana com contorno `pts` ([x, z, x, z, ...]) e espessura `alt`, com a face de baixo em y0 */
export function placa(pts: number[], alt: number, y0 = 0): THREE.BufferGeometry {
  const s = new THREE.Shape()
  s.moveTo(pts[0], pts[1])
  for (let k = 2; k < pts.length; k += 2) s.lineTo(pts[k], pts[k + 1])
  return deShape(s, alt, y0)
}

/** disco (ou anel, se `furo` > 0) plano em (x, z) */
export function disco(x: number, z: number, r: number, alt: number, y0 = 0, seg = 16, furo = 0): THREE.BufferGeometry {
  const s = new THREE.Shape()
  s.absarc(x, z, r, 0, Math.PI * 2, false)
  if (furo > 0) { const h = new THREE.Path(); h.absarc(x, z, furo, 0, Math.PI * 2, true); s.holes.push(h) }
  return deShape(s, alt, y0, seg)
}

function deShape(s: THREE.Shape, alt: number, y0: number, seg = 12): THREE.BufferGeometry {
  // shape (x, y) -> modelo (x, z = y); extrusao 0..alt vira y de -alt a 0, depois sobe para y0
  return new THREE.ExtrudeGeometry(s, { depth: alt, bevelEnabled: false, curveSegments: seg }).rotateX(Math.PI / 2).translate(0, y0 + alt, 0)
}

/** caixa centrada em (x, y, z) */
export function bloco(w: number, h: number, l: number, x = 0, y = 0, z = 0): THREE.BufferGeometry {
  return new THREE.BoxGeometry(w, h, l).translate(x, y, z)
}

/** tubo ao longo de z (cano), de z0 a z0 + l, na altura y */
export function tubo(r: number, l: number, x: number, y: number, z0: number, seg = 6): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(r, r, l, seg, 1).rotateX(Math.PI / 2).translate(x, y, z0 + l / 2)
}

const cor = new THREE.Color()
/** pinta a peca: topo na cor, lados 72%, fundo 50% (volume sem luz) */
export function pintar(g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const p = g.index ? g.toNonIndexed() : g
  if (!p.getAttribute('normal')) p.computeVertexNormals()
  const n = p.getAttribute('normal'), q = p.getAttribute('position').count
  const c = new Float32Array(q * 3)
  cor.setHex(hex)
  for (let i = 0; i < q; i++) {
    const ny = n.getY(i), k = ny > 0.5 ? 1 : ny < -0.5 ? 0.5 : 0.72
    c[i * 3] = cor.r * k; c[i * 3 + 1] = cor.g * k; c[i * 3 + 2] = cor.b * k
  }
  p.setAttribute('color', new THREE.BufferAttribute(c, 3))
  p.deleteAttribute('uv')
  p.deleteAttribute('normal')
  return p
}

/** junta pecas ja pintadas numa geometria so */
export function juntar(pecas: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeGeometries(pecas, false)!
  for (const p of pecas) p.dispose()
  g.computeBoundingSphere()
  return g
}

/** escurece uma cor (hex) por um fator */
export function tom(hex: number, k: number): number {
  const r = Math.round(((hex >> 16) & 255) * k), g = Math.round(((hex >> 8) & 255) * k), b = Math.round((hex & 255) * k)
  return (Math.min(255, r) << 16) | (Math.min(255, g) << 8) | Math.min(255, b)
}
