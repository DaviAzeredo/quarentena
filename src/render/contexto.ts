import * as THREE from 'three'
import type { MapaCompacto } from '../nucleo/mapa.ts'
import { PE_DIREITO } from '../nucleo/constantes.ts'
import { SOL_DIR } from './chao.ts'
import { NEVOA_COR, NEVOA_DENS } from './cena.ts'

/*
 * A CIDADE EM VOLTA: so desenho, sem simulacao. Cinza e apagada (como um mapa fora do
 * recorte): da escala ao jogo sem disputar atencao com a area jogavel, que e bege e viva.
 *   chao    uma textura do contexto inteiro: terra, agua, mata e avenidas
 *   predios caixas simples (sem janela), em blocos de ~LADO m: o three recorta fora da tela
 */
const VERT = /* glsl */ `
varying vec3 vN; varying float vDist; varying float vY;
void main() { vN = normal; vY = position.y; vec4 mv = modelViewMatrix * vec4(position, 1.0); vDist = -mv.z; gl_Position = projectionMatrix * mv; }`
const FRAG = /* glsl */ `
varying vec3 vN; varying float vDist; varying float vY;
uniform vec3 uLuz; uniform vec3 uNevoaCor; uniform float uNevoaDens; uniform float uNoite;
void main() {
  vec3 n = normalize(vN);
  vec3 base = vec3(0.46, 0.46, 0.47) * mix(0.62, 1.0, smoothstep(0.0, 9.0, vY));
  if (n.y > 0.5) base *= 1.08;
  vec3 cor = base * (0.5 + 0.12 * n.y + 0.55 * max(dot(n, normalize(uLuz)), 0.0));
  cor *= mix(1.0, 0.28, uNoite);
  float f = 1.0 - exp(-pow(vDist * uNevoaDens, 2.0));
  gl_FragColor = vec4(mix(cor, uNevoaCor * mix(1.0, 0.35, uNoite), f), 1.0);
}`

export class Contexto {
  readonly raiz = new THREE.Group()
  private mat: THREE.ShaderMaterial
  private chao: THREE.Mesh | null = null

  constructor(mapa: MapaCompacto, celular: boolean) {
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG,
      uniforms: { uLuz: { value: SOL_DIR.clone() }, uNevoaCor: { value: new THREE.Color(NEVOA_COR) }, uNevoaDens: { value: NEVOA_DENS }, uNoite: { value: 0 } },
    })
    const cx = mapa.contexto
    if (!cx) return
    this.chao = chaoDoContexto(mapa, celular)
    this.raiz.add(this.chao)
    // predios em blocos
    const lado = Math.max(500, Math.max(cx.x1 - cx.x0, cx.y1 - cx.y0) / 8)
    const bx = Math.ceil((cx.x1 - cx.x0) / lado)
    const grupos = new Map<number, typeof cx.predios>()
    for (const p of cx.predios) {
      let x = 0, y = 0
      for (let k = 0; k < p.pts.length; k += 2) { x += p.pts[k]; y += p.pts[k + 1] }
      const n = p.pts.length / 2
      const g = Math.floor((y / n - cx.y0) / lado) * bx + Math.floor((x / n - cx.x0) / lado)
      let l = grupos.get(g)
      if (!l) grupos.set(g, (l = []))
      l.push(p)
    }
    for (const lista of grupos.values()) {
      let nv = 0
      const tris = lista.map((p) => {
        const c: THREE.Vector2[] = []
        for (let k = 0; k < p.pts.length; k += 2) c.push(new THREE.Vector2(p.pts[k], p.pts[k + 1]))
        const t = THREE.ShapeUtils.triangulateShape(c, []).flat()
        nv += (p.pts.length / 2) * 6 + t.length
        return t
      })
      const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3)
      let v = 0
      const put = (x: number, y: number, z: number, nx: number, ny: number, nz: number) => {
        pos[v * 3] = x; pos[v * 3 + 1] = z; pos[v * 3 + 2] = -y
        nor[v * 3] = nx; nor[v * 3 + 1] = nz; nor[v * 3 + 2] = -ny
        v++
      }
      lista.forEach((p, k) => {
        const n = p.pts.length / 2, h = p.andares * PE_DIREITO
        let area = 0
        for (let i = 0, j = n - 1; i < n; j = i++) area += p.pts[j * 2] * p.pts[i * 2 + 1] - p.pts[i * 2] * p.pts[j * 2 + 1]
        const s = area > 0 ? 1 : -1
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n
          const ax = p.pts[i * 2], ay = p.pts[i * 2 + 1], bx2 = p.pts[j * 2], by2 = p.pts[j * 2 + 1]
          let nx = (by2 - ay) * s, ny = -(bx2 - ax) * s
          const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l
          put(ax, ay, 0, nx, ny, 0); put(bx2, by2, 0, nx, ny, 0); put(bx2, by2, h, nx, ny, 0)
          put(ax, ay, 0, nx, ny, 0); put(bx2, by2, h, nx, ny, 0); put(ax, ay, h, nx, ny, 0)
        }
        for (const q of tris[k]) put(p.pts[q * 2], p.pts[q * 2 + 1], h, 0, 0, 1)
      })
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
      geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3))
      geo.computeBoundingSphere()
      const m = new THREE.Mesh(geo, this.mat)
      m.matrixAutoUpdate = false
      this.raiz.add(m)
    }
  }

  noite(n: number): void {
    this.mat.uniforms.uNoite.value = n
    if (this.chao) { const k = 1 - 0.7 * n; (this.chao.material as THREE.MeshBasicMaterial).color.setRGB(k, k, k, THREE.SRGBColorSpace) }
  }
}

