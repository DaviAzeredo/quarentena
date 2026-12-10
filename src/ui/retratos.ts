/*
 * RETRATOS dos guias (desenho proprio, chapado, sem copiar arte de outro jogo).
 * Classes animadas pelo CSS: `.olhos` pisca; `.boca` abre e fecha enquanto o texto aparece
 * (o pai ganha `.fala`); na Matriz, `.pulso` respira e `.veia` brilha.
 */

/**
 * Capita Ines Ribeiro, Comando da Quarentena. Retrato em camadas: fundo de sala de radio, farda
 * com colete, pele com sombra e luz, luz de recorte ciano do monitor (direita) e ambar do radio
 * (esquerda), capacete com suporte de visao noturna, fone com haste de microfone. Por cima, o
 * quadro da transmissao: linhas de varredura e uma faixa de interferencia (`.chiado`, CSS).
 */
export const RETRATO_INES = `<svg viewBox="0 0 96 96" class="retrato ines" aria-label="Capitã Inês Ribeiro">
  <defs>
    <radialGradient id="in-fundo" cx="70%" cy="30%" r="90%"><stop offset="0" stop-color="#123444"/><stop offset="0.55" stop-color="#0a1820"/><stop offset="1" stop-color="#04080b"/></radialGradient>
    <linearGradient id="in-pele" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#7a4a32"/><stop offset="0.45" stop-color="#b9805a"/><stop offset="0.8" stop-color="#c99470"/><stop offset="1" stop-color="#8fd8e6"/></linearGradient>
    <linearGradient id="in-pele-s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#2a140c" stop-opacity="0.55"/></linearGradient>
    <linearGradient id="in-capa" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5a6a44"/><stop offset="0.6" stop-color="#3a4630"/><stop offset="1" stop-color="#1c2418"/></linearGradient>
    <linearGradient id="in-farda" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#2a3324"/><stop offset="0.6" stop-color="#3f4b33"/><stop offset="1" stop-color="#5c8e94"/></linearGradient>
    <linearGradient id="in-ambar" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#f59e0b" stop-opacity="0.55"/><stop offset="1" stop-color="#f59e0b" stop-opacity="0"/></linearGradient>
    <pattern id="in-varre" width="3" height="3" patternUnits="userSpaceOnUse"><rect width="3" height="1" fill="#000" fill-opacity="0.28"/></pattern>
  </defs>
  <rect width="96" height="96" fill="url(#in-fundo)"/>
  <g stroke="#00e5ff" stroke-opacity="0.12" stroke-width="0.6" fill="none"><path d="M60 8h30v20H60zM64 13h18M64 17h12M64 21h20"/><circle cx="82" cy="40" r="7"/><path d="M82 33v14M75 40h14"/></g>
  <path d="M2 96 L4 80 Q16 68 34 66 L62 66 Q80 68 92 80 L94 96 Z" fill="url(#in-farda)"/>
  <path d="M22 96 L26 76 L40 72 L48 84 L56 72 L70 76 L74 96 Z" fill="#232b1e"/>
  <path d="M26 78 h14 v10 h-14z M56 78 h14 v10 h-14z" fill="#2e3826" stroke="#151b12" stroke-width="0.8"/>
  <rect x="58" y="80" width="10" height="3" fill="#c9a24a"/><rect x="28" y="80" width="10" height="2" fill="#00e5ff" fill-opacity="0.5"/>
  <path d="M40 60 L40 72 Q48 79 56 72 L56 60 Z" fill="url(#in-pele)"/><path d="M40 64 Q48 70 56 64 L56 60 L40 60 Z" fill="#2a140c" fill-opacity="0.45"/>
  <path d="M31 46 Q31 66 48 70 Q65 66 65 46 Q65 30 48 29 Q31 30 31 46 Z" fill="url(#in-pele)"/>
  <path d="M31 46 Q31 66 48 70 Q65 66 65 46 Q65 30 48 29 Q31 30 31 46 Z" fill="url(#in-pele-s)"/>
  <path d="M33 50 Q35 62 44 67 Q37 60 36 50 Z" fill="#5a3020" fill-opacity="0.5"/>
  <path d="M63 44 Q64 58 57 66" stroke="#9ff3ff" stroke-width="1.2" stroke-opacity="0.8" fill="none"/>
  <path d="M30 40 Q29 58 36 64 L35 46 Z" fill="#1d120c"/><path d="M66 40 Q67 58 60 64 L61 46 Z" fill="#1d120c"/>
  <path d="M27 38 Q27 14 48 13 Q69 14 69 38 L70 43 L26 43 Z" fill="url(#in-capa)"/>
  <path d="M30 25 Q48 17 66 25" stroke="#7a8c5c" stroke-width="1.4" fill="none"/><path d="M27 38 Q48 34 69 38" stroke="#151b12" stroke-width="1" fill="none"/>
  <path d="M24 41 L72 41 L71 46 L25 46 Z" fill="#2c3622"/><path d="M60 41 L72 41 L71 46 L62 46 Z" fill="#00e5ff" fill-opacity="0.25"/>
  <rect x="42" y="17" width="12" height="7" rx="1.2" fill="#1b2216" stroke="#0d110b" stroke-width="0.8"/><rect x="45" y="19" width="6" height="2.6" fill="#3a4a2c"/><circle cx="48" cy="15.5" r="1.3" fill="#00e5ff" fill-opacity="0.7"/>
  <path d="M37 48.5 L45 47.6" stroke="#1d120c" stroke-width="1.7" stroke-linecap="round"/><path d="M51 47.6 L59 48.5" stroke="#1d120c" stroke-width="1.7" stroke-linecap="round"/>
  <g class="olhos"><ellipse cx="41" cy="52.5" rx="2.6" ry="2" fill="#f4efe6"/><ellipse cx="55" cy="52.5" rx="2.6" ry="2" fill="#f4efe6"/><circle cx="41.4" cy="52.6" r="1.45" fill="#2a1a10"/><circle cx="55.4" cy="52.6" r="1.45" fill="#2a1a10"/><circle cx="42" cy="52" r="0.45" fill="#fff"/><circle cx="56" cy="52" r="0.45" fill="#bff8ff"/></g>
  <path d="M48 53 L46.4 59.6 L49.2 60.2" stroke="#7a4a32" stroke-width="1.2" fill="none" stroke-linecap="round"/>
  <path d="M38 57 L42 58.5" stroke="#6e3a2c" stroke-width="0.6" stroke-opacity="0.6"/>
  <path class="boca boca-f" d="M43.5 64 Q48 65.4 52.5 64" stroke="#5e2c22" stroke-width="1.8" fill="none" stroke-linecap="round"/>
  <ellipse class="boca boca-a" cx="48" cy="64.4" rx="3.8" ry="2.3" fill="#3e1a14"/>
  <path d="M27 43 Q21 47 22 57 L28 58 L29 45 Z" fill="#1a2016"/>
  <rect x="19" y="47" width="9" height="13" rx="3.5" fill="#12170f" stroke="#2e3826" stroke-width="0.8"/>
  <rect x="19" y="47" width="9" height="13" rx="3.5" fill="url(#in-ambar)"/>
  <path d="M24 59 Q28 70 41 67.5" stroke="#12170f" stroke-width="2.2" fill="none" stroke-linecap="round"/>
  <rect x="39" y="65.6" width="5" height="3.4" rx="1.6" fill="#12170f" stroke="#2e3826" stroke-width="0.6"/>
  <circle class="led" cx="23.5" cy="51" r="1.3" fill="#f59e0b"/>
  <rect width="96" height="96" fill="url(#in-varre)"/>
  <rect class="chiado" x="0" y="0" width="96" height="7" fill="#00e5ff" fill-opacity="0.12"/>
  <path d="M2 2h10M2 2v10M94 2h-10M94 2v10M2 94h10M2 94v-10M94 94h-10M94 94v-10" stroke="#00e5ff" stroke-opacity="0.6" stroke-width="1.2" fill="none"/>
  <text x="4" y="92" font-family="JetBrains Mono, monospace" font-size="5" fill="#00e5ff" fill-opacity="0.75">CH-07 ● REC</text>
</svg>`

