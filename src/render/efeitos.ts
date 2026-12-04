import * as THREE from 'three'
import { CORES_DONO } from './pontos.ts'
import { DRONE } from '../nucleo/constantes.ts'

const MAX_TIROS = 3000
const MAX_EXPL = 256

/** tracos de tiro, explosoes e aeronaves. Tudo em buffers fixos (sem alocar por quadro). */
export class Efeitos {
  readonly raiz = new THREE.Group()
  private tiroPos = new Float32Array(MAX_TIROS * 6)
  private tiroCor = new Float32Array(MAX_TIROS * 6)
  private tiroT = new Float32Array(MAX_TIROS)
  private nTiro = 0
  private tiros: THREE.LineSegments
  private explPos = new Float32Array(MAX_EXPL * 3)
  private explR = new Float32Array(MAX_EXPL)
  private explT = new Float32Array(MAX_EXPL)
  private explGeo = new THREE.BufferGeometry()
  private nExpl = 0
  private explMat: THREE.ShaderMaterial
  private aeronaves = new THREE.Group()
  private formas: THREE.Mesh[] = []
  private varreduras: THREE.LineLoop[] = []

  constructor() {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(this.tiroPos, 3).setUsage(THREE.DynamicDrawUsage))
    g.setAttribute('color', new THREE.BufferAttribute(this.tiroCor, 3).setUsage(THREE.DynamicDrawUsage))
    this.tiros = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }))
    this.tiros.frustumCulled = false
    this.explGeo.setAttribute('position', new THREE.BufferAttribute(this.explPos, 3).setUsage(THREE.DynamicDrawUsage))
    this.explGeo.setAttribute('aR', new THREE.BufferAttribute(this.explR, 1).setUsage(THREE.DynamicDrawUsage))
    this.explGeo.setAttribute('aT', new THREE.BufferAttribute(this.explT, 1).setUsage(THREE.DynamicDrawUsage))
    this.explMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uEscala: { value: 800 } },
      vertexShader: `attribute float aR; attribute float aT; uniform float uEscala; varying float vT;
        void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix*mv; vT = aT;
        gl_PointSize = aT >= 1.0 ? 0.0 : 2.0 * aR * (0.6 + 0.6*aT) * uEscala / -mv.z; }`,
      fragmentShader: `varying float vT; void main(){ vec2 d = gl_PointCoord-0.5; float r = length(d)*2.0; if(r>1.0) discard;
        float a = (1.0-vT) * (0.35 + 0.65*smoothstep(0.55,1.0,r)); gl_FragColor = vec4(mix(vec3(1.0,0.85,0.4), vec3(1.0,0.3,0.1), vT)*a, a); }`,
    })
    const pts = new THREE.Points(this.explGeo, this.explMat)
    pts.frustumCulled = false
    this.raiz.add(this.tiros, pts, this.aeronaves)
  }

  /** eventos do quadro: [1 tiro x0 y0 z0 x1 y1 z1] [2 explosao x y r] [3 infeccao x y z] [4 rompe x y z] [5 grito x y r] */
  eventos(ev: Float32Array): void {
    let k = 0
    while (k < ev.length) {
      const t = ev[k]
      if (t === 1) {
        const i = this.nTiro++ % MAX_TIROS
        const p = this.tiroPos, c = this.tiroCor
        p[i * 6] = ev[k + 1]; p[i * 6 + 1] = ev[k + 3]; p[i * 6 + 2] = -ev[k + 2]
        p[i * 6 + 3] = ev[k + 4]; p[i * 6 + 4] = ev[k + 6]; p[i * 6 + 5] = -ev[k + 5]
        c.fill(1, i * 6, i * 6 + 6)
        this.tiroT[i] = 0
        k += 7
      } else if (t === 2 || t === 5) {
        const i = this.nExpl++ % MAX_EXPL
        this.explPos[i * 3] = ev[k + 1]; this.explPos[i * 3 + 1] = 1; this.explPos[i * 3 + 2] = -ev[k + 2]
        this.explR[i] = ev[k + 3]; this.explT[i] = 0
        k += 4
      } else if (t === 3 || t === 4 || t === 6) k += 4
      else break
    }
  }

  /** avanca o desbotamento (dt em s) */
  animar(dt: number, escala: number): void {
    const n = Math.min(this.nTiro, MAX_TIROS)
    const c = this.tiroCor
    for (let i = 0; i < n; i++) {
      if (this.tiroT[i] >= 1) continue
      this.tiroT[i] = Math.min(1, this.tiroT[i] + dt * 6)
      const v = 1 - this.tiroT[i]
      c[i * 6] = v; c[i * 6 + 1] = v * 0.9; c[i * 6 + 2] = v * 0.5
      c[i * 6 + 3] = v; c[i * 6 + 4] = v * 0.9; c[i * 6 + 5] = v * 0.5
    }
    const g = this.tiros.geometry
    g.setDrawRange(0, n * 2)
    g.attributes.position.needsUpdate = true
    g.attributes.color.needsUpdate = true
    const ne = Math.min(this.nExpl, MAX_EXPL)
    for (let i = 0; i < ne; i++) if (this.explT[i] < 1) this.explT[i] = Math.min(1, this.explT[i] + dt * 1.4)
    this.explGeo.setDrawRange(0, ne)
    this.explGeo.attributes.position.needsUpdate = true
    this.explGeo.attributes.aR.needsUpdate = true
    this.explGeo.attributes.aT.needsUpdate = true
    this.explMat.uniforms.uEscala.value = escala
  }

  /** [tipo, x, y, z, ang, dono] */
  naves(lista: number[]): void {
    const n = lista.length / 6
    while (this.formas.length < n) {
      const m = new THREE.Mesh(new THREE.ConeGeometry(2.6, 9, 3).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff }))
      this.aeronaves.add(m); this.formas.push(m)
    }
    for (let k = 0; k < this.formas.length; k++) {
      const m = this.formas[k]
      if (k >= n) { m.visible = false; continue }
      const t = lista[k * 6], x = lista[k * 6 + 1], y = lista[k * 6 + 2], z = lista[k * 6 + 3], dono = lista[k * 6 + 5]
      m.visible = true
      const px = m.position.x, pz = m.position.z
      m.position.set(x, z, -y)
      const dx = x - px, dz = -y - pz
      if (dx * dx + dz * dz > 0.01) m.rotation.y = Math.atan2(dx, dz)
      ;(m.material as THREE.MeshBasicMaterial).color.set(t === 1 ? 0xffffff : t === 2 ? 0xff5533 : CORES_DONO[dono] ?? 0xffffff)
      m.scale.setScalar(t === 2 ? 2.2 : t === 3 ? 0.7 : 1.4)
      if (t === 3) (m.material as THREE.MeshBasicMaterial).color.set(0x7ef0ff)
    }
    // varredura dos drones
    let nd = 0
    for (let k = 0; k < n; k++) if (lista[k * 6] === 3) {
      if (!this.varreduras[nd]) {
        const pts: THREE.Vector3[] = []
        for (let q = 0; q < 48; q++) { const a = (q / 48) * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * DRONE.raio, 0, Math.sin(a) * DRONE.raio)) }
        this.varreduras[nd] = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x7ef0ff, transparent: true, opacity: 0.6 }))
        this.aeronaves.add(this.varreduras[nd])
      }
      const r = this.varreduras[nd++]
      r.visible = true
      r.position.set(lista[k * 6 + 1], 0.8, -lista[k * 6 + 2])
    }
    for (let q = nd; q < this.varreduras.length; q++) this.varreduras[q].visible = false
  }
}
