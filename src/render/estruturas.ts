import * as THREE from 'three'
import type { Grade } from '../nucleo/grade.ts'
import type { EstruturasSnapshot } from '../nucleo/sim.ts'
import { CEL, M_BAIACU, M_CORREDOR, M_ESTALADOR, PE_DIREITO } from '../nucleo/constantes.ts'
import { CORES_DONO } from './pontos.ts'
import { bloco, juntar, pintar, placa } from './forma.ts'

/* o grupo e descartado inteiro a cada atualizacao: estas pecas nascem novas (nada compartilhado) */
const matEscombro = () => new THREE.MeshLambertMaterial({ color: 0x8b847a })
/** navio de apoio chapado (proa para +x): casco cinza, ponte, torre de canhao */
function geoNavio(): THREE.BufferGeometry {
  return juntar([
    pintar(placa([-13, -3.4, 9, -3.4, 15, 0, 9, 3.4, -13, 3.4], 1.8, 0), 0x55606a),
    pintar(placa([-12.4, -3, 8.6, -3, 14, 0, 8.6, 3, -12.4, 3], 0.2, 1.8), 0x7b858c),
    pintar(bloco(6, 3.6, 4.6, -4.5, 3.8, 0), 0x8d979e),
    pintar(bloco(2.4, 2, 2.4, -4.5, 6.6, 0), 0x6c767d),
    pintar(bloco(3, 1.2, 3, 5, 2.6, 0), 0x3a4248),
    pintar(bloco(4.5, 0.4, 0.4, 8, 3, 0), 0x22282c),
  ])
}
/** rumo do navio: a direcao com mais agua livre a frente e atras (o casco nao invade a margem) */
function rumoNavio(g: Grade, x: number, y: number): number {
  let melhor = 0, nota = -1
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI, ux = Math.cos(a), uy = Math.sin(a)
    let n = 0
    for (const s of [1, -1]) for (let d = CEL; d <= 30; d += CEL) {
      const c = g.cel(x + ux * d * s, y + uy * d * s)
      if (c < 0 || g.tipo[c] !== 2) break
      n++
    }
    if (n > nota) { nota = n; melhor = a }
  }
  return melhor
}


/**
 * Material e geometria do modulo (compartilhados): nunca vao para dispose(). Dar dispose num deles
 * soltava o programa de shader e o three recompilava no quadro seguinte (6 links a cada 3 s medidos;
 * no celular cada link trava dezenas de ms).
 */
const FIXOS = new WeakSet<object>()
function fixo<T extends object>(x: T): T { FIXOS.add(x); return x }

function descartar(raiz: THREE.Object3D): void {
  raiz.traverse((o) => {
    const m = o as THREE.Mesh
    if (m.geometry && !FIXOS.has(m.geometry)) m.geometry.dispose()
    const mat = m.material as THREE.Material | THREE.Material[] | undefined
    if (Array.isArray(mat)) { for (const x of mat) if (!FIXOS.has(x)) x.dispose() } else if (mat && !FIXOS.has(mat)) mat.dispose()
  })
}

