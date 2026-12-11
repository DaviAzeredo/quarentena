import { EXTRACAO } from './nucleo/extracao.ts'
import '@fontsource/rajdhani/latin-500.css'
import '@fontsource/rajdhani/latin-600.css'
import '@fontsource/rajdhani/latin-700.css'
import '@fontsource/chakra-petch/latin-500.css'
import '@fontsource/chakra-petch/latin-700.css'
import '@fontsource/inter/latin-400.css'
import '@fontsource/inter/latin-600.css'
import '@fontsource/jetbrains-mono/latin-500.css'
import '@fontsource/jetbrains-mono/latin-700.css'
import './estilo.css'
import './ui/tema.css'
import { svgTopografico } from './ui/fundo.ts'
import { icone } from './ui/icones.ts'
import { Jogo } from './jogo.ts'
import { Interface } from './ui/interface.ts'
import { Guia } from './ui/guia.ts'
import { Comentarista, roteiroDe, roteiroOnline, roteiroSurto, type InfoSala } from './ui/roteiros.ts'
import { INES, MATRIZ } from './ui/retratos.ts'
import { gerarCidade, type MapaCompacto } from './nucleo/mapa.ts'
import { TIME_EXERCITO, TIME_ZUMBI, FASE_COMBATE, FASE_FIM } from './nucleo/mundo.ts'
import type { Hud } from './nucleo/sim.ts'
import { Relogio, type Lote } from './rede/driver.ts'
import { Host, TransporteLocal, TransportePeer, codigoAleatorio, type ConfigSala, type Conexao, type MembroSala, type MsgRede, type Transporte } from './rede/sala.ts'
import { NIVEIS, SURTO_DURACAO_S, configDe, nivel, salaDoNivel, salaDoSurto, surto } from './niveis.ts'
import { conviteDaUrl, linkDaSala, modoDaSala, nomeLimpo } from './rede/convite.ts'
import { LADOS, Perfis, armazemDoNavegador, type Lado } from './perfil.ts'

const canvas = document.getElementById('c') as HTMLCanvasElement
const uiRaiz = document.getElementById('ui') as HTMLElement
const menu = document.getElementById('menu') as HTMLElement

/** o perfil deste aparelho (localStorage; sem ele, so da sessao) */
const perfis = new Perfis(armazemDoNavegador())
const params = new URLSearchParams(location.search)
/** nivel liberado do perfil [exercito, horda]: vai na sala para trancar o que ainda nao abriu */
const meuLib = (): [number, number] => [perfis.p.liberado.exercito, perfis.p.liberado.horda]
let ladoMenu: Lado = 'exercito'
/** menu: campanha (sobe a escada) ou Surto Curto (12 min num setor, registro proprio no perfil) */
let modoMenu: 'campanha' | 'curto' = 'campanha'

async function carregarMapa(id: string, semente: number): Promise<MapaCompacto> {
  if (id === 'procedural') return gerarCidade(semente, 2100, 1800)
  const r = await fetch(`mapas/${id}.json`)
  if (!r.ok) throw new Error('mapa ' + id + ' indisponivel')
  return r.json()
}

const ladoDe = (time: number | undefined): Lado => (time === TIME_ZUMBI ? 'horda' : 'exercito')
const fmtMin = (s: number) => (s >= 3600 ? `${s / 3600} h` : `${Math.round(s / 60)} min`)
const fmtTempo = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

interface OpcoesPartida {
  /** grava no perfil (os atalhos de teste nao gravam) */
  registrar?: boolean
  /** roteiro completo do nivel 1 mesmo ja visto (botao "com guia") */
  guiaCompleto?: boolean
}

let partidaAtual: { parar: () => void } | null = null

