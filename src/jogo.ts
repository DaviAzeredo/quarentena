import * as THREE from 'three'
import { Grade } from './nucleo/grade.ts'
import type { MapaCompacto } from './nucleo/mapa.ts'
import type { ConfigPartida } from './nucleo/mundo.ts'
import type { EstruturasSnapshot, Hud } from './nucleo/sim.ts'
import { CEL } from './nucleo/constantes.ts'
import type { DoWorker, ParaWorker, Quadro } from './protocolo.ts'
import { Cena } from './render/cena.ts'
import { criarChao } from './render/chao.ts'
import { Predios } from './render/predios.ts'
import { Pontos } from './render/pontos.ts'
import { Estruturas } from './render/estruturas.ts'
import { Efeitos } from './render/efeitos.ts'
import { ligarGestos } from './entrada/gestos.ts'
import type { Lote } from './rede/driver.ts'

export type Saida = (k: string, a: number[]) => void

/** Liga worker, render e entrada. A rede fica fora: o Jogo so recebe lotes e manda comandos. */
export class Jogo {
  readonly cena: Cena
  readonly grade: Grade
  readonly predios: Predios
  readonly pontos = new Pontos()
  readonly estruturas: Estruturas
  readonly efeitos = new Efeitos()
  readonly previa = new THREE.Group()
  private worker: Worker
  hud: Hud | null = null
  snapshot: EstruturasSnapshot | null = null
  tickProcessado = 0
  msPasso = 0
  fps = 0
  private tQuadro = 0
  private intervaloQuadro = 100
  private rodando = true
  aoQuadro: (q: Quadro) => void = () => {}
  aoPronto: () => void = () => {}
  aoErro: (m: string) => void = () => {}
  /** chamados pela UI */
  toque: (x: number, y: number) => void = () => {}
  longo: (x: number, y: number) => void = () => {}
  desenhaInicio: ((x: number, y: number) => boolean) | null = null
  desenhaMove: (x: number, y: number) => void = () => {}
  desenhaFim: (x: number, y: number) => void = () => {}
  readonly meuTime: number

  constructor(canvas: HTMLCanvasElement, readonlyMapa: MapaCompacto, cfg: ConfigPartida, meuIndice: number) {
    const mapa = readonlyMapa
    this.meuTime = cfg.jogadores[meuIndice]?.time ?? 0
    this.cena = new Cena(canvas)
    this.grade = new Grade(mapa)
    this.cena.limites = { x0: 0, y0: 0, x1: mapa.largura, y1: mapa.altura }
    this.cena.alvoX = mapa.largura / 2; this.cena.alvoY = mapa.altura / 2
    this.cena.dist = Math.max(mapa.largura, mapa.altura) * 0.9
    this.cena.scene.add(criarChao(mapa, this.grade, this.cena.ehCelular))
    this.predios = new Predios(this.grade)
    this.cena.scene.add(this.predios.raiz)
    this.estruturas = new Estruturas(this.grade)
    this.estruturas.visaoTime = this.meuTime
    this.cena.scene.add(this.estruturas.raiz, this.pontos.obj, this.efeitos.raiz, this.previa)

    this.worker = new Worker(new URL('./worker/simWorker.ts', import.meta.url), { type: 'module' })
    this.worker.onmessage = (ev: MessageEvent<DoWorker>) => this.mensagem(ev.data)
    this.worker.onerror = (ev) => this.aoErro(String(ev.message))
    this.postar({ tipo: 'iniciar', mapa, cfg })

    ligarGestos(canvas, {
      mover: (dx, dy) => {
        const k = this.cena.metrosPorPixel()
        const c = Math.cos(this.cena.giro), s = Math.sin(this.cena.giro)
        this.cena.alvoX -= (dx * c - dy * s) * k * (1 / Math.max(0.35, Math.cos(this.cena.inclinacao) ** 0.5))
        this.cena.alvoY += (dy * c + dx * s) * k
      },
      zoom: (f, px, py) => {
        const antes = this.cena.telaParaMundo(px, py)
        this.cena.dist *= f
        this.cena.atualizarCamera()
        const depois = this.cena.telaParaMundo(px, py)
        if (antes && depois) { this.cena.alvoX += antes[0] - depois[0]; this.cena.alvoY += antes[1] - depois[1] }
      },
      inclinar: (d) => { this.cena.inclinacao += d * 0.006 },
      toque: (px, py) => { const p = this.cena.telaParaMundo(px, py); if (p) this.toque(p[0], p[1]) },
      longo: (px, py) => { const p = this.cena.telaParaMundo(px, py); if (p) this.longo(p[0], p[1]) },
      desenhaInicio: (px, py) => { const p = this.cena.telaParaMundo(px, py); return !!(p && this.desenhaInicio && this.desenhaInicio(p[0], p[1])) },
      desenhaMove: (px, py) => { const p = this.cena.telaParaMundo(px, py); if (p) this.desenhaMove(p[0], p[1]) },
      desenhaFim: (px, py) => { const p = this.cena.telaParaMundo(px, py); if (p) this.desenhaFim(p[0], p[1]) },
    })

    let tAnt = performance.now(), nf = 0, tf = tAnt
    const laco = () => {
      if (!this.rodando) return
      const agora = performance.now()
      const dt = Math.min(0.1, (agora - tAnt) / 1000)
      tAnt = agora
      nf++
      if (agora - tf > 1000) { this.fps = (nf * 1000) / (agora - tf); nf = 0; tf = agora }
      this.cena.atualizarCamera()
      const esc = this.cena.escalaPixel()
      const t = Math.min(1, (agora - this.tQuadro) / this.intervaloQuadro)
      this.pontos.interpolar(t, esc)
      this.efeitos.animar(dt, esc)
      this.estruturas.pulsar(agora / 1000)
      this.cena.desenhar()
    }
    this.cena.renderer.setAnimationLoop(laco)
  }

