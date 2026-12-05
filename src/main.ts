import './estilo.css'
import { Jogo } from './jogo.ts'
import { Interface } from './ui/interface.ts'
import { gerarCidade, type MapaCompacto } from './nucleo/mapa.ts'
import { TIME_EXERCITO, TIME_ZUMBI, type ConfigPartida } from './nucleo/mundo.ts'
import { Relogio, type Lote } from './rede/driver.ts'
import { Host, TransporteLocal, TransportePeer, codigoAleatorio, type ConfigSala, type Conexao, type MembroSala, type MsgRede, type Transporte } from './rede/sala.ts'

const canvas = document.getElementById('c') as HTMLCanvasElement
const uiRaiz = document.getElementById('ui') as HTMLElement
const menu = document.getElementById('menu') as HTMLElement

interface MapaInfo { id: string; nome: string; populacao: number }
let mapas: MapaInfo[] = [{ id: 'procedural', nome: 'Cidade procedural (rio e pontes)', populacao: 30000 }]

async function carregarMapa(id: string, semente: number): Promise<MapaCompacto> {
  if (id === 'procedural') return gerarCidade(semente, 2100, 1800)
  const r = await fetch(`mapas/${id}.json`)
  if (!r.ok) throw new Error('mapa ' + id + ' indisponivel')
  return r.json()
}

/** monta a lista de jogadores da simulacao: humanos na ordem da sala + defesa da IA se faltar exercito */
function configDe(membros: MembroSala[], cfg: ConfigSala): ConfigPartida {
  const jogadores = membros.map((m) => ({ time: m.time, humano: true }))
  if (!jogadores.some((j) => j.time === TIME_EXERCITO)) jogadores.push({ time: TIME_EXERCITO, humano: false })
  return { semente: cfg.semente, populacao: cfg.populacao, jogadores, zumbisPorFoco: 10 }
}

let partidaAtual: { parar: () => void } | null = null

