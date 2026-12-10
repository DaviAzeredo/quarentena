/*
 * RELEVO TOPOGRAFICO abstrato (so interface, fora do nucleo): curvas de nivel em volta de
 * alguns picos, deformadas por senos com semente fixa. Serve de fundo do menu e de miniatura
 * de cada dossie de operacao. Mesma semente = mesmo desenho.
 */

/** gerador pequeno e deterministico (so para o desenho) */
function aleatorio(semente: number): () => number {
  let s = (semente * 2654435761) >>> 0 || 1
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 100000) / 100000 }
}

/** curvas de nivel: `picos` centros, `aneis` curvas por pico, `agua` pinta um mar num canto */
export function svgTopografico(semente: number, larg: number, alt: number, opc: { picos?: number; aneis?: number; agua?: boolean; cor?: string; grade?: boolean } = {}): string {
  const r = aleatorio(semente)
  const cor = opc.cor ?? 'currentColor'
  const picos = opc.picos ?? 3, aneis = opc.aneis ?? 7
  let d = ''
  for (let p = 0; p < picos; p++) {
    const cx = larg * (0.15 + 0.7 * r()), cy = alt * (0.15 + 0.7 * r())
    const base = Math.min(larg, alt) * (0.05 + 0.06 * r())
    const f1 = 2 + Math.floor(r() * 3), f2 = 4 + Math.floor(r() * 3), a1 = r() * 6.28, a2 = r() * 6.28
    for (let k = 1; k <= aneis; k++) {
      const raio = base * k
      let caminho = ''
      for (let i = 0; i <= 48; i++) {
        const t = (i / 48) * Math.PI * 2
        const rr = raio * (1 + 0.16 * Math.sin(f1 * t + a1 + k * 0.3) + 0.07 * Math.sin(f2 * t + a2))
        caminho += (i ? 'L' : 'M') + (cx + Math.cos(t) * rr).toFixed(1) + ' ' + (cy + Math.sin(t) * rr * 0.8).toFixed(1)
      }
      d += `<path d="${caminho}Z" stroke-opacity="${(0.25 + 0.5 * (k / aneis)).toFixed(2)}"/>`
    }
  }
  const agua = opc.agua ? `<path d="M${larg} ${alt * 0.35} Q${larg * 0.62} ${alt * 0.55} ${larg * 0.7} ${alt} L${larg} ${alt}Z" fill="${cor}" fill-opacity="0.12" stroke="none"/>` : ''
  let grade = ''
  if (opc.grade) {
    const passo = Math.max(larg, alt) / 8
    for (let x = passo; x < larg; x += passo) grade += `M${x.toFixed(0)} 0V${alt}`
    for (let y = passo; y < alt; y += passo) grade += `M0 ${y.toFixed(0)}H${larg}`
    grade = `<path d="${grade}" stroke-opacity="0.18" stroke-dasharray="2 4"/>`
  }
  return `<svg viewBox="0 0 ${larg} ${alt}" preserveAspectRatio="xMidYMid slice" fill="none" stroke="${cor}" stroke-width="1" aria-hidden="true">${agua}${grade}${d}</svg>`
}
