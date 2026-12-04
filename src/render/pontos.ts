import * as THREE from 'three'

import { NEVOA_COR, NEVOA_DENS } from './cena.ts'

/**
 * cor (hex) e tamanho (m, altura da figura) por codigo de entidade (ver Simulacao.escreverPosicoes).
 * Leitura antes de realismo: cor CHAPADA, sem luz (o branco e branco de verdade), todo civil igual;
 * so quem esta na zona segura fica azul. As cores vao cruas para o shader: o hex e o que aparece.
 */
export const PALETA: [number, number][] = []
for (let k = 0; k < 40; k++) PALETA.push([0x000000, 0])
PALETA[1] = [0xffffff, 1.75] // civil
PALETA[2] = [0xffffff, 1.75] // civil em panico (mesma cor: todo civil e civil)
PALETA[3] = [0x5fc2ff, 1.75] // salvo na zona / contencao: azul da aura
PALETA[4] = [0xffffff, 1.7] // abrigado num predio
PALETA[8] = [0x5fd94a, 1.85] // zumbi
PALETA[9] = [0x9cbf2e, 3.2] // baiacu
PALETA[10] = [0xd2ff4d, 1.8] // corredor
PALETA[11] = [0xc07dff, 2.1] // estalador visivel
PALETA[12] = [0xc07dff, 2.1] // estalador escondido (o cliente do exercito troca por 0)
PALETA[13] = [0x6a4a90, 2.0] // estalador escondido, visto pela propria horda
export const CORES_DONO = [0x3d8bff, 0xffc93d, 0xff7a3d, 0xd64dff, 0x9aa7b5]
for (let d = 0; d < 5; d++) for (let s = 0; s < 4; s++) PALETA[16 + d * 4 + s] = [CORES_DONO[d], s === 1 ? 2.3 : 2.1]
/** menor tamanho na tela (px de CSS, vezes a densidade): de longe cada um vira um ponto firme, nunca some */
const MIN_PX = PALETA.map((_, k) => (k >= 1 && k <= 4 ? 1.8 : k >= 16 ? 3.2 : 2.3))
/** lanternas, holofotes, sinalizadores e drones que o shader testa (vertice a vertice: poucos) */
export const MAX_LUZES = 64
const cru = (c: number) => new THREE.Color().setHex(c, THREE.LinearSRGBColorSpace)

const VERT = /* glsl */ `
#define MAX_LUZES 64
attribute vec3 aA;
attribute vec3 aB;
attribute float aCor;
uniform float uT;
uniform float uEscala;
uniform float uDens;
uniform vec3 uPaleta[40];
uniform float uTam[40];
uniform float uMin[40];
uniform float uNevoaDens;
uniform float uNoite;
uniform float uHorda;
uniform vec3 uLuzes[MAX_LUZES];
uniform int uNLuzes;
/** 1 dentro de lanterna, holofote, sinalizador ou drone; 0 no escuro */
float luzEm(vec2 p) {
  float l = 0.0;
  for (int k = 0; k < MAX_LUZES; k++) {
    if (k >= uNLuzes) break;
    vec3 f = uLuzes[k];
    l = max(l, 1.0 - smoothstep(f.z * 0.75, f.z, distance(p, f.xy)));
  }
  return l;
}
/** quanto o ponto aparece a noite: tropa sempre; civil e zumbi so na luz (a horda ve a propria um pouco) */
float visivelNoite(int k, vec2 p) {
  if (uNoite < 0.01 || k >= 16) return 1.0;
  float piso = (k >= 8 && k <= 13 && uHorda > 0.5) ? 0.4 : 0.1;
  return mix(1.0, max(piso, luzEm(p)), uNoite);
}
varying vec3 vCor;
varying vec2 vExtra; // x neblina, y figura (1) ou ponto (0)
void main() {
  int k = int(aCor + 0.5);
  vec3 p = mix(aA, aB, uT) * 0.25;
  vec4 mv = modelViewMatrix * vec4(p.x, p.z + 0.9, -p.y, 1.0);
  gl_Position = projectionMatrix * mv;
  float px = clamp(uTam[k] * uEscala / -mv.z, uMin[k] * uDens, 22.0 * uDens);
  gl_PointSize = k == 0 ? 0.0 : px;
  // noite: fora da luz o civil e o zumbi viram silhueta escura (sem o branco e o verde brilhante)
  float vis = visivelNoite(k, p.xy);
  vCor = uPaleta[k] * mix(0.08, 1.0, vis);
  float d = -mv.z * uNevoaDens;
  // neblina leve nos pontos: eles sao a informacao do jogo, nao podem sumir no horizonte
  vExtra = vec2(0.45 * (1.0 - exp(-d * d)), px >= 7.0 * uDens ? 1.0 : 0.0);
}`
const FRAG = /* glsl */ `
uniform vec3 uNevoaCor;
uniform float uE;
varying vec3 vCor;
varying vec2 vExtra;
void main() {
  vec2 q = (gl_PointCoord - 0.5) * 2.0;
  q.y = -q.y;
  float a, borda;
  if (vExtra.y > 0.5) {
    // de perto: silhueta de gente (de cima ombros e cabeca; com a camera deitada, corpo de pe)
    float e = uE;
    float rx = mix(0.78, 0.36, e), ry = mix(0.48, 0.66, e), cy = mix(0.0, -0.32, e);
    float hr = mix(0.34, 0.27, e), hy = mix(0.02, 0.70, e);
    vec2 dc = vec2(q.x / rx, (q.y - cy) / ry);
    float r2 = dot(dc, dc), rh = length(q - vec2(0.0, hy)) / hr;
    a = max(1.0 - smoothstep(0.8, 1.0, r2), 1.0 - smoothstep(0.75, 1.0, rh));
    borda = smoothstep(0.5, 1.0, min(r2, rh * rh));
  } else {
    float r2 = dot(q, q);
    a = 1.0 - smoothstep(0.55, 1.0, r2);
    borda = 0.0;
  }
  if (a < 0.5) discard;
  // cor chapada; so um contorno fino mais escuro de perto, para a silhueta nao virar mancha
  vec3 cor = vCor * mix(1.0, 0.7, borda);
  gl_FragColor = vec4(mix(cor, uNevoaCor, vExtra.x), 1.0);
}`