async function iniciarPartida(cfgSala: ConfigSala, membros: MembroSala[], meuIdx: number, papel: 'solo' | 'host' | 'cliente', host?: Host, conexao?: Conexao, aoLoteCliente?: (f: (l: Lote) => void) => void): Promise<void> {
  menu.classList.add('oculto')
  partidaAtual = { parar: () => {} }
  uiRaiz.innerHTML = '<div class="carregando">Carregando cidade…</div>'
  let mapa: MapaCompacto
  try { mapa = await carregarMapa(cfgSala.mapa, cfgSala.semente) } catch (e) { alert(String(e)); partidaAtual = null; mostrarMenu(); return }
  const cfg = configDe(membros, cfgSala)
  const jogo = new Jogo(canvas, mapa, cfg, meuIdx)
  let relogio: Relogio | null = null
  const assinaturas = new Map<number, number>()
  const saida = (k: string, a: number[]) => {
    if (papel === 'cliente') conexao!.enviar({ t: 'cmd', k, a })
    else relogio!.enfileirar({ j: meuIdx, k, a })
  }
  const ui = new Interface(uiRaiz, jogo, saida, meuIdx)
  if (mapa.atribuicao) ui.avisar(mapa.atribuicao)
  const fps = document.createElement('div'); fps.className = 'fps'; uiRaiz.append(fps)
  jogo.aoQuadro = (q) => {
    if (relogio) relogio.processado = q.tick
    if (papel === 'cliente') conexao!.enviar({ t: 'ack', tick: q.tick })
    try { ui.atualizar(q.hud) } catch (e) { console.error(e) }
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
  const sair = () => { ui.destruir(); relogio?.parar(); jogo.parar(); host?.fechar(); conexao?.fechar(); partidaAtual = null; uiRaiz.innerHTML = ''; mostrarMenu() }
  ui.aoSair = sair
  partidaAtual = { parar: sair }
  ;(window as unknown as { quarentena: unknown }).quarentena = { jogo, ui, relogio: () => relogio, assinaturas }
}

// ------------------------------- menu -------------------------------

function mostrarMenu(): void {
  menu.classList.remove('oculto')
  const opMapas = mapas.map((m) => `<option value="${m.id}">${m.nome}</option>`).join('')
  menu.innerHTML = `<div class="cartao">
    <h1>QUARENTENA</h1><p class="sub">Contenha o surto. Salve a cidade. Ou devore-a.</p>
    <label>Cidade <select id="m-mapa">${opMapas}</select></label>
    <label>População <select id="m-pop"><option value="25000">25 mil</option><option value="50000" selected>50 mil</option><option value="100000">100 mil</option></select></label>
    <div class="linha"><button id="m-exe" class="grande azul">Exército</button><button id="m-zum" class="grande verde">Horda</button></div>
    <button id="m-on">Online · co-op · versus (até 2 × 2)</button>
    <button id="m-tela" class="mini">Tela cheia</button>
    <p class="mini">Celular deitado. Arraste para mover, pinça para zoom, dois dedos na vertical para inclinar.</p>
  </div>`
  const cfg = (): ConfigSala => ({ mapa: (document.getElementById('m-mapa') as HTMLSelectElement).value, populacao: Number((document.getElementById('m-pop') as HTMLSelectElement).value), semente: (Math.random() * 1e9) | 0 })
  ;(document.getElementById('m-exe') as HTMLButtonElement).onclick = () => { telaCheia(); iniciarPartida(cfg(), [{ id: 0, time: TIME_EXERCITO, nome: 'Você' }], 0, 'solo') }
  ;(document.getElementById('m-zum') as HTMLButtonElement).onclick = () => { telaCheia(); iniciarPartida(cfg(), [{ id: 0, time: TIME_ZUMBI, nome: 'Você' }], 0, 'solo') }
  ;(document.getElementById('m-on') as HTMLButtonElement).onclick = () => menuOnline(cfg())
  ;(document.getElementById('m-tela') as HTMLButtonElement).onclick = telaCheia
}

// celular: o primeiro toque em qualquer lugar ja pede tela cheia e trava deitado (como na Republica;
// o iPhone nao tem a trava e fica valendo a capa "gire o celular")
if (matchMedia('(hover: none) and (pointer: coarse)').matches) window.addEventListener('pointerup', () => telaCheia(), { once: true })

function telaCheia(): void {
  if (!matchMedia('(pointer: coarse)').matches) return
  document.documentElement.requestFullscreen?.().then(() => (screen.orientation as unknown as { lock?: (o: string) => Promise<void> }).lock?.('landscape').catch(() => {})).catch(() => {})
}

function menuOnline(cfg: ConfigSala): void {
  menu.innerHTML = `<div class="cartao">
    <h2>Online</h2>
    <label>Conexão <select id="o-tr"><option value="peer">Internet (WebRTC)</option><option value="local">Abas deste aparelho (teste)</option></select></label>
    <label>Seu lado <select id="o-time"><option value="0">Exército</option><option value="1">Horda</option></select></label>
    <div class="linha"><button id="o-criar" class="grande">Criar sala</button></div>
    <div class="linha"><input id="o-cod" placeholder="CÓDIGO" maxlength="5" autocapitalize="characters"><button id="o-entrar">Entrar</button></div>
    <p class="mini">Internet usa o broker público do PeerJS (0.peerjs.com) só para o aperto de mão. Nenhum dado seu é enviado, só o código da sala.</p>
    <button id="o-volta">Voltar</button></div>`
  const tr = (): Transporte => ((document.getElementById('o-tr') as HTMLSelectElement).value === 'local' ? new TransporteLocal() : new TransportePeer())
  const time = () => Number((document.getElementById('o-time') as HTMLSelectElement).value)
  ;(document.getElementById('o-volta') as HTMLButtonElement).onclick = mostrarMenu
  ;(document.getElementById('o-criar') as HTMLButtonElement).onclick = async () => {
    const host = new Host(tr(), codigoAleatorio(), time(), cfg)
    try { await host.abrir() } catch (e) { alert('Falha ao abrir sala: ' + e); return }
    const desenhar = () => lobby(host.codigo, host.membros, 0, true, (t) => host.trocarTime(t), () => {
      host.comecar()
      telaCheia()
      iniciarPartida(host.cfg, host.membros, 0, 'host', host)
    })
    host.aoMudar = desenhar
    desenhar()
  }
  ;(document.getElementById('o-entrar') as HTMLButtonElement).onclick = async () => {
    const codigo = (document.getElementById('o-cod') as HTMLInputElement).value.trim().toUpperCase()
    if (codigo.length !== 5) return
    let meuId = -1
    let ouvinteLote: ((l: Lote) => void) | null = null
    const pendentes: Lote[] = []
    let conexao: Conexao
    const aoMsg = (m: MsgRede) => {
      if (m.t === 'boasvindas') meuId = m.id
      else if (m.t === 'lobby') lobby(codigo, m.membros, meuId, false, (t) => conexao.enviar({ t: 'time', time: t }), () => {})
      else if (m.t === 'inicio') {
        telaCheia()
        iniciarPartida(m.cfg, m.membros, m.membros.findIndex((x) => x.id === meuId), 'cliente', undefined, conexao, (f) => { ouvinteLote = f; for (const l of pendentes.splice(0)) f(l) })
      } else if (m.t === 'lote') { const l = { tick: m.tick, cmds: m.cmds }; if (ouvinteLote) ouvinteLote(l); else pendentes.push(l) }
      else if (m.t === 'desync') console.warn('desync', m.tick)
      else if (m.t === 'cheia') alert('Sala cheia ou já começou')
    }
    try {
      conexao = await tr().entrar(codigo, aoMsg, () => { if (partidaAtual) alert('Host saiu'); })
      conexao.enviar({ t: 'oi', nome: 'Jogador', time: time() })
    } catch (e) { alert('Não conectou: ' + e) }
  }
}

function lobby(codigo: string, membros: MembroSala[], meuId: number, souHost: boolean, trocar: (t: number) => void, comecar: () => void): void {
  menu.classList.remove('oculto')
  const lado = (t: number) => (t === TIME_EXERCITO ? '<b class="azul">Exército</b>' : '<b class="verde">Horda</b>')
  menu.innerHTML = `<div class="cartao">
    <h2>Sala <span class="codigo">${codigo}</span></h2>
    <ul class="membros">${membros.map((m) => `<li>${m.id === meuId ? '➤ ' : ''}${m.nome} · ${lado(m.time)}</li>`).join('')}</ul>
    <p class="mini">Até 2 no exército e 2 na horda. Sem exército humano, a IA defende.</p>
    <div class="linha"><button id="l-exe">Ir para o exército</button><button id="l-zum">Ir para a horda</button></div>
    ${souHost ? '<button id="l-go" class="grande">Começar</button>' : '<p>Esperando o host começar…</p>'}
  </div>`
  ;(document.getElementById('l-exe') as HTMLButtonElement).onclick = () => trocar(TIME_EXERCITO)
  ;(document.getElementById('l-zum') as HTMLButtonElement).onclick = () => trocar(TIME_ZUMBI)
  if (souHost) (document.getElementById('l-go') as HTMLButtonElement).onclick = comecar
}

// mapas reais (gerados por ferramentas/converterOsm.ts)
fetch('mapas/indice.json').then((r) => (r.ok ? r.json() : [])).then((lista: MapaInfo[]) => { mapas = [...lista, ...mapas]; if (!partidaAtual) mostrarMenu() }).catch(() => {})
mostrarMenu()

// atalho de desenvolvimento: ?auto=exercito|horda inicia direto (usado na verificacao)
const auto = new URLSearchParams(location.search).get('auto')
if (auto) iniciarPartida({ mapa: new URLSearchParams(location.search).get('mapa') ?? 'procedural', populacao: Number(new URLSearchParams(location.search).get('pop') ?? 30000), semente: 7 }, [{ id: 0, time: auto === 'horda' ? TIME_ZUMBI : TIME_EXERCITO, nome: 'Você' }], 0, 'solo')
