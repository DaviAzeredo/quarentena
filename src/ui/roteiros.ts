import type { Hud } from '../nucleo/sim.ts'
import type { Jogo } from '../jogo.ts'
import type { PredioInfo } from '../nucleo/grade.ts'
import { FASE_COMBATE, FASE_PREP } from '../nucleo/mundo.ts'
import { CEL, E_HOSPITAL, G_ATIRADOR, PE_DIREITO, PODERES } from '../nucleo/constantes.ts'
import { H_COLMEIA, H_ESTALADORES, R2, R2A1, R3 } from '../nucleo/arvore.ts'
import type { Lado } from '../perfil.ts'
import type { Base, Batida, Guia } from './guia.ts'

/*
 * ROTEIROS dos guias. Nivel 1, primeira vez: o roteiro completo (a Capita Ines no exercito, a
 * Matriz na horda), com camera, aba, botao e ponto no mapa. Niveis 2..5: briefing curto e a licao
 * do que o SP novo permite. Em qualquer nivel: falas reativas da partida.
 * Os predicados leem o HUD de verdade (os mesmos do tutorial antigo).
 */
export interface OlhoGuia { readonly arvoreAberta: boolean; readonly selecionado: boolean }
/** partida com amigos: quem esta do meu lado, quem esta contra, quem manda no tempo */
export interface InfoSala { modo: 'sozinho' | 'juntos' | 'contra'; aliados: string[]; rivais: string[]; host: string; souHost: boolean }
export interface Ctx { jogo: Jogo; olho: OlhoGuia; eu: number; guia: Guia; lado: Lado; sala?: InfoSala }

// ------------------------------------------------------------------ pontos do mapa para o guia apontar

/** o predio mais alto com porta perto de (x, y); `fora` exclui ids ja usados */
function predioAlto(j: Jogo, x: number, y: number, raio: number, fora: Set<number> = new Set()): PredioInfo | null {
  let melhor: PredioInfo | null = null, nota = -1
  for (const p of j.grade.predios) {
    if (!p.portas.length || fora.has(p.id)) continue
    const d = Math.hypot(p.cx - x, p.cy - y)
    if (d > raio) continue
    const n = p.andares * 1000 - d
    if (n > nota) { nota = n; melhor = p }
  }
  return melhor
}
/** predio com porta mais perto de (x, y) */
function predioPerto(j: Jogo, x: number, y: number, fora: Set<number> = new Set()): PredioInfo | null {
  let melhor: PredioInfo | null = null, dm = Infinity
  for (const p of j.grade.predios) {
    if (!p.portas.length || fora.has(p.id)) continue
    const d = Math.hypot(p.cx - x, p.cy - y)
    if (d < dm) { dm = d; melhor = p }
  }
  return melhor
}
/** centro da celula da rua na porta do predio */
function porta(j: Jogo, p: PredioInfo): [number, number, number] {
  const c = p.portas[0], W = j.grade.W
  return [((c % W) + 0.5) * CEL, (Math.floor(c / W) + 0.5) * CEL, 0]
}
const teto = (p: PredioInfo): [number, number, number] => [p.cx, p.cy, p.andares * PE_DIREITO + 2]

/** pontos fixos do nivel 1 (semente fixa: sempre os mesmos predios) */
function pontos(j: Jogo) {
  const c = j.cena, cx = (c.limites.x0 + c.limites.x1) / 2, cy = (c.limites.y0 + c.limites.y1) / 2
  const alto = predioAlto(j, cx, cy, 700) ?? predioPerto(j, cx, cy)
  const usados = new Set<number>(alto ? [alto.id] : [])
  const rua = alto ? predioPerto(j, alto.cx + 60, alto.cy + 40, usados) : null
  if (rua) usados.add(rua.id)
  const hosp = alto ? predioPerto(j, alto.cx - 70, alto.cy - 50, usados) : null
  return { alto, rua, hosp, cx, cy }
}

// ------------------------------------------------------------------ nivel 1: exercito (Capita Ines)