const VERT_BRILHO = /* glsl */ `
#define MAX_LUZES 64
attribute vec3 aA;
attribute vec3 aB;
attribute float aCor;
uniform float uT;
uniform float uEscala;
uniform vec3 uPaleta[40];
uniform vec2 uBrilhoTam;
uniform float uDens;
uniform float uNevoaDens;
uniform float uNoite;
uniform float uHorda;
uniform vec3 uLuzes[MAX_LUZES];
uniform int uNLuzes;
/** 1 dentro de lanterna, holofote, sinalizador ou drone; 0 no escuro */
float luzEm(vec2 p) {
  float l = 0.0;
  for (int k = 0; k < MAX_LUZES; k++) {
    if (k >= uNLuzes) break;
    vec3 f = uLuzes[k];
    l = max(l, 1.0 - smoothstep(f.z * 0.75, f.z, distance(p, f.xy)));
  }
  return l;
}
/** quanto o ponto aparece a noite: tropa sempre; civil e zumbi so na luz (a horda ve a propria um pouco) */
float visivelNoite(int k, vec2 p) {
  if (uNoite < 0.01 || k >= 16) return 1.0;
  float piso = (k >= 8 && k <= 13 && uHorda > 0.5) ? 0.4 : 0.1;
  return mix(1.0, max(piso, luzEm(p)), uNoite);
}
varying vec3 vCor;
void main() {
  int k = int(aCor + 0.5);
  bool zumbi = (k >= 8 && k <= 11) || k == 13;
  if (!zumbi) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vCor = vec3(0.0); return; }
  vec3 p = mix(aA, aB, uT) * 0.25;
  vec4 mv = modelViewMatrix * vec4(p.x, p.z + 0.9, -p.y, 1.0);
  gl_Position = projectionMatrix * mv;
  float t = k == 9 ? 9.0 : 6.5;
  // em px de CSS vezes a densidade: no celular (densidade 2-3) a aura sumia atras do proprio zumbi
  gl_PointSize = clamp(t * uEscala / -mv.z, uBrilhoTam.x * uDens, uBrilhoTam.y * uDens);
  float d = -mv.z * uNevoaDens;
  // a noite a aura so acende na luz
  vCor = uPaleta[k] * exp(-d * d) * visivelNoite(k, p.xy);
}`
const FRAG_BRILHO = /* glsl */ `
varying vec3 vCor;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float a = exp(-dot(d, d) * 16.0) * 0.55;
  gl_FragColor = vec4(vCor * a, a);
}`

