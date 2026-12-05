import * as THREE from 'three'
import type { Grade } from '../nucleo/grade.ts'
import type { EstruturasSnapshot } from '../nucleo/sim.ts'
import { CEL, PE_DIREITO } from '../nucleo/constantes.ts'
import { CORES_DONO } from './pontos.ts'

function descartar(raiz: THREE.Object3D): void {
  raiz.traverse((o) => {
    const m = o as THREE.Mesh
    if (m.geometry) m.geometry.dispose()
    const mat = m.material as THREE.Material | THREE.Material[] | undefined
    if (Array.isArray(mat)) mat.forEach((x) => x.dispose()); else mat?.dispose()
  })
}

/** cortina da zona segura: brilho que sobe do muro e some no alto (aditivo, sem ordenar) */
const MAT_AURA = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  uniforms: { uT: { value: 0 } },
  vertexShader: `varying float vH; varying vec3 vCor; uniform float uT;
    void main() { vH = position.y; vCor = instanceColor;
      gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`,
  fragmentShader: `varying float vH; varying vec3 vCor; uniform float uT;
    void main() { float a = pow(1.0 - vH, 1.6) * (0.85 + 0.15 * sin(uT * 2.0 + vH * 6.0));
      gl_FragColor = vec4(vCor * a, a); }`,
})
const CORES_AURA = [0x4aa3ff, 0xffd060, 0xff8a4a, 0xd070ff, 0x9fb4c8]

export const CORES_GUARNICAO = [0x6fa8ff, 0xff5d5d, 0xffa53d, 0xf2f25a]

const MINA_GEO = new THREE.CylinderGeometry(0.5, 0.5, 0.3, 8)
const MAT_MINA = new THREE.MeshBasicMaterial({ color: 0xff3b3b })
const MAT_C4 = new THREE.MeshBasicMaterial({ color: 0xff2020 })
const MAT_LUZ = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  uniforms: { uCor: { value: new THREE.Color(0xffffff) }, uForca: { value: 0.2 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `varying vec2 vUv; uniform vec3 uCor; uniform float uForca;
    void main(){ float r = length(vUv - 0.5) * 2.0; float a = (1.0 - smoothstep(0.55, 1.0, r)) * uForca; gl_FragColor = vec4(uCor * a, a); }`,
})

/**
 * icone de classe no estilo do mapa militar: disco oliva escuro com a borda do dono e o simbolo
 * desenhado em traco branco (infantaria = retangulo com X; sniper = mira; morteiro = seta com base;
 * torreta = cano duplo); nivel em pontinhos.
 */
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
  const m = new THREE.SpriteMaterial({ map: tex, sizeAttenuation: false, depthTest: false, transparent: true })
  cacheIcone.set(chave, m)
  return m
}

function anel(raio: number, cor: number, opac = 0.9, seg = 48): THREE.LineLoop {
  const pts: THREE.Vector3[] = []
  for (let k = 0; k < seg; k++) { const a = (k / seg) * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * raio, 0, Math.sin(a) * raio)) }
  return new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: cor, transparent: true, opacity: opac }))
}

/** muros, zonas, portoes, setas, holds, focos, guarnicoes, barricadas. Refeito quando a versao muda. */
export class Estruturas {
  readonly raiz = new THREE.Group()
  private grupo = new THREE.Group()
  private muros: THREE.InstancedMesh | null = null
  private aura: THREE.InstancedMesh | null = null
  private mascara: THREE.DataTexture | null = null
  private planoZona: THREE.Mesh | null = null
  private segDaInst: number[] = []
  private ehPortao: boolean[] = []
  private focos: THREE.Object3D[] = []
  private cor = new THREE.Color()
  visaoTime = 0 // 0 exercito, 1 zumbi: focos escondidos so aparecem para o time zumbi
  private grade: Grade
  private barricadas = new Map<number, THREE.Mesh[]>()
  /** icones de classe (camada alternavel) */
  readonly icones = new THREE.Group()
  private luzes: THREE.Mesh[] = []

  constructor(grade: Grade) { this.grade = grade; this.raiz.add(this.grupo, this.icones) }

