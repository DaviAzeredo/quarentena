# Quarentena

RTS de contenção de surto em cidade real. Roda no navegador, celular primeiro, com o aparelho deitado.
Até 4 jogadores online: 2 no exército e 2 na horda. Faltando o exército humano, a IA defende.

- **Mapas:**
  - Copacabana e Ilha do Fundão, tirados do OpenStreetMap.
  - Cidade procedural com rio e pontes.
- **Entidades:** até 100 mil, entre civis, zumbis e soldados.
- **Prédios:** andares reais, com escada de 18 degraus por andar.
  - Tropas, civis e zumbis sobem degrau por degrau, ao vivo.
  - Quem está no teto precisa de resgate. Se não vier, os zumbis invadem e sobem até pegar.

Mapa: © OpenStreetMap contributors, licença ODbL.

## Jogar

```bash
npm install
npm run dev        # http://localhost:5173
npm run dev-rede   # mesma rede: abra no celular pelo IP mostrado
npm run build      # dist/ estatico (base relativa, serve em subpasta do github.io)
```

### Comandos

| Gesto | Ação |
| --- | --- |
| Arrastar com 1 dedo | Mover o mapa (ou desenhar, nas ferramentas de corredor e bombardeio) |
| Pinça | Zoom |
| 2 dedos na vertical | Inclinar a câmera |
| Toque num prédio | Painel do prédio: ver por dentro (corte por andar), guarnecer, barricar e pedir resgate |

### Exército

- **Dinheiro:** renda de $45/s mais $2 por zumbi abatido.

1. **Preparação, com o tempo parado:**
   - **Zona segura:** você toca os cantos e a zona se molda às ruas. Prédio com metade ou mais dentro entra inteiro, o muro sobe na calçada e as portas que atravessam a fronteira são lacradas. Os muros brilham com uma aura azul.
   - **Esquadrões de infantaria (8 soldados, móveis):** desembarcam onde você tocar e andam pela rua. Toque num esquadrão para ver as informações e mandá-lo mover. Sozinhos, eles:
     - recuam para perto de amigos quando a horda é muito maior;
     - sobem 2–3 andares num prédio próximo (vantagem de altura) e descem quando a área acalma;
     - flanqueiam quando outro esquadrão já está no mesmo grupo;
     - dão um passo para trás quando um zumbi encosta.
   - **Portão:** só deixa passar civil.
   - **Guarnições fixas:** Atirador, Morteiro e Metralhadora. Ficam no andar escolhido e atiram mais longe quanto mais alto estiverem. A lotação depende do tamanho do prédio (8 a 160 soldados).
   - **Barricadas:** na porta e nos patamares da escada. O HP aparece no painel e na altura do bloco laranja. Barricada inteira não se compra de novo; danificada, você paga só o conserto.
   - **Corredores:** setas que guiam civis em pânico.
   - **Pontos de contenção:** dois anéis. O externo atrai civis e o interno os segura.
2. **Combate:**
   - **Apoio:** bombardeio em linha (mata civis também), helicóptero de ataque, resgate no teto e drone. O drone tem deslocamento livre e varredura de 45 m que revela estaladores escondidos.
   - **Munição:** tropa num prédio dentro de zona tem munição infinita. Fora da zona, os pentes acabam.
   - **Reforço:** guarnição nova desembarca na porta e sobe a escada antes de atirar.

### Horda

- **Preparação:** você escolhe até 3 focos, escondidos do exército.
- **Biomassa:** cada infecção dá biomassa, gasta em:
  - **Marca de horda:** atrai zumbis sem alvo.
  - **Grito:** puxa os zumbis de 60 m para um ponto.
  - **Mutações:**
    - Corredor: rápido.
    - Baiacu: muita vida e ataque; arromba muro e barricada.
    - Estalador: se esconde num prédio e embosca quem passa na porta. Fica invisível para o exército até um soldado chegar a 20 m ou um drone passar por cima. A horda da IA também arma emboscadas.
  - **Novo foco:** infecta um civil isolado.

### Fim

- **Exército vence** quando não sobra zumbi. Estrelas pela % de civis vivos: 25, 50 e 75%.
- **Horda vence** quando não sobra civil, ou quando todas as zonas caíram e não sobrou soldado.
- **Limite de tempo:** 30 min de jogo. Aí decide o tamanho do surto.

### Online

1. Menu › Online.
2. Uma pessoa cria a sala e as outras entram com o código de 5 letras.
3. Cada um escolhe o lado.

O lockstep é determinístico e o host espera o par mais lento (ack por quadro, folga de 12 ticks); só o host muda a velocidade. o host carimba os comandos de todos no tick e repassa os lotes. A cada 60 ticks os pares comparam uma assinatura FNV-1a do estado.

Há dois transportes:

- **"Abas deste aparelho":** usa BroadcastChannel. Serve para testar.
- **"Internet":** usa WebRTC via PeerJS. O broker público `0.peerjs.com` só faz o aperto de mão. Nenhum dado do jogador é enviado, só o código aleatório da sala.