function nivel1Exercito(c: Ctx): Batida[] {
  const { jogo: j, eu, guia: g } = c
  const pt = pontos(j)
  const minhas = (h: Hud) => h.unidades.filter((u) => u.dono === eu)
  const somaCargas = (h: Hud) => h.jogadores[eu].cargas.reduce((s, x) => s + x, 0)
  g.medirBase = (h) => ({ vel: h.velocidade, cargas: somaCargas(h), focos: '', mutacoes: 0 })
  const noArvore = (): string | null => {
    const a = j.hud?.jogadores[eu].arvore
    if (!a) return null
    if (!(a[R2] > 0)) return `.arvore g.no[data-no="${R2}"]`
    if (!(a[R2A1] > 0)) return `.arvore g.no[data-no="${R2A1}"]`
    if (!(a[R3] > 0)) return `.arvore g.no[data-no="${R3}"]`
    return '.arvore [data-a="fechar"]'
  }
  const sniper = (): [number, number, number] | null => { const u = j.hud && minhas(j.hud).find((x) => !x.movel && x.tipo === G_ATIRADOR); return u ? [u.x, u.y, u.z + 3] : null }
  return [
    { fala: 'Aqui é a <b>Capitã Inês Ribeiro</b>, Comando da Quarentena. Surto confirmado na Ilha do Fundão.' },
    { fala: 'Você coordena a defesa. Eu fico no rádio e mostro o caminho. Câmbio.' },
    {
      pe: true, alvo: { sel: noArvore },
      fala: () => `Esta é a árvore pré-missão: <b>${j.hud?.sp ?? 10} SP</b> neste nível. Pegue <b>Visão Noturna</b>, <b>Sniper</b> e <b>Paraquedistas</b>, depois <b>Fechar</b>.`,
      espera: (h) => h.jogadores[eu].arvore[R2A1] > 0 && h.jogadores[eu].arvore[R3] > 0 && !c.olho.arvoreAberta,
      reage: 'Bom. Atirador de elite e paraquedistas no time.',
    },
    {
      alvo: { mundo: () => (pt.alto ? teto(pt.alto) : null) },
      fala: { toque: 'Arraste o mapa para olhar e faça <b>pinça</b> para chegar perto do prédio marcado.', teclado: 'Arraste o mapa para olhar e use a <b>roda</b> para chegar perto do prédio marcado.' },
      espera: (_h, b) => g.distCam(b) > 40,
      reage: 'Isso. Você é meus olhos aí embaixo.',
    },
    {
      camera: () => (pt.alto ? { x: pt.alto.cx, y: pt.alto.cy, dist: 420 } : null),
      alvo: { botao: 'zona' },
      fala: 'Os civis precisam de um lugar seguro. Toque <b>Zona segura</b>, marque os cantos em volta de poucos quarteirões e aperte <b>Erguer muro</b>.',
      espera: () => !!j.snapshot?.zonas.some((z) => z.dono === eu),
      reage: 'Muro de pé. Câmbio.',
    },
    {
      camera: () => (pt.alto ? { x: pt.alto.cx, y: pt.alto.cy, dist: 300 } : null),
      alvo: { botao: 'sniper', mundo: () => (pt.alto ? teto(pt.alto) : null) },
      fala: 'Arraste o <b>Sniper</b> até aquele prédio alto. Quanto mais alto, mais longe ele enxerga.',
      espera: (h) => minhas(h).some((u) => !u.movel && u.tipo === G_ATIRADOR),
      reage: 'Posição tomada.',
    },
    {
      alvo: { botao: 'tropa', mundo: () => (pt.rua ? porta(j, pt.rua) : null) },
      fala: 'Agora um esquadrão: toque <b>Guarnição</b> e depois a rua marcada. Oito soldados que patrulham sozinhos.',
      espera: (h) => minhas(h).some((u) => u.movel && !u.apc),
      reage: 'Esquadrão na rua.',
    },
    {
      alvo: { botao: 'hospital', mundo: () => (pt.hosp ? teto(pt.hosp) : null) },
      fala: 'Um <b>Hospital</b> pesquisa a cura. Toque nele e depois num prédio com porta. Proteja: a horda vai atrás dele.',
      espera: (h) => h.especiais.some((s) => s.dono === eu && s.tipo === E_HOSPITAL),
      reage: 'Médicos a postos.',
    },
    ...(c.sala ? prontoOnline(c, 'Tudo pronto do seu lado. Toque <b>PRONTO</b>: o surto começa quando todos tocarem.', 'Lá vêm eles.') : [
    {
      alvo: { sel: '.acoes .pronto' },
      fala: 'Tudo pronto. Quando você der a ordem, o surto começa. Toque <b>INICIAR</b>.',
      espera: (h: Hud) => h.fase === FASE_COMBATE,
      reage: 'Lá vêm eles.',
    },
    {
      alvo: { sel: '.topo .vel' },
      fala: 'Você controla o tempo: <b>⏸</b> pausa, <b>2×</b> e <b>4×</b> aceleram. Troque a velocidade.',
      espera: (h: Hud, b: Base) => h.velocidade !== b.vel,
      reage: 'Use isso quando a coisa apertar.',
    },
    ]),
    {
      alvo: { mundo: sniper },
      fala: 'Toque no seu sniper: o painel mostra vida, munição, alcance e ordens.',
      espera: () => c.olho.selecionado,
      reage: 'Cada unidade sobe de nível e pede munição.',
    },
    {
      alvo: { botao: 'op0' },
      fala: 'Paraquedistas prontos. Toque <b>Paraquedistas</b> e depois onde a horda estiver. Cada carga sai uma vez.',
      espera: (h, b) => somaCargas(h) < b.cargas || b.cargas === 0,
      reage: 'Paraquedas abertos!',
    },
    {
      min: 9000, livre: true, alvo: { sel: '.topo' },
      fala: () => `A barra no alto conta os civis vivos: termine acima de <b>${Math.round((j.hud?.metaVivos ?? 0.15) * 100)}%</b>. Mande os esquadrões atrás da maior horda e repita os Paraquedistas quando recarregarem. Câmbio, desligo.`,
      espera: (h) => h.seguros > 0 || h.fase !== FASE_COMBATE,
    },
  ]
}