async function iniciarPartida(cfgSala: ConfigSala, membros: MembroSala[], meuIdx: number, papel: 'solo' | 'host' | 'cliente', host?: Host, conexao?: Conexao, aoLoteCliente?: (f: (l: Lote) => void) => void, op: OpcoesPartida = {}): Promise<void> {
  menu.classList.add('oculto')
  partidaAtual = { parar: () => {} }
  uiRaiz.innerHTML = '<div class="carregando">Carregando cidade…</div>'
  let mapa: MapaCompacto
  try { mapa = await carregarMapa(cfgSala.mapa, cfgSala.semente) } catch (e) { alert(String(e)); partidaAtual = null; mostrarMenu(); return }
  const cfg = configDe(membros, cfgSala)
  // verificacao (so no servidor de dev): ?extS=N liga a Operacao Extracao e abre a janela N s depois do inicio
  if (import.meta.env.DEV && params.has('extS')) { cfg.extracao = true; cfg.duracaoS = Number(params.get('extS')) + EXTRACAO.restanteS; cfg.metaVivos = EXTRACAO.emergencia }
  const jogo = new Jogo(canvas, mapa, cfg, meuIdx)
  const lado = ladoDe(membros[meuIdx]?.time)
  const nv = cfgSala.nivel ?? 0
  const curto = !!cfgSala.curto
  const registrar = op.registrar !== false && nv > 0
  let relogio: Relogio | null = null
  const assinaturas = new Map<number, number>()
  const saida = (k: string, a: number[]) => {
    if (papel === 'cliente') conexao!.enviar({ t: 'cmd', k, a })
    else relogio!.enfileirar({ j: meuIdx, k, a })
  }
  const ui = new Interface(uiRaiz, jogo, saida, meuIdx)
  ui.nomes = membros.map((m, i) => nomeLimpo(m.nome, 'Jogador ' + (i + 1)))
  const i0 = (m: MembroSala) => membros.indexOf(m)
  if (mapa.atribuicao) ui.avisar(mapa.atribuicao)

  // o guia do lado: roteiro completo no nivel 1 (primeira vez), briefing nos outros, e comenta a partida
  let guia: Guia | null = null, comentarista: Comentarista | null = null
  if (nv > 0 && perfis.p.opcoes.guia) {
    guia = new Guia(uiRaiz, jogo, lado, perfis, saida, papel === 'solo')
    guia.botao = (id) => ui.botao(id)
    guia.abrirAba = (id) => ui.abrirGrupoDe(id)
    const online = papel !== 'solo'
    const eu = membros[meuIdx]
    const sala: InfoSala | undefined = online ? {
      modo: modoDaSala(membros).modo,
      aliados: membros.filter((m, i) => i !== meuIdx && m.time === eu?.time).map((m) => nomeLimpo(m.nome, 'Jogador ' + (i0(m) + 1))),
      rivais: membros.filter((m) => m.time !== eu?.time).map((m) => nomeLimpo(m.nome, 'Jogador ' + (i0(m) + 1))),
      host: nomeLimpo(membros[0]?.nome, 'Anfitrião'), souHost: meuIdx === 0,
    } : undefined
    const ctx = { jogo, olho: ui, eu: meuIdx, guia, lado, sala, nivel: curto ? undefined : nv }
    // online o tutorial (se aceito) vem adaptado: PRONTO de todos, sem pausa
    // toda partida o guia pergunta se o jogador quer o tutorial (ordem do dono: quem perdeu refaz);
    // o botao "com guia" do menu vai direto. Fim do roteiro marca o nivel 1 como visto (menu)
    guia.aoAcabarRoteiro = () => { perfis.p.guia[lado].roteiro1 = true; perfis.salvar() }
    if (curto) { const s = surto(nv); guia.roteiro(roteiroSurto(ctx, nivel(nv).nome, s.prepS, s.metaVivos)) }
    else guia.roteiro(online ? roteiroOnline(ctx, nv) : roteiroDe(ctx, nv, !!op.guiaCompleto))
    comentarista = new Comentarista(ctx)
  }

  let ultimoHud: Hud | null = null, gravado = false
  const gravar = (h: Hud, abandonou: boolean): void => {
    if (!registrar || gravado) return
    gravado = true
    const venceu = !abandonou && !!h.resultado && h.resultado.vencedor === membros[meuIdx]?.time
    const r = perfis.registrar({
      lado, nivel: nv, venceu, estrelas: h.resultado?.estrelas ?? 0, segundos: h.segundos,
      salvos: h.seguros, infectados: h.infectados, abatidos: h.zumbisMortos, curto,
    })
    if (!abandonou) mostrarFimNivel(h, venceu, r.liberou)
  }
  /** no fim: a fala do guia, o que liberou e o botao do proximo nivel */
  const mostrarFimNivel = (h: Hud, venceu: boolean, liberou: number): void => {
    const caixa = uiRaiz.querySelector('.fim .caixa')
    if (!caixa) return
    const p = lado === 'horda' ? MATRIZ : INES
    const fala = venceu
      ? (lado === 'horda' ? 'A cidade é nossa. Há outras.' : 'Missão cumprida. O Comando agradece. Câmbio.')
      : (lado === 'horda' ? 'Eles resistiram. Voltaremos mais fortes.' : 'Não foi desta vez. Reagrupe e tente de novo.')
    const prox = liberou ? nivel(liberou) : null
    const extra = document.createElement('div')
    extra.className = 'fim-nivel'
    extra.innerHTML = `<div class="fim-guia ${p.classe}"><div class="g-retrato">${p.retrato}</div><p><b>${p.nome}:</b> ${fala}</p></div>
      ${prox ? `<p class="liberou">${icone('cadeado')} Nível ${prox.n} liberado: <b>${prox.nome}</b> · ${prox.sp} SP</p>` : ''}
      <p class="mini">${curto ? 'Surto Curto · ' : ''}Nível ${nv} · ${fmtTempo(h.segundos)}</p>`
    caixa.prepend(extra)
    if (prox && papel === 'solo') {
      const b = document.createElement('button')
      b.className = 'grande verde'
      b.textContent = `Próximo: Nível ${prox.n}`
      b.onclick = () => { sair(); comecarNivel(prox.n, lado) }
      caixa.append(b)
    }
  }
  ui.aoFim = (h) => { guia?.destruir(); guia = null; comentarista = null; gravar(h, false) }

  const fps = document.createElement('div'); fps.className = 'fps'; uiRaiz.append(fps)
  // fps e passo: so com ?debug ou F3 (nao polui o HUD)
  if (new URLSearchParams(location.search).has('debug')) uiRaiz.classList.add('dbg')
  addEventListener('keydown', (e: KeyboardEvent) => { if (e.key === 'F3') { e.preventDefault(); uiRaiz.classList.toggle('dbg') } })
  jogo.aoQuadro = (q) => {
    if (relogio) relogio.processado = q.tick
    if (papel === 'cliente') conexao!.enviar({ t: 'ack', tick: q.tick })
    ultimoHud = q.hud
    try { ui.atualizar(q.hud); guia?.atualizar(q.hud); comentarista?.atualizar(q.hud) } catch (e) { console.error(e) }
    if (q.assinaturaTick >= 0) {
      assinaturas.set(q.assinaturaTick, q.assinatura)
      if (papel === 'host') host!.minhaAssinatura(q.assinaturaTick, q.assinatura)
      else if (papel === 'cliente') conexao!.enviar({ t: 'hash', tick: q.assinaturaTick, h: q.assinatura })
    }
    fps.textContent = `${jogo.fps.toFixed(0)} fps · passo ${q.msPasso.toFixed(1)} ms · ${q.n.toLocaleString('pt-BR')} pontos`
  }
  jogo.cena.aoPerderContexto = () => ui.avisar('O aparelho derrubou o WebGL (memória). A simulação segue; recarregue para ver.')
  jogo.aoErro = (m) => { console.error(m); ui.avisar('Erro na simulação: ' + m.slice(0, 120)) }
  jogo.aoPronto = () => {
    if (papel === 'cliente') return
    relogio = new Relogio((l) => { jogo.lote(l); host?.lote(l) })
    if (host) { host.aoComando = (c) => relogio!.enfileirar(c); relogio.limitePares = () => host.minProcessado() }
    relogio.iniciar()
  }
  if (papel === 'cliente') {
    // lotes chegam em ordem pelo canal confiavel; guarda os adiantados
    const espera = new Map<number, Lote>()
    let prox = 0
    aoLoteCliente!((l) => {
      espera.set(l.tick, l)
      while (espera.has(prox)) { jogo.lote(espera.get(prox)!); espera.delete(prox); prox++ }
    })
  }
  if (host) host.aoDesync = (t) => ui.avisar('Dessincronia no tick ' + t)
  const sair = () => {
    // saiu no meio do combate: conta como derrota jogada
    if (ultimoHud && ultimoHud.fase === FASE_COMBATE && !ultimoHud.resultado) gravar(ultimoHud, true)
    guia?.destruir(); ui.destruir(); relogio?.parar(); jogo.parar(); host?.fechar(); conexao?.fechar(); partidaAtual = null; uiRaiz.innerHTML = ''; mostrarMenu()
  }
  ui.aoSair = sair
  partidaAtual = { parar: sair }
  const dev = import.meta.env.DEV && params.get('dev') === '1'
  ;(window as unknown as { quarentena: unknown }).quarentena = {
    jogo, ui, guia, perfis, relogio: () => relogio, assinaturas,
    // so no servidor de dev com ?dev=1: o ultimo HUD vira vitoria deste lado e passa pelo fim real
    // (tela, perfil, Proximo), sem jogar. Verificacao da escada
    vencer: dev ? () => {
      const h = ultimoHud
      if (!h) return
      const meu = membros[meuIdx]?.time ?? TIME_EXERCITO
      ui.atualizar({ ...h, fase: FASE_FIM, resultado: { vencedor: meu, motivo: 'Vitória forçada (dev)', estrelas: 3, salvosPct: 0.5, infectadosPct: 0.5 } })
    } : undefined,
  }
}

