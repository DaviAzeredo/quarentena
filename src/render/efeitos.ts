import * as THREE from 'three'
import { CORES_DONO } from './pontos.ts'
import { DRONE } from '../nucleo/constantes.ts'

const MAX_TIROS = 3000
const MAX_EXPL = 256
const MAX_FAISCAS = 2048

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
  private formas: { tipo: number; g: THREE.Group; rotor: THREE.Object3D[] }[] = []
  private varreduras: THREE.LineLoop[] = []
  private faiscaPos = new Float32Array(MAX_FAISCAS * 3)
  private faiscaT = new Float32Array(MAX_FAISCAS).fill(1)
  private faiscaTipo = new Float32Array(MAX_FAISCAS)
  private faiscaGeo = new THREE.BufferGeometry()
  private faiscaMat: THREE.ShaderMaterial
  private nFaisca = 0

  constructor() {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(this.tiroPos, 3).setUsage(THREE.DynamicDrawUsage))
    g.setAttribute('color', new THREE.BufferAttribute(this.tiroCor, 3).setUsage(THREE.DynamicDrawUsage))
    // rastro sempre por cima: do teto para a rua a linha atravessava o proprio predio e sumia atras da parede
    this.tiros = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false }))
    this.tiros.frustumCulled = false
    this.tiros.renderOrder = 7
    this.explGeo.setAttribute('position', new THREE.BufferAttribute(this.explPos, 3).setUsage(THREE.DynamicDrawUsage))
    this.explGeo.setAttribute('aR', new THREE.BufferAttribute(this.explR, 1).setUsage(THREE.DynamicDrawUsage))
    this.explGeo.setAttribute('aT', new THREE.BufferAttribute(this.explT, 1).setUsage(THREE.DynamicDrawUsage))
    this.explMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uEscala: { value: 800 }, uDens: { value: 1 } },
      vertexShader: `attribute float aR; attribute float aT; uniform float uEscala; uniform float uDens; varying float vT;
        void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix*mv; vT = aT;
        gl_PointSize = aT >= 1.0 ? 0.0 : max(2.0 * aR * (0.6 + 0.6*aT) * uEscala / -mv.z, 14.0 * uDens); }`,
      fragmentShader: `varying float vT; void main(){ vec2 d = gl_PointCoord-0.5; float r = length(d)*2.0; if(r>1.0) discard;
        float a = (1.0-vT) * (0.35 + 0.65*smoothstep(0.55,1.0,r)); gl_FragColor = vec4(mix(vec3(1.0,0.85,0.4), vec3(1.0,0.3,0.1), vT)*a, a); }`,
    })
    const pts = new THREE.Points(this.explGeo, this.explMat)
    pts.frustumCulled = false
    // faiscas: clarao no cano e no impacto de cada tiro, com tamanho minimo em px de tela
    // (o traco e uma linha de 1 px fisico: no celular, densidade 2-3, ninguem via o tiro)
    this.faiscaGeo.setAttribute('position', new THREE.BufferAttribute(this.faiscaPos, 3).setUsage(THREE.DynamicDrawUsage))
    this.faiscaGeo.setAttribute('aT', new THREE.BufferAttribute(this.faiscaT, 1).setUsage(THREE.DynamicDrawUsage))
    this.faiscaGeo.setAttribute('aTipo', new THREE.BufferAttribute(this.faiscaTipo, 1).setUsage(THREE.DynamicDrawUsage))
    this.faiscaMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
      uniforms: { uEscala: this.explMat.uniforms.uEscala, uDens: this.explMat.uniforms.uDens },
      vertexShader: `attribute float aT; attribute float aTipo; uniform float uEscala; uniform float uDens; varying float vT; varying float vTipo;
        void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix*mv; vT = aT; vTipo = aTipo;
        gl_PointSize = aT >= 1.0 ? 0.0 : max(2.2 * uEscala / -mv.z, (aTipo > 0.5 ? 11.0 : 12.0) * uDens) * (1.25 - 0.5 * aT); }`,
      fragmentShader: `varying float vT; varying float vTipo; void main(){ vec2 d = gl_PointCoord-0.5; float r = length(d)*2.0; if(r>1.0) discard;
        float a = (1.0-vT) * (1.0 - r*r); vec3 c = vTipo > 0.5 ? vec3(1.0,0.55,0.25) : vec3(1.0,0.95,0.7); gl_FragColor = vec4(c*a, a); }`,
    })
    const fs = new THREE.Points(this.faiscaGeo, this.faiscaMat)
    fs.frustumCulled = false
    fs.renderOrder = 7
    this.raiz.add(this.tiros, pts, fs, this.aeronaves)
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
        this.faisca(ev[k + 1], ev[k + 3], -ev[k + 2], 0)
        this.faisca(ev[k + 4], ev[k + 6], -ev[k + 5], 1)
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

  /** helices giram */
  girar(dt: number): void {
    for (const f of this.formas) if (f && f.g.visible) for (const r of f.rotor) r.rotation.y += dt * (f.tipo === 3 ? 40 : 22)
  }

  private faisca(x: number, y: number, z: number, tipo: number): void {
    const j = this.nFaisca++ % MAX_FAISCAS
    this.faiscaPos[j * 3] = x; this.faiscaPos[j * 3 + 1] = y; this.faiscaPos[j * 3 + 2] = z
    this.faiscaT[j] = 0; this.faiscaTipo[j] = tipo
  }

  /** avanca o desbotamento (dt em s) */
  animar(dt: number, escala: number, densidade = 1): void {
    this.girar(dt)
    this.explMat.uniforms.uDens.value = densidade
    const nf = Math.min(this.nFaisca, MAX_FAISCAS)
    for (let j = 0; j < nf; j++) if (this.faiscaT[j] < 1) this.faiscaT[j] = Math.min(1, this.faiscaT[j] + dt * 2.5)
    this.faiscaGeo.setDrawRange(0, nf)
    this.faiscaGeo.attributes.position.needsUpdate = true
    this.faiscaGeo.attributes.aT.needsUpdate = true
    this.faiscaGeo.attributes.aTipo.needsUpdate = true
    const n = Math.min(this.nTiro, MAX_TIROS)
    const c = this.tiroCor
    for (let i = 0; i < n; i++) {
      if (this.tiroT[i] >= 1) continue
      this.tiroT[i] = Math.min(1, this.tiroT[i] + dt * 3.5)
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
    for (let k = 0; k < Math.max(n, this.formas.length); k++) {
      const t = k < n ? lista[k * 6] : -1
      let f = this.formas[k]
      if (k >= n) { if (f) f.g.visible = false; continue }
      // modelo por tipo: refaz so quando o tipo muda nessa posicao
      const dono = lista[k * 6 + 5]
      if (!f || f.tipo !== t) {
        if (f) this.aeronaves.remove(f.g)
        f = { tipo: t, ...montarAeronave(t, t === 2 ? 0xff5533 : CORES_DONO[dono] ?? 0xffffff) }
        this.formas[k] = f
        this.aeronaves.add(f.g)
      }
      const m = f.g, x = lista[k * 6 + 1], y = lista[k * 6 + 2], z = lista[k * 6 + 3]
      m.visible = true
      const px = m.position.x, pz = m.position.z
      m.position.set(x, z, -y)
      const dx = x - px, dz = -y - pz
      if (dx * dx + dz * dz > 0.01) m.rotation.y = Math.atan2(dx, dz)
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

/*
 * Aeronaves com forma do que sao (antes era um cone: o helicoptero parecia aviao). Nariz em +z.
 * Escala acima do real para ler de longe: helicoptero ~16 m, aviao ~30 m, drone ~5 m.
 */
const cinza = new THREE.MeshLambertMaterial({ color: 0x3a4048 }), escuro = new THREE.MeshLambertMaterial({ color: 0x1c2024 })
const vidro = new THREE.MeshLambertMaterial({ color: 0x8fb8d8 }), lamina = new THREE.MeshLambertMaterial({ color: 0x15181b })
function caixa(w: number, h: number, l: number, mat: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), mat); m.position.set(x, y, z); return m
}
function montarAeronave(t: number, cor: number): { g: THREE.Group; rotor: THREE.Object3D[] } {
  const g = new THREE.Group(), rotor: THREE.Object3D[] = []
  const pintura = new THREE.MeshLambertMaterial({ color: cor })
  if (t === 0 || t === 1) {
    // helicoptero: 0 de ataque (cor do dono, armas), 1 de resgate (maior, branco com faixa vermelha)
    const resgate = t === 1, k = resgate ? 1.25 : 1
    const corpo = resgate ? new THREE.MeshLambertMaterial({ color: 0xe8e8e8 }) : pintura
    const fus = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), corpo); fus.scale.set(1.6 * k, 1.5 * k, 3.2 * k); g.add(fus)
    const cab = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), vidro); cab.scale.set(1.3 * k, 1.1 * k, 1.4 * k); cab.position.set(0, 0.3 * k, 2.0 * k); cab.rotation.x = 0.5; g.add(cab)
    g.add(caixa(0.5 * k, 0.5 * k, 6.5 * k, corpo, 0, 0.4 * k, -5.2 * k)) // cauda
    g.add(caixa(0.2, 1.6 * k, 1.2 * k, corpo, 0, 1.1 * k, -8.2 * k)) // deriva
    const rc = new THREE.Group(); rc.position.set(0.3, 1.2 * k, -8.3 * k); rc.rotation.z = Math.PI / 2
    rc.add(caixa(0.12, 0.05, 2.4 * k, lamina)); rotor.push(rc); g.add(rc) // rotor de cauda
    g.add(caixa(0.3, 0.6, 0.3, escuro, 0, 1.7 * k, 0)) // mastro
    const rp = new THREE.Group(); rp.position.y = 2.05 * k
    rp.add(caixa(16 * k, 0.08, 0.5, lamina), caixa(0.5, 0.08, 16 * k, lamina)); rotor.push(rp); g.add(rp) // rotor principal
    for (const lado of [-1, 1]) { g.add(caixa(0.15, 0.15, 5 * k, escuro, lado * 1.3 * k, -1.7 * k, 0.3)); g.add(caixa(0.12, 0.9, 0.12, escuro, lado * 1.3 * k, -1.2 * k, 1.2)); g.add(caixa(0.12, 0.9, 0.12, escuro, lado * 1.3 * k, -1.2 * k, -0.8)) } // esquis
    if (resgate) g.add(caixa(3.25 * k, 0.4, 2.0, new THREE.MeshLambertMaterial({ color: 0xd8282c }), 0, 0.2, 0.4))
    else for (const lado of [-1, 1]) { g.add(caixa(1.6, 0.15, 0.5, escuro, lado * 1.8, -0.2, 0.3)); g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 1.6, 8).rotateX(Math.PI / 2).translate(lado * 2.5, -0.35, 0.4), escuro)) } // asas de arma e foguetes
  } else if (t === 2) {
    // aviao do bombardeio
    const fus = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 0.7, 22, 12).rotateX(Math.PI / 2), cinza); g.add(fus)
    const nariz = new THREE.Mesh(new THREE.ConeGeometry(1.1, 3, 12).rotateX(Math.PI / 2).translate(0, 0, 12.5), cinza); g.add(nariz)
    g.add(caixa(26, 0.35, 4.5, cinza, 0, 0, 1)) // asas
    g.add(caixa(9, 0.3, 2.2, cinza, 0, 0.3, -9.5)) // profundor
    g.add(caixa(0.3, 3.2, 2.6, pintura, 0, 1.8, -9.8)) // deriva com a cor
    for (const lado of [-1, 1]) g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 3.6, 10).rotateX(Math.PI / 2).translate(lado * 5.5, -0.7, 2.2), escuro)) // motores
  } else {
    // drone: X com quatro helices
    g.add(caixa(0.9, 0.35, 0.9, pintura))
    for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const braco = caixa(0.15, 0.12, 1.6, escuro, x * 0.55, 0, z * 0.55); braco.rotation.y = Math.atan2(x, z); g.add(braco)
      const h = new THREE.Group(); h.position.set(x * 1.1, 0.2, z * 1.1); h.add(caixa(1.3, 0.04, 0.16, lamina)); rotor.push(h); g.add(h)
    }
    g.scale.setScalar(1.6)
  }
  return { g, rotor }
}