/** a Matriz: consciencia da colmeia; massa organica com tres olhos e uma fenda que fala */
export const RETRATO_MATRIZ = `<svg viewBox="0 0 96 96" class="retrato matriz" aria-label="A Matriz">
  <defs><radialGradient id="mz-g" cx="50%" cy="45%" r="60%"><stop offset="0" stop-color="#5a2412"/><stop offset="0.7" stop-color="#2a0e08"/><stop offset="1" stop-color="#0c0504"/></radialGradient>
  <radialGradient id="mz-o" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#fff1b8"/><stop offset="0.5" stop-color="#f59e0b"/><stop offset="1" stop-color="#7a1d0e"/></radialGradient></defs>
  <rect width="96" height="96" fill="#0a0504"/>
  <g class="pulso">
    <path d="M48 12 C70 12 84 28 82 50 C80 70 68 86 48 86 C28 86 15 72 14 52 C13 30 26 12 48 12 Z" fill="url(#mz-g)"/>
    <path class="veia" d="M24 40 Q34 44 38 36 T52 30 M70 34 Q62 42 66 52 T74 66 M30 70 Q40 64 46 72" stroke="#ef4444" stroke-width="1.4" fill="none" stroke-linecap="round"/>
    <circle cx="28" cy="58" r="4" fill="#3a120a"/><circle cx="68" cy="26" r="3" fill="#3a120a"/><circle cx="74" cy="56" r="2.5" fill="#3a120a"/>
  </g>
  <g class="olhos">
    <ellipse cx="48" cy="38" rx="9" ry="7" fill="url(#mz-o)"/><ellipse cx="48" cy="38" rx="2" ry="5.5" fill="#0a0504"/>
    <ellipse cx="33" cy="48" rx="5" ry="4" fill="url(#mz-o)"/><ellipse cx="33" cy="48" rx="1.2" ry="3" fill="#0a0504"/>
    <ellipse cx="63" cy="48" rx="5" ry="4" fill="url(#mz-o)"/><ellipse cx="63" cy="48" rx="1.2" ry="3" fill="#0a0504"/>
  </g>
  <path class="boca boca-f" d="M36 66 Q48 70 60 66" stroke="#b4321f" stroke-width="2" fill="none" stroke-linecap="round"/>
  <path class="boca boca-a" d="M36 65 Q48 77 60 65 Q48 70 36 65 Z" fill="#3a0a06" stroke="#ef4444" stroke-width="1"/>
  <rect class="chiado" x="0" y="0" width="96" height="7" fill="#f59e0b" fill-opacity="0.12"/>
</svg>`

