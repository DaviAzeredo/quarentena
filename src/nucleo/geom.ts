/** Geometria plana deterministica (so + - * / e sqrt). */
export function pontoNoPoligono(px: number, py: number, pts: ArrayLike<number>): boolean {
  let dentro = false
  const n = pts.length >> 1
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = pts[i * 2], yi = pts[i * 2 + 1], xj = pts[j * 2], yj = pts[j * 2 + 1]
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) dentro = !dentro
  }
  return dentro
}

export function areaPoligono(pts: ArrayLike<number>): number {
  let a = 0
  const n = pts.length >> 1
  for (let i = 0, j = n - 1; i < n; j = i++) a += pts[j * 2] * pts[i * 2 + 1] - pts[i * 2] * pts[j * 2 + 1]
  return Math.abs(a) / 2
}

export function perimetro(pts: ArrayLike<number>): number {
  let p = 0
  const n = pts.length >> 1
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const dx = pts[i * 2] - pts[j * 2], dy = pts[i * 2 + 1] - pts[j * 2 + 1]
    p += Math.sqrt(dx * dx + dy * dy)
  }
  return p
}

export function centroide(pts: ArrayLike<number>): [number, number] {
  let sx = 0, sy = 0
  const n = pts.length >> 1
  for (let i = 0; i < n; i++) { sx += pts[i * 2]; sy += pts[i * 2 + 1] }
  return [sx / n, sy / n]
}

export function dist2Segmento(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay
  const l2 = dx * dx + dy * dy
  let t = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0
  t = t < 0 ? 0 : t > 1 ? 1 : t
  const qx = ax + t * dx - px, qy = ay + t * dy - py
  return qx * qx + qy * qy
}

function cruza(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number): boolean {
  const d1 = (dx - cx) * (ay - cy) - (dy - cy) * (ax - cx)
  const d2 = (dx - cx) * (by - cy) - (dy - cy) * (bx - cx)
  const d3 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
  const d4 = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax)
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))
}

/** poligono simples = nenhuma aresta nao adjacente se cruza */
export function poligonoSimples(pts: ArrayLike<number>): boolean {
  const n = pts.length >> 1
  if (n < 3) return false
  for (let i = 0; i < n; i++) {
    const i2 = (i + 1) % n
    for (let j = i + 1; j < n; j++) {
      const j2 = (j + 1) % n
      if (i === j2 || j === i2) continue
      if (cruza(pts[i * 2], pts[i * 2 + 1], pts[i2 * 2], pts[i2 * 2 + 1], pts[j * 2], pts[j * 2 + 1], pts[j2 * 2], pts[j2 * 2 + 1])) return false
    }
  }
  return true
}