/** comeca um nivel no solo */
function comecarNivel(n: number, lado: Lado, guiaCompleto = false, registrar = true, curto = false): void {
  telaCheia()
  // atalho de teste (registrar false) joga com tudo aberto; o Surto Curto tranca pelo perfil e grava no registro dele
  iniciarPartida(curto ? salaDoSurto(n) : salaDoNivel(n), [{ id: 0, time: lado === 'horda' ? TIME_ZUMBI : TIME_EXERCITO, nome: 'Você', ...(registrar ? { lib: meuLib() } : {}) }], 0, 'solo', undefined, undefined, undefined, { guiaCompleto, registrar })
}

// ------------------------------- menu -------------------------------

/** o que o guia do lado diz no menu, conforme o progresso */
function falaDoMenu(lado: Lado): string {
  const p = perfis.p, lib = p.liberado[lado], jogou = p.totais[lado].partidas
  if (!p.apresentado) return lado === 'horda'
    ? 'Nós somos a <b>Matriz</b>. Comece pelo <b>Nível 1</b>: nós ensinamos a espalhar a fome. Cada lugar vencido abre outro, com mais SP.'
    : 'Aqui é a <b>Capitã Inês Ribeiro</b>. Comece pelo <b>Nível 1</b>: eu te guio pelo rádio. Cada nível vencido libera o próximo, com mais SP na árvore.'
  if (!jogou) return lado === 'horda' ? 'A ilha espera. <b>Nível 1</b>.' : 'Pronta quando você estiver. <b>Nível 1</b>, Ilha do Fundão.'
  const prox = nivel(lib)
  if (p.niveis[lado][NIVEIS.length - 1].vitorias > 0) return lado === 'horda' ? 'Todas as cidades já foram nossas. Volte quando quiser mais.' : 'Você venceu todas as missões. Qualquer uma pode ser rejogada.'
  return lado === 'horda' ? `Próximo lugar: <b>${prox.nome}</b>. ${prox.sp} SP de mutação.` : `Próxima missão: <b>Nível ${prox.n}, ${prox.nome}</b>. ${prox.sp} SP na árvore.`
}

/** relevo do Rio (abstrato) atras do menu: calculado uma vez */
const FUNDO_MENU = svgTopografico(2026, 1600, 900, { picos: 7, aneis: 9, agua: true, grade: true })

