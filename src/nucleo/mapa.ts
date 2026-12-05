import { Rng } from './rng.ts'
import { seno } from './trig.ts'

/** Mapa compacto: o que o OSM (ou o gerador) entrega. Tudo em metros, origem no canto sudoeste. */
export interface PredioMapa { pts: number[]; andares: number }
export interface LinhaMapa { pts: number[]; largura: number }
/** ponte: uma travessia (as duas pistas e os trechos dela) cai inteira; `partes` sao as outras linhas da mesma ponte */
export interface PonteMapa extends LinhaMapa { partes?: LinhaMapa[] }
export interface RuaMapa extends LinhaMapa { tipo: number } // 0 local, 1 coletora, 2 avenida
export interface AguaRaster { cel: number; w: number; h: number; rle: number[] } // rle: [n_seco, n_agua, n_seco, ...]

export interface MapaCompacto {
  versao: 1
  nome: string
  largura: number
  altura: number
  predios: PredioMapa[]
  ruas: RuaMapa[]
  agua: number[][] // poligonos
  rios: LinhaMapa[]
  pontes: PonteMapa[]
  /** travessia curta sobre agua que nao e ponte de jogo (o mapa tem no maximo 20 pontes): rua comum, nao cai */
  aterros?: LinhaMapa[]
  aguaRaster?: AguaRaster
  verde?: number[][] // parques, praca, mata (so visual)
  areia?: number[][] // praia (so visual)
  populacaoSugerida: number
  focos: number[] // x,y,x,y...
  atribuicao?: string
  /** cidade em volta da area jogavel, so desenhada (cinza): mesmo sistema de coordenadas, pode ser negativo */
  contexto?: { x0: number; y0: number; x1: number; y1: number; predios: PredioMapa[]; ruas: RuaMapa[]; verde: number[][]; agua: AguaRaster }
}