// ------------------------------------------------------------------ nivel 1: horda (a Matriz)

function nivel1Horda(c: Ctx): Batida[] {
  const { jogo: j, eu, guia: g } = c
  const pt = pontos(j)
  const meusFocos = () => JSON.stringify((j.snapshot?.focos ?? []).filter((f) => f.dono === eu).map((f) => [f.x, f.y]))
  const usou = (h: Hud, p: string) => (h.jogadores[eu].recargas[p] ?? 0) > 0
  g.medirBase = (h) => ({ vel: h.velocidade, cargas: 0, focos: meusFocos(), mutacoes: h.jogadores[eu].mutacoes })
  const noArvore = (): string | null => {
    const a = j.hud?.jogadores[eu].arvore
    if (!a) return null
    if (!(a[H_COLMEIA] > 0)) return `.arvore g.no[data-no="${H_COLMEIA}"]`
    if (!(a[H_ESTALADORES] > 0)) return `.arvore g.no[data-no="${H_ESTALADORES}"]`
    return '.arvore [data-a="fechar"]'
  }
  const foco = (): [number, number, number] | null => { const f = j.snapshot?.focos.find((x) => x.dono === eu); return f ? [f.x, f.y, 0] : pt.rua ? porta(j, pt.rua) : null }
  const falta = ' <i>Falta 🧬? Cada mordida dá +1.</i>'
  return [
    { fala: 'Desperta. Nós somos a <b>Matriz</b>. Cada mordida é mais um de nós.' },
    { fala: 'Esta ilha está cheia de carne quente. Nós te ensinamos a espalhar a fome.' },
    {
      pe: true, alvo: { sel: noArvore },
      fala: () => `Nossa árvore: <b>${j.hud?.sp ?? 10} SP</b> aqui. Pegue a <b>Colmeia</b> e a <b>Colônia de Estaladores</b>. Depois <b>Fechar</b>.`,
      espera: (h) => h.jogadores[eu].arvore[H_ESTALADORES] > 0 && !c.olho.arvoreAberta,
      reage: 'Sim. Os estaladores vão esperar no escuro.',
    },
    {
      camera: () => (pt.rua ? { x: porta(j, pt.rua)[0], y: porta(j, pt.rua)[1], dist: 380 } : null),
      alvo: { botao: 'foco', mundo: () => (pt.rua ? porta(j, pt.rua) : null) },
      fala: 'Escolha onde o surto nasce: toque <b>Foco</b> e depois uma rua, como a marcada. Os soldados não veem.',
      espera: (_h, b) => meusFocos() !== b.focos && meusFocos() !== '[]',
      reage: 'Ali. Ali nós começamos.',
    },
    {
      alvo: { mundo: foco },
      fala: { toque: 'Arraste para olhar. <b>Pinça</b> para chegar perto do foco.', teclado: 'Arraste para olhar. <b>Roda</b> para chegar perto do foco.' },
      espera: (_h, b) => g.distCam(b) > 40,
      reage: 'Sinta as ruas. Nós vamos enchê-las.',
    },
    {
      alvo: { botao: 'colCorredor', mundo: () => (pt.alto ? teto(pt.alto) : null) },
      fala: 'Um prédio vira ninho: toque <b>Col. corredores</b> e depois um prédio com porta. Mais de nós saem dali, sem parar.',
      espera: (h) => h.colonias.some((x) => x.dono === eu),
      reage: 'O prédio pulsa. É nosso.',
    },
    ...(c.sala ? prontoOnline(c, 'Toque <b>PRONTO</b>. A fome começa quando todos tocarem. Cada mordida nos dá <b>🧬 biomassa</b>.', 'Ouça. Estão gritando.') : [{
      alvo: { sel: '.acoes .pronto' },
      fala: 'Agora. Toque <b>INICIAR</b> e a fome começa. Cada mordida nos dá <b>🧬 biomassa</b>.',
      espera: (h: Hud) => h.fase === FASE_COMBATE,
      reage: 'Ouça. Estão gritando.',
    }]),
    {
      alvo: { botao: 'grito' },
      fala: 'O <b>Grito</b> chama os nossos para um ponto, de graça. Toque nele e depois onde houver gente.',
      espera: (h) => !!j.snapshot?.marcas.some((mk) => mk.dono === eu) || usou(h, 'grito'),
      reage: 'Eles vêm. Todos vêm.',
    },
    {
      alvo: { botao: 'frenesi' },
      fala: `<b>Frenesi</b> (🧬${PODERES.frenesi.custo}): os nossos correm mais por ${PODERES.frenesi.dur} s. Use sobre a massa.${falta}`,
      espera: (h) => usou(h, 'frenesi'),
      reage: 'Mais rápido. Mais fome.',
    },
    {
      alvo: { botao: 'corredorZ' },
      fala: `Um de nós pode mudar: aba <b>MUT</b>, <b>Corredor</b>, e toque num zumbi nosso.${falta}`,
      espera: (h, b) => h.jogadores[eu].mutacoes > b.mutacoes,
      reage: 'Carne nova. Forma nova.',
    },
    {
      alvo: { botao: 'nevoa' },
      fala: `A <b>Névoa</b> nos esconde dos olhos deles. O <b>Ácido</b> derrete muro e portão. Use um.${falta}`,
      espera: (h) => usou(h, 'nevoa') || usou(h, 'acido'),
      reage: 'Eles não veem. Eles não seguram.',
    },
    {
      alvo: { botao: 'esporos' },
      fala: `<b>Esporos</b> pegam a carne que se esconde longe dos soldados. <b>Despertar</b> tira os nossos de dentro dos prédios. Use um.${falta}`,
      espera: (h) => usou(h, 'esporos') || usou(h, 'despertar'),
      reage: 'Ninguém se esconde de nós.',
    },
    {
      min: 9000, livre: true,
      fala: () => `Derrube os vivos abaixo de <b>${Math.round((j.hud?.metaVivos ?? 0.2) * 100)}%</b> antes do fim, ou não deixe ninguém. Vença, e o próximo lugar nos dá mais SP.`,
      espera: (h) => h.infectados > 0 || h.fase !== FASE_COMBATE,
    },
  ]
}