/** tamanho do brilho (px min, max) por nivel de qualidade: e o maior gasto de pixel (aditivo, sobreposto) */
const BRILHO = [[4, 22], [5, 32], [7, 46]]

/** Todas as entidades num unico THREE.Points, interpoladas entre dois quadros na GPU.
 *  Zumbis ganham uma segunda passada aditiva (aura) para aparecer no meio da multidao. */
export class Pontos {
  readonly obj: THREE.Points
  private geo = new THREE.BufferGeometry()
  private a: Int16Array
  private b: Int16Array
  private cor: Float32Array
  private corAnt: Uint8Array
  private cap = 0
  readonly mat: THREE.ShaderMaterial
  readonly matBrilho: THREE.ShaderMaterial
  readonly brilho: THREE.Points

  constructor() {
    this.a = new Int16Array(3); this.b = new Int16Array(3); this.cor = new Float32Array(1); this.corAnt = new Uint8Array(1)
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, depthWrite: true,
      uniforms: {
        uT: { value: 1 }, uEscala: { value: 800 },
        uPaleta: { value: PALETA.map(([c]) => cru(c)) },
        uTam: { value: PALETA.map(([, t]) => t) },
        uMin: { value: MIN_PX },
        uDens: { value: 1 },
        uNevoaDens: { value: NEVOA_DENS },
        uNevoaCor: { value: cru(NEVOA_COR) },
        uNoite: { value: 0 }, uHorda: { value: 0 }, uNLuzes: { value: 0 },
        uLuzes: { value: Array.from({ length: MAX_LUZES }, () => new THREE.Vector3()) },
        // postura da figura pela inclinacao da camera
        uE: { value: 0.5 },
      },
    })
    this.obj = new THREE.Points(this.geo, this.mat)
    this.obj.frustumCulled = false
    this.matBrilho = new THREE.ShaderMaterial({
      vertexShader: VERT_BRILHO, fragmentShader: FRAG_BRILHO, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uT: this.mat.uniforms.uT, uEscala: this.mat.uniforms.uEscala, uPaleta: this.mat.uniforms.uPaleta, uNevoaDens: this.mat.uniforms.uNevoaDens, uDens: this.mat.uniforms.uDens, uNoite: this.mat.uniforms.uNoite, uHorda: this.mat.uniforms.uHorda, uNLuzes: this.mat.uniforms.uNLuzes, uLuzes: this.mat.uniforms.uLuzes, uBrilhoTam: { value: new THREE.Vector2(BRILHO[2][0], BRILHO[2][1]) } },
    })
    this.brilho = new THREE.Points(this.geo, this.matBrilho)
    this.brilho.frustumCulled = false
    this.brilho.renderOrder = 6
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

  /** entidade com codigo da lista mais perto do ponto (m), ou -1 */
  maisPerto(x: number, y: number, raio: number, codigos: number[]): number {
    const n = this.geo.drawRange.count, b = this.b, c = this.cor
    let melhor = -1, dm = raio * raio * 16
    const X = x * 4, Y = y * 4
    for (let i = 0; i < n; i++) {
      if (!codigos.includes(c[i])) continue
      const dx = b[i * 3] - X, dy = b[i * 3 + 1] - Y, d = dx * dx + dy * dy
      if (d < dm) { dm = d; melhor = i }
    }
    return melhor
  }
  codigo(i: number): number { return this.cor[i] }

  /** noite (0..1), perspectiva da horda e as luzes: [x, y, raio, ...] em metros */
  luzes(noite: number, horda: boolean, l: number[]): void {
    const u = this.mat.uniforms
    u.uNoite.value = noite; u.uHorda.value = horda ? 1 : 0
    const v = u.uLuzes.value as THREE.Vector3[]
    const n = Math.min(MAX_LUZES, l.length / 3)
    for (let k = 0; k < n; k++) v[k].set(l[k * 3], l[k * 3 + 1], l[k * 3 + 2])
    u.uNLuzes.value = n
  }

  nivel(n: number): void {
    const b = BRILHO[n]
    ;(this.matBrilho.uniforms.uBrilhoTam.value as THREE.Vector2).set(b[0], b[1])
  }

  interpolar(t: number, escala: number, inclinacao = 0.5, densidade = 1): void {
    this.mat.uniforms.uDens.value = densidade
    this.mat.uniforms.uE.value = Math.min(1, Math.max(0, Math.sin(inclinacao) * 1.4))
    this.mat.uniforms.uT.value = t
    this.mat.uniforms.uEscala.value = escala
  }
}