function mostrarMenu(): void {
  menu.classList.remove('oculto')
  const p = perfis.p, lado = ladoMenu, g = lado === 'horda' ? MATRIZ : INES
  menu.dataset.lado = lado
  const curto = modoMenu === 'curto'
  const cards = NIVEIS.map((nv) => {
    const r = (curto ? p.curto : p).niveis[lado][nv.n - 1], aberto = nv.n <= p.liberado[lado]
    const est = lado === 'exercito' && r.vitorias ? `<span class="n-est">${[0, 1, 2].map((k) => `<i class="${k < r.estrelas ? 'ganha' : ''}">${icone('estrela')}</i>`).join('')}</span>` : ''
    const rec = !aberto ? `${icone('cadeado')} Vença o nível ${nv.n - 1}` : r.jogadas ? `${est} ${r.vitorias} vitória${r.vitorias === 1 ? '' : 's'} de ${r.jogadas}${lado === 'horda' && r.melhorS ? ' · melhor ' + fmtTempo(r.melhorS) : ''}` : 'Nunca jogado'
    const novo = aberto && !r.jogadas && nv.n === p.liberado[lado]
    return `<div class="nivel${aberto ? '' : ' trancado'}${novo ? ' novo' : ''}">
      <button class="n-jogar" data-n="${nv.n}" ${aberto ? '' : 'disabled'}><span class="n-mapa">${svgTopografico(nv.semente * 31 + nv.n * 977, 120, 80, { picos: 2 + (nv.n % 3), aneis: 5, agua: nv.mapa !== 'procedural', grade: true })}<span class="n-num">${nv.n}</span></span>
        <span class="n-txt"><span class="n-cod">OP-0${nv.n} // RJ · ${nv.mapa.toUpperCase()}</span><b>${nv.nome}</b><small>${nv.resumo}</small>
        <span class="n-ameaca" title="ameaça">${[1, 2, 3, 4, 5].map((k) => `<i class="${k <= nv.n ? 'on' : ''}"></i>`).join('')}<em>AMEAÇA</em></span>
        <span class="n-meta">${((curto ? surto(nv.n).populacao : nv.populacao) / 1000).toLocaleString('pt-BR')} mil · <b>${nv.sp} SP</b> · ${fmtMin(curto ? SURTO_DURACAO_S : nv.duracaoS)}</span>
        <span class="n-rec">${rec}</span></span></button>
      ${nv.n === 1 && p.guia[lado].roteiro1 ? '<button class="n-guia" data-guia="1" title="Jogar o nível 1 com o guia completo">com guia</button>' : ''}
    </div>`
  }).join('')
  const t = (curto ? p.curto : p).totais[lado]
  menu.innerHTML = `<div class="m-fundo">${FUNDO_MENU}</div><div class="cartao"><span class="hud-cod">SYS.SEC // RJ-01</span>
    <div class="logo">${icone('biohazard', 'logo-ic')}<h1>QUARENTENA</h1><span class="carimbo">ZONA RESTRITA</span></div><p class="sub">Contenha o surto. Salve a cidade. Ou devore-a.</p>
    <div class="m-topo"><div class="m-lados"><button data-lado="exercito" class="azul${lado === 'exercito' ? ' on' : ''}">${icone('capacete')}<span>Exército</span></button><button data-lado="horda" class="verde${lado === 'horda' ? ' on' : ''}">${icone('biohazard')}<span>Horda</span></button></div>
      <div class="m-modo"><button data-modo="campanha" class="${curto ? '' : 'on'}"><span>Campanha</span></button><button data-modo="curto" class="${curto ? 'on' : ''}"><span>Surto Curto · 12 min</span></button></div></div>
    <div class="m-guia ${g.classe}${p.apresentado ? '' : ' primeira'}"><div class="g-retrato fala">${g.retrato}</div>
      <p><b>${g.nome}</b><br>${falaDoMenu(lado)}</p>${p.apresentado ? '' : '<button id="m-ok">Entendi</button>'}</div>
    <div class="escada">${cards}</div>
    <p class="mini m-totais">${t.partidas ? `${t.partidas} partida${t.partidas === 1 ? '' : 's'} · ${t.vitorias} vitória${t.vitorias === 1 ? '' : 's'} · ${fmtMin(Math.round(t.segundos / 60) * 60)} jogados` : 'Seu progresso fica salvo neste aparelho.'}</p>
    <div class="linha"><button id="m-on">${icone('online')} Jogar com amigos</button><button id="m-perfil">${icone('perfil')} Perfil</button><button id="m-tela">${icone('tela')} Tela cheia</button></div>
    <p class="mini">Celular deitado. Arraste para mover, pinça para zoom, dois dedos na vertical para inclinar.</p>
  </div>`
  // a fala do guia no menu para de mexer a boca depois de um tempo
  setTimeout(() => menu.querySelector('.m-guia .g-retrato')?.classList.remove('fala'), 2600)
  menu.querySelectorAll<HTMLButtonElement>('[data-lado]').forEach((b) => { b.onclick = () => { ladoMenu = b.dataset.lado as Lado; mostrarMenu() } })
  menu.querySelectorAll<HTMLButtonElement>('[data-modo]').forEach((b) => { b.onclick = () => { modoMenu = b.dataset.modo === 'curto' ? 'curto' : 'campanha'; mostrarMenu() } })
  menu.querySelectorAll<HTMLButtonElement>('.n-jogar').forEach((b) => { b.onclick = () => { marcarApresentado(); comecarNivel(Number(b.dataset.n), lado, false, true, curto) } })
  menu.querySelector<HTMLButtonElement>('[data-guia]')?.addEventListener('click', () => comecarNivel(1, lado, true))
  const ok = document.getElementById('m-ok')
  if (ok) ok.onclick = () => { marcarApresentado(); mostrarMenu() }
  ;(document.getElementById('m-on') as HTMLButtonElement).onclick = () => menuOnline()
  ;(document.getElementById('m-perfil') as HTMLButtonElement).onclick = menuPerfil
  ;(document.getElementById('m-tela') as HTMLButtonElement).onclick = () => telaCheia()
}

function marcarApresentado(): void { if (!perfis.p.apresentado) { perfis.p.apresentado = true; perfis.salvar() } }

