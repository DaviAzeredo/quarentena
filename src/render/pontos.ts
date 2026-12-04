import * as THREE from 'three'

/** cor (hex) e tamanho (m) por codigo de entidade (ver Simulacao.escreverPosicoes) */
export const PALETA: [number, number][] = []
for (let k = 0; k < 40; k++) PALETA.push([0x000000, 0])
PALETA[1] = [0xe9eef3, 1.5] // civil calmo
PALETA[2] = [0xfff2b8, 1.6] // panico
PALETA[3] = [0x8fd3ff, 1.5] // salvo / contencao
PALETA[4] = [0xb9c2cc, 1.4] // abrigado
PALETA[8] = [0x46d13a, 1.7] // zumbi
PALETA[9] = [0x1a9b3c, 2.8] // brutamonte
PALETA[10] = [0xc4ff3d, 1.6] // corredor
PALETA[11] = [0x22e0b0, 2.0] // uivador
export const CORES_DONO = [0x3d8bff, 0xffc93d, 0xff7a3d, 0xd64dff, 0x9aa7b5]
for (let d = 0; d < 5; d++) for (let s = 0; s < 4; s++) PALETA[16 + d * 4 + s] = [CORES_DONO[d], s === 1 ? 2.6 : 2.3]

const VERT = /* glsl */ `
attribute vec3 aA;
attribute vec3 aB;
attribute float aCor;
uniform float uT;
uniform float uEscala;
uniform vec3 uPaleta[40];
uniform float uTam[40];
varying vec3 vCor;
void main() {
  int k = int(aCor + 0.5);
  vec3 p = mix(aA, aB, uT) * 0.25;
  vec4 mv = modelViewMatrix * vec4(p.x, p.z + 0.7, -p.y, 1.0);
  gl_Position = projectionMatrix * mv;
  float t = uTam[k];
  gl_PointSize = k == 0 ? 0.0 : clamp(t * uEscala / -mv.z, 2.0, 16.0);
  vCor = uPaleta[k];
}`
const FRAG = /* glsl */ `
varying vec3 vCor;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = dot(d, d);
  if (r > 0.25) discard;
  gl_FragColor = vec4(vCor * (1.0 - r * 1.2), 1.0);
}`

/** Todas as entidades num unico THREE.Points, interpoladas entre dois quadros na GPU. */
export class Pontos {
  readonly obj: THREE.Points
  private geo = new THREE.BufferGeometry()
  private a: Int16Array
  private b: Int16Array
  private cor: Float32Array
  private corAnt: Uint8Array
  private cap = 0
  readonly mat: THREE.ShaderMaterial

  constructor() {
    this.a = new Int16Array(3); this.b = new Int16Array(3); this.cor = new Float32Array(1); this.corAnt = new Uint8Array(1)
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, depthWrite: true,
      uniforms: {
        uT: { value: 1 }, uEscala: { value: 800 },
        uPaleta: { value: PALETA.map(([c]) => new THREE.Color(c)) },
        uTam: { value: PALETA.map(([, t]) => t) },
      },
    })
    this.obj = new THREE.Points(this.geo, this.mat)
    this.obj.frustumCulled = false
    this.garantir(1024)
  }

  private garantir(n: number): void {
    if (n <= this.cap) return
    const cap = Math.max(n, Math.ceil(this.cap * 1.5))
    const a = new Int16Array(cap * 3), b = new Int16Array(cap * 3), cor = new Float32Array(cap), ant = new Uint8Array(cap)
    a.set(this.a.subarray(0, Math.min(this.a.length, a.length))); b.set(this.b.subarray(0, Math.min(this.b.length, b.length)))
    cor.set(this.cor.subarray(0, Math.min(this.cor.length, cor.length))); ant.set(this.corAnt.subarray(0, Math.min(this.corAnt.length, ant.length)))
    this.a = a; this.b = b; this.cor = cor; this.corAnt = ant; this.cap = cap
    this.geo.setAttribute('aA', new THREE.BufferAttribute(this.a, 3).setUsage(THREE.DynamicDrawUsage))
    this.geo.setAttribute('aB', new THREE.BufferAttribute(this.b, 3).setUsage(THREE.DynamicDrawUsage))
    this.geo.setAttribute('aCor', new THREE.BufferAttribute(this.cor, 1).setUsage(THREE.DynamicDrawUsage))
    this.geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(cap * 3), 3))
  }

  /** chega um quadro novo: o atual vira o anterior */
  quadro(n: number, pos: Int16Array, cor: Uint8Array, filtro?: (k: number) => number): void {
    this.garantir(n)
    const a = this.a, b = this.b, c = this.cor, ant = this.corAnt
    for (let i = 0; i < n; i++) {
      let k = cor[i]
      if (filtro) k = filtro(k)
      const i3 = i * 3
      if (ant[i] === 0 || k === 0) { a[i3] = pos[i3]; a[i3 + 1] = pos[i3 + 1]; a[i3 + 2] = pos[i3 + 2] }
      else { a[i3] = b[i3]; a[i3 + 1] = b[i3 + 1]; a[i3 + 2] = b[i3 + 2] }
      b[i3] = pos[i3]; b[i3 + 1] = pos[i3 + 1]; b[i3 + 2] = pos[i3 + 2]
      c[i] = k; ant[i] = k
    }
    for (let i = n; i < this.cap && ant[i] !== 0; i++) { c[i] = 0; ant[i] = 0 }
    for (const nome of ['aA', 'aB', 'aCor']) {
      const at = this.geo.getAttribute(nome) as THREE.BufferAttribute
      at.clearUpdateRanges()
      at.addUpdateRange(0, nome === 'aCor' ? n : n * 3)
      at.needsUpdate = true
    }
    this.geo.setDrawRange(0, n)
  }

  interpolar(t: number, escala: number): void {
    this.mat.uniforms.uT.value = t
    this.mat.uniforms.uEscala.value = escala
  }
}