// ------------------------------------------------------------------ partida com amigos

/**
 * Online o jogo nao pausa e a preparacao so acaba quando TODOS tocam PRONTO: o guia pede o PRONTO,
 * avisa que esta esperando os outros e so segue no combate (sem apontar o INICIAR nem a velocidade,
 * que online e do anfitriao).
 */
function prontoOnline(c: Ctx, fala: string, reage: string): Batida[] {
  const ex = c.lado === 'exercito'
  return [
    {
      alvo: { sel: '.acoes .pronto' }, fala,
      espera: (h) => h.jogadores[c.eu].pronto || h.fase !== FASE_PREP,
      reage: ex ? 'Pronto registrado. Câmbio.' : 'Sim.',
    },
    {
      livre: true, alvo: { sel: '.acoes .esperando' },
      fala: ex ? 'Esperando os outros ficarem prontos. Enquanto isso, olhe o mapa à vontade.' : 'Esperamos as outras mentes. Olhe a ilha enquanto isso.',
      espera: (h) => h.fase === FASE_COMBATE,
      reage,
    },
  ]
}

const negrito = (l: string[]): string => l.map((n) => `<b>${n}</b>`).join(' e ')

/** abertura da partida com amigos: o modo, o PRONTO e o tempo; o tutorial inteiro para quem nunca fez */
export function roteiroOnline(c: Ctx, nivel: number): Batida[] {
  const s = c.sala!, ex = c.lado === 'exercito'
  const out: Batida[] = [{ fala: ex ? 'Aqui é a <b>Capitã Inês Ribeiro</b>, Comando da Quarentena. Hoje você não está sozinho.' : 'Nós somos a <b>Matriz</b>. Hoje outras mentes famintas nos acompanham.' }]
  if (s.modo === 'juntos') {
    out.push({ fala: ex
      ? `Você e ${negrito(s.aliados)} defendem juntos, contra a horda da IA. Cada um tem o próprio orçamento e as próprias unidades: combinem quem segura a zona e quem caça.`
      : `Você e ${negrito(s.aliados)} são a horda, juntos contra o exército da IA. Cada um tem a própria biomassa e os próprios poderes: ataquem por lados diferentes.` })
  } else if (s.modo === 'contra') {
    const lado = s.aliados.length ? `Você e ${negrito(s.aliados)} contra ${negrito(s.rivais)}.` : `Do outro lado está ${negrito(s.rivais)}.`
    out.push({ fala: ex
      ? `${lado} A horda não é a IA hoje: é gente, que vê o que você faz e muda o plano.`
      : `${lado} O exército não é a máquina hoje: é gente. Vai se adaptar. Nós também.` })
  } else {
    out.push({ fala: ex ? 'Por enquanto, só você na sala: a IA joga a horda.' : 'Por enquanto, só você na sala: a IA joga o exército.' })
  }
  out.push({ fala: `A partida começa quando todos tocarem <b>PRONTO</b>. Ninguém pausa: só ${s.souHost ? 'você, que criou a sala,' : `<b>${s.host}</b>, que criou a sala,`} muda a velocidade.` })
  const brief = (): Batida[] => (nivel > 1 ? (ex ? BRIEF_EXERCITO : BRIEF_HORDA)[nivel] ?? [] : [])
  // sempre pergunta (quem perdeu o tutorial pode fazer de novo); sim: o roteiro do nivel 1 sem as duas falas de apresentacao
  out.push(perguntaTutorial(c, () => [{ fala: ex ? 'Então vamos. Os outros esperam o seu PRONTO.' : 'Então ouça. As outras mentes esperam o seu PRONTO.' }, ...(ex ? nivel1Exercito(c) : nivel1Horda(c)).slice(2)], brief))
  return out
}