function menuPerfil(): void {
  const p = perfis.p
  const linha = (l: Lado) => { const t = p.totais[l]; return `<tr><td>${l === 'horda' ? '<b class="verde">Horda</b>' : '<b class="azul">Exército</b>'}</td><td>nível ${p.liberado[l]}/${NIVEIS.length}</td><td>${t.vitorias}/${t.partidas}</td><td>${(l === 'horda' ? t.infectados : t.salvos).toLocaleString('pt-BR')}</td></tr>` }
  const ult = p.ultimas.slice(0, 6).map((u) => `<li>${u.venceu ? '✔' : '✘'} ${u.lado === 'horda' ? 'Horda' : 'Exército'} · ${u.curto ? 'Surto Curto · ' : ''}Nível ${u.nivel} · ${fmtTempo(u.segundos)} · ${new Date(u.quando).toLocaleDateString('pt-BR')}</li>`).join('')
  menu.innerHTML = `<div class="m-fundo">${FUNDO_MENU}</div><div class="cartao"><span class="hud-cod">SYS.SEC // RJ-01</span>
    <h2>Perfil deste aparelho</h2>
    <table class="perfil"><tr><th></th><th>Liberado</th><th>Vitórias</th><th>Salvos / infectados</th></tr>${LADOS.map(linha).join('')}</table>
    ${ult ? `<ul class="ultimas">${ult}</ul>` : ''}
    <div class="linha"><button id="p-som">${p.opcoes.som ? '🔊 Som do guia' : '🔇 Som do guia'}</button><button id="p-guia">${p.opcoes.guia ? 'Guia ligado' : 'Guia desligado'}</button></div>
    <p class="mini">Fica salvo no navegador deste aparelho; nada é enviado. Para levar a outro aparelho, copie o código e cole lá.</p>
    <textarea id="p-cod" rows="2" placeholder="Cole aqui o código de outro aparelho"></textarea>
    <div class="linha"><button id="p-copiar">Copiar código</button><button id="p-colar">Usar código colado</button></div>
    <div class="linha"><button id="p-apagar" class="perigo">Apagar progresso</button><button id="p-volta">Voltar</button></div>
  </div>`
  const cod = document.getElementById('p-cod') as HTMLTextAreaElement
  ;(document.getElementById('p-volta') as HTMLButtonElement).onclick = mostrarMenu
  ;(document.getElementById('p-som') as HTMLButtonElement).onclick = () => { p.opcoes.som = !p.opcoes.som; perfis.salvar(); menuPerfil() }
  ;(document.getElementById('p-guia') as HTMLButtonElement).onclick = () => { p.opcoes.guia = !p.opcoes.guia; perfis.salvar(); menuPerfil() }
  ;(document.getElementById('p-copiar') as HTMLButtonElement).onclick = () => {
    const c = perfis.exportar()
    cod.value = c
    navigator.clipboard?.writeText(c).then(() => alert('Código copiado.')).catch(() => { cod.select() })
  }
  ;(document.getElementById('p-colar') as HTMLButtonElement).onclick = () => {
    if (perfis.importar(cod.value)) { alert('Perfil carregado.'); mostrarMenu() } else alert('Esse código não é um perfil do Quarentena.')
  }
  ;(document.getElementById('p-apagar') as HTMLButtonElement).onclick = () => {
    if (confirm('Apagar todo o progresso deste aparelho? Não dá para desfazer (a não ser que você tenha copiado o código).')) { perfis.apagar(); mostrarMenu() }
  }
}

// tela cheia automatica. O navegador so deixa entrar com um toque do jogador, entao no celular
// QUALQUER toque fora da tela cheia pede tela cheia e trava deitado (inclusive depois de sair
// dela pelo gesto de voltar); no PC, comecar um nivel ja pede. O iPhone nao tem a API: la vale
// "Adicionar a Tela de Inicio" (manifest em fullscreen) e a capa "gire o celular".
const TOQUE = matchMedia('(hover: none) and (pointer: coarse)').matches
/*
 * Celular deitado: o teclado cobre a metade de baixo da tela e o campo de texto do menu ficava
 * atras dele (em tela cheia o navegador nem rola ate o campo). Tocar no campo abre uma faixa no
 * topo da area visivel, onde o teclado nunca chega, com uma copia do campo que escreve no original;
 * Enter ou tocar fora fecha. A faixa fica no body: dentro do cartao o recorte (clip-path) a cortava.
 */