/**
 * cada copia do retrato ganha ids proprios (o menu escondido guarda uma copia: url(#id) que
 * apontasse para ela sairia em branco dentro do jogo)
 */
let copia = 0
function unico(svg: string): string {
  const k = ++copia
  return svg.replace(/id="(in|mz)-/g, `id="$1${k}-`).replace(/url\(#(in|mz)-/g, `url(#$1${k}-`)
}

export interface Personagem { nome: string; cargo: string; retrato: string; classe: string }

/*
 * Retratos em foto, entregues pelo David (2026-12-10): `public/retratos/*.webp`, 256 e 512 px.
 * Por cima vai o quadro da transmissao: varredura e chiado (Ines, radio) ou brilho que pulsa
 * (Matriz). Falando (`.fala` no pai), a Ines ganha a barra de audio e a Matriz brilha mais.
 * Os SVG acima ficam de reserva por baixo: imagem que nao carrega (alt vazio) some e mostra o
 * desenho. Sem `onerror` inline: a CSP do build bloqueia script inline.
 */
const BASE = import.meta.env?.BASE_URL ?? './'
function foto(classe: 'ines' | 'matriz', nome: string, svg: string): string {
  const src = `${BASE}retratos/${classe}.webp`, src2 = `${BASE}retratos/${classe}@2x.webp`
  return `<div class="retrato foto ${classe}" role="img" aria-label="${nome}"><div class="reserva">${unico(svg)}</div>`
    + `<img src="${src}" srcset="${src} 1x, ${src2} 2x" alt="" draggable="false" decoding="async">`
    + `<i class="varre"></i><i class="onda"><b></b><b></b><b></b><b></b></i></div>`
}

export const INES: Personagem = { nome: 'Capitã Inês Ribeiro', cargo: 'Comando da Quarentena · rádio', get retrato() { return foto('ines', 'Capitã Inês Ribeiro', RETRATO_INES) }, classe: 'ines' }
export const MATRIZ: Personagem = { nome: 'A Matriz', cargo: 'consciência da colmeia', get retrato() { return foto('matriz', 'A Matriz', RETRATO_MATRIZ) }, classe: 'matriz' }