/**
 * Ordem do dono: o guia SEMPRE pergunta (toda partida) se o jogador quer o tutorial: quem perdeu pode refazer. Sim: o roteiro de botoes.
 * Nao: uma fala e o que vier depois (briefing). As duas respostas contam como tutorial visto neste lado.
 */
export function perguntaTutorial(c: Ctx, sim: () => Batida[], nao: () => Batida[]): Batida {
  const ex = c.lado === 'exercito'
  return {
    fala: ex ? 'Quer que eu mostre o básico, passo a passo? Serve para a primeira vez ou para relembrar.' : 'Quer que nós te ensinemos a espalhar a fome? Para quem chega agora ou esqueceu.',
    pergunta: {
      sim: 'Sim, me ensine', nao: 'Já sei jogar',
      responder: (s) => (s ? sim() : [{ fala: ex ? 'Entendido. Fico no rádio se precisar. Câmbio.' : 'Então vá. Nós observamos.' }, ...nao()]),
    },
  }
}

// ------------------------------------------------------------------ briefings dos niveis

/** a licao do SP: com a arvore aberta aponta o contador de SP; fechada, o botao Arvore */
const arvOuBotao = (): string => (document.querySelector('.arvore:not(.oculto)') ? '.arvore .arv-sp' : '.acoes .arv')

