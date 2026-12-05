import * as THREE from 'three'
import { Grade } from './nucleo/grade.ts'
import type { MapaCompacto } from './nucleo/mapa.ts'
import type { ConfigPartida } from './nucleo/mundo.ts'
import type { EstruturasSnapshot, Hud } from './nucleo/sim.ts'
import { CEL, DRONE, HP, LANTERNA, OCULTO_EXERCITO } from './nucleo/constantes.ts'
import type { DoWorker, ParaWorker, Quadro } from './protocolo.ts'
import { Cena, NEVOA_COR } from './render/cena.ts'
import { criarChao } from './render/chao.ts'
import { Predios } from './render/predios.ts'
import { Contexto } from './render/contexto.ts'
import { Postos } from './render/postos.ts'
import { CORES_DONO, Pontos } from './render/pontos.ts'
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
  private chao: THREE.Mesh
  private contexto: Contexto
  private ceu: THREE.Texture
  /** luz do dia mostrada (segue a do nucleo devagar): 1 dia, 0 noite */
  private luz = 1
  private luzAlvo = 1
  private corNoite = new THREE.Color()
  /** luzes da noite: [x, y, raio, ...] (lanternas da tropa, holofotes, sinalizadores, drones) */
  private luzesLista: number[] = []
  /** poca de luz das lanternas e drones no chao (holofote e sinalizador ficam nas Estruturas) */
  private pocas = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 28).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uForca: { value: 0 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position,1.0); }`,
    fragmentShader: `varying vec2 vUv; uniform float uForca; void main(){ float r = length(vUv - 0.5) * 2.0; float a = (1.0 - smoothstep(0.4, 1.0, r)) * uForca; gl_FragColor = vec4(vec3(1.0, 0.92, 0.75) * a, a); }`,
  }), 96)
  readonly pontos = new Pontos()
  readonly estruturas: Estruturas
  readonly efeitos = new Efeitos()
  readonly postos: Postos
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
    this.chao = criarChao(mapa, this.grade, this.cena.ehCelular)
    this.cena.scene.add(this.chao)
    this.contexto = new Contexto(mapa, this.cena.ehCelular)
    this.cena.scene.add(this.contexto.raiz)
    this.ceu = this.cena.scene.background as THREE.Texture
    this.predios = new Predios(this.grade)
    this.cena.scene.add(this.predios.raiz)
    this.estruturas = new Estruturas(this.grade)
    this.estruturas.visaoTime = this.meuTime
    this.cena.scene.add(this.estruturas.raiz, this.pontos.obj, this.pontos.brilho, this.efeitos.raiz, this.previa)
    this.postos = new Postos(this.grade)
    this.cena.scene.add(this.postos.raiz)
    this.pocas.frustumCulled = false
    this.pocas.renderOrder = 4
    this.pocas.count = 0
    this.cena.scene.add(this.pocas)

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
    // camera parada ha 250 ms = parou de mexer (sem depender do gesto: zoom de roda, centralizar...)
    const camAnt = new THREE.Vector3(), olho = new THREE.Vector3()
    let tMexeu = 0, nivelAnt = -1
    const q = this.cena.qualidade
    const laco = () => {
      if (!this.rodando) return
      const agora = performance.now()
      const dtMs = agora - tAnt
      const dt = Math.min(0.1, dtMs / 1000)
      tAnt = agora
      nf++
      if (agora - tf > 1000) { this.fps = (nf * 1000) / (agora - tf); nf = 0; tf = agora }
      q.registrar(dtMs)
      this.cena.atualizarCamera()
      olho.copy(this.cena.camera.position)
      const mexeu = olho.distanceToSquared(camAnt) > 0.01 || this.cena.camera.quaternion.w !== this.quatAnt
      this.quatAnt = this.cena.camera.quaternion.w
      camAnt.copy(olho)
      if (mexeu) tMexeu = agora
      q.mexer(agora - tMexeu < 250)
      this.cena.aplicarQualidade()
      // LOD pela distancia: so recalcula com a camera mexendo ou nivel novo
      if (mexeu || q.nivel !== nivelAnt) {
        nivelAnt = q.nivel
        this.predios.detalhe(olho, q.nivel)
        this.pontos.nivel(q.nivel)
      }
      const esc = this.cena.escalaPixel()
      const t = Math.min(1, (agora - this.tQuadro) / this.intervaloQuadro)
      this.pontos.interpolar(t, esc, this.cena.inclinacao, this.cena.renderer.getPixelRatio())
      this.efeitos.animar(dt, esc, this.cena.renderer.getPixelRatio())
      this.postos.animar(dt)
      this.estruturas.pulsar(agora / 1000)
      this.aplicarLuz(dt)
      this.pontos.luzes(1 - this.luz, this.meuTime === 1, this.luzesLista)
      this.cena.desenhar()
    }
    this.cena.renderer.setAnimationLoop(laco)
  }

  private quatAnt = 0

  /** dia e noite na tela: chao, neblina, ceu, predios e luzes do chao seguem a luz do nucleo */
  private aplicarLuz(dt: number): void {
    const antes = this.luz
    this.luz += (this.luzAlvo - this.luz) * Math.min(1, dt * 1.5)
    if (Math.abs(this.luz - antes) < 1e-4 && this.luzOk) return
    this.luzOk = true
    const l = this.luz, n = 1 - l
    this.predios.noite(n)
    this.contexto.noite(n)
    ;(this.pocas.material as THREE.ShaderMaterial).uniforms.uForca.value = 0.55 * n
    this.pocas.visible = n > 0.02
    this.estruturas.noite(l)
    const k = 1 - 0.72 * n
    // em sRGB: em linear 0,38 ainda e ~65% de brilho e a areia ficava clara a noite
    ;(this.chao.material as THREE.MeshBasicMaterial).color.setRGB(k * 0.8 + 0.2 * k * k, k, Math.min(1, k * (1 + 0.25 * n)), THREE.SRGBColorSpace)
    const fog = this.cena.scene.fog as THREE.FogExp2
    fog.color.setHex(NEVOA_COR).lerp(this.corNoite.setHex(0x0b1220), n)
    this.cena.renderer.setClearColor(fog.color)
    this.cena.scene.background = l > 0.98 ? this.ceu : fog.color
  }
  private luzOk = false

  /** lanterna de cada tropa, holofotes e sinalizadores, drones: o mesmo que o nucleo conta como luz */
  private juntarLuzes(h: Hud, aero: number[]): void {
    const l = this.luzesLista
    l.length = 0
    for (const lz of this.snapshot?.luzes ?? []) l.push(lz.x, lz.y, lz.r)
    const mt = new THREE.Matrix4()
    let n = 0
    for (let k = 0; k < aero.length; k += 6) if (aero[k] === 3) {
      l.push(aero[k + 1], aero[k + 2], DRONE.raio)
      if (n < 96) this.pocas.setMatrixAt(n++, mt.makeScale(DRONE.raio, 1, DRONE.raio).setPosition(aero[k + 1], 0.45, -aero[k + 2]))
    }
    for (const u of h.unidades) {
      if (!u.soldados) continue
      l.push(u.x, u.y, LANTERNA)
      if (n < 96) this.pocas.setMatrixAt(n++, mt.makeScale(LANTERNA, 1, LANTERNA).setPosition(u.x, 0.45, -u.y))
    }
    this.pocas.count = n
    this.pocas.instanceMatrix.needsUpdate = true
  }

  /** camadas de leitura: altura dos predios (mapa de calor) e icones de classe */
  camadaAltura(ligar: boolean): void { this.predios.camadaAltura(ligar) }
  camadaIcones(ligar: boolean): void { this.estruturas.icones.visible = ligar }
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
    // estalador escondido (12): o exercito nao ve; a horda ve apagado (13)
    // zumbi dentro de predio num andar sem soldado nem drone (bit OCULTO_EXERCITO): o exercito nao ve
    this.pontos.quadro(d.n, d.pos, d.cor, meu === 0
      ? (k) => (k & OCULTO_EXERCITO || k === 12 ? 0 : k)
      : (k) => { k &= ~OCULTO_EXERCITO; return k === 12 ? 13 : k })
    // ja copiado: devolve os buffers ao worker
    this.worker.postMessage({ tipo: 'devolve', pos: d.pos, cor: d.cor }, [d.pos.buffer, d.cor.buffer])
    this.postos.origemDosTiros(d.eventos)
    this.efeitos.eventos(d.eventos)
    this.efeitos.naves(d.aeronaves)
    this.hud = d.hud
    this.luzAlvo = d.hud.luz
    this.juntarLuzes(d.hud, d.aeronaves)
    this.postos.atualizar(d.hud.unidades)
    try {
      if (d.estruturas) { this.snapshot = d.estruturas; this.estruturas.visaoTime = meu; this.estruturas.atualizar(d.estruturas) }
      this.estruturas.hp(d.hud.segHp)
      this.estruturas.portas(d.hud.portas, HP.barricadaPorta)
    } finally {
      // erro de desenho nunca pode travar o relogio do lockstep
      this.aoQuadro(d)
    }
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

  private aneisEsq: THREE.LineLoop[] = []
  private grupoEsq = new THREE.Group()
  /** anel em volta de cada esquadrao; o selecionado fica maior e branco */
  marcarEsquadroes(l: number[], sel: number): void {
    if (!this.grupoEsq.parent) this.cena.scene.add(this.grupoEsq)
    const n = l.length / 9
    while (this.aneisEsq.length < n) {
      const pts: THREE.Vector3[] = []
      for (let k = 0; k < 32; k++) { const a = (k / 32) * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a), 0, Math.sin(a))) }
      const anel = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x4aa3ff }))
      this.aneisEsq.push(anel); this.grupoEsq.add(anel)
    }
    for (let k = 0; k < this.aneisEsq.length; k++) {
      const a = this.aneisEsq[k]
      if (k >= n) { a.visible = false; continue }
      const id = l[k * 9], x = l[k * 9 + 1], y = l[k * 9 + 2], z = l[k * 9 + 3], dono = l[k * 9 + 6]
      a.visible = true
      a.position.set(x, z + 0.6, -y)
      a.scale.setScalar(id === sel ? 9 : 6)
      ;(a.material as THREE.LineBasicMaterial).color.set(id === sel ? 0xffffff : CORES_DONO[dono] ?? 0x4aa3ff)
    }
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
