import * as THREE from 'three'

/**
 * Cena, camera e laco de desenho. Mundo (x leste, y norte, z altura) vira
 * three (x, z altura -> y, -y -> z). Camera: alvo no chao, distancia, inclinacao 0..60 graus.
 */
export class Cena {
  readonly renderer: THREE.WebGLRenderer
  readonly scene = new THREE.Scene()
  readonly camera: THREE.PerspectiveCamera
  alvoX = 0
  alvoY = 0
  dist = 600
  inclinacao = 0.35 // rad (0 = de cima)
  giro = 0
  limites = { x0: 0, y0: 0, x1: 1000, y1: 1000 }
  private raycaster = new THREE.Raycaster()
  private plano = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
  private ndc = new THREE.Vector2()
  readonly ehCelular: boolean
  aoPerderContexto: () => void = () => {}

  readonly canvas: HTMLCanvasElement
  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    this.ehCelular = matchMedia('(pointer: coarse)').matches
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !this.ehCelular, powerPreference: 'high-performance', alpha: false })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.ehCelular ? 1.5 : 2))
    this.renderer.setClearColor(0x0b0f14)
    this.camera = new THREE.PerspectiveCamera(45, 1, 2, 20000)
    this.scene.fog = new THREE.Fog(0x0b0f14, 3000, 9000)
    const hemi = new THREE.HemisphereLight(0xcfe3ff, 0x1a2230, 1.4)
    this.scene.add(hemi)
    const sol = new THREE.DirectionalLight(0xfff1d6, 1.6)
    sol.position.set(-0.5, 1, 0.3)
    this.scene.add(sol)
    this.redimensionar()
    window.addEventListener('resize', () => this.redimensionar())
    // celular derruba o contexto WebGL sob pressao de memoria: avisa em vez de tela preta muda
    canvas.addEventListener('webglcontextlost', (ev) => { ev.preventDefault(); this.aoPerderContexto() })
  }

  redimensionar(): void {
    const w = this.canvas.clientWidth || window.innerWidth, h = this.canvas.clientHeight || window.innerHeight
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
  }

  /** px por metro na distancia d (para tamanho de ponto) */
  escalaPixel(): number {
    const h = this.renderer.domElement.height
    return h / (2 * Math.tan((this.camera.fov * Math.PI) / 360))
  }

  atualizarCamera(): void {
    const L = this.limites
    this.alvoX = Math.min(L.x1, Math.max(L.x0, this.alvoX))
    this.alvoY = Math.min(L.y1, Math.max(L.y0, this.alvoY))
    this.dist = Math.min(4500, Math.max(25, this.dist))
    this.inclinacao = Math.min(1.05, Math.max(0, this.inclinacao))
    const s = Math.sin(this.inclinacao), c = Math.cos(this.inclinacao)
    const tx = this.alvoX, tz = -this.alvoY
    const ox = Math.sin(this.giro) * s * this.dist, oz = Math.cos(this.giro) * s * this.dist
    this.camera.position.set(tx + ox, c * this.dist, tz + oz)
    this.camera.up.set(-Math.sin(this.giro), 0, -Math.cos(this.giro))
    if (this.inclinacao > 0.02) this.camera.up.set(0, 1, 0)
    this.camera.lookAt(tx, 0, tz)
    this.camera.near = Math.max(1, this.dist * 0.02)
    this.camera.far = this.dist * 6 + 2000
    this.camera.updateProjectionMatrix()
  }

  /** pixel da tela -> ponto do mundo no chao (z = altura do plano) */
  telaParaMundo(px: number, py: number, altura = 0): [number, number] | null {
    const r = this.canvas.getBoundingClientRect()
    this.ndc.set(((px - r.left) / r.width) * 2 - 1, -((py - r.top) / r.height) * 2 + 1)
    this.raycaster.setFromCamera(this.ndc, this.camera)
    this.plano.constant = -altura
    const p = new THREE.Vector3()
    if (!this.raycaster.ray.intersectPlane(this.plano, p)) return null
    return [p.x, -p.z]
  }

  /** metros de mundo por pixel no centro da tela (para arrastar) */
  metrosPorPixel(): number {
    return this.dist / this.escalaPixel() * this.renderer.getPixelRatio()
  }

  desenhar(): void { this.renderer.render(this.scene, this.camera) }
}