const BRIEF_EXERCITO: Record<number, Batida[]> = {
  1: [{ fala: 'Ilha do Fundão de novo. Você conhece o terreno. Câmbio.' }],
  2: [
    { fala: 'Nível 2: a <b>Cidade do rio</b>. As pontes são gargalos: segure-as e você segura o bairro.' },
    { alvo: { sel: arvOuBotao }, fala: 'Agora são <b>15 SP</b>. Experimente o <b>Morteiro</b> (dano em área, arraste sobre prédios) ou a Engenharia com <b>C4</b> numa ponte.' },
  ],
  3: [
    { fala: 'Nível 3: <b>Copacabana</b>. Prédios colados e ruas estreitas. Um sniper alto cobre quarteirões.' },
    { alvo: { sel: arvOuBotao }, fala: '<b>20 SP</b>: <b>Arquitetura Defensiva</b> dá alcance pelo tamanho do prédio, e a <b>Torreta</b> segura uma rua sozinha. O <b>Incendiário</b> cria uma linha que eles não atravessam.' },
  ],
  4: [
    { fala: 'Nível 4: <b>Zona Sul</b>. Cem mil pessoas e várias frentes ao mesmo tempo.' },
    { alvo: { botao: 'base' }, fala: 'Uma <b>Base militar</b> gera esquadrões sozinha. Com <b>25 SP</b>, o <b>Obus</b> alcança o mapa inteiro.' },
  ],
  5: [
    { fala: 'Nível 5: as <b>Ilhas</b>. Duzentas mil pessoas, sessenta quilômetros quadrados. É a missão final.' },
    { alvo: { sel: arvOuBotao }, fala: '<b>30 SP</b>: árvore inteira. O <b>Navio</b> só anda na água, e <b>A Cura</b> exige um hospital com a pesquisa pronta. Boa sorte. Câmbio.' },
  ],
}

const BRIEF_HORDA: Record<number, Batida[]> = {
  1: [{ fala: 'A ilha de novo. Ainda tem carne aqui.' }],
  2: [
    { fala: 'A <b>Cidade do rio</b>. Eles vão explodir as pontes para nos segurar.' },
    { alvo: { sel: arvOuBotao }, fala: '<b>15 SP</b>. A <b>Ninhada</b> faz as colônias gerarem mais rápido. O <b>Ácido</b> derrete o portão que fecha a ponte.' },
  ],
  3: [
    { fala: '<b>Copacabana</b>. Prédios colados. Um <b>Escalador</b> entra pela janela.' },
    { alvo: { sel: arvOuBotao }, fala: '<b>20 SP</b>: <b>Ninhada</b> e depois <b>Expansão</b>. As colônias se espalham sozinhas de prédio em prédio.' },
  ],
  4: [
    { fala: '<b>Zona Sul</b>. Muitas frentes, muitas presas.' },
    { alvo: { sel: arvOuBotao }, fala: '<b>25 SP</b>. <b>Névoa Densa</b> esconde a massa inteira; <b>Frenesi Sangrento</b> alcança quem foge.' },
  ],
  5: [
    { fala: 'As <b>Ilhas</b>. Duzentas mil. Tudo isso será nós.' },
    { alvo: { sel: arvOuBotao }, fala: '<b>30 SP</b>. <b>Contágio</b> barateia o novo foco; <b>Voracidade</b> dobra a biomassa de cada mordida.' },
  ],
}

/** roteiro de abertura: nivel 1 na primeira vez e completo; senao o briefing do nivel */
export function roteiroDe(c: Ctx, nivel: number, direto = false): Batida[] {
  const ex = c.lado === 'exercito'
  const r = ex ? nivel1Exercito(c) : nivel1Horda(c)
  // botao "com guia" do menu: o tutorial direto, sem perguntar
  if (direto) return r
  // sempre pergunta, em qualquer nivel (quem perdeu o tutorial pode fazer de novo). No nivel 1 a
  // apresentacao e a da ilha; nos outros, generica (as falas da ilha nao servem)
  const brief = (ex ? BRIEF_EXERCITO : BRIEF_HORDA)[nivel] ?? []
  if (nivel === 1) return [r[0], perguntaTutorial(c, () => r.slice(1), () => [])]
  const ola: Batida = { fala: ex ? 'Aqui é a <b>Capitã Inês Ribeiro</b>, Comando da Quarentena.' : 'Nós somos a <b>Matriz</b>. Cada mordida é mais um de nós.' }
  return [ola, perguntaTutorial(c, () => r.slice(2), () => brief)]
}

