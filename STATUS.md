# Status — Telão

**Fase atual:** 4 — Construção. v0.6.0 publicada em 2026-11-28 (sala com várias telas, som estéreo, H.264), autorizada pelo fundador. Download: https://github.com/mathnags/telao/releases/latest
**Atualizado em:** 2026-11-28

## Feito
- Decisões do fundador (2026-11-27): um app Electron para todos, sinalização PeerJS pública + STUN grátis (custo R$0), opção de incluir o som do PC, e pesquisa e marketing pulados.
- PRD + UX enxutos (`docs/01-prd.md`), arquitetura e ADR 0001.
- MVP (T1): escolha de tela ou janela com miniatura, transmitir e parar, código de 10 caracteres, assistir por código, contador de quem assiste, som opcional e TURN opcional via `.env`.
- Testes (T2): `npm test` passou 10/10 (código da sala, `Broadcaster`, ICE). O smoke e2e com PeerJS real passou e chegou a 1080p a ~56 fps em ~20 s.
- Revisão: aprovado com ressalvas (`docs/revisoes/2026-11-27-lote1-mvp.md`). Os 4 itens importantes foram corrigidos.
- Lote 2 (T3): `npm run dist` gera `dist/Telao-0.1.0-portable.exe` (~110 MB, sem instalação), conferido rodando. No `.exe`, o TURN opcional vai em `telao.env` ao lado do arquivo. Revisão: aprovado (`docs/revisoes/2026-11-27-lote2-exe.md`).
- Lote 3 (T5): tela cheia para quem assiste. A caixa "Assistir em tela cheia" fica lembrada; botão, tecla F e clique duplo alternam; a tela cheia sai sozinha quando a transmissão acaba. Conferido no smoke e2e. Revisão: aprovado (`docs/revisoes/2026-11-27-lote3-tela-cheia.md`).
- Lote 4 (bug do som): "Could not start audio source" acontecia porque o headset MCHOSE V9 PRO está em 7.1 (8 canais) e a captura de som do Windows no Chromium só aceita Estéreo (`0x88890008`). Agora a transmissão segue só com vídeo e avisa como corrigir. Revisão: aprovado (`docs/revisoes/2026-11-27-lote4-audio.md`).
- Lote 5: o som do PC agora funciona com o headset em 7.1. O app pede `restrictOwnAudio`, e o Chromium passa a usar o process loopback do Windows, que não depende do formato do dispositivo. Pico medido de 0,19 RMS com som tocando, e quem assiste recebe a faixa de áudio. Revisão: aprovado (`docs/revisoes/2026-11-27-lote5-audio-71.md`).
- Lote 6 (v0.2): som só da janela (process loopback do processo da janela; Discord fora), apelido obrigatório + lista de quem assiste no host, vídeo maior sem tela cheia (sem rolagem, 76–89% da altura), volume/Mudo para quem assiste, presets de qualidade (1080p60 … 480p30). `npm test` 14/14; smoke 3/3 cobrindo todos os itens. Revisão: `docs/revisoes/2026-11-27-lote6-v02.md`.
- Lote 7 (v0.3): trocar o que mostrar ao vivo, sem derrubar ninguém (`replaceTrack`; toda transmissão leva uma faixa de áudio, silenciosa se preciso), qualidade Automática como padrão e lista de quem assiste visível para todos (painel recolhível). `npm test` 19/19; o smoke prova a troca (o vídeo de quem assiste muda para a proporção da nova fonte, na mesma conexão). Revisão: `docs/revisoes/2026-11-27-lote7-v03.md`.
- Lote 8 (v0.4): novo visual com a skill impeccable (tese "o telão da sala", ícones SVG inline, fonte de título local de 22 KB, detector limpo) + áudio: microfone misturado ao som (liberado ao parar/trocar), captura da saída padrão ou de todas as saídas (dispositivo específico não suportado pelo Chromium, testado) e escolha da saída de quem assiste. `npm test` 20/20; o smoke cobre a mistura, a liberação do mic e o sinkId. Revisão: `docs/revisoes/2026-11-27-lote8-v04.md`.
- Lote 9 (v0.5): instalador NSIS por usuário + atualização automática via GitHub Releases (`electron-updater`; o CI publica `latest.yml` e `.blockmap`), testada de ponta a ponta contra um servidor local (detecta, baixa, confere o hash e mostra "Reiniciar e atualizar"); host pode expulsar alguém da sala. `npm test` 23/23; smoke verde com a fase de expulsar. Revisão: `docs/revisoes/2026-11-27-lote9-v05.md`.
- Lote 10 (rumo à v0.6, plano em `docs/plano-v0.6-varias-telas.md`). Corrigido: quem fecha o app some da lista (10–16 s). Som estéreo a 128 kbps, sem filtros de voz (era o "abafado"). H.264 preferido, e o smoke mostrou a codificação na placa NVIDIA. Na tela ao vivo, entraram o "Ocultar preview" e o painel "Diagnóstico", que mostra se a codificação vai pela placa ou pelo processador, os fps e o que limita a qualidade. `npm test` 25/25; smoke OK. Revisão: `docs/revisoes/2026-11-28-lote10-som-desempenho.md`. Ainda não foi publicado.
- Lote 11 (v0.6.0, publicada em 2026-11-28): a sala estilo Google Meet. Quem cria a sala é o anfitrião; qualquer um compartilha; quem assiste vê uma tela por vez e troca pelos chips; a sala fica aberta sem ninguém compartilhando e só termina quando o último sai; o anfitrião expulsa; se ele sair, o membro mais antigo assume sem cortar o vídeo de ninguém. Corrigido de quebra: o peer reconectava depois do `destroy()` e segurava o id. `npm test` 33/33; smoke com 3 janelas OK. Revisão: `docs/revisoes/2026-11-28-lote11-sala.md`.
- Lote 12 (visual minimalista + ícone): visual no estilo Apple (paleta neutra, fonte do sistema, botões em pílula, um só destaque laranja) e ícone próprio na janela, na barra de tarefas, no `.exe` e no instalador. A fonte de título saiu. `npm test` 33/33; smoke OK; `npm run dist` com o ícone embutido. Revisão: `docs/revisoes/2026-11-28-lote12-visual-icone.md`. O app não cita mais o Discord. Publicado na v0.6.1 (2026-11-28).
- Lote 13 (interação, referências do taste-skill): botões sobem 1 px no hover e afundam no clique, foco com anel laranja de 2 px, campos com anel suave, controles com 40 px de altura, o card de fonte sobe 2 px e a miniatura dá um leve zoom, e a tela inicial entra uma vez ao abrir o app. `npm test` 33/33; smoke OK sem a fase 0 da tecla F, que falha igual sem as mudanças porque a janela não pega foco no PC acessado remotamente. Sem screenshots, porque a captura falhou. Revisão: `docs/revisoes/2026-11-28-lote13-interacao.md`. Ainda não foi publicado.

