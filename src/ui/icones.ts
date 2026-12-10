/*
 * ICONES DA INTERFACE: um set SVG proprio, 24x24, traco de 2 px na cor do texto e partes
 * chapadas (fill = currentColor). Mesmo estilo dos icones de mapa: silhueta militar simples,
 * legivel a 20 px no celular. Substitui os glifos unicode e os emojis da barra.
 */
const F = 'fill="currentColor" stroke="none"'

const P: Record<string, string> = {
  // ---------- exercito ----------
  capacete: `<path d="M3 15a9 8 0 0 1 18 0z" ${F}/><path d="M2 15h20v2H2z" ${F}/><path d="M8 17v3m8-3v3" />`,
  morteiro: `<path d="M8 16 16 4" stroke-width="4"/><path d="M4 20h16M7 20l3-5m7 5-3-5" /><circle cx="17" cy="3.5" r="1.5" ${F}/>`,
  mira: `<circle cx="12" cy="12" r="7"/><path d="M12 2v5m0 10v5M2 12h5m10 0h5"/><circle cx="12" cy="12" r="1.6" ${F}/>`,
  torreta: `<rect x="5" y="11" width="14" height="9" rx="2" ${F}/><path d="M9 11V3m6 8V3" stroke-width="2.6"/><path d="M3 20h18"/>`,
  espinhos: `<path d="M2 19 5.5 7 9 19l3.5-12L16 19l3.5-12L22 19" stroke-linejoin="miter"/><path d="M2 20h20"/>`,
  mina: `<circle cx="12" cy="13" r="6" ${F}/><path d="M12 3v4M4.5 6.5l3 3M19.5 6.5l-3 3M3 13h3m12 0h3"/>`,
  c4: `<rect x="3" y="8" width="18" height="11" rx="1.5"/><path d="M7 8V5h4M3 13h18"/><rect x="13" y="3" width="6" height="4" ${F}/><circle cx="17" cy="16" r="1.2" ${F}/>`,
  holofote: `<path d="M3 9h6v6H3z" ${F}/><path d="M9 10 21 5M9 14l12 5M9 12h12"/>`,
  obus: `<path d="M5 17 19 5" stroke-width="3.4"/><circle cx="8" cy="18" r="3"/><path d="M2 21h20"/>`,
  navio: `<path d="M2 14h20l-3 6H5z" ${F}/><path d="M7 14V9h8v5M10 9V5h3"/><path d="M15 7h5"/>`,
  corredor: `<path d="M3 6l6 6-6 6M10 6l6 6-6 6M17 6l4 6-4 6"/>`,
  contencao: `<circle cx="12" cy="12" r="9" stroke-dasharray="3 2.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1.5" ${F}/>`,
  zona: `<path d="M12 2 21 6v6c0 5-4 9-9 10-5-1-9-5-9-10V6z"/><path d="M8 12l3 3 5-6"/>`,
  muro: `<path d="M2 6h20v13H2z"/><path d="M2 10.5h20M2 15h20M8 6v4.5m8-4.5v4.5M5 10.5V15m7-4.5V15m7-4.5V15M8 15v4m8-4v4"/>`,
  fortificar: `<rect x="5" y="3" width="14" height="18" rx="1"/><path d="M3 8l18 4M3 15l18-4" stroke-width="2.6"/>`,
  base: `<path d="M12 2 21 6v6c0 5-4 9-9 10-5-1-9-5-9-10V6z"/><path d="m12 7 1.5 3.2 3.5.4-2.6 2.4.7 3.5L12 14.8 8.9 16.5l.7-3.5L7 10.6l3.5-.4z" ${F}/>`,
  hospital: `<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M10 7h4v3h3v4h-3v3h-4v-3H7v-4h3z" ${F}/>`,
  bombardeio: `<path d="M12 2c1 0 1.5 1.5 1.5 3v4l8 4v2l-8-2v4l2.5 2v2L12 20l-4 1v-2l2.5-2v-4l-8 2v-2l8-4V5c0-1.5.5-3 1.5-3z" ${F}/>`,
  heli: `<ellipse cx="12" cy="13" rx="3" ry="5" ${F}/><path d="M12 18v5M10 22h4M3 4l18 18M21 4 3 22" stroke-width="1.6"/>`,
  drone: `<circle cx="5" cy="5" r="3"/><circle cx="19" cy="5" r="3"/><circle cx="5" cy="19" r="3"/><circle cx="19" cy="19" r="3"/><path d="M7 7l10 10M17 7 7 17"/><rect x="9.5" y="9.5" width="5" height="5" ${F}/>`,
  sinalizador: `<path d="M12 22V12" stroke-width="2.6"/><path d="M12 2c3 3 4 5 4 7a4 4 0 0 1-8 0c0-2 1-4 4-7z" ${F}/><path d="M4 6l2 1M20 6l-2 1M5 13h2m10 0h2"/>`,
  paraquedas: `<path d="M2 11a10 8 0 0 1 20 0z" ${F}/><path d="M2 11l10 9 10-9M8 11l4 9 4-9"/><rect x="10" y="18" width="4" height="4" ${F}/>`,
  fogo: `<path d="M12 2c4 4 7 7 7 12a7 7 0 0 1-14 0c0-3 2-5 3-6 0 2 1 4 3 4-1-4 0-7 1-10z" ${F}/>`,
  jato: `<path d="M12 1l2 6 8 5v2l-8-2v6l3 3v1l-5-1-5 1v-1l3-3v-6l-8 2v-2l8-5z" ${F}/>`,
  blindado: `<rect x="2" y="9" width="20" height="9" rx="2" ${F}/><path d="M8 9V6h6v3M14 7.5h7"/><circle cx="6" cy="19" r="2" ${F}/><circle cx="12" cy="19" r="2" ${F}/><circle cx="18" cy="19" r="2" ${F}/>`,
  cura: `<path d="M15 3l6 6M18 6l-9 9-4 1 1-4 9-9" /><path d="M7 14 3 21l7-4"/><path d="M12 9l3 3" />`,
  // ---------- horda ----------
  biohazard: `<circle cx="12" cy="12" r="2.4" ${F}/><path d="M12 9.5a5 5 0 0 0-3-8 6 6 0 0 0 3 8zM14.2 13.2a5 5 0 0 0 8 3 6 6 0 0 0-8-3zM9.8 13.2a5 5 0 0 0-8 3 6 6 0 0 0 8-3z" ${F}/><circle cx="12" cy="12" r="6.5" stroke-dasharray="4 5"/>`,
  marca: `<path d="M5 22V3" stroke-width="2.4"/><path d="M5 3h14l-3 4 3 4H5z" ${F}/>`,
  grito: `<path d="M3 9h4l6-5v16l-6-5H3z" ${F}/><path d="M16 8a5 5 0 0 1 0 8M19 5a9 9 0 0 1 0 14"/>`,
  novoFoco: `<circle cx="9" cy="14" r="6" stroke-dasharray="3 2.2"/><circle cx="9" cy="14" r="2" ${F}/><path d="M18 2v8M14 6h8" stroke-width="2.6"/>`,
  raio: `<path d="M13 2 4 14h7l-2 8 9-12h-7z" ${F}/>`,
  despertar: `<path d="M4 21V9l8-6 8 6v12z"/><path d="M12 19v-9m-4 4 4-4 4 4" stroke-width="2.4"/>`,
  acido: `<path d="M12 2c4 6 7 9 7 13a7 7 0 0 1-14 0c0-4 3-7 7-13z" ${F}/><path d="M9 15a3 3 0 0 0 3 3" stroke="#0008"/>`,
  nevoa: `<path d="M6 17h12a4 4 0 0 0 0-8 6 6 0 0 0-11.5-1A4.5 4.5 0 0 0 6 17z" ${F}/><path d="M3 21h8m3 0h7"/>`,
  ninho: `<path d="M12 2l4 2.3v4.6L12 11 8 8.9V4.3zM7 11l4 2.3v4.6L7 20l-4-2.1v-4.6zM17 11l4 2.3v4.6L17 20l-4-2.1v-4.6z" ${F}/>`,
  esporos: `<circle cx="12" cy="12" r="3" ${F}/><circle cx="5" cy="6" r="2" ${F}/><circle cx="19" cy="6" r="1.6" ${F}/><circle cx="5" cy="18" r="1.6" ${F}/><circle cx="19" cy="18" r="2" ${F}/><circle cx="12" cy="3" r="1.2" ${F}/><circle cx="12" cy="21" r="1.2" ${F}/>`,
  baiacu: `<circle cx="12" cy="13" r="8" ${F}/><path d="M12 2v3M3 6l2.5 2M21 6l-2.5 2M2 15h2m16 0h2"/>`,
  corredorZ: `<circle cx="14" cy="4" r="2" ${F}/><path d="M13 7 9 12l4 2-2 7M9 12l-5 1M13 9l4 3 4-1M11 17l-5 3" stroke-width="2.4"/>`,
  estalador: `<path d="M4 20c0-9 4-16 12-17-3 3-4 6-4 9 3-2 5-2 8-1-4 1-7 4-8 9z" ${F}/>`,
  cuspidor: `<circle cx="7" cy="12" r="5" ${F}/><circle cx="15" cy="9" r="1.8" ${F}/><circle cx="19" cy="12" r="2.2" ${F}/><circle cx="15.5" cy="15" r="1.4" ${F}/>`,
  escalador: `<path d="M6 2v20M18 2v20M6 6h12M6 11h12M6 16h12"/><path d="M10 21l2-3 2 3" ${F}/>`,
  pustulento: `<circle cx="12" cy="12" r="7"/><circle cx="9" cy="10" r="2" ${F}/><circle cx="15" cy="11" r="1.5" ${F}/><circle cx="11" cy="15.5" r="1.7" ${F}/><circle cx="18" cy="5" r="1.5" ${F}/><circle cx="5" cy="19" r="1.2" ${F}/>`,
  tumor: `<path d="M12 3c3 0 4 2 6 2 3 0 4 3 3 6 2 2 1 6-2 7-1 3-5 4-7 2-2 2-6 1-7-2-3-1-4-5-2-7-1-3 0-6 3-6 2 0 3-2 6-2z" ${F}/><circle cx="12" cy="12" r="2.5" fill="#0006" stroke="none"/>`,
  casulo: `<ellipse cx="12" cy="13" rx="6" ry="9" ${F}/><path d="M6 9q6 3 12 0M6 15q6 3 12 0" stroke="#0007"/><path d="M12 1v3"/>`,
  bolsa: `<path d="M12 4c5 0 8 4 8 9a8 8 0 0 1-16 0c0-5 3-9 8-9z" ${F}/><path d="M12 4V1M9 10l2 2m3-3 1 1" stroke="#0007"/>`,
  bile: `<path d="M2 17c2-3 5-3 7-1s5 2 7 0 4-2 6 1v3H2z" ${F}/><path d="M7 11c1-2 2-2 2-4m4 3c1-2 2-2 2-4" />`,
  colonia: `<path d="M4 21V9l8-6 8 6v12z"/><path d="M9 21v-6h6v6" ${F}/>`,
  dna: `<path d="M7 2c0 6 10 6 10 10S7 16 7 22M17 2c0 6-10 6-10 10s10 4 10 10"/><path d="M8.5 5h7M8.5 19h7M10 9h4M10 15h4"/>`,
  // ---------- HUD ----------
  civil: `<circle cx="12" cy="5" r="3" ${F}/><path d="M7 21v-8a5 5 0 0 1 10 0v8h-3v-6h-4v6z" ${F}/>`,
  zumbi: `<path d="M12 2a7 7 0 0 0-7 7v4l2 2v3h3v2h4v-2h3v-3l2-2V9a7 7 0 0 0-7-7z" ${F}/><circle cx="9" cy="10" r="1.8" fill="#000b" stroke="none"/><circle cx="15.2" cy="10.6" r="1.4" fill="#000b" stroke="none"/><path d="M10 15h4" stroke="#000b"/>`,
  soldado: `<path d="M3 13a9 8 0 0 1 18 0z" ${F}/><path d="M2 13h20" stroke-width="2.4"/><path d="M8 15c0 4 2 6 4 6s4-2 4-6"/>`,
  menu: `<path d="M4 6h16M4 12h16M4 18h16" stroke-width="2.6"/>`,
  fechar: `<path d="M6 6l12 12M18 6 6 18" stroke-width="2.6"/>`,
  pausa: `<path d="M8 5v14M16 5v14" stroke-width="3.4"/>`,
  sol: `<circle cx="12" cy="12" r="4.5" ${F}/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M19 5l-2 2M7 17l-2 2"/>`,
  lua: `<path d="M20 15A9 9 0 0 1 9 4a8 8 0 1 0 11 11z" ${F}/>`,
  crepusculo: `<path d="M2 18h20M5 22h14"/><path d="M6 18a6 6 0 0 1 12 0z" ${F}/><path d="M12 5v3M4 10l2 1.5M20 10l-2 1.5"/>`,
  olho: `<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3.2" ${F}/>`,
  altura: `<path d="M3 21h18"/><rect x="4" y="13" width="4" height="8" ${F}/><rect x="10" y="8" width="4" height="13" ${F}/><rect x="16" y="3" width="4" height="18" ${F}/>`,
  pino: `<path d="M12 22s7-7 7-12a7 7 0 0 0-14 0c0 5 7 12 7 12z" ${F}/><circle cx="12" cy="10" r="2.5" fill="#0009" stroke="none"/>`,
  alcance: `<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5" stroke-dasharray="2.5 2"/><circle cx="12" cy="12" r="1.8" ${F}/>`,
  arvore: `<circle cx="12" cy="18" r="3" ${F}/><circle cx="5" cy="6" r="2.5" ${F}/><circle cx="19" cy="6" r="2.5" ${F}/><circle cx="12" cy="4" r="2" ${F}/><path d="M12 15V6M12 15 6 8M12 15l6-7"/>`,
  mochila: `<rect x="5" y="6" width="14" height="16" rx="3"/><path d="M9 6V3h6v3M5 13h14"/><rect x="10" y="11" width="4" height="4" ${F}/>`,
  estrela: `<path d="m12 2 3 6.5 7 .8-5.2 4.8 1.4 7L12 17.6 5.8 21.1l1.4-7L2 9.3l7-.8z" ${F}/>`,
  cadeado: `<rect x="4" y="10" width="16" height="12" rx="2" ${F}/><path d="M8 10V7a4 4 0 0 1 8 0v3" stroke-width="2.6"/>`,
  relogio: `<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/>`,
  tela: `<path d="M3 9V3h6M21 9V3h-6M3 15v6h6M21 15v6h-6"/>`,
  sair: `<path d="M14 4h6v16h-6M10 8l-4 4 4 4M6 12h10"/>`,
  online: `<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 4 6 4 9s-1 6-4 9c-3-3-4-6-4-9s1-6 4-9z"/>`,
  perfil: `<circle cx="12" cy="8" r="4" ${F}/><path d="M4 21a8 8 0 0 1 16 0z" ${F}/>`,
  play: `<path d="M7 4l13 8-13 8z" ${F}/>`,
  nivelUp: `<path d="M12 3 4 11h5v10h6V11h5z" ${F}/>`,
  radio: `<rect x="5" y="8" width="14" height="14" rx="2"/><path d="M9 8 15 2M9 13h6M9 17h6"/>`,
  alerta: `<path d="M12 2 23 21H1z" ${F}/><path d="M12 9v5M12 17v.5" stroke="#000b" stroke-width="2.6"/>`,
}