if (matchMedia('(pointer: coarse)').matches) {
  let barra: HTMLElement | null = null
  const posicionar = (): void => { if (barra) barra.style.top = `${(window.visualViewport?.offsetTop ?? 0) + 8}px` }
  menu.addEventListener('focusin', (e) => {
    const real = e.target
    if (!(real instanceof HTMLInputElement) || real.readOnly || real.type !== 'text' || barra) return
    const b = document.createElement('div')
    b.className = 'campo-topo'
    b.innerHTML = '<span></span><input type="text" enterkeyhint="done">'
    b.querySelector('span')!.textContent = real.closest('label')?.firstChild?.textContent?.trim() || real.placeholder
    const copia = b.querySelector('input')!
    copia.value = real.value; copia.maxLength = real.maxLength; copia.placeholder = real.placeholder
    copia.autocapitalize = real.autocapitalize; copia.autocomplete = real.autocomplete
    copia.dataset.espelho = real.id
    barra = b
    document.body.append(b)
    posicionar()
    copia.focus()
    copia.addEventListener('input', () => { real.value = copia.value; real.dispatchEvent(new Event('input', { bubbles: true })) })
    copia.addEventListener('keydown', (k) => { if (k.key === 'Enter') copia.blur() })
    copia.addEventListener('blur', () => {
      if (barra !== b) return
      barra = null
      b.remove()
      real.value = copia.value
      real.dispatchEvent(new Event('change', { bubbles: true }))
    })
  })
  window.visualViewport?.addEventListener('resize', posicionar)
  window.visualViewport?.addEventListener('scroll', posicionar)
}
// Ao entrar em tela cheia a pagina muda de tamanho (e gira) entre o toque e o clique que o
// celular gera dele; o clique cai no que estiver ali DEPOIS, por exemplo o card de um nivel, e a
// partida comecava sozinha. So quando a tela muda DE FATO (fullscreenchange/resize logo depois do
// pedido) os cliques dos 500 ms seguintes sao engolidos; onde a tela cheia e recusada (webview,
// permissao) nada e engolido, e o clique que chega antes do salto vai para o que o dedo tocou.
let pedidoAte = 0
let engolirCliqueAte = 0
const saltou = (): void => { if (performance.now() < pedidoAte) { pedidoAte = 0; engolirCliqueAte = performance.now() + 500 } }
document.addEventListener('fullscreenchange', saltou)
window.addEventListener('resize', saltou)
document.addEventListener('click', (e) => {
  if (performance.now() < engolirCliqueAte) { e.stopImmediatePropagation(); e.preventDefault() }
}, true)
if (TOQUE) window.addEventListener('pointerup', () => telaCheia(true))

function telaCheia(doToque = false): void {
  const el = document.documentElement
  if (document.fullscreenElement || !el.requestFullscreen) return
  if (doToque) pedidoAte = performance.now() + 1000
  el.requestFullscreen({ navigationUI: 'hide' })
    .then(() => (screen.orientation as unknown as { lock?: (o: string) => Promise<void> }).lock?.('landscape').catch(() => {}))
    .catch(() => { pedidoAte = 0 })
}

// --------------------------- partida com amigos (sala + link de convite) ---------------------------

const CHAVE_NOME = 'quarentena.nome'
function meuNome(): string { try { return localStorage.getItem(CHAVE_NOME) ?? '' } catch { return '' } }
function guardarNome(n: string): void { try { localStorage.setItem(CHAVE_NOME, n) } catch { /* modo privado */ } }

function menuOnline(): void {
  // quem cria a sala escolhe entre os niveis que ja liberou (em qualquer lado)
  const lib = Math.max(perfis.p.liberado.exercito, perfis.p.liberado.horda)
  const opNiveis = NIVEIS.filter((n) => n.n <= lib).map((n) => `<option value="${n.n}">Nível ${n.n} · ${n.nome} · ${n.sp} SP</option>`).join('')
  menu.innerHTML = `<div class="m-fundo">${FUNDO_MENU}</div><div class="cartao"><span class="hud-cod">SYS.SEC // RJ-01</span>
    <h2>Jogar com amigos</h2>
    <p class="mini">Crie a sala e mande o link para um ou mais amigos (até 4 pessoas). No mesmo lado, vocês jogam juntos contra a IA; em lados opostos, uns contra os outros.</p>
    <label>Seu nome <input id="o-nome" type="text" enterkeyhint="done" autocomplete="nickname" maxlength="16" placeholder="Como os amigos te veem" value="${nomeLimpo(meuNome(), '')}"></label>
    <label>Seu lado <select id="o-time"><option value="0">Exército</option><option value="1">Horda</option></select></label>
    <label>Nível <select id="o-nivel">${opNiveis}</select></label>
    <label>Partida <select id="o-modo"><option value="">Campanha</option><option value="curto">Surto Curto · 12 min</option></select></label>
    <label>Conexão <select id="o-tr"><option value="peer">Internet</option><option value="local">Abas deste aparelho (teste)</option></select></label>
    <div class="linha"><button id="o-criar" class="grande">Criar sala e convidar</button></div>
    <div class="linha"><input id="o-cod" type="text" enterkeyhint="done" placeholder="CÓDIGO" maxlength="5" autocapitalize="characters"><button id="o-entrar">Entrar com código</button></div>
    <p class="mini">A internet usa o servidor público do PeerJS (0.peerjs.com) só para os aparelhos se acharem; depois o jogo vai direto entre vocês. Só o código da sala e o nome escolhido trafegam.</p>
    <button id="o-volta">Voltar</button></div>`
  ;(document.getElementById('o-nivel') as HTMLSelectElement).value = String(lib)
  const local = () => (document.getElementById('o-tr') as HTMLSelectElement).value === 'local'
  const time = () => Number((document.getElementById('o-time') as HTMLSelectElement).value)
  const nome = () => { const n = nomeLimpo((document.getElementById('o-nome') as HTMLInputElement).value, ''); guardarNome(n); return n }
  ;(document.getElementById('o-volta') as HTMLButtonElement).onclick = mostrarMenu
  ;(document.getElementById('o-modo') as HTMLSelectElement).value = modoMenu === 'curto' ? 'curto' : ''
  ;(document.getElementById('o-criar') as HTMLButtonElement).onclick = () => {
    const n = Number((document.getElementById('o-nivel') as HTMLSelectElement).value), curto = (document.getElementById('o-modo') as HTMLSelectElement).value === 'curto'
    criarSala(curto ? salaDoSurto(n) : salaDoNivel(n), time(), local(), nome())
  }
  ;(document.getElementById('o-entrar') as HTMLButtonElement).onclick = () => {
    const codigo = (document.getElementById('o-cod') as HTMLInputElement).value.trim().toUpperCase()
    if (codigo.length === 5) entrarNaSala(codigo, local(), time(), nome())
  }
}