/** Cidade procedural: quadras irregulares, centro alto, rio sinuoso com tres pontes. */
export function gerarCidade(semente: number, largura = 1200, altura = 1000): MapaCompacto {
  const r = new Rng(semente ^ 0x51ab)
  const predios: PredioMapa[] = []
  const ruas: RuaMapa[] = []
  const pontes: LinhaMapa[] = []
  const verde: number[][] = []

  // ruas verticais e horizontais com espacamento irregular
  const xs: number[] = []; const lx: number[] = []
  for (let x = 30 + r.entre(0, 20); x < largura - 30; x += r.entre(80, 130)) { xs.push(x); lx.push(xs.length % 4 === 0 ? 22 : r.f() < 0.25 ? 16 : 11) }
  const ys: number[] = []; const ly: number[] = []
  for (let y = 30 + r.entre(0, 20); y < altura - 30; y += r.entre(70, 115)) { ys.push(y); ly.push(ys.length % 4 === 0 ? 22 : r.f() < 0.25 ? 16 : 11) }

  // rio: linha sinuosa de oeste a leste
  const rioY0 = altura * r.entre(0.38, 0.55)
  const fase = r.entre(0, 6.28)
  const rioPts: number[] = []
  for (let x = -20; x <= largura + 20; x += 25) rioPts.push(x, rioY0 + 55 * seno(x / 180 + fase) + 20 * seno(x / 61 + fase * 2))
  const rioLarg = 42
  const rioYEm = (x: number) => rioY0 + 55 * seno(x / 180 + fase) + 20 * seno(x / 61 + fase * 2)

  // ruas horizontais: pula as que cruzam o rio
  const ysValidos: number[] = []; const lyValidos: number[] = []
  for (let k = 0; k < ys.length; k++) {
    let cruza = false
    for (let x = 0; x <= largura; x += 20) if (Math.abs(ys[k] - rioYEm(x)) < rioLarg / 2 + ly[k] / 2 + 8) { cruza = true; break }
    if (!cruza) { ysValidos.push(ys[k]); lyValidos.push(ly[k]); ruas.push({ pts: [0, ys[k], largura, ys[k]], largura: ly[k], tipo: ly[k] > 20 ? 2 : ly[k] > 12 ? 1 : 0 }) }
  }
  // ruas verticais: tres viram ponte, as outras param na margem
  const indicesPonte = new Set<number>()
  for (let k = 1; k < xs.length; k += Math.max(2, Math.floor(xs.length / 3))) indicesPonte.add(k)
  for (let k = 0; k < xs.length; k++) {
    const x = xs[k], yr = rioYEm(x), meia = rioLarg / 2 + 6
    const tipo = lx[k] > 20 ? 2 : lx[k] > 12 ? 1 : 0
    if (indicesPonte.has(k)) {
      ruas.push({ pts: [x, 0, x, altura], largura: lx[k], tipo })
      pontes.push({ pts: [x, yr - meia - 6, x, yr + meia + 6], largura: lx[k] + 2 })
    } else {
      ruas.push({ pts: [x, 0, x, yr - meia], largura: lx[k], tipo })
      ruas.push({ pts: [x, yr + meia, x, altura], largura: lx[k], tipo })
    }
  }

  // quadras -> lotes -> predios
  const bx = [0, ...xs, largura], bxl = [0, ...lx, 0]
  const by = [0, ...ysValidos, altura], byl = [0, ...lyValidos, 0]
  const cx = largura / 2, cy = altura / 2, raioMax = Math.sqrt(cx * cx + cy * cy)
  for (let i = 0; i + 1 < bx.length; i++) for (let j = 0; j + 1 < by.length; j++) {
    const x0 = bx[i] + bxl[i] / 2 + 4, x1 = bx[i + 1] - bxl[i + 1] / 2 - 4
    const y0 = by[j] + byl[j] / 2 + 4, y1 = by[j + 1] - byl[j + 1] / 2 - 4
    if (x1 - x0 < 14 || y1 - y0 < 14) continue
    if (r.f() < 0.07) { verde.push([x0, y0, x1, y0, x1, y1, x0, y1]); continue } // praca
    const fileiras = y1 - y0 > 60 ? 2 : 1
    for (let f = 0; f < fileiras; f++) {
      const fy0 = y0 + (f * (y1 - y0)) / fileiras + (f > 0 ? 2 : 0)
      const fy1 = y0 + ((f + 1) * (y1 - y0)) / fileiras - (f + 1 < fileiras ? 2 : 0)
      let x = x0
      while (x < x1 - 8) {
        const w = Math.min(r.entre(14, 32), x1 - x)
        if (w < 8) break
        const px0 = x + 1, px1 = x + w - 1
        const prof = (fy1 - fy0) * r.entre(0.7, 1)
        const py0 = f === 0 ? fy0 : fy1 - prof, py1 = f === 0 ? fy0 + prof : fy1
        const mx = (px0 + px1) / 2, my = (py0 + py1) / 2
        let naAgua = false
        for (const xx of [px0, mx, px1]) if (Math.abs(rioYEm(xx) - my) < rioLarg / 2 + (py1 - py0) / 2 + 4) naAgua = true
        if (!naAgua && r.f() > 0.08) {
          const dx = mx - cx, dy = my - cy
          const centro = 1 - Math.sqrt(dx * dx + dy * dy) / raioMax
          const andares = 2 + Math.floor(r.f() * (3 + 18 * centro * centro))
          predios.push({ pts: [px0, py0, px1, py0, px1, py1, px0, py1], andares })
        }
        x += w + r.entre(0, 3)
      }
    }
  }

  const focos: number[] = []
  for (let k = 0; k < 3; k++) {
    const rx = xs[(1 + k * 3) % xs.length] ?? largura * 0.2
    focos.push(rx, ysValidos.length ? ysValidos[(k * 2 + 1) % ysValidos.length] : altura * 0.2)
  }
  // margens do rio arborizadas
  const margem: number[] = []
  for (let k = 0; k < rioPts.length; k += 2) margem.push(rioPts[k], rioPts[k + 1] + rioLarg / 2 + 9)
  for (let k = rioPts.length - 2; k >= 0; k -= 2) margem.push(rioPts[k], rioPts[k + 1] + rioLarg / 2 + 1)
  verde.push(margem)
  return { versao: 1, nome: 'Cidade procedural', largura, altura, predios, ruas, agua: [], rios: [{ pts: rioPts, largura: rioLarg }], pontes, populacaoSugerida: 30000, focos, verde }
}
