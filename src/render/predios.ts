import * as THREE from 'three'
import type { Grade } from '../nucleo/grade.ts'
import { PE_DIREITO } from '../nucleo/constantes.ts'
import { Interior } from '../nucleo/predios.ts'
import { SOL_DIR } from './chao.ts'
import { NEVOA_COR, NEVOA_DENS } from './cena.ts'

const VERT = /* glsl */ `
attribute float aPredio;
attribute float aTopo;
attribute float aAlt;
varying float vAlt;
uniform sampler2D uCorte;
uniform vec2 uCorteTam;
varying vec3 vN;
varying vec3 vPos;
varying float vCorte;
varying float vTopo;
varying float vId;
varying float vDist;
void main() {
  vec2 uv = vec2((mod(aPredio, uCorteTam.x) + 0.5) / uCorteTam.x, (floor(aPredio / uCorteTam.x) + 0.5) / uCorteTam.y);
  vCorte = texture2D(uCorte, uv).r;
  vN = normal;
  vPos = position;
  vTopo = aTopo;
  vAlt = aAlt;
  vId = aPredio;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vDist = -mv.z;
  gl_Position = projectionMatrix * mv;
}`

const FRAG = /* glsl */ `
varying vec3 vN;
varying vec3 vPos;
varying float vCorte;
varying float vTopo;
varying float vId;
varying float vDist;
uniform vec3 uLuz;
uniform vec3 uNevoaCor;
uniform float uNevoaDens;
uniform float uLongeJanela;
uniform float uAltura;
uniform float uNoite;
varying float vAlt;
float h1(float n) { return fract(sin(n * 91.3458) * 43758.5453); }
// fachadas de cidade costeira: concreto, bege, creme, branco gasto, terracota, amarelo palido, cinza, vidro
// tons neutros de baixo contraste (bege, areia, cinza): os agentes e as zonas tem que saltar
vec3 paleta(float k) {
  if (k < 0.25) return vec3(0.74, 0.69, 0.60);
  if (k < 0.45) return vec3(0.78, 0.74, 0.66);
  if (k < 0.62) return vec3(0.68, 0.66, 0.62);
  if (k < 0.78) return vec3(0.72, 0.66, 0.56);
  if (k < 0.90) return vec3(0.64, 0.62, 0.59);
  return vec3(0.76, 0.72, 0.64);
}
// mapa de calor da altura (camada): azul baixo -> verde -> amarelo -> vermelho alto (60 m)
vec3 calor(float h) {
  float t = clamp(h / 60.0, 0.0, 1.0);
  vec3 a = mix(vec3(0.15, 0.35, 0.85), vec3(0.2, 0.8, 0.4), smoothstep(0.0, 0.35, t));
  a = mix(a, vec3(0.95, 0.85, 0.2), smoothstep(0.3, 0.65, t));
  return mix(a, vec3(0.95, 0.25, 0.15), smoothstep(0.6, 1.0, t));
}
void main() {
  float acesa = 0.0;
  if (vCorte > 0.0) {
    if (vPos.y > vCorte - 0.5) discard;
    // paredes em pontilhado: da pra ver quem esta dentro sem ordenar transparencia
    if (mod(floor(gl_FragCoord.x) + floor(gl_FragCoord.y), 3.0) > 0.5) discard;
  }
  vec3 n = normalize(vN);
  vec3 base = paleta(h1(vId));
  float sujeira = 0.9 + 0.1 * h1(vId + 11.0);
  if (vTopo > 0.5) {
    // laje: cinza com a cor do predio, manchas e casa de maquinas sugerida
    base = mix(vec3(0.43, 0.42, 0.40), base * 0.85, 0.35) * (0.86 + 0.2 * h1(vId + 3.0));
    float bloco = step(0.82, h1(floor(vPos.x / 4.0) * 7.0 + floor(vPos.z / 4.0) * 13.0 + vId));
    base *= 1.0 - 0.18 * bloco;
  } else if (vDist > uLongeJanela) {
    // de longe: a media da fachada (concreto + vidro), sem o desenho das janelas
    float andar = floor(vPos.y / 3.0);
    if (andar >= 1.0) base = mix(base, vec3(0.17, 0.21, 0.26), 0.3);
    else base *= 0.62;
    base *= mix(0.5, 1.0, smoothstep(0.0, 7.0, vPos.y));
  } else {
    float perto = 1.0 - smoothstep(uLongeJanela * 0.7, uLongeJanela, vDist);
    vec3 media = mix(base, vec3(0.17, 0.21, 0.26), 0.3);
    vec2 t = normalize(vec2(-n.z, n.x) + 1e-5);
    float u = dot(vPos.xz, t);
    float andar = floor(vPos.y / 3.0);
    float fy = fract(vPos.y / 3.0);
    float passo = 2.4 + 1.6 * h1(vId + 7.0);
    float coluna = floor(u / passo);
    float fu = fract(u / passo);
    bool janela = andar >= 1.0 && fy > 0.30 && fy < 0.80 && fu > 0.16 && fu < 0.84;
    if (janela) {
      float r = h1(coluna * 3.1 + andar * 17.0 + vId * 0.37);
      vec3 vidro = mix(vec3(0.09, 0.11, 0.14), vec3(0.30, 0.38, 0.46), 0.35 + 0.35 * r);
      if (r > 0.94 - 0.2 * uNoite) { vidro = vec3(0.95, 0.78, 0.48) * (0.85 + 0.4 * uNoite); acesa = perto; } // alguem ainda la dentro (a noite, mais luz acesa)
      base = vidro;
    } else {
      // faixa de laje entre andares
      base *= 1.0 - 0.10 * step(0.93, fy);
    }
    if (andar >= 1.0) base = mix(media, base, perto);
    if (andar < 1.0) base *= 0.62; // terreo: portas e lojas escuras
    base *= mix(0.5, 1.0, smoothstep(0.0, 7.0, vPos.y)); // oclusao no pe do predio
  }
  base *= sujeira;
  float dif = max(dot(n, normalize(uLuz)), 0.0);
  float ceu = 0.40 + 0.18 * n.y;
  vec3 cor = base * (ceu * vec3(0.78, 0.86, 1.0) + dif * vec3(1.05, 0.93, 0.78) * 0.85);
  // noite: tudo escurece para o ardosia frio (#1e293b do tema) menos a janela acesa
  cor *= mix(vec3(1.0), mix(vec3(0.26, 0.31, 0.42), vec3(1.15), acesa), uNoite);
  if (uAltura > 0.5) cor = calor(vAlt) * (0.55 + 0.45 * max(dot(n, normalize(uLuz)), 0.0) + 0.15 * n.y);
  float f = 1.0 - exp(-pow(vDist * uNevoaDens, 2.0));
  gl_FragColor = vec4(mix(cor, uNevoaCor * mix(1.0, 0.35, uNoite), f), 1.0);
}`