- Distribuição (2026-11-27, autorizada pelo fundador): repositório público https://github.com/mathnags/telao. Uma tag `v*` dispara `.github/workflows/release.yml` (confere versão × tag, `npm test`, `.exe`, GitHub Release). Os amigos baixam em https://github.com/mathnags/telao/releases/latest. Primeira release: `v0.1.0`; a `v0.1.1` inclui a correção do som em headsets 7.1.

## Próximos passos
- A 0.6 não conversa com a 0.5: pedir para todo mundo abrir o app e clicar em "Reiniciar e atualizar" antes da próxima sessão. É o primeiro teste real da atualização automática.
- Testar a v0.6 com os amigos em redes diferentes: a sucessão do anfitrião e a troca de telas.
- Com os amigos, conferir no Diagnóstico se a codificação vai pela placa de vídeo. Sem H.264 por hardware, o OpenH264 pode ficar pior que o VP8.
- Mandar o link de releases/latest a um amigo e testar em outra rede. Se não conectar, configurar um TURN grátis em `telao.env`.
- O `.exe` não é assinado: o amigo verá o alerta do SmartScreen (Mais informações → Executar assim mesmo).

## Bloqueios / decisões pendentes do fundador
- Decidir se o × do anfitrião deve banir (hoje, quem é expulso pode voltar com o código, como na 0.5).
- Opcional: autorizar publicar um visualizador por link (T4), só se quiser que os amigos assistam sem instalar.
- Cada versão nova (commit + tag + push) continua exigindo autorização do fundador.