function telaEspera(titulo: string, texto: string, voltar = true): void {
  menu.classList.remove('oculto')
  menu.innerHTML = `<div class="m-fundo">${FUNDO_MENU}</div><div class="cartao"><span class="hud-cod">SYS.SEC // RJ-01</span>
    <h2>${titulo}</h2><p>${texto}</p>${voltar ? '<button id="e-volta">Voltar ao menu</button>' : ''}</div>`
  const b = document.getElementById('e-volta')
  if (b) b.onclick = () => { history.replaceState(null, '', location.pathname); mostrarMenu() }
}

async function criarSala(cfg: ConfigSala, time: number, local: boolean, nome: string): Promise<void> {
  telaEspera('Abrindo a sala…', 'Preparando o link de convite.', false)
  const host = new Host(local ? new TransporteLocal() : new TransportePeer(), codigoAleatorio(), time, cfg)
  if (nome) host.membros[0].nome = nome
  host.membros[0].lib = meuLib()
  try { await host.abrir() } catch (e) { telaEspera('A sala não abriu', 'Sem conexão com o servidor de salas (' + nomeLimpo(String(e), 'erro') + '). Tente de novo.'); return }
  const convite = linkDaSala(location.href, host.codigo, local)
  const desenhar = () => lobby({
    codigo: host.codigo, membros: host.membros, meuId: 0, souHost: true, cfg: host.cfg, convite,
    trocarTime: (t) => host.trocarTime(t), trocarNome: (n) => host.trocarNome(n),
    comecar: () => { host.comecar(); telaCheia(); iniciarPartida(host.cfg, host.membros, 0, 'host', host) },
    sair: () => { host.fechar(); mostrarMenu() },
  })
  host.aoMudar = () => { if (!partidaAtual) desenhar() }
  desenhar()
}

async function entrarNaSala(codigo: string, local: boolean, time: number, nome: string): Promise<void> {
  telaEspera(`Entrando na sala <span class="codigo">${codigo}</span>…`, 'Procurando quem criou a sala.')
  let meuId = -1
  let ouvinteLote: ((l: Lote) => void) | null = null
  const pendentes: Lote[] = []
  let conexao: Conexao
  const tr: Transporte = local ? new TransporteLocal() : new TransportePeer()
  const convite = linkDaSala(location.href, codigo, local)
  const aoMsg = (m: MsgRede) => {
    if (m.t === 'boasvindas') { meuId = m.id; history.replaceState(null, '', location.pathname) }
    else if (m.t === 'lobby') lobby({
      codigo, membros: m.membros, meuId, souHost: false, cfg: m.cfg, convite,
      trocarTime: (t) => conexao.enviar({ t: 'time', time: t }), trocarNome: (n) => conexao.enviar({ t: 'nome', nome: n }),
      sair: () => { conexao.fechar(); tr.fechar(); mostrarMenu() },
    })
    else if (m.t === 'inicio') {
      telaCheia()
      iniciarPartida(m.cfg, m.membros, m.membros.findIndex((x) => x.id === meuId), 'cliente', undefined, conexao, (f) => { ouvinteLote = f; for (const l of pendentes.splice(0)) f(l) })
    } else if (m.t === 'lote') { const l = { tick: m.tick, cmds: m.cmds }; if (ouvinteLote) ouvinteLote(l); else pendentes.push(l) }
    else if (m.t === 'desync') console.warn('desync', m.tick)
    else if (m.t === 'cheia') telaEspera('Sala cheia', 'Essa sala já tem 4 pessoas ou a partida já começou.')
  }
  try {
    conexao = await tr.entrar(codigo, aoMsg, () => { if (partidaAtual) alert('Quem criou a sala saiu.'); else telaEspera('A sala fechou', 'Quem criou a sala saiu ou fechou o jogo.') })
    conexao.enviar({ t: 'oi', nome, time, lib: meuLib() })
  } catch {
    telaEspera('Sala não encontrada', `Ninguém está com a sala <span class="codigo">${codigo}</span> aberta agora. Confira o link ou peça um novo.`)
  }
}

interface Lobby {
  codigo: string; membros: MembroSala[]; meuId: number; souHost: boolean; cfg?: ConfigSala; convite: string
  trocarTime: (t: number) => void; trocarNome: (n: string) => void; comecar?: () => void; sair: () => void
}