/** altura do toco que sobra do predio desabado (o shader corta acima de corte - 0.5) */
const CORTE_CAIDO = 1.6

/** Todos os predios numa geometria so, com corte por predio via textura. */
/** alcance do desenho das janelas por nivel de qualidade (m da camera) */
const LONGE_JANELA = [700, 1300, 2200]
/** acima disto (m da camera ao bloco) os predios pequenos somem, por nivel */
const LONGE_PEQUENO = [1300, 2000, 2800]

export class Predios {
  readonly blocos: THREE.Mesh[] = []
  /** quantos vertices de predio grande abrem cada bloco (os pequenos vem depois) */
  private nGrande: number[] = []
  private mat: THREE.ShaderMaterial
  private corte: THREE.DataTexture
  private dadosCorte: Float32Array
  readonly abertos = new Map<number, THREE.Group>()
  private grade: Grade
  readonly raiz = new THREE.Group()

  constructor(grade: Grade) {
    this.grade = grade
    const ps = grade.predios
    const tris: number[][] = []
    // contorno recuado 0,3 m para o centro: predios colados no OSM dividem parede, e
    // faces coincidentes brigam no depth (parece um predio entrando no outro)
    const recuados = ps.map((p) => {
      const n = p.pts.length >> 1, out = new Float64Array(p.pts.length)
      for (let k = 0; k < n; k++) {
        const dx = p.cx - p.pts[k * 2], dy = p.cy - p.pts[k * 2 + 1], l = Math.hypot(dx, dy) || 1, r = Math.min(0.3, l * 0.1)
        out[k * 2] = p.pts[k * 2] + (dx / l) * r; out[k * 2 + 1] = p.pts[k * 2 + 1] + (dy / l) * r
      }
      return out
    })
    for (const p of ps) {
      const n = p.pts.length >> 1
      const q = recuados[p.id]
      const contorno: THREE.Vector2[] = []
      for (let k = 0; k < n; k++) contorno.push(new THREE.Vector2(q[k * 2], q[k * 2 + 1]))
      tris.push(THREE.ShapeUtils.triangulateShape(contorno, []).flat())
    }
    // RECORTE: os predios vao para blocos de ~LADO m (uma malha por bloco). O three testa a esfera
    // de cada bloco contra a tela; o que esta fora nao vai para a placa. No bloco, os grandes
    // vem antes dos pequenos: de longe o intervalo de desenho para nos grandes (LOD sem chamada a mais).
    let x1 = 0, y1 = 0
    for (const p of ps) for (let k = 0; k < p.pts.length; k += 2) { x1 = Math.max(x1, p.pts[k]); y1 = Math.max(y1, p.pts[k + 1]) }
    const lado = Math.max(300, Math.max(x1, y1) / 6)
    const bx = Math.max(1, Math.ceil(x1 / lado)), by = Math.max(1, Math.ceil(y1 / lado))
    const grupoDe = new Int32Array(ps.length), nvGrupo = new Int32Array(bx * by), pequeno = new Uint8Array(ps.length)
    ps.forEach((p, k) => {
      const n = p.pts.length >> 1
      let area = 0
      for (let i = 0, j = n - 1; i < n; j = i++) area += p.pts[j * 2] * p.pts[i * 2 + 1] - p.pts[i * 2] * p.pts[j * 2 + 1]
      pequeno[k] = Math.max(p.andares * PE_DIREITO, Math.sqrt(Math.abs(area) / 2)) < 14 ? 1 : 0
      const gx = Math.min(bx - 1, Math.floor(p.cx / lado)), gy = Math.min(by - 1, Math.floor(p.cy / lado))
      grupoDe[k] = gy * bx + gx
      nvGrupo[grupoDe[k]] += n * 6 + tris[k].length
    })
    const cw = Math.min(2048, Math.max(1, ps.length)), ch = Math.max(1, Math.ceil(ps.length / cw))
    this.dadosCorte = new Float32Array(cw * ch)
    this.corte = new THREE.DataTexture(this.dadosCorte, cw, ch, THREE.RedFormat, THREE.FloatType)
    this.corte.needsUpdate = true
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide,
      uniforms: { uCorte: { value: this.corte }, uCorteTam: { value: new THREE.Vector2(cw, ch) }, uLuz: { value: SOL_DIR.clone() }, uNevoaCor: { value: new THREE.Color(NEVOA_COR) }, uNevoaDens: { value: NEVOA_DENS }, uLongeJanela: { value: LONGE_JANELA[2] }, uAltura: { value: 0 }, uNoite: { value: 0 } },
    })
    for (let gi = 0; gi < nvGrupo.length; gi++) {
      const nv = nvGrupo[gi]
      if (!nv) continue
      const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), idp = new Float32Array(nv), topo = new Float32Array(nv), alt = new Float32Array(nv)
      let v = 0, hAtual = 0
      const put = (x: number, y: number, z: number, nx: number, ny: number, nz: number, id: number, tp: number) => {
        pos[v * 3] = x; pos[v * 3 + 1] = z; pos[v * 3 + 2] = -y
        nor[v * 3] = nx; nor[v * 3 + 1] = nz; nor[v * 3 + 2] = -ny
        idp[v] = id; topo[v] = tp; alt[v] = hAtual; v++
      }
      let nGrande = 0
      for (const fase of [0, 1]) ps.forEach((p0, k) => {
        if (grupoDe[k] !== gi || pequeno[k] !== fase) return
        if (fase === 1 && !nGrande) nGrande = v
        const p = { ...p0, pts: recuados[p0.id] }
        const n = p.pts.length >> 1, h = p.andares * PE_DIREITO
        hAtual = h
        let area = 0
        for (let i = 0, j = n - 1; i < n; j = i++) area += p.pts[j * 2] * p.pts[i * 2 + 1] - p.pts[i * 2] * p.pts[j * 2 + 1]
        const sn = area > 0 ? 1 : -1 // ccw: normal para fora = (dy, -dx)
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n
          const ax = p.pts[i * 2], ay = p.pts[i * 2 + 1], bx2 = p.pts[j * 2], by2 = p.pts[j * 2 + 1]
          let nx = (by2 - ay) * sn, ny = -(bx2 - ax) * sn
          const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l
          put(ax, ay, 0, nx, ny, 0, p.id, 0); put(bx2, by2, 0, nx, ny, 0, p.id, 0); put(bx2, by2, h, nx, ny, 0, p.id, 0)
          put(ax, ay, 0, nx, ny, 0, p.id, 0); put(bx2, by2, h, nx, ny, 0, p.id, 0); put(ax, ay, h, nx, ny, 0, p.id, 0)
        }
        const t = tris[k]
        for (let i = 0; i < t.length; i += 3) for (const q of [t[i], t[i + 1], t[i + 2]]) put(p.pts[q * 2], p.pts[q * 2 + 1], h, 0, 0, 1, p.id, 1)
      })
      if (!nGrande) nGrande = v
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
      geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3))
      geo.setAttribute('aPredio', new THREE.BufferAttribute(idp, 1))
      geo.setAttribute('aTopo', new THREE.BufferAttribute(topo, 1))
      geo.setAttribute('aAlt', new THREE.BufferAttribute(alt, 1))
      geo.computeBoundingSphere()
      geo.computeBoundingBox()
      const m = new THREE.Mesh(geo, this.mat)
      m.matrixAutoUpdate = false
      this.blocos.push(m)
      this.nGrande.push(nGrande)
      this.raiz.add(m)
    }
  }

  /** LOD pela distancia da camera e pelo nivel de qualidade (so com a camera mexendo: <= 36 blocos) */
  detalhe(olho: THREE.Vector3, nivel: number): void {
    this.mat.uniforms.uLongeJanela.value = LONGE_JANELA[nivel]
    const lim = LONGE_PEQUENO[nivel]
    for (let k = 0; k < this.blocos.length; k++) {
      const b = this.blocos[k]
      const longe = b.geometry.boundingBox!.distanceToPoint(olho) >= lim
      b.geometry.setDrawRange(0, longe ? this.nGrande[k] : Infinity)
      b.visible = !longe || this.nGrande[k] > 0
    }
  }

  /** camada de altura (mapa de calor) e escuro da noite (0 dia, 1 noite) */
  camadaAltura(ligar: boolean): void { this.mat.uniforms.uAltura.value = ligar ? 1 : 0 }
  noite(n: number): void { this.mat.uniforms.uNoite.value = n }

  /** predios que vieram abaixo: cortados rente ao chao (o monte de escombro e de render/estruturas) */
  private caidos = new Set<number>()
  desabados(l: number[]): void {
    let mudou = false
    for (const b of l) if (!this.caidos.has(b)) { this.caidos.add(b); this.fecharLajes(b); this.dadosCorte[b] = CORTE_CAIDO; mudou = true }
    if (mudou) this.corte.needsUpdate = true
  }

  /** abre o predio em corte ate o nivel (mostra lajes, escada e quem esta dentro) */
  abrir(b: number, nivel: number): void {
    const p = this.grade.predios[b]
    if (!p || this.caidos.has(b)) return
    nivel = Math.max(0, Math.min(p.andares, nivel))
    this.dadosCorte[b] = nivel * PE_DIREITO + 2.6
    this.corte.needsUpdate = true
    this.fecharLajes(b)
    const g = new THREE.Group()
    const forma = new THREE.Shape()
    for (let k = 0; k < p.pts.length; k += 2) k ? forma.lineTo(p.pts[k], p.pts[k + 1]) : forma.moveTo(p.pts[k], p.pts[k + 1])
    const geo = new THREE.ShapeGeometry(forma)
    geo.rotateX(-Math.PI / 2)
    const mat = new THREE.MeshBasicMaterial({ color: 0x3b4654, transparent: true, opacity: 0.55, depthWrite: false })
    const matTopo = new THREE.MeshBasicMaterial({ color: 0x55606e, transparent: true, opacity: 0.8, depthWrite: false })
    for (let f = 0; f <= nivel; f++) {
      const m = new THREE.Mesh(geo, f === nivel ? matTopo : mat)
      m.position.y = f * PE_DIREITO + 0.05
      g.add(m)
    }
    const it = new Interior(p, (c) => this.grade.centroX(c), (c) => this.grade.centroY(c))
    const esc = new THREE.Mesh(new THREE.BoxGeometry(1.6, nivel * PE_DIREITO + 0.1, 1.2), new THREE.MeshBasicMaterial({ color: 0xc8a24a, transparent: true, opacity: 0.35, depthWrite: false }))
    esc.position.set(it.ex, (nivel * PE_DIREITO) / 2, -it.ey)
    g.add(esc)
    this.raiz.add(g)
    this.abertos.set(b, g)
  }

  fechar(b: number): void {
    this.dadosCorte[b] = this.caidos.has(b) ? CORTE_CAIDO : 0
    this.corte.needsUpdate = true
    this.fecharLajes(b)
  }

  private fecharLajes(b: number): void {
    const g = this.abertos.get(b)
    if (!g) return
    this.raiz.remove(g)
    g.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose() } })
    this.abertos.delete(b)
  }
}
