import * as THREE from 'three'
import { SOL_DIR } from './chao.ts'
import { Qualidade } from './qualidade.ts'

export const NEVOA_COR = 0x5c6670
/** noite fria da UI tatica: ceu ardosia e chao quase preto (tema: --aco0/--aco3) */
export const NOITE_CEU = 0x1e293b
export const NOITE_CHAO = 0x0b111a
/** neblina leve: o mapa grande e a cidade em volta tem que aparecer de longe */
export const NEVOA_DENS = 0.00011

/** gradiente do ceu (zenite azul acinzentado, horizonte enevoado) */
function ceu(): THREE.Texture {
  const cv = document.createElement('canvas')
  cv.width = 2; cv.height = 256
  const g = cv.getContext('2d')!
  const gr = g.createLinearGradient(0, 0, 0, 256)
  gr.addColorStop(0, '#2f4560'); gr.addColorStop(0.55, '#55667a'); gr.addColorStop(1, '#5c6670')
  g.fillStyle = gr; g.fillRect(0, 0, 2, 256)
  const t = new THREE.CanvasTexture(cv)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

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
  readonly qualidade: Qualidade
  readonly hemi: THREE.HemisphereLight
  readonly sol: THREE.DirectionalLight
  private pTela = new THREE.Vector3()
  aoPerderContexto: () => void = () => {}

  readonly canvas: HTMLCanvasElement
  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    this.ehCelular = matchMedia('(pointer: coarse)').matches
    // MSAA so no PC (?msaa=1 / ?msaa=0 forcam): no celular a densidade ja e alta e o MSAA custa
    // banda de memoria a cada quadro. Densidade: teto 1,5 no PC e 1,25 no celular (Qualidade)
    const msaa = new URLSearchParams(location.search).get('msaa')
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: msaa === null ? !this.ehCelular : msaa !== '0', powerPreference: 'high-performance', alpha: false })
    this.qualidade = new Qualidade(window.devicePixelRatio, this.ehCelular)
    this.renderer.setPixelRatio(this.qualidade.densidadeAtual)
    this.renderer.setClearColor(NEVOA_COR)
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.camera = new THREE.PerspectiveCamera(45, 1, 2, 20000)
    // ceu de fim de tarde com neblina no horizonte (a mesma dos shaders dos predios)
    this.scene.fog = new THREE.FogExp2(NEVOA_COR, NEVOA_DENS)
    this.scene.background = ceu()
    // so duas luzes globais (nenhuma PointLight): a noite o Jogo esfria o hemisferio e apaga o sol
    this.hemi = new THREE.HemisphereLight(0xc9dcf2, 0x2a2620, 1.25)
    this.scene.add(this.hemi)
    this.sol = new THREE.DirectionalLight(0xffe2b8, 1.9)
    this.sol.position.copy(SOL_DIR).multiplyScalar(100)
    this.scene.add(this.sol)
    this.redimensionar()
    window.addEventListener('resize', () => this.redimensionar())
    // celular derruba o contexto WebGL sob pressao de memoria: avisa em vez de tela preta muda
    canvas.addEventListener('webglcontextlost', (ev) => { ev.preventDefault(); this.aoPerderContexto() })
  }

  /** aplica densidade nova ANTES de desenhar (trocar o tamanho depois apaga o quadro: pisca preto) */
  aplicarQualidade(): boolean {
    if (!this.qualidade.pendente) return false
    this.qualidade.pendente = false
    if (this.renderer.getPixelRatio() !== this.qualidade.densidadeAtual) {
      this.renderer.setPixelRatio(this.qualidade.densidadeAtual)
      this.redimensionar()
    }
    return true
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
    this.dist = Math.min(11000, Math.max(25, this.dist))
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
    const p = this.pTela
    if (!this.raycaster.ray.intersectPlane(this.plano, p)) return null
    return [p.x, -p.z]
  }

  /** metros de mundo por pixel no centro da tela (para arrastar) */
  metrosPorPixel(): number {
    return this.dist / this.escalaPixel() * this.renderer.getPixelRatio()
  }

  desenhar(): void { this.renderer.render(this.scene, this.camera) }
}