// ------------------------------------------------------------------ falas reativas

/** o que o guia comenta durante a partida (uma por vez, com espera) */
export class Comentarista {
  private c: Ctx
  private ant: Hud | null = null
  private soldadosJanela: number[] = []
  private ditos = new Set<string>()
  constructor(c: Ctx) { this.c = c }

  /** fila de uma fala por vez: a que caiu na espera de outra sai depois, enquanto valer */
  private pendente: { id: string; fala: string; ate: number } | null = null
  private uma(id: string, fala: string, unica = false): void {
    if (this.ditos.has(id)) return
    if (this.c.guia.comentar(id, fala, unica)) { this.ditos.add(id); if (this.pendente?.id === id) this.pendente = null }
    else if (!unica && this.pendente?.id !== id) this.pendente = { id, fala, ate: performance.now() + 30000 }
  }

  atualizar(h: Hud): void {
    const a = this.ant
    this.ant = h
    if (!a) return
    const p = this.pendente
    if (p) { if (performance.now() > p.ate) this.pendente = null; else this.uma(p.id, p.fala) }
    const ex = this.c.lado === 'exercito', eu = this.c.eu
    if (a.fase === FASE_PREP && h.fase === FASE_COMBATE) this.uma('combate', ex ? 'Surto em andamento. Mantenha os civis andando para a zona.' : 'A fome começou. Morda, cresça, espalhe.')
    if (h.fase !== FASE_COMBATE) return
    if (a.infectados === 0 && h.infectados > 0) this.uma('mordida', ex ? 'Primeira mordida confirmada. Agora corre contra o relógio.' : 'O primeiro. Sinta: ele já é nós.')
    // soldados caindo depressa
    this.soldadosJanela.push(h.soldados)
    if (this.soldadosJanela.length > 120) this.soldadosJanela.shift()
    const pico = Math.max(...this.soldadosJanela)
    if (pico - h.soldados >= 8) { this.soldadosJanela.length = 0; this.ditos.delete('baixas'); this.uma('baixas', ex ? 'Estamos perdendo homens! Não deixe esquadrão isolado.' : 'A carne fardada cai. Cerque os que andam sozinhos.') }
    if (a.luz >= 0.35 && h.luz < 0.35) { this.ditos.delete('dia'); this.uma('noite', ex ? 'Anoiteceu. Sem luz a tropa enxerga pouco: holofote e sinalizador ajudam.' : 'A noite é nossa. Eles mal nos veem.') }
    if (a.luz < 0.65 && h.luz >= 0.65) { this.ditos.delete('noite'); this.uma('dia', ex ? 'Amanheceu. Bom momento para reposicionar.' : 'O sol volta. Escondam-se nos prédios.') }
    const ini = h.civisIniciais || 1
    if (a.infectados / ini < 0.5 && h.infectados / ini >= 0.5) this.uma('metade', ex ? 'Metade da população infectada. Segure o que ainda dá.' : 'Metade já é nós.')
    if (ex && a.seguros / ini < 0.25 && h.seguros / ini >= 0.25) this.uma('seguros', 'Um quarto da população em segurança. Continue assim.')
    const resta = h.duracaoS - h.segundos
    if (resta <= 300 && h.duracaoS - a.segundos > 300) this.uma('tempo', ex ? 'Cinco minutos para o fim da janela. Segure a meta.' : 'Cinco minutos. Mordam tudo o que respira.')
    if (ex) {
      const meus = (x: Hud) => x.especiais.filter((s) => s.dono === eu).length
      if (meus(h) < meus(a)) { this.ditos.delete('especial'); this.uma('especial', 'Perdemos um prédio especial! Reforce os outros.') }
    } else {
      const minhas = (x: Hud) => x.colonias.filter((s) => s.dono === eu).length
      if (minhas(h) < minhas(a)) { this.ditos.delete('colonia'); this.uma('colonia', 'Uma colônia caiu. Funde outra longe dos soldados.') }
    }
  }
}
