import * as THREE from 'three'

/**
 * Mapa de luz da noite: uma textura de baixa resolucao do mapa inteiro onde cada luz (lanterna de
 * cada soldado, holofote, sinalizador, drone) e um disco. Canal R: toda luz (quem aparece no escuro);
 * canal G: so lanterna e drone (a poca no chao; holofote e sinalizador tem o proprio circulo).
 * Mistura por MAX: o mesmo "a luz mais forte vale" que o shader fazia com 64 luzes, agora sem limite.
 * O shader dos pontos e a poca do chao leem a textura.
 */
export class MapaLuz {
  readonly alvo: THREE.WebGLRenderTarget
  readonly inv = new THREE.Vector2()
  private cena = new THREE.Scene()
  private cam: THREE.OrthographicCamera
  private discos: THREE.InstancedMesh
  private cap = 0
  private mat: THREE.ShaderMaterial
  private mt = new THREE.Matrix4()
  private cor = new THREE.Color()
  /** poca de luz no chao: plano do mapa inteiro que le o canal G (uma chamada de desenho) */
  readonly poca: THREE.Mesh

  constructor(largura: number, altura: number) {
    const lado = 1024, k = lado / Math.max(largura, altura)
    this.alvo = new THREE.WebGLRenderTarget(Math.max(64, Math.round(largura * k)), Math.max(64, Math.round(altura * k)), {
      depthBuffer: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, generateMipmaps: false,
    })
    this.inv.set(1 / largura, 1 / altura)
    this.cam = new THREE.OrthographicCamera(0, largura, altura, 0, -10, 10)
    this.cam.position.z = 5
    this.mat = new THREE.ShaderMaterial({
      blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      depthTest: false, depthWrite: false,
      vertexShader: `varying vec2 vUv; varying vec3 vC; void main(){ vUv = uv; vC = instanceColor; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`,
      fragmentShader: `varying vec2 vUv; varying vec3 vC; void main(){ float r = length(vUv - 0.5) * 2.0; float a = 1.0 - smoothstep(0.75, 1.0, r); gl_FragColor = vec4(a, a * vC.g, 0.0, 1.0); }`,
    })
    this.discos = this.criarDiscos(256)
    const geo = new THREE.PlaneGeometry(largura, altura).rotateX(-Math.PI / 2).translate(largura / 2, 0.45, -altura / 2)
    this.poca = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uMapa: { value: this.alvo.texture }, uForca: { value: 0 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `varying vec2 vUv; uniform sampler2D uMapa; uniform float uForca;
        void main(){ float a = texture2D(uMapa, vUv).g * uForca; gl_FragColor = vec4(vec3(1.0, 0.92, 0.75) * a, a); }`,
    }))
    this.poca.frustumCulled = false
    this.poca.renderOrder = 4
    this.poca.visible = false
  }

  private criarDiscos(cap: number): THREE.InstancedMesh {
    if (this.discos) { this.cena.remove(this.discos); this.discos.dispose() }
    const im = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 24), this.mat, cap)
    im.setColorAt(0, this.cor.setRGB(1, 1, 1))
    im.frustumCulled = false
    im.count = 0
    this.cap = cap
    this.cena.add(im)
    this.discos = im
    return im
  }

  /** luzes [x, y, raio, poca(1/0), ...] -> textura (so a noite: de dia nada le) */
  desenhar(renderer: THREE.WebGLRenderer, l: number[]): void {
    const n = l.length >> 2
    if (n > this.cap) this.criarDiscos(Math.max(n, this.cap * 2))
    const im = this.discos
    for (let k = 0; k < n; k++) {
      const r = l[k * 4 + 2]
      im.setMatrixAt(k, this.mt.makeScale(r, r, 1).setPosition(l[k * 4], l[k * 4 + 1], 0))
      im.setColorAt(k, this.cor.setRGB(1, l[k * 4 + 3], 0))
    }
    im.count = n
    im.instanceMatrix.needsUpdate = true
    if (im.instanceColor) im.instanceColor.needsUpdate = true
    const antes = renderer.getRenderTarget(), cor = renderer.getClearColor(this.cor).getHex(), alfa = renderer.getClearAlpha()
    renderer.setRenderTarget(this.alvo)
    renderer.setClearColor(0x000000, 1)
    renderer.clear(true, false, false)
    if (n) renderer.render(this.cena, this.cam)
    renderer.setRenderTarget(antes)
    renderer.setClearColor(cor, alfa)
  }

  forcaPoca(f: number): void {
    ;(this.poca.material as THREE.ShaderMaterial).uniforms.uForca.value = f
    this.poca.visible = f > 0.01
  }
}