## Visual

- **Sol:** fixo, de fim de tarde, vindo de sudoeste. A sombra projetada dos prédios no chão e a luz das fachadas usam o mesmo vetor.
- **Prédios:** fachadas em 8 tons de cidade costeira, janelas por andar (algumas acesas), térreo escuro, oclusão no pé do prédio e lajes com casa de máquinas.
- **Chão e água:** asfalto com faixa nas avenidas, calçada, praia e parques do OSM, e árvores nos parques e ao longo das avenidas. A água fica mais escura com a profundidade (distância até a terra) e tem espuma na beira.
- **Céu:** em gradiente, com neblina atmosférica.

## Ritmo

Cada passo do mundo vale 0,4 s de jogo. O 1× de agora é o 4× da primeira versão, sem custar quatro passos por tick. Recargas e durações são contadas em segundos de jogo.

## Arquitetura

```
src/nucleo/   simulacao pura (sem DOM, sem three, sem Math.random/sin/cos): roda igual em Node,
              no Worker e em cada par. Grade de 3 m, campos de fluxo por Dial (custo 2/3, sem
              cortar quina), hash espacial duplo por contagem, entidades em SoA, LOD de decisao.
src/worker/   laco da simulacao; devolve posicoes Int16 (x*4) por buffer transferivel
src/render/   three.js: chao numa textura, predios numa geometria com corte por predio
              (textura de altura + pontilhado), 100k pontos num THREE.Points interpolado na GPU
src/entrada/  gestos de toque e mouse
src/rede/     relogio do lockstep, sala (host relay), BroadcastChannel e PeerJS
src/ui/       HUD, ferramentas, paineis
ferramentas/  pureza, prova, perf, baixarOsm, converterOsm
```

## Provas

```bash
npx vitest run      # 27 testes (inclui bombardeio, helicoptero, brutamonte, marca, grito, gestos via navegador a parte): campos, hash, contagio, muro/portao, municao, escada degrau
                    # a degrau, invasao ate o 10o andar, barricada de patamar, resgate,
                    # tropa so atira ao chegar, lockstep 2x2, fim de partida
npm run pureza      # nucleo sem DOM/three/relogio/aleatorio/transcendental: 0 violacoes
npm run prova       # mesma semente -> mesma assinatura; outra semente -> outra
npm run perf -- 100000 [mapa.json] [fracaoZumbi]
```

### Rodada de otimização (2026-12-04)

- **Hash espacial com listas encadeadas:** o custo agora é O(entidades). A versão anterior varria as ~600 mil células do mapa duas vezes por passo.
- **Campo de alvo mascarado:** só se espalha perto de zumbi.
- **Civil calmo:** olha em volta a cada 1,6 s e fica mais tempo parado.
- **Quadros:** os buffers vão e voltam entre o worker e a tela, sem gerar lixo de memória.

Comparação lado a lado, mesmo momento e mesma máquina, com 100k entidades:

| Mapa | Antes | Agora |
| --- | --- | --- |
| Copacabana | 30,6 ms | 23,3 ms |
| Fundão | 42,2 ms | 32,2 ms |

A máquina estava sob mais carga do que nas medições da tabela abaixo, por isso os números absolutos não batem com ela.

`node ferramentas/medirNavegador.mjs URL` mede o worker dentro de um Edge sem janela, por CDP. No painel do app o tempo é estrangulado.

### Desempenho medido

Medido em 2026-12-03 com Node 24, num notebook. Conta: 100k entidades, média por passo do mundo.

| Cenário | Passo médio | Celular (×4, estimado) |
| --- | --- | --- |
| Procedural, surto normal | 9,7 ms | ~39 ms ✅ |
| Copacabana, surto normal | 10,2 ms | ~41 ms ✅ |
| Procedural, 96 mil zumbis | 16,6 ms | ~66 ms ⚠️ |
| Copacabana, 94 mil zumbis, 31 mil dentro de prédios | 19,1 ms | ~76 ms ⚠️ |

- **Meta:** 10 Hz no celular, ou seja ≤ 60 ms por passo.
- **Pior caso:** com a cidade quase toda infectada, o celular de referência roda em ~8 Hz. A partida fica um pouco mais lenta e o lockstep segura todos juntos.
- **Fator ×4:** é estimativa, não foi medido em aparelho real.
- **No navegador do notebook:** 60 fps com 100k pontos e 8 draw calls.

## Mapas reais

```bash
node ferramentas/baixarOsm.mjs        # Overpass -> fontes/osm-bruto/ (fora do git)
node ferramentas/converterOsm.ts      # -> public/mapas/<id>.json + indice.json
```

- **Recortes:** ficam em `ferramentas/cidades.mjs`.
- **Litoral:** OSM deixa terra à esquerda e água à direita da linha. O conversor classifica cada região da grade por voto.
- **Prédio sem andar no OSM:** o número de andares é semeado pelo id e cresce com a área.