  private postar(m: ParaWorker): void { this.worker.postMessage(m) }

  lote(l: Lote): void { this.postar({ tipo: 'ticks', lote: [l] }) }

  private mensagem(d: DoWorker): void {
    if (d.tipo === 'erro') { this.aoErro(d.msg); return }
    if (d.tipo === 'pronto') { this.aoPronto(); return }
    const agora = performance.now()
    if (this.tQuadro) this.intervaloQuadro = Math.min(400, Math.max(40, this.intervaloQuadro * 0.8 + (agora - this.tQuadro) * 0.2))
    this.tQuadro = agora
    this.tickProcessado = d.tick
    this.msPasso = d.msPasso
    const meu = this.meuTime
    // exercito nao ve os focos escondidos; zumbis aparecem para todos durante o combate
    this.pontos.quadro(d.n, d.pos, d.cor)
    this.efeitos.eventos(d.eventos)
    this.efeitos.naves(d.aeronaves)
    if (d.estruturas) { this.snapshot = d.estruturas; this.estruturas.visaoTime = meu; this.estruturas.atualizar(d.estruturas) }
    this.estruturas.hp(d.hud.segHp)
    this.hud = d.hud
    this.aoQuadro(d)
  }

  /** predio sob o ponto do mundo (ou -1) */
  predioEm(x: number, y: number): number {
    const c = this.grade.cel(x, y)
    if (this.grade.predio[c] >= 0) return this.grade.predio[c]
    // toque perto da borda: procura vizinhos
    const cx = c % this.grade.W, cy = Math.floor(c / this.grade.W)
    for (let r = 1; r <= 2; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const nx = cx + dx, ny = cy + dy
      if (nx < 0 || ny < 0 || nx >= this.grade.W || ny >= this.grade.H) continue
      const p = this.grade.predio[ny * this.grade.W + nx]
      if (p >= 0) return p
    }
    return -1
  }

  /** previa de desenho (zona, corredor, bombardeio) */
  mostrarPrevia(pts: number[], fechada: boolean, cor = 0xffffff): void {
    this.limparPrevia()
    if (pts.length < 2) return
    const v: THREE.Vector3[] = []
    for (let k = 0; k < pts.length; k += 2) v.push(new THREE.Vector3(pts[k], 1.2, -pts[k + 1]))
    const geo = new THREE.BufferGeometry().setFromPoints(v)
    const mat = new THREE.LineBasicMaterial({ color: cor })
    this.previa.add(fechada ? new THREE.LineLoop(geo, mat) : new THREE.Line(geo, mat))
    for (const p of v) {
      const m = new THREE.Mesh(new THREE.CircleGeometry(2.2, 12).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: cor }))
      m.position.copy(p)
      this.previa.add(m)
    }
  }
  mostrarAnel(x: number, y: number, r: number, cor: number): void {
    const pts: THREE.Vector3[] = []
    for (let k = 0; k <= 48; k++) { const a = (k / 48) * Math.PI * 2; pts.push(new THREE.Vector3(x + Math.cos(a) * r, 1.2, -(y + Math.sin(a) * r))) }
    this.previa.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: cor })))
  }
  limparPrevia(): void {
    this.previa.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); (m.material as THREE.Material | undefined)?.dispose() })
    this.previa.clear()
  }

  centralizar(x: number, y: number, dist?: number): void { this.cena.alvoX = x; this.cena.alvoY = y; if (dist) this.cena.dist = dist }

  parar(): void { this.rodando = false; this.cena.renderer.setAnimationLoop(null); this.worker.terminate(); this.cena.renderer.dispose() }

  /** metros de celula: usado pela UI para previa de custo */
  get cel(): number { return CEL }
}