/** ferramenta da barra -> icone */
export const ICONE_FERRAMENTA: Record<string, string> = {
  tropa: 'capacete', morteiro: 'morteiro', sniper: 'mira', torreta: 'torreta', espinhos: 'espinhos', minas: 'mina', c4: 'c4', holofote: 'holofote',
  obus: 'obus', navio: 'navio', corredor: 'corredor', hold: 'contencao', zona: 'zona', muro: 'muro', fortificar: 'fortificar', base: 'base', hospital: 'hospital',
  bomba: 'bombardeio', heli: 'heli', drone: 'drone', sinalizador: 'sinalizador', op0: 'paraquedas', op1: 'fogo', op2: 'jato', op3: 'blindado', op4: 'cura',
  foco: 'biohazard', marca: 'marca', grito: 'grito', novoFoco: 'novoFoco', frenesi: 'raio', despertar: 'despertar', acido: 'acido', nevoa: 'nevoa', ninho: 'ninho', esporos: 'esporos',
  baiacu: 'baiacu', corredorZ: 'corredorZ', estalador: 'estalador', cuspidor: 'cuspidor', escalador: 'escalador', pustulento: 'pustulento',
  colCorredor: 'corredorZ', colEstalador: 'estalador', colBaiacu: 'baiacu', colCuspidor: 'cuspidor', colEscalador: 'escalador', tumor: 'tumor',
  casulo: 'casulo', bolsa: 'bolsa', bile: 'bile',
}
/** nos da arvore (mesma ordem de ARVORE / ARVORE_HORDA) */
export const ICONE_ARVORE = ['fortificar', 'muro', 'torreta', 'c4', 'fogo', 'olho', 'mira', 'obus', 'morteiro', 'navio', 'paraquedas', 'fogo', 'jato', 'blindado', 'cura']
export const ICONE_ARVORE_HORDA = ['ninho', 'estalador', 'baiacu', 'colonia', 'esporos', 'zona', 'dna', 'dna', 'biohazard', 'novoFoco', 'pustulento', 'raio', 'acido', 'nevoa', 'esporos']

const ATR = 'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"'

/** SVG inline do icone (vazio se o nome nao existe) */
export function icone(nome: string, cls = ''): string {
  const p = P[nome]
  return p ? `<svg class="icn${cls ? ' ' + cls : ''}" ${ATR}>${p}</svg>` : ''
}
/** icone aninhado dentro de outro SVG, centrado em (x, y) */
export function iconeEm(nome: string, x: number, y: number, tam: number): string {
  const p = P[nome]
  return p ? `<svg x="${x - tam / 2}" y="${y - tam / 2}" width="${tam}" height="${tam}" ${ATR} class="icn">${p}</svg>` : ''
}
/** troca o emoji de biomassa e o ✕ de fechar pelos icones (texto das dicas e do inspetor) */
export function semEmoji(html: string): string {
  return html.replaceAll('🧬', icone('dna', 'bio')).replaceAll('✕', icone('fechar'))
}
export const temIcone = (nome: string): boolean => nome in P