/** cortina da zona segura: brilho que sobe do muro e some no alto (aditivo, sem ordenar) */
const MAT_AURA = fixo(new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  uniforms: { uT: { value: 0 } },
  vertexShader: `varying float vH; varying vec3 vCor; uniform float uT;
    void main() { vH = position.y; vCor = instanceColor;
      gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`,
  fragmentShader: `varying float vH; varying vec3 vCor; uniform float uT;
    void main() { float a = pow(1.0 - vH, 1.6) * (0.85 + 0.15 * sin(uT * 2.0 + vH * 6.0));
      gl_FragColor = vec4(vCor * a, a); }`,
}))
/** fogo do incendiario: material global como MAT_C4 (fixo: o descarte do grupo nao mexe nele) */
const MAT_FOGO = fixo(new THREE.MeshBasicMaterial({ color: 0xff7a1a, transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending }))
const MAT_CHAMA = fixo(new THREE.MeshBasicMaterial({ color: 0xff8a20 }))
/** zona segura por dono: azul so na zona (o civil salvo tambem e azul), aliado em verde (tema: --exe2) */
const CORES_AURA = [0x3b82f6, 0x4ade80, 0x60a5fa, 0x86efac, 0x9fb4c8]
/** horda no mapa (tema: --hor ambar, --bio vermelho): focos, ninhos, marcas, colonias de especial */
const AMBAR = 0xf59e0b, AMBAR_ESC = 0x7a4a05, VERMELHO = 0xef4444
/** a mesma cortina, numa fita vertical ao longo do muro (cor e altura relativa por vertice) */
const MAT_CORTINA = fixo(new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  uniforms: { uT: MAT_AURA.uniforms.uT },
  vertexShader: `attribute float aH; attribute vec3 aCor; varying float vH; varying vec3 vCor;
    void main() { vH = aH; vCor = aCor; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `varying float vH; varying vec3 vCor; uniform float uT;
    void main() { float a = pow(1.0 - vH, 1.6) * (0.85 + 0.15 * sin(uT * 2.0 + vH * 6.0));
      gl_FragColor = vec4(vCor * a, a); }`,
}))
const MAT_MURO = fixo(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide }))
/** muro: espessura (m), altura do muro e do portao, altura da cortina */
const MURO = { larg: 1.8, alt: 3.5, altPortao: 1.1, cortina: 34, cortinaPortao: 14 }

/**
 * Pedacos de ~1 celula ao longo de um traco (aberto ou fechado), com as pontas deslocadas pela
 * junta em angulo (miter): a fita fica continua nas quinas. Devolve [ax, ay, bx, by, lax, lay, lbx, lby]
 * por pedaco: centro das pontas e o meio-vetor lateral (ja com o meio da largura) em cada ponta.
 */
function pedacos(pts: number[], fechado: boolean, meia: number): number[] {
  const n = pts.length >> 1, out: number[] = []
  if (n < 2) return out
  const nA = fechado ? n : n - 1
  const dir = (k: number): [number, number] => {
    const a = k % n, b = (k + 1) % n
    const dx = pts[b * 2] - pts[a * 2], dy = pts[b * 2 + 1] - pts[a * 2 + 1], l = Math.hypot(dx, dy) || 1
    return [dx / l, dy / l]
  }
  // lateral na quina k (entre a aresta k-1 e a k): media das normais, esticada para manter a largura
  const lateral = (k: number): [number, number] => {
    const [x1, y1] = dir(k), n1x = -y1, n1y = x1
    const temAntes = fechado || k > 0, temDepois = fechado || k < n - 1
    if (!temAntes) return [n1x * meia, n1y * meia]
    const [x0, y0] = dir((k - 1 + n) % n), n0x = -y0, n0y = x0
    if (!temDepois) return [n0x * meia, n0y * meia]
    let mx = n0x + n1x, my = n0y + n1y
    const ml = Math.hypot(mx, my)
    if (ml < 1e-3) return [n1x * meia, n1y * meia]
    mx /= ml; my /= ml
    const esc = Math.min(3, 1 / Math.max(0.2, mx * n1x + my * n1y))
    return [mx * meia * esc, my * meia * esc]
  }
  for (let k = 0; k < nA; k++) {
    const a = k, b = (k + 1) % n
    const ax = pts[a * 2], ay = pts[a * 2 + 1], bx = pts[b * 2], by = pts[b * 2 + 1]
    const L = Math.hypot(bx - ax, by - ay)
    if (L < 0.01) continue
    const [ux, uy] = dir(k), nx = -uy * meia, ny = ux * meia
    const la = lateral(a), lb = lateral(b)
    const np = Math.max(1, Math.round(L / CEL))
    for (let q = 0; q < np; q++) {
      const t0 = q / np, t1 = (q + 1) / np
      const l0 = q === 0 ? la : [nx, ny], l1 = q === np - 1 ? lb : [nx, ny]
      out.push(ax + (bx - ax) * t0, ay + (by - ay) * t0, ax + (bx - ax) * t1, ay + (by - ay) * t1, l0[0], l0[1], l1[0], l1[1])
    }
  }
  return out
}

export const CORES_GUARNICAO = [0x6fa8ff, 0xff5d5d, 0xffa53d, 0xf2f25a]

const MINA_GEO = fixo(new THREE.CylinderGeometry(0.5, 0.5, 0.3, 8))
const MAT_MINA = fixo(new THREE.MeshBasicMaterial({ color: 0xff3b3b }))
const MAT_C4 = fixo(new THREE.MeshBasicMaterial({ color: 0xff2020 }))
/**
 * Luz de holofote e sinalizador no chao: TODAS num InstancedMesh (disco de raio 1, escala = raio,
 * cor por instancia), aditivo e sem escrever profundidade. Nada de PointLight: a luz que conta para
 * o jogo (quem aparece a noite) e o mapa de luz (render/mapaLuz).
 */
const MAT_LUZ = fixo(new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  uniforms: { uForca: { value: 0.2 } },
  vertexShader: `varying vec2 vUv; varying vec3 vCor; void main(){ vUv = uv; vCor = instanceColor; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position,1.0); }`,
  fragmentShader: `varying vec2 vUv; varying vec3 vCor; uniform float uForca;
    void main(){ float r = length(vUv - 0.5) * 2.0; float a = (1.0 - smoothstep(0.55, 1.0, r)) * uForca; gl_FragColor = vec4(vCor * a, a); }`,
}))
const GEO_LUZ = fixo(new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2))
const GEO_CLARAO = fixo(new THREE.SphereGeometry(1.4, 8, 6))
const MAT_CLARAO = fixo(new THREE.MeshBasicMaterial({ color: 0xffe0b0 }))
const GEO_POSTE = fixo(new THREE.CylinderGeometry(0.25, 0.3, 7, 6).translate(0, 3.5, 0))
const MAT_POSTE = fixo(new THREE.MeshLambertMaterial({ color: 0x9aa4ae }))

/**
 * icone de classe no estilo do mapa militar: disco oliva escuro com a borda do dono e o simbolo
 * desenhado em traco branco (infantaria = retangulo com X; sniper = mira; morteiro = seta com base;
 * torreta = cano duplo); nivel em pontinhos.
 */
function estrela(g: CanvasRenderingContext2D, x: number, y: number, r: number, ri: number): void {
  g.beginPath()
  for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + (k * Math.PI) / 5, q = k & 1 ? ri : r; k ? g.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q) : g.moveTo(x + Math.cos(a) * q, y + Math.sin(a) * q) }
  g.closePath(); g.fill()
}
/** pintura do teto do predio especial: cruz vermelha em branco (hospital), estrela em verde-oliva (base) */
const cacheTeto = new Map<number, THREE.CanvasTexture>()
function texturaTeto(tipo: number): THREE.CanvasTexture {
  const pronta = cacheTeto.get(tipo)
  if (pronta) return pronta
  const cv = document.createElement('canvas')
  cv.width = cv.height = 128
  const g = cv.getContext('2d')!
  g.fillStyle = tipo === 22 ? '#f2f2ee' : '#4d5a33'
  g.beginPath(); g.arc(64, 64, 60, 0, Math.PI * 2); g.fill()
  g.lineWidth = 6; g.strokeStyle = tipo === 22 ? '#c8202a' : '#e6d27a'; g.stroke()
  g.fillStyle = tipo === 22 ? '#c8202a' : '#e6d27a'
  if (tipo === 22) { g.fillRect(50, 22, 28, 84); g.fillRect(22, 50, 84, 28) } else estrela(g, 64, 66, 44, 18)
  const t = new THREE.CanvasTexture(cv)
  t.colorSpace = THREE.SRGBColorSpace
  cacheTeto.set(tipo, t)
  return t
}

function simbolo(g: CanvasRenderingContext2D, tipo: number): void {
  g.strokeStyle = g.fillStyle = tipo >= 10 ? '#ffd27a' : '#ffffff'
  g.lineWidth = 4; g.lineCap = 'round'; g.lineJoin = 'round'
  const seta = (x: number, y0: number, y1: number) => {
    g.beginPath(); g.moveTo(x, y0); g.lineTo(x, y1); g.moveTo(x - 6, y1 + 7); g.lineTo(x, y1); g.lineTo(x + 6, y1 + 7); g.stroke()
  }
  g.beginPath()
  if (tipo === 0) { g.strokeRect(17, 21, 30, 22); g.moveTo(17, 21); g.lineTo(47, 43); g.moveTo(47, 21); g.lineTo(17, 43); g.stroke() }
  else if (tipo === 1) { g.arc(32, 32, 11, 0, Math.PI * 2); g.moveTo(32, 14); g.lineTo(32, 24); g.moveTo(32, 40); g.lineTo(32, 50); g.moveTo(14, 32); g.lineTo(24, 32); g.moveTo(40, 32); g.lineTo(50, 32); g.stroke() }
  else if (tipo === 2) { seta(32, 40, 16); g.beginPath(); g.arc(32, 45, 5, 0, Math.PI * 2); g.stroke() }
  else if (tipo === 3) { seta(25, 46, 17); seta(39, 46, 17); g.beginPath(); g.moveTo(19, 46); g.lineTo(45, 46); g.stroke() }
  else if (tipo === 4) { g.moveTo(16, 46); g.lineTo(46, 18); g.moveTo(34, 18); g.lineTo(46, 18); g.lineTo(46, 30); g.moveTo(14, 48); g.lineTo(30, 48); g.stroke() }
  else if (tipo === 21) estrela(g, 32, 33, 17, 7)
  else if (tipo === 22) { g.fillRect(27, 15, 10, 34); g.fillRect(15, 27, 34, 10) }
  else if (tipo === 10) { g.moveTo(14, 42); for (let k = 0; k < 5; k++) g.lineTo(18 + k * 8, k & 1 ? 42 : 24); g.lineTo(50, 42); g.stroke() }
  else if (tipo === 11) { g.arc(32, 32, 8, 0, Math.PI * 2); g.fill(); g.beginPath(); for (const [a, b] of [[32, 15], [32, 49], [15, 32], [49, 32]]) { g.moveTo(32, 32); g.lineTo(a, b) } g.stroke() }
  else if (tipo === 13) { g.arc(32, 42, 6, 0, Math.PI * 2); g.fill(); g.beginPath(); g.moveTo(32, 32); g.lineTo(32, 16); g.moveTo(27, 33); g.lineTo(18, 20); g.moveTo(37, 33); g.lineTo(46, 20); g.stroke() }
  else { g.font = 'bold 22px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(tipo === 12 ? 'C4' : '?', 32, 33) }
}
const cacheIcone = new Map<string, THREE.SpriteMaterial>()
function materialIcone(tipo: number, dono: number, nivel: number): THREE.SpriteMaterial {
  const chave = tipo + ':' + dono + ':' + nivel
  const pronto = cacheIcone.get(chave)
  if (pronto) return pronto
  const cv = document.createElement('canvas')
  cv.width = cv.height = 64
  const g = cv.getContext('2d')!
  const cor = '#' + dono.toString(16).padStart(6, '0')
  g.fillStyle = 'rgba(30,36,24,0.88)'; g.beginPath(); g.arc(32, 32, 27, 0, Math.PI * 2); g.fill()
  g.lineWidth = 4; g.strokeStyle = cor; g.stroke()
  simbolo(g, tipo)
  for (let k = 0; k < nivel; k++) { g.fillStyle = '#ffc93d'; g.beginPath(); g.arc(20 + k * 8, 56, 3, 0, Math.PI * 2); g.fill() }
  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  const m = fixo(new THREE.SpriteMaterial({ map: tex, sizeAttenuation: false, depthTest: false, transparent: true }))
  cacheIcone.set(chave, m)
  return m
}

/** cor do teto de cada colonia da horda (indice = mutacao) */
/** colonia de zumbi comum em vermelho; de especial em ambar (a mesma regra dos pontos) */
const COR_COLONIA: Record<number, number> = { 0: VERMELHO, [M_CORREDOR]: AMBAR, [M_ESTALADOR]: AMBAR, [M_BAIACU]: AMBAR, 4: AMBAR, 5: AMBAR }

/*
 * Anel e disco no chao/teto: geometria de raio 1 por numero de lados e material por cor e opacidade,
 * fixos e reaproveitados; o raio vai na escala do objeto. As estruturas sao refeitas a cada versao
 * (a IA do exercito muda algo quase todo passo): antes cada refazer criava geometria e material novos
 * para cada anel (~50 KB/s de lixo medido no celular emulado).
 */
const GEO_ANEL = new Map<number, THREE.BufferGeometry>(), GEO_DISCO = new Map<number, THREE.BufferGeometry>()
const MAT_ANEL = new Map<string, THREE.LineBasicMaterial>(), MAT_DISCO = new Map<string, THREE.MeshBasicMaterial>()
export function anel(raio: number, cor: number, opac = 0.9, seg = 48): THREE.LineLoop {
  let geo = GEO_ANEL.get(seg)
  if (!geo) {
    const pts: THREE.Vector3[] = []
    for (let k = 0; k < seg; k++) { const a = (k / seg) * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a), 0, Math.sin(a))) }
    geo = fixo(new THREE.BufferGeometry().setFromPoints(pts)); GEO_ANEL.set(seg, geo)
  }
  const ch = cor + '|' + opac
  let mat = MAT_ANEL.get(ch)
  if (!mat) { mat = fixo(new THREE.LineBasicMaterial({ color: cor, transparent: true, opacity: opac })); MAT_ANEL.set(ch, mat) }
  const l = new THREE.LineLoop(geo, mat)
  l.scale.set(raio, 1, raio); l.userData.raio = raio
  return l
}
/** disco deitado (transparente, sem escrever profundidade) */
export function disco(raio: number, seg: number, cor: number, opac: number): THREE.Mesh {
  let geo = GEO_DISCO.get(seg)
  if (!geo) { geo = fixo(new THREE.CircleGeometry(1, seg).rotateX(-Math.PI / 2)); GEO_DISCO.set(seg, geo) }
  const ch = cor + '|' + opac
  let mat = MAT_DISCO.get(ch)
  if (!mat) { mat = fixo(new THREE.MeshBasicMaterial({ color: cor, transparent: true, opacity: opac, depthWrite: false })); MAT_DISCO.set(ch, mat) }
  const m = new THREE.Mesh(geo, mat)
  m.scale.set(raio, 1, raio)
  return m
}

/** muros, zonas, portoes, setas, holds, focos, guarnicoes, barricadas. Refeito quando a versao muda. */
export class Estruturas {
  readonly raiz = new THREE.Group()
  private grupo = new THREE.Group()
  /** fita do muro (um pedaco por ~celula) e a cortina da zona por cima */
  private fita: THREE.Mesh | null = null
  private cortina: THREE.Mesh | null = null
  private pedSeg: Int32Array = new Int32Array(0)
  private pedPortao: Uint8Array = new Uint8Array(0)
  private pedZona: Uint8Array = new Uint8Array(0)
  private pedV: Float32Array = new Float32Array(0)
  private mascara: THREE.DataTexture | null = null
  private planoZona: THREE.Mesh | null = null
  private focos: THREE.Object3D[] = []
  private cor = new THREE.Color()
  visaoTime = 0 // 0 exercito, 1 zumbi: focos escondidos so aparecem para o time zumbi
  private grade: Grade
  private barricadas = new Map<number, THREE.Mesh[]>()
  /** icones de classe (camada alternavel) */
  readonly icones = new THREE.Group()
  /** grupo da versao anterior: so vai para dispose() na proxima troca, depois que o grupo novo ja
   *  desenhou e segurou os programas de shader (descartar antes fazia o three recompilar tudo) */
  private velho: THREE.Group | null = null

  constructor(grade: Grade) { this.grade = grade; this.raiz.add(this.grupo, this.icones, this.escombro) }

  /** monte e escombro: so refeitos quando cai predio novo (a versao das estruturas muda toda hora) */
  private escombro = new THREE.Group()
  private chaveEscombro = ''
  private montarEscombros(s: EstruturasSnapshot): void {
    const chave = (s.desabados?.length ?? 0) + ':' + (s.escombros?.length ?? 0)
    if (chave === this.chaveEscombro) return
    this.chaveEscombro = chave
    descartar(this.escombro)
    this.escombro.clear()
    const g = this.grade
    // predio desabado: monte baixo no lugar (o predio em si e cortado rente em render/predios)
    for (const b of s.desabados ?? []) {
      const p = g.predios[b]
      const forma = new THREE.Shape()
      for (let k = 0; k < p.pts.length; k += 2) k ? forma.lineTo(p.pts[k], p.pts[k + 1]) : forma.moveTo(p.pts[k], p.pts[k + 1])
      const geo = new THREE.ExtrudeGeometry(forma, { depth: Math.min(5, 1.2 + p.andares * 0.35), bevelEnabled: true, bevelThickness: 1.2, bevelSize: 1.5, bevelSegments: 1 })
      geo.rotateX(-Math.PI / 2)
      this.escombro.add(new THREE.Mesh(geo, matEscombro()))
    }
    // escombro na rua e por cima do monte: blocos de concreto tortos por celula (forma fixa pelo indice)
    const sobre: number[] = [], alto: number[] = []
    for (const b of s.desabados ?? []) {
      const p = g.predios[b], W = g.W
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
      for (let k = 0; k < p.pts.length; k += 2) { x0 = Math.min(x0, p.pts[k]); x1 = Math.max(x1, p.pts[k]); y0 = Math.min(y0, p.pts[k + 1]); y1 = Math.max(y1, p.pts[k + 1]) }
      const h = Math.min(5, 1.2 + p.andares * 0.35) + 1.2
      for (let cy = Math.floor(y0 / CEL); cy <= Math.floor(y1 / CEL); cy += 2) for (let cx = Math.floor(x0 / CEL); cx <= Math.floor(x1 / CEL); cx += 2) {
        const c = cy * W + cx
        if (c >= 0 && c < g.predio.length && g.predio[c] === b) { sobre.push(c); alto.push(h) }
      }
    }
    const pedras = (s.escombros ?? []).concat(sobre)
    if (pedras.length) {
      const nRua = s.escombros?.length ?? 0, n = pedras.length * 2
      const im = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.5, 0), matEscombro(), n)
      const mt = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3()
      pedras.forEach((c, k) => {
        const y0 = k < nRua ? 0 : alto[k - nRua]
        for (let j = 0; j < 2; j++) {
          const h = ((c * 2654435761 + j * 40503) >>> 0) / 4294967296
          e.set(h * 0.8, h * 6.28, (1 - h) * 0.7); q.setFromEuler(e)
          sc.set(CEL * (0.6 + h * 0.5), 0.8 + h * 1.6, CEL * (0.5 + (1 - h) * 0.5))
          v.set(g.centroX(c) + (h - 0.5) * CEL * 0.6, y0 + sc.y * 0.4, -(g.centroY(c) + (0.5 - h) * CEL * 0.6 * (j ? 1 : -1)))
          im.setMatrixAt(k * 2 + j, mt.compose(v, q, sc))
        }
      })
      im.instanceMatrix.needsUpdate = true
      this.escombro.add(im)
    }
  }

  atualizar(s: EstruturasSnapshot): void {
    this.raiz.remove(this.grupo)
    if (this.velho) descartar(this.velho)
    this.velho = this.grupo
    this.grupo = new THREE.Group()
    this.raiz.add(this.grupo)
    const g = this.grade
    // zonas: mascara na grade (textura suave sobre o chao) + cortina de aura sobre o muro
    this.pintarZonas(s)
    this.montarMuros(s)
    // corredores: chevrons
    const pts: number[] = []
    for (const c of s.corredores) for (let k = 0; k + 3 < c.pts.length; k += 2) {
      const ax = c.pts[k], ay = c.pts[k + 1], bx = c.pts[k + 2], by = c.pts[k + 3]
      const l = Math.hypot(bx - ax, by - ay)
      if (l < 1) continue
      const ux = (bx - ax) / l, uy = (by - ay) / l
      for (let d = 4; d < l; d += 9) {
        const px = ax + ux * d, py = ay + uy * d
        const lx = -uy * 2.2, ly = ux * 2.2
        pts.push(px - ux * 2 + lx, 0.4, -(py - uy * 2 + ly), px, 0.4, -py, px, 0.4, -py, px - ux * 2 - lx, 0.4, -(py - uy * 2 - ly))
      }
    }
    if (pts.length) {
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
      this.grupo.add(new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0x00e5ff })))
    }
    // holds
    for (const h of s.holds) {
      const a = anel(h.rExt, 0x00e5ff, 0.5), b = anel(h.rInt, 0x00e5ff, 1)
      a.position.set(h.x, 0.5, -h.y); b.position.set(h.x, 0.5, -h.y)
      this.grupo.add(a, b)
    }
    // focos
    this.focos = []
    for (const f of s.focos) {
      if (f.oculto && this.visaoTime !== 1) continue
      const r = anel(14, AMBAR, 1)
      r.position.set(f.x, 0.6, -f.y)
      this.grupo.add(r); this.focos.push(r)
    }
    for (const mk of s.marcas) {
      const r = anel(10, AMBAR, 1)
      r.position.set(mk.x, 0.6, -mk.y)
      this.grupo.add(r); this.focos.push(r)
    }
    // nevoa da horda: disco cinza-esverdeado (todos veem a nevoa; o exercito nao ve quem esta nela)
    for (const nv of s.nevoas ?? []) {
      const d = disco(nv.r, 40, 0x8a9a86, 0.42)
      d.position.set(nv.x, 2.5, -nv.y); d.renderOrder = 4
      const r = anel(nv.r, 0xb8c8b0, 0.8, 40); r.position.set(nv.x, 2.6, -nv.y)
      this.grupo.add(d, r)
    }
    // ninho da horda: teto roxo com anel
    for (const n of s.ninhos ?? []) {
      const p = g.predios[n.predio], r = Math.max(4, Math.min(24, Math.sqrt(p.area) * 0.32))
      const d = disco(r, 32, AMBAR_ESC, 0.85)
      d.position.set(p.cx, p.andares * PE_DIREITO + 0.3, -p.cy); d.renderOrder = 3
      const a = anel(r * 1.25, AMBAR, 1, 32); a.position.set(p.cx, p.andares * PE_DIREITO + 0.35, -p.cy)
      this.grupo.add(d, a)
    }
    // colonias da horda: teto com hexagono na cor do tipo (corredor laranja, estalador verde-musgo,
    // baiacu vinho) e anel pontilhado; a filha da Expansao tem anel mais fino. A de estaladores
    // escondida so aparece para a horda.
    for (const c of s.colonias ?? []) {
      if (!c.vista && this.visaoTime !== 1) continue
      const p = g.predios[c.predio], r = Math.max(4, Math.min(24, Math.sqrt(p.area) * 0.3)), cor = COR_COLONIA[c.tipo] ?? AMBAR
      const h = p.andares * PE_DIREITO
      const d = disco(r, 6, cor, c.vista ? 0.8 : 0.5)
      d.position.set(p.cx, h + 0.3, -p.cy); d.renderOrder = 3
      const a = anel(r * (c.filha ? 1.12 : 1.3), cor, c.filha ? 0.6 : 1, 6); a.position.set(p.cx, h + 0.35, -p.cy)
      const b = anel(r * 0.45, 0x14060c, 0.9, 6); b.position.set(p.cx, h + 0.4, -p.cy)
      this.grupo.add(d, a, b)
      // nivel da colonia: um anel a mais por nivel acima do 1
      for (let n = 1; n < (c.nivel ?? 1); n++) { const k = anel(r * (1.3 + 0.18 * n), cor, 0.7, 6); k.position.set(p.cx, h + 0.35, -p.cy); this.grupo.add(k) }
    }
    // armadilhas da horda: casulo (cupula roxa), bolsa (bola amarelo-esverdeada), bile (poca verde).
    // Casulo e bolsa escondidos so aparecem para a horda (apagados); a bile todos veem.
    for (const a of s.armadilhasH ?? []) {
      if (!a.vista && this.visaoTime !== 1) continue
      const op = a.vista ? 0.95 : 0.55
      if (a.tipo === 2) {
        const d = disco(12, 28, AMBAR_ESC, 0.5)
        d.position.set(a.x, 0.32, -a.y); d.renderOrder = 4
        const r = anel(12, AMBAR, 0.9, 28); r.position.set(a.x, 0.36, -a.y)
        this.grupo.add(d, r)
      } else {
        const casulo = a.tipo === 0
        const geo = casulo ? new THREE.SphereGeometry(1.8, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2) : new THREE.SphereGeometry(1.1, 10, 8).translate(0, 1.1, 0)
        const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: casulo ? AMBAR_ESC : AMBAR, transparent: true, opacity: op }))
        mesh.position.set(a.x, 0, -a.y)
        const r = anel(casulo ? 8 : 3, casulo ? AMBAR : VERMELHO, a.vista ? 0.8 : 0.4, 20); r.position.set(a.x, 0.35, -a.y)
        this.grupo.add(mesh, r)
      }
    }
    // guarnicoes: icone da classe acima do predio (tamanho fixo na tela; camada alternavel)
    this.icones.clear()
    for (const gu of s.guarnicoes) {
      if (!gu.ativa || gu.predio < 0) continue
      const p = g.predios[gu.predio]
      const sp = new THREE.Sprite(materialIcone(gu.tipo, CORES_DONO[gu.dono] ?? 0xffffff, gu.nivel))
      // um terco do caminho do centro ao posto: varios postos no teto nao se empilham e o icone nao tampa o modelo
      const ix = Number.isFinite(gu.bx) ? p.cx + (gu.bx - p.cx) * 0.35 : p.cx, iy = Number.isFinite(gu.by) ? p.cy + (gu.by - p.cy) * 0.35 : p.cy
      sp.position.set(ix, p.andares * PE_DIREITO + 11, -iy)
      sp.scale.set(0.045, 0.045, 1)
      this.icones.add(sp)
    }
    // predios especiais: teto pintado (cruz / estrela) e icone acima
    for (const e of s.especiais ?? []) {
      const p = g.predios[e.predio], r = Math.max(4, Math.min(24, Math.sqrt(p.area) * 0.32))
      const d = new THREE.Mesh(new THREE.CircleGeometry(r, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: texturaTeto(20 + e.tipo), transparent: true, depthWrite: false }))
      d.position.set(p.cx, p.andares * PE_DIREITO + 0.25, -p.cy)
      d.renderOrder = 3
      this.grupo.add(d)
      const sp = new THREE.Sprite(materialIcone(20 + e.tipo, CORES_DONO[e.dono] ?? 0xffffff, 0))
      sp.position.set(p.cx, p.andares * PE_DIREITO + 14, -p.cy)
      sp.scale.set(0.05, 0.05, 1)
      this.icones.add(sp)
    }
    // armadilha e segredo do exercito: a horda nao ve minas nem C4
    const armadilhas = this.visaoTime === 1 ? [] : s.armadilhas
    for (const a of armadilhas) {
      const sp = new THREE.Sprite(materialIcone(10 + a.tipo, CORES_DONO[a.dono] ?? 0xffffff, 0))
      sp.position.set(a.x, 5, -a.y)
      sp.scale.set(0.034, 0.034, 1)
      this.icones.add(sp)
    }
    // armadilhas no chao
    for (const a of armadilhas) {
      if (a.tipo === 0) { // espinhos: disco escuro com anel
        const d = disco(a.raio, 24, 0x3a2a1a, 0.75)
        d.position.set(a.x, 0.3, -a.y)
        const r = anel(a.raio, 0xd08a3a, 0.9, 24); r.position.set(a.x, 0.35, -a.y)
        this.grupo.add(d, r)
      } else if (a.tipo === 1) { // minas: pontos vermelhos + anel tracejado
        const r = anel(a.raio, 0xff4d4d, 0.5, 32); r.position.set(a.x, 0.35, -a.y)
        this.grupo.add(r)
        for (const c of a.minas) {
          const m = new THREE.Mesh(MINA_GEO, MAT_MINA)
          m.position.set(g.centroX(c), 0.4, -g.centroY(c))
          this.grupo.add(m)
        }
      } else if (a.tipo === 2) { // C4: caixa vermelha que pisca
        const m = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1, 1.6).translate(0, 0.5, 0), MAT_C4)
        m.position.set(a.x, 0, -a.y)
        this.grupo.add(m)
      } else if (a.tipo === 3) { // holofote: poste
        const m = new THREE.Mesh(GEO_POSTE, MAT_POSTE)
        m.position.set(a.x, 0, -a.y)
        this.grupo.add(m)
      }
    }
    // luzes (holofote e sinalizador): circulo aditivo no chao, forte a noite
    // um InstancedMesh para todas (uma chamada de desenho); o clarao do sinalizador no ceu, outro
    if (s.luzes.length) {
      const n = s.luzes.length, mt = new THREE.Matrix4()
      const im = new THREE.InstancedMesh(GEO_LUZ, MAT_LUZ, n)
      let nc = 0
      for (let k = 0; k < n; k++) {
        const l = s.luzes[k]
        im.setMatrixAt(k, mt.makeScale(l.r, 1, l.r).setPosition(l.x, 0.5, -l.y))
        im.setColorAt(k, this.cor.set(l.ceu ? 0xffd9a0 : 0xe8f2ff))
        if (l.ceu) nc++
      }
      im.renderOrder = 4
      im.frustumCulled = false
      this.grupo.add(im)
      MAT_LUZ.uniforms.uForca.value = 0.12 + 0.6 * (1 - this.luzAgora)
      if (nc) {
        const cl = new THREE.InstancedMesh(GEO_CLARAO, MAT_CLARAO, nc)
        let j = 0
        for (const l of s.luzes) if (l.ceu) cl.setMatrixAt(j++, mt.makeTranslation(l.x, 60, -l.y))
        cl.frustumCulled = false
        this.grupo.add(cl)
      }
    }
    // pontes caidas: agua por cima do chao pintado
    if (s.pontesCaidas.length) {
      // o traco pintado da ponte e mais largo que as celulas dela (meio-fio, calcada): cobre 2x a celula
      // com bordas suaves no tom da agua rasa do canal, senao sobram listras de asfalto
      const geo = new THREE.CircleGeometry(CEL * 1.55, 12).rotateX(-Math.PI / 2)
      const im = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: 0x2f6a76 }), s.pontesCaidas.length)
      const mt = new THREE.Matrix4()
      s.pontesCaidas.forEach((c, k) => { mt.makeTranslation(g.centroX(c), 0.2, -g.centroY(c)); im.setMatrixAt(k, mt) })
      im.instanceMatrix.needsUpdate = true
      this.grupo.add(im)
    }
    this.montarEscombros(s)
    // linha de fogo do incendiario: placas laranja aditivas por celula (tremem em pulsar)
    if (s.fogo?.length) {
      const im = new THREE.InstancedMesh(new THREE.PlaneGeometry(CEL * 1.15, CEL * 1.15).rotateX(-Math.PI / 2), MAT_FOGO, s.fogo.length)
      const mt = new THREE.Matrix4()
      s.fogo.forEach((c, k) => { mt.makeTranslation(g.centroX(c), 0.5 + (c % 3) * 0.05, -g.centroY(c)); im.setMatrixAt(k, mt) })
      im.instanceMatrix.needsUpdate = true
      im.renderOrder = 5
      this.grupo.add(im)
      const chamas = new THREE.InstancedMesh(new THREE.ConeGeometry(0.9, 3.2, 5).translate(0, 1.6, 0), MAT_CHAMA, s.fogo.length)
      s.fogo.forEach((c, k) => { const h = 0.6 + ((c * 2654435761) >>> 28) / 16; mt.makeScale(h, h * 1.4, h).setPosition(g.centroX(c) + ((c & 3) - 1.5) * 0.5, 0.4, -g.centroY(c)); chamas.setMatrixAt(k, mt) })
      chamas.instanceMatrix.needsUpdate = true
      this.grupo.add(chamas)
    }
    // navios de apoio na agua
    for (const nv of s.navios ?? []) {
      const m = new THREE.Mesh(geoNavio(), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }))
      const faixa = new THREE.Mesh(new THREE.BoxGeometry(18, 0.3, 1), new THREE.MeshBasicMaterial({ color: CORES_DONO[nv.dono] ?? 0xffffff }))
      faixa.position.set(-1, 2.1, 0)
      m.add(faixa)
      m.position.set(nv.x, 0.3, -nv.y)
      m.rotation.y = rumoNavio(g, nv.x, nv.y) // +x do modelo vira (cos, sin) no plano do mapa (y do mapa = -z)
      this.grupo.add(m)
    }
    // barricadas de porta (altura acompanha o HP a cada quadro)
    this.barricadas.clear()
    for (let k = 0; k < s.portas.length; k += 2) {
      const p = g.predios[s.portas[k]]
      for (const c of p.portas) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(3, 1, 3).translate(0, 0.5, 0), new THREE.MeshLambertMaterial({ color: 0xff9a3a, emissive: 0x6a2a00 }))
        m.position.set(g.centroX(c), 0, -g.centroY(c))
        m.scale.y = 3
        this.grupo.add(m)
        const l = this.barricadas.get(s.portas[k]) ?? []
        l.push(m); this.barricadas.set(s.portas[k], l)
      }
    }
  }

  /** mascara das zonas: uma textura do tamanho da grade sobre o chao, borrada pelo filtro linear */
  private pintarZonas(s: EstruturasSnapshot): void {
    const g = this.grade
    if (!this.mascara) {
      const dados = new Uint8Array(g.W * g.H * 4)
      this.mascara = new THREE.DataTexture(dados, g.W, g.H, THREE.RGBAFormat)
      this.mascara.magFilter = THREE.LinearFilter; this.mascara.minFilter = THREE.LinearFilter
      this.mascara.flipY = false
      const geo = new THREE.PlaneGeometry(g.W * CEL, g.H * CEL).rotateX(-Math.PI / 2).translate((g.W * CEL) / 2, 0.25, -(g.H * CEL) / 2)
      // uv: (0,0) no canto sudoeste = celula 0
      this.planoZona = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: this.mascara, transparent: true, depthWrite: false }))
      this.planoZona.renderOrder = 1
      this.raiz.add(this.planoZona)
    }
    const d = this.mascara.image.data as Uint8Array
    d.fill(0)
    for (const z of s.zonas) {
      const cor = this.cor.set(CORES_AURA[z.dono] ?? 0x4aa3ff)
      const r = Math.round(cor.r * 255), gg = Math.round(cor.g * 255), b = Math.round(cor.b * 255), a = z.rompida ? 50 : 105
      for (const c of z.celulas) { d[c * 4] = r; d[c * 4 + 1] = gg; d[c * 4 + 2] = b; d[c * 4 + 3] = a }
    }
    this.mascara.needsUpdate = true
  }

  /** barricadas de porta: [predio, hp, ...] */
  portas(l: number[], max: number): void {
    const vivos = new Set<number>()
    for (let k = 0; k < l.length; k += 2) {
      vivos.add(l[k])
      for (const m of this.barricadas.get(l[k]) ?? []) { m.visible = true; m.scale.y = 0.4 + 2.8 * (l[k + 1] / max) }
    }
    for (const [p, ms] of this.barricadas) if (!vivos.has(p)) for (const m of ms) m.visible = false
  }

  /**
   * Muros como linha continua: uma fita extrudada pelo poligono da zona (fechada) e pelo traco de
   * cada muro avulso, com junta em angulo nas quinas. Cada pedaco (~1 celula) mostra o segmento do
   * nucleo mais perto (vida = cor e altura); portao e um trecho baixo verde-agua entre dois pilares.
   */
  private montarMuros(s: EstruturasSnapshot): void {
    const g = this.grade, W = g.W
    const celSeg = new Map<number, number>()
    s.segmentos.forEach((sg, si) => { for (const c of sg.celulas) celSeg.set(c, si) })
    const tracos = [
      ...s.zonas.map((z) => ({ pts: z.pts, fechado: true, dono: z.dono, zona: true })),
      ...(s.tracos ?? []).map((w) => ({ pts: w.pts, fechado: false, dono: w.dono, zona: false })),
    ]
    const ped: number[] = [], seg: number[] = [], portao: number[] = [], zona: number[] = [], dono: number[] = []
    for (const t of tracos) {
      const p = pedacos(t.pts, t.fechado, MURO.larg / 2)
      for (let k = 0; k < p.length; k += 8) {
        // segmento do nucleo: a celula de muro mais perto do meio do pedaco (raio de 2 celulas)
        const mx = (p[k] + p[k + 2]) / 2, my = (p[k + 1] + p[k + 3]) / 2
        const c0 = g.cel(mx, my), x0 = c0 % W, y0 = (c0 - x0) / W
        let si = -1, dm = 1e9
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
          const v = celSeg.get((y0 + dy) * W + x0 + dx)
          if (v === undefined) continue
          const d = dx * dx + dy * dy
          if (d < dm) { dm = d; si = v }
        }
        // pedaco sem celula de muro por perto (predio no caminho, gramado do muro avulso): nao barra, nao desenha
        if (si < 0) continue
        for (let q = 0; q < 8; q++) ped.push(p[k + q])
        seg.push(si); portao.push(si >= 0 && s.segmentos[si].portao ? 1 : 0); zona.push(t.zona ? 1 : 0); dono.push(t.dono)
      }
    }
    const n = seg.length
    this.pedSeg = Int32Array.from(seg); this.pedPortao = Uint8Array.from(portao); this.pedZona = Uint8Array.from(zona)
    this.pedV = new Float32Array(n).fill(-1)
    this.fita = null; this.cortina = null
    if (!n) return
    // fita: 8 vertices por pedaco (base e topo dos dois lados das duas pontas), 5 faces (lados, topo, pontas)
    const pos = new Float32Array(n * 8 * 3), cor = new Float32Array(n * 8 * 3), idx: number[] = []
    // cortina: 4 vertices por pedaco no eixo do muro
    const cpos = new Float32Array(n * 4 * 3), ch = new Float32Array(n * 4), ccor = new Float32Array(n * 4 * 3), cidx: number[] = []
    for (let k = 0; k < n; k++) {
      const o = k * 8, ax = ped[o], ay = ped[o + 1], bx = ped[o + 2], by = ped[o + 3], lax = ped[o + 4], lay = ped[o + 5], lbx = ped[o + 6], lby = ped[o + 7]
      const cantos = [[ax + lax, ay + lay], [ax - lax, ay - lay], [bx + lbx, by + lby], [bx - lbx, by - lby]]
      for (let q = 0; q < 4; q++) {
        const [x, y] = cantos[q]
        pos.set([x, 0, -y], (o + q) * 3) // base: 0..3
        pos.set([x, MURO.alt, -y], (o + 4 + q) * 3) // topo: 4..7
      }
      // 0 aE, 1 aD, 2 bE, 3 bD (+4 no topo)
      const f = (a: number, b: number, c: number, d: number) => idx.push(o + a, o + b, o + c, o + a, o + c, o + d)
      f(0, 2, 6, 4); f(3, 1, 5, 7); f(4, 6, 7, 5)
      // tampa so na ponta solta (entre pedacos seguidos a tampa brigava no z e listrava o muro)
      const colaAntes = k > 0 && Math.abs(ped[o - 6] - ax) < 0.01 && Math.abs(ped[o - 5] - ay) < 0.01
      const colaDepois = k < n - 1 && Math.abs(ped[o + 8] - bx) < 0.01 && Math.abs(ped[o + 9] - by) < 0.01
      if (!colaAntes) f(1, 0, 4, 5)
      if (!colaDepois) f(2, 3, 7, 6)
      const v = k * 4, hC = this.pedZona[k] ? (this.pedPortao[k] ? MURO.cortinaPortao : MURO.cortina) : 0.001
      cpos.set([ax, 0, -ay, bx, 0, -by, bx, hC, -by, ax, hC, -ay], v * 3)
      ch.set([0, 0, 1, 1], v)
      cidx.push(v, v + 1, v + 2, v, v + 2, v + 3)
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    geo.setAttribute('color', new THREE.BufferAttribute(cor, 3))
    geo.setIndex(idx)
    geo.computeBoundingSphere()
    this.fita = new THREE.Mesh(geo, MAT_MURO)
    const cgeo = new THREE.BufferGeometry()
    cgeo.setAttribute('position', new THREE.BufferAttribute(cpos, 3))
    cgeo.setAttribute('aH', new THREE.BufferAttribute(ch, 1))
    cgeo.setAttribute('aCor', new THREE.BufferAttribute(ccor, 3))
    cgeo.setIndex(cidx)
    this.cortina = new THREE.Mesh(cgeo, MAT_CORTINA)
    this.cortina.frustumCulled = false
    this.cortina.renderOrder = 5
    this.grupo.add(this.fita, this.cortina)
    // pilares do portao: nas pontas de cada trecho seguido de portao
    const pil: number[] = []
    for (let k = 0; k < n; k++) {
      if (!this.pedPortao[k]) continue
      const o = k * 8
      if (k === 0 || !this.pedPortao[k - 1]) pil.push(ped[o], ped[o + 1])
      if (k === n - 1 || !this.pedPortao[k + 1]) pil.push(ped[o + 2], ped[o + 3])
    }
    if (pil.length) {
      const im = new THREE.InstancedMesh(new THREE.BoxGeometry(2.4, 4.4, 2.4).translate(0, 2.2, 0), new THREE.MeshLambertMaterial({ color: 0x6f7b84 }), pil.length / 2)
      const mt = new THREE.Matrix4()
      for (let k = 0; k < pil.length; k += 2) { mt.makeTranslation(pil[k], 0, -pil[k + 1]); im.setMatrixAt(k / 2, mt) }
      im.instanceMatrix.needsUpdate = true
      this.grupo.add(im)
    }
    this.donoPed = Uint8Array.from(dono)
  }
  private donoPed: Uint8Array = new Uint8Array(0)

  /** hp dos muros por quadro: o pedaco escurece, avermelha e baixa antes de romper (so os que mudaram) */
  hp(segHp: number[]): void {
    const fita = this.fita
    if (!fita) return
    const pos = fita.geometry.getAttribute('position') as THREE.BufferAttribute, cor = fita.geometry.getAttribute('color') as THREE.BufferAttribute
    const cc = this.cortina!.geometry.getAttribute('aCor') as THREE.BufferAttribute
    const P = pos.array as Float32Array, C = cor.array as Float32Array, CC = cc.array as Float32Array
    let mudou = false
    for (let k = 0; k < this.pedSeg.length; k++) {
      const si = this.pedSeg[k]
      const v = si < 0 ? 1 : (segHp[si] ?? 0) / 100
      if (v === this.pedV[k]) continue
      this.pedV[k] = v; mudou = true
      const portao = this.pedPortao[k] === 1
      if (v <= 0) this.cor.setRGB(0.1, 0.1, 0.1)
      else if (portao) this.cor.setRGB(0.24 * v + 0.6 * (1 - v), 0.84 * v + 0.1 * (1 - v), 0.77 * v + 0.1 * (1 - v))
      else if (!this.pedZona[k]) this.cor.set(CORES_DONO[this.donoPed[k]] ?? 0xdfe7ee).lerp(this.vermelho, 1 - v)
      else this.cor.setRGB(0.35 + 0.5 * (1 - v), 0.45 * v + 0.1, 0.6 * v + 0.1)
      const h = v <= 0 ? 0.25 : (portao ? MURO.altPortao : MURO.alt) * (0.45 + 0.55 * v)
      for (let q = 0; q < 8; q++) { const i = (k * 8 + q) * 3; C[i] = this.cor.r; C[i + 1] = this.cor.g; C[i + 2] = this.cor.b }
      for (let q = 4; q < 8; q++) P[(k * 8 + q) * 3 + 1] = h
      // cortina: apaga onde o muro caiu e avermelha onde esta cedendo
      if (v <= 0) this.cor.setRGB(0, 0, 0)
      else if (portao) this.cor.setRGB(0.24, 0.84, 0.77)
      else this.cor.set(CORES_AURA[this.donoPed[k]] ?? 0x3d8bff).lerp(this.vermelho, 1 - v)
      for (let q = 0; q < 4; q++) { const i = (k * 4 + q) * 3; CC[i] = this.cor.r; CC[i + 1] = this.cor.g; CC[i + 2] = this.cor.b }
    }
    if (mudou) { pos.needsUpdate = true; cor.needsUpdate = true; cc.needsUpdate = true }
  }
  private vermelho = new THREE.Color(0xff3020)

  /** noite (0) a dia (1): as luzes do chao acendem */
  private luzAgora = 1
  noite(luz: number): void {
    this.luzAgora = luz
    MAT_LUZ.uniforms.uForca.value = 0.12 + 0.6 * (1 - luz)
  }

  pulsar(t: number): void {
    MAT_C4.color.setRGB(0.6 + 0.4 * (Math.sin(t * 6) > 0 ? 1 : 0), 0.08, 0.08)
    MAT_AURA.uniforms.uT.value = t
    MAT_FOGO.opacity = 0.55 + 0.25 * Math.sin(t * 13) * Math.sin(t * 7.3)
    MAT_CHAMA.color.setRGB(1, 0.45 + 0.2 * Math.sin(t * 11), 0.1)
    const s = 1 + 0.15 * Math.sin(t * 4)
    // laco indexado: roda todo quadro (for...of cria iterador)
    for (let k = 0; k < this.focos.length; k++) { const f = this.focos[k], r = (f.userData.raio as number) ?? 1; f.scale.set(r * s, 1, r * s) }
  }
}