function lobby(l: Lobby): void {
  // o jogador pode estar digitando o nome: nao redesenha por cima do campo em foco
  const foco = document.activeElement
  // (no celular quem tem o foco e a copia do campo na faixa do topo, marcada com data-espelho)
  if (foco instanceof HTMLInputElement && ((foco.id === 'l-nome' && menu.contains(foco)) || foco.dataset.espelho === 'l-nome')) { atualizarListaLobby(l); return }
  menu.classList.remove('oculto')
  const nv = l.cfg?.nivel ? nivel(l.cfg.nivel) : null
  const eu = l.membros.find((m) => m.id === l.meuId)
  menu.innerHTML = `<div class="m-fundo">${FUNDO_MENU}</div><div class="cartao sala"><span class="hud-cod">SYS.SEC // RJ-01</span>
    <h2>Sala <span class="codigo">${l.codigo}</span></h2>
    ${nv ? (l.cfg?.curto ? `<p><b>Surto Curto</b> · Nível ${nv.n} · <b>${nv.nome}</b> · ${(surto(nv.n).populacao / 1000).toLocaleString('pt-BR')} mil · ${nv.sp} SP · 12 min</p>` : `<p>Nível ${nv.n} · <b>${nv.nome}</b> · ${nv.sp} SP · ${fmtMin(nv.duracaoS)}</p>`) : ''}
    <div class="convite"><input id="l-link" readonly value="${l.convite}"><button id="l-conv" class="grande">${icone('online')} Convidar</button></div>
    <p class="mini" id="l-copiado">Mande o link para um ou mais amigos (até 4 pessoas). Quem abrir entra direto na sala.</p>
    <ul class="membros"></ul>
    <p class="modo"></p>
    <label>Seu nome <input id="l-nome" type="text" enterkeyhint="done" autocomplete="nickname" maxlength="16" value="${eu?.nome ?? ''}"></label>
    <div class="linha"><button id="l-exe" class="azul">Ir para o exército</button><button id="l-zum" class="verde">Ir para a horda</button></div>
    ${l.souHost ? '<button id="l-go" class="grande">Começar</button>' : '<p>Esperando quem criou a sala começar…</p>'}
    <button id="l-sair">Sair da sala</button>
  </div>`
  atualizarListaLobby(l)
  ;(document.getElementById('l-exe') as HTMLButtonElement).onclick = () => l.trocarTime(TIME_EXERCITO)
  ;(document.getElementById('l-zum') as HTMLButtonElement).onclick = () => l.trocarTime(TIME_ZUMBI)
  ;(document.getElementById('l-sair') as HTMLButtonElement).onclick = l.sair
  const nomeEl = document.getElementById('l-nome') as HTMLInputElement
  nomeEl.onchange = () => { const n = nomeLimpo(nomeEl.value, ''); if (n) { guardarNome(n); l.trocarNome(n) } }
  ;(document.getElementById('l-conv') as HTMLButtonElement).onclick = () => convidar(l.convite, l.codigo)
  if (l.souHost && l.comecar) (document.getElementById('l-go') as HTMLButtonElement).onclick = l.comecar
}

/** so a lista e o modo (sem refazer o cartao) */
function atualizarListaLobby(l: Lobby): void {
  const lado = (t: number) => (t === TIME_EXERCITO ? '<b class="azul">Exército</b>' : '<b class="verde">Horda</b>')
  const ul = menu.querySelector('.membros'), modo = menu.querySelector('.modo')
  if (ul) ul.innerHTML = l.membros.map((m) => `<li>${m.id === l.meuId ? '➤ ' : ''}${nomeLimpo(m.nome, 'Jogador')}${m.id === 0 ? ' (criou a sala)' : ''} · ${lado(m.time)}${m.lib ? ` · <span class="nv-lib">NV. ${m.lib[m.time === TIME_ZUMBI ? 1 : 0]}</span>` : ''}</li>`).join('')
  const md = modoDaSala(l.membros)
  if (modo) modo.innerHTML = md.modo === 'contra'
    ? '<b>Uns contra os outros:</b> exército de um lado, horda do outro.'
    : md.modo === 'juntos'
      ? `<b>Juntos contra a IA:</b> todos no ${md.iaTime === TIME_ZUMBI ? 'exército' : 'lado da horda'}; a IA joga ${md.iaTime === TIME_ZUMBI ? 'a horda' : 'o exército'}.`
      : `Só você por enquanto. Sem amigo, a IA joga ${md.iaTime === TIME_ZUMBI ? 'a horda' : 'o exército'}.`
}

/** compartilhar do celular (WhatsApp etc.) ou copiar o link */
function convidar(link: string, codigo: string): void {
  const aviso = document.getElementById('l-copiado')
  const copiado = (ok: boolean) => { if (aviso) aviso.innerHTML = ok ? '<b>Link copiado.</b> Cole na conversa com seus amigos.' : 'Copie o link do campo acima.' }
  const nav = navigator as Navigator & { share?: (d: ShareData) => Promise<void> }
  if (nav.share && TOQUE) {
    nav.share({ title: 'Quarentena', text: `Entra na minha sala do Quarentena (código ${codigo}):`, url: link }).catch(() => {})
    return
  }
  const campo = document.getElementById('l-link') as HTMLInputElement | null
  navigator.clipboard?.writeText(link).then(() => copiado(true)).catch(() => { campo?.select(); copiado(false) })
  if (!navigator.clipboard) { campo?.select(); copiado(false) }
}

mostrarMenu()

// atalhos de desenvolvimento (verificacao): ?auto=exercito|horda (mapa e pop livres, nao grava),
// ?auto=tutorial|tutorial-horda (nivel 1 com o guia completo), ?nivel=N&lado=horda (nivel direto)
const auto = params.get('auto')
// link de convite (?sala=CODIGO): entra direto na sala do amigo
const convite = conviteDaUrl(location.search)
if (convite && !auto) entrarNaSala(convite.codigo, convite.local, TIME_EXERCITO, nomeLimpo(meuNome(), ''))
const nivelUrl = Number(params.get('nivel') ?? 0)
if (auto === 'tutorial-horda' || auto === 'tutorial') iniciarPartida(salaDoNivel(1), [{ id: 0, time: auto === 'tutorial' ? TIME_EXERCITO : TIME_ZUMBI, nome: 'Você' }], 0, 'solo', undefined, undefined, undefined, { registrar: false, guiaCompleto: true })
else if (import.meta.env.DEV && nivelUrl >= 1 && nivelUrl <= NIVEIS.length) comecarNivel(nivelUrl, params.get('lado') === 'horda' ? 'horda' : 'exercito', false, false)
else if (auto) iniciarPartida({ mapa: params.get('mapa') ?? 'procedural', populacao: Number(params.get('pop') ?? 30000), semente: 7 }, [{ id: 0, time: auto === 'horda' ? TIME_ZUMBI : TIME_EXERCITO, nome: 'Você' }], 0, 'solo', undefined, undefined, undefined, { registrar: false })