/** chao do contexto: terra apagada, agua escura, mata e avenidas; por baixo do chao jogavel */
function chaoDoContexto(mapa: MapaCompacto, celular: boolean): THREE.Mesh {
  const cx = mapa.contexto!
  const L = cx.x1 - cx.x0, A = cx.y1 - cx.y0
  const max = celular ? 1024 : 2048
  const esc = Math.min(0.5, max / Math.max(L, A))
  const w = Math.ceil(L * esc), h = Math.ceil(A * esc)
  const cv = document.createElement('canvas')
  cv.width = w; cv.height = h
  const g = cv.getContext('2d')!
  const X = (x: number) => (x - cx.x0) * esc, Y = (y: number) => h - (y - cx.y0) * esc
  g.fillStyle = '#2c2e32'; g.fillRect(0, 0, w, h)
  // agua do raster (RLE)
  const ag = cx.agua
  g.fillStyle = '#0b2238' // o mesmo mar fundo do chao jogavel: a borda do recorte nao aparece no mar
  let k = 0, molhado = false
  for (const n of ag.rle) {
    if (molhado) for (let t = 0; t < n; t++) {
      const ax = (k + t) % ag.w, ay = Math.floor((k + t) / ag.w)
      g.fillRect(ax * ag.cel * esc, h - (ay + 1) * ag.cel * esc, ag.cel * esc + 0.6, ag.cel * esc + 0.6)
    }
    k += n; molhado = !molhado
  }
  g.fillStyle = '#26301f'
  for (const p of cx.verde) { g.beginPath(); for (let q = 0; q < p.length; q += 2) q ? g.lineTo(X(p[q]), Y(p[q + 1])) : g.moveTo(X(p[q]), Y(p[q + 1])); g.closePath(); g.fill() }
  g.lineCap = 'round'; g.lineJoin = 'round'
  for (const r of cx.ruas) {
    g.strokeStyle = r.tipo === 2 ? '#45474c' : '#3a3c40'; g.lineWidth = Math.max(1, r.largura * esc)
    g.beginPath(); for (let q = 0; q < r.pts.length; q += 2) q ? g.lineTo(X(r.pts[q]), Y(r.pts[q + 1])) : g.moveTo(X(r.pts[q]), Y(r.pts[q + 1])); g.stroke()
  }
  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  const geo = new THREE.PlaneGeometry(L, A).rotateX(-Math.PI / 2).translate(cx.x0 + L / 2, -0.4, -(cx.y0 + A / 2))
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex }))
  m.renderOrder = -11
  return m
}