  atualizar(s: EstruturasSnapshot): void {
    this.raiz.remove(this.grupo)
    descartar(this.grupo)
    this.grupo = new THREE.Group()
    this.raiz.add(this.grupo)
    const g = this.grade
    // zonas: mascara na grade (textura suave sobre o chao) + cortina de aura sobre o muro
    this.pintarZonas(s)
    let n = 0
    for (const sg of s.segmentos) n += sg.celulas.length
    this.segDaInst = []; this.ehPortao = []
    if (n > 0) {
      const im = new THREE.InstancedMesh(new THREE.BoxGeometry(CEL, 1, CEL), new THREE.MeshLambertMaterial({ color: 0xffffff }), n)
      const aura = new THREE.InstancedMesh(new THREE.BoxGeometry(CEL * 1.02, 1, CEL * 1.02).translate(0, 0.5, 0), MAT_AURA, n)
      const mt = new THREE.Matrix4()
      let k = 0
      s.segmentos.forEach((sg, si) => {
        const dono = s.zonas[sg.zona]?.dono ?? 0
        for (const c of sg.celulas) {
          const h = sg.portao ? 2.2 : 3.5
          mt.makeScale(1, h, 1).setPosition(g.centroX(c), h / 2, -g.centroY(c))
          im.setMatrixAt(k, mt)
          im.setColorAt(k, this.cor.set(sg.portao ? 0x3dd6c4 : CORES_DONO[dono]))
          // muro avulso (sem zona) nao ganha aura: aura azul e sinal de zona segura
          mt.makeScale(1.6, sg.zona < 0 ? 0.001 : sg.portao ? 14 : 34, 1.6).setPosition(g.centroX(c), 0, -g.centroY(c))
          aura.setMatrixAt(k, mt)
          aura.setColorAt(k, this.cor.set(sg.portao ? 0x3dd6c4 : CORES_AURA[dono] ?? 0x3d8bff))
          this.segDaInst.push(si); this.ehPortao.push(sg.portao)
          k++
        }
      })
      im.instanceMatrix.needsUpdate = true
      if (im.instanceColor) im.instanceColor.needsUpdate = true
      aura.instanceMatrix.needsUpdate = true
      if (aura.instanceColor) aura.instanceColor.needsUpdate = true
      aura.frustumCulled = false
      aura.renderOrder = 5
      this.muros = im; this.aura = aura
      this.grupo.add(im, aura)
    } else { this.muros = null; this.aura = null }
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
      this.grupo.add(new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0x7ee8ff })))
    }
    // holds
    for (const h of s.holds) {
      const a = anel(h.rExt, 0x8fd3ff, 0.5), b = anel(h.rInt, 0x8fd3ff, 1)
      a.position.set(h.x, 0.5, -h.y); b.position.set(h.x, 0.5, -h.y)
      this.grupo.add(a, b)
    }
    // focos
    this.focos = []
    for (const f of s.focos) {
      if (f.oculto && this.visaoTime !== 1) continue
      const r = anel(14, 0xff3355, 1)
      r.position.set(f.x, 0.6, -f.y)
      this.grupo.add(r); this.focos.push(r)
    }
    for (const mk of s.marcas) {
      const r = anel(10, 0xb84dff, 1)
      r.position.set(mk.x, 0.6, -mk.y)
      this.grupo.add(r); this.focos.push(r)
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
        const d = new THREE.Mesh(new THREE.CircleGeometry(a.raio, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x3a2a1a, transparent: true, opacity: 0.75, depthWrite: false }))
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
        const m = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.3, 7, 6).translate(0, 3.5, 0), new THREE.MeshLambertMaterial({ color: 0x9aa4ae }))
        m.position.set(a.x, 0, -a.y)
        this.grupo.add(m)
      }
    }
    // luzes (holofote e sinalizador): circulo aditivo no chao, forte a noite
    this.luzes = []
    for (const l of s.luzes) {
      const m = new THREE.Mesh(new THREE.CircleGeometry(l.r, 40).rotateX(-Math.PI / 2), MAT_LUZ.clone())
      m.position.set(l.x, 0.5, -l.y)
      ;(m.material as THREE.ShaderMaterial).uniforms.uCor.value.set(l.ceu ? 0xffd9a0 : 0xe8f2ff)
      ;(m.material as THREE.ShaderMaterial).uniforms.uForca.value = 0.12 + 0.6 * (1 - this.luzAgora)
      m.renderOrder = 4
      this.grupo.add(m); this.luzes.push(m)
      if (l.ceu) {
        const f = new THREE.Mesh(new THREE.SphereGeometry(1.4, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffe0b0 }))
        f.position.set(l.x, 60, -l.y)
        this.grupo.add(f)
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

  /** hp dos muros por quadro: muro escurece e avermelha antes de romper */
  hp(segHp: number[]): void {
    const im = this.muros
    if (!im) return
    for (let k = 0; k < this.segDaInst.length; k++) {
      const v = (segHp[this.segDaInst[k]] ?? 0) / 100
      if (this.ehPortao[k]) this.cor.setRGB(0.24 * v + 0.6 * (1 - v), 0.84 * v + 0.1 * (1 - v), 0.77 * v + 0.1 * (1 - v))
      else this.cor.setRGB(0.35 + 0.5 * (1 - v), 0.45 * v + 0.1, 0.6 * v + 0.1)
      if (v <= 0) this.cor.setRGB(0.1, 0.1, 0.1)
      im.setColorAt(k, this.cor)
      // aura apaga onde o muro caiu e avermelha onde esta cedendo
      if (this.aura) {
        if (v <= 0) this.cor.setRGB(0, 0, 0)
        else if (this.ehPortao[k]) this.cor.setRGB(0.24, 0.84, 0.77)
        else this.cor.setRGB(0.29 + 0.7 * (1 - v), 0.64 * v, 1 * v)
        this.aura.setColorAt(k, this.cor)
      }
    }
    if (im.instanceColor) im.instanceColor.needsUpdate = true
    if (this.aura?.instanceColor) this.aura.instanceColor.needsUpdate = true
  }

  /** noite (0) a dia (1): as luzes do chao acendem */
  private luzAgora = 1
  noite(luz: number): void {
    this.luzAgora = luz
    for (const l of this.luzes) (l.material as THREE.ShaderMaterial).uniforms.uForca.value = 0.12 + 0.6 * (1 - luz)
  }

  pulsar(t: number): void {
    MAT_C4.color.setRGB(0.6 + 0.4 * (Math.sin(t * 6) > 0 ? 1 : 0), 0.08, 0.08)
    MAT_AURA.uniforms.uT.value = t
    const s = 1 + 0.15 * Math.sin(t * 4)
    for (const f of this.focos) f.scale.set(s, 1, s)
  }
}
