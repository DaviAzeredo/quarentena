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

export const CORES_GUARNICAO = [0x6fa8ff, 0xff5d5d, 0xffa53d, 0xf2f25a]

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
  private segDaInst: number[] = []
  private ehPortao: boolean[] = []
  private focos: THREE.Object3D[] = []
  private cor = new THREE.Color()
  visaoTime = 0 // 0 exercito, 1 zumbi: focos escondidos so aparecem para o time zumbi
  private grade: Grade

  constructor(grade: Grade) { this.grade = grade; this.raiz.add(this.grupo) }

  atualizar(s: EstruturasSnapshot): void {
    this.raiz.remove(this.grupo)
    descartar(this.grupo)
    this.grupo = new THREE.Group()
    this.raiz.add(this.grupo)
    const g = this.grade
    // zonas
    for (const z of s.zonas) {
      const forma = new THREE.Shape()
      for (let k = 0; k < z.pts.length; k += 2) k ? forma.lineTo(z.pts[k], z.pts[k + 1]) : forma.moveTo(z.pts[k], z.pts[k + 1])
      const m = new THREE.Mesh(new THREE.ShapeGeometry(forma).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: CORES_DONO[z.dono] ?? 0xffffff, transparent: true, opacity: z.rompida ? 0.07 : 0.13, depthWrite: false }))
      m.position.y = 0.15
      this.grupo.add(m)
    }
    // muros: uma instancia por celula
    let n = 0
    for (const sg of s.segmentos) n += sg.celulas.length
    this.segDaInst = []; this.ehPortao = []
    if (n > 0) {
      const im = new THREE.InstancedMesh(new THREE.BoxGeometry(CEL, 1, CEL), new THREE.MeshLambertMaterial({ color: 0xffffff }), n)
      const mt = new THREE.Matrix4()
      let k = 0
      s.segmentos.forEach((sg, si) => {
        for (const c of sg.celulas) {
          const h = sg.portao ? 2.2 : 4.5
          mt.makeScale(1, h, 1).setPosition(g.centroX(c), h / 2, -g.centroY(c))
          im.setMatrixAt(k, mt)
          im.setColorAt(k, this.cor.set(sg.portao ? 0x3dd6c4 : CORES_DONO[s.zonas[sg.zona]?.dono ?? 0]))
          this.segDaInst.push(si); this.ehPortao.push(sg.portao)
          k++
        }
      })
      im.instanceMatrix.needsUpdate = true
      if (im.instanceColor) im.instanceColor.needsUpdate = true
      this.muros = im
      this.grupo.add(im)
    } else this.muros = null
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
    // guarnicoes: losango acima do andar
    const losango = new THREE.OctahedronGeometry(1.6)
    for (const gu of s.guarnicoes) {
      if (!gu.ativa) continue
      const p = g.predios[gu.predio]
      const m = new THREE.Mesh(losango, new THREE.MeshBasicMaterial({ color: CORES_GUARNICAO[gu.tipo] }))
      m.position.set(p.cx, Math.max(gu.andar, p.andares) * PE_DIREITO + 5, -p.cy)
      m.scale.y = 1.6
      const aro = anel(3, CORES_DONO[gu.dono] ?? 0xffffff, 1, 16)
      aro.position.set(p.cx, Math.max(gu.andar, p.andares) * PE_DIREITO + 2.5, -p.cy)
      this.grupo.add(m, aro)
    }
    // barricadas de porta
    for (let k = 0; k < s.portas.length; k += 2) {
      const p = g.predios[s.portas[k]]
      for (const c of p.portas) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2, 2.6), new THREE.MeshLambertMaterial({ color: 0xd9822b }))
        m.position.set(g.centroX(c), 1, -g.centroY(c))
        this.grupo.add(m)
      }
    }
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
    }
    if (im.instanceColor) im.instanceColor.needsUpdate = true
  }

  pulsar(t: number): void {
    const s = 1 + 0.15 * Math.sin(t * 4)
    for (const f of this.focos) f.scale.set(s, 1, s)
  }
}
