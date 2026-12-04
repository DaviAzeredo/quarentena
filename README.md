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

1. **Preparação, com o tempo parado:**
   - **Zona segura:** você toca os cantos e o muro sobe sozinho.
   - **Portão:** só deixa passar civil.
   - **Guarnições:** Infantaria, Atirador, Morteiro e Metralhadora. Ficam no andar que você escolher e atiram mais longe quanto mais alto estiverem.
   - **Barricadas:** na porta e nos patamares da escada.
   - **Corredores:** setas que guiam civis em pânico.
   - **Pontos de contenção:** dois anéis. O externo atrai civis e o interno os segura.
2. **Combate:**
   - **Apoio:** bombardeio em linha (mata civis também), helicóptero de ataque e resgate no teto.
   - **Munição:** tropa num prédio dentro de zona tem munição infinita. Fora da zona, os pentes acabam.
   - **Reforço:** guarnição nova desembarca na porta e sobe a escada antes de atirar.

### Horda

- **Preparação:** você escolhe até 3 focos, escondidos do exército.
- **Biomassa:** cada infecção dá biomassa, gasta em:
  - **Marca de horda:** atrai zumbis sem alvo.
  - **Grito:** puxa os zumbis de 60 m para um ponto.
  - **Mutações:**
    - Brutamonte: quebra muro 5× mais rápido.
    - Corredor: rápido.
    - Uivador: espalha o pânico.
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
