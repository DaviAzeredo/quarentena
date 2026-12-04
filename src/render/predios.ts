import * as THREE from 'three'
import type { Grade } from '../nucleo/grade.ts'
import { PE_DIREITO } from '../nucleo/constantes.ts'
import { Interior } from '../nucleo/predios.ts'

const VERT = /* glsl */ `
attribute float aPredio;
uniform sampler2D uCorte;
uniform vec2 uCorteTam;
varying vec3 vN;
varying float vY;
varying float vCorte;
varying float vTopo;
attribute float aTopo;
void main() {
  vec2 uv = vec2((mod(aPredio, uCorteTam.x) + 0.5) / uCorteTam.x, (floor(aPredio / uCorteTam.x) + 0.5) / uCorteTam.y);
  vCorte = texture2D(uCorte, uv).r;
  vN = normal;
  vY = position.y;
  vTopo = aTopo;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`

const FRAG = /* glsl */ `
varying vec3 vN;
varying float vY;
varying float vCorte;
varying float vTopo;
uniform vec3 uLuz;
void main() {
  if (vCorte > 0.0) {
    if (vY > vCorte - 0.5) discard;
    // paredes em pontilhado: da pra ver quem esta dentro sem ordenar transparencia
    if (mod(floor(gl_FragCoord.x) + floor(gl_FragCoord.y), 3.0) > 0.5) discard;
  }
  vec3 n = normalize(vN);
  float l = 0.45 + 0.55 * max(dot(n, normalize(uLuz)), 0.0);
  vec3 base = mix(vec3(0.30, 0.34, 0.40), vec3(0.46, 0.50, 0.56), clamp(vY / 60.0, 0.0, 1.0));
  if (vTopo > 0.5) base = vec3(0.52, 0.55, 0.60);
  // faixa de andar nas paredes
  float faixa = step(0.92, fract(vY / ${PE_DIREITO.toFixed(1)})) * (1.0 - vTopo);
  gl_FragColor = vec4(base * l * (1.0 - 0.18 * faixa), 1.0);
}`

/** Todos os predios numa geometria so, com corte por predio via textura. */
export class Predios {
  readonly mesh: THREE.Mesh
  private corte: THREE.DataTexture
  private dadosCorte: Float32Array
  readonly abertos = new Map<number, THREE.Group>()
  private grade: Grade
  readonly raiz = new THREE.Group()

  constructor(grade: Grade) {
    this.grade = grade
    const ps = grade.predios
    let nv = 0
    const tris: number[][] = []
    for (const p of ps) {
      const n = p.pts.length >> 1
      const contorno: THREE.Vector2[] = []
      for (let k = 0; k < n; k++) contorno.push(new THREE.Vector2(p.pts[k * 2], p.pts[k * 2 + 1]))
      const t = THREE.ShapeUtils.triangulateShape(contorno, [])
      tris.push(t.flat())
      nv += n * 6 + t.length * 3
    }
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), idp = new Float32Array(nv), topo = new Float32Array(nv)
    let v = 0
    const put = (x: number, y: number, z: number, nx: number, ny: number, nz: number, id: number, tp: number) => {
      pos[v * 3] = x; pos[v * 3 + 1] = z; pos[v * 3 + 2] = -y
      nor[v * 3] = nx; nor[v * 3 + 1] = nz; nor[v * 3 + 2] = -ny
      idp[v] = id; topo[v] = tp; v++
    }
    ps.forEach((p, k) => {
      const n = p.pts.length >> 1, h = p.andares * PE_DIREITO
      let area = 0
      for (let i = 0, j = n - 1; i < n; j = i++) area += p.pts[j * 2] * p.pts[i * 2 + 1] - p.pts[i * 2] * p.pts[j * 2 + 1]
      const s = area > 0 ? 1 : -1 // ccw: normal para fora = (dy, -dx)
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n
        const ax = p.pts[i * 2], ay = p.pts[i * 2 + 1], bx = p.pts[j * 2], by = p.pts[j * 2 + 1]
        let nx = (by - ay) * s, ny = -(bx - ax) * s
        const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l
        put(ax, ay, 0, nx, ny, 0, p.id, 0); put(bx, by, 0, nx, ny, 0, p.id, 0); put(bx, by, h, nx, ny, 0, p.id, 0)
        put(ax, ay, 0, nx, ny, 0, p.id, 0); put(bx, by, h, nx, ny, 0, p.id, 0); put(ax, ay, h, nx, ny, 0, p.id, 0)
      }
      const t = tris[k]
      for (let i = 0; i < t.length; i += 3) for (const q of [t[i], t[i + 1], t[i + 2]]) put(p.pts[q * 2], p.pts[q * 2 + 1], h, 0, 0, 1, p.id, 1)
    })
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3))
    geo.setAttribute('aPredio', new THREE.BufferAttribute(idp, 1))
    geo.setAttribute('aTopo', new THREE.BufferAttribute(topo, 1))
    geo.computeBoundingSphere()
    const cw = Math.min(2048, Math.max(1, ps.length)), ch = Math.max(1, Math.ceil(ps.length / cw))
    this.dadosCorte = new Float32Array(cw * ch)
    this.corte = new THREE.DataTexture(this.dadosCorte, cw, ch, THREE.RedFormat, THREE.FloatType)
    this.corte.needsUpdate = true
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide,
      uniforms: { uCorte: { value: this.corte }, uCorteTam: { value: new THREE.Vector2(cw, ch) }, uLuz: { value: new THREE.Vector3(-0.5, 1, 0.3) } },
    })
    this.mesh = new THREE.Mesh(geo, mat)
    this.raiz.add(this.mesh)
  }

  /** abre o predio em corte ate o nivel (mostra lajes, escada e quem esta dentro) */
  abrir(b: number, nivel: number): void {
    const p = this.grade.predios[b]
    if (!p) return
    nivel = Math.max(0, Math.min(p.andares, nivel))
    this.dadosCorte[b] = nivel * PE_DIREITO + 2.6
    this.corte.needsUpdate = true
    this.fecharLajes(b)
    const g = new THREE.Group()
    const forma = new THREE.Shape()
    for (let k = 0; k < p.pts.length; k += 2) k ? forma.lineTo(p.pts[k], p.pts[k + 1]) : forma.moveTo(p.pts[k], p.pts[k + 1])
    const geo = new THREE.ShapeGeometry(forma)
    geo.rotateX(-Math.PI / 2)
    const mat = new THREE.MeshBasicMaterial({ color: 0x3b4654, transparent: true, opacity: 0.55, depthWrite: false })
    const matTopo = new THREE.MeshBasicMaterial({ color: 0x55606e, transparent: true, opacity: 0.8, depthWrite: false })
    for (let f = 0; f <= nivel; f++) {
      const m = new THREE.Mesh(geo, f === nivel ? matTopo : mat)
      m.position.y = f * PE_DIREITO + 0.05
      g.add(m)
    }
    const it = new Interior(p, (c) => this.grade.centroX(c), (c) => this.grade.centroY(c))
    const esc = new THREE.Mesh(new THREE.BoxGeometry(1.6, nivel * PE_DIREITO + 0.1, 1.2), new THREE.MeshBasicMaterial({ color: 0xc8a24a, transparent: true, opacity: 0.35, depthWrite: false }))
    esc.position.set(it.ex, (nivel * PE_DIREITO) / 2, -it.ey)
    g.add(esc)
    this.raiz.add(g)
    this.abertos.set(b, g)
  }

  fechar(b: number): void {
    this.dadosCorte[b] = 0
    this.corte.needsUpdate = true
    this.fecharLajes(b)
  }

  private fecharLajes(b: number): void {
    const g = this.abertos.get(b)
    if (!g) return
    this.raiz.remove(g)
    g.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose() } })
    this.abertos.delete(b)
  }
}
