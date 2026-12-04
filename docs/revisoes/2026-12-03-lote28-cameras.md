# Revisão — Lote 28: câmeras na sala (ligar e distribuir)

**Data:** 2026-12-03 · **Engenheiro:** eng-frontend · **Revisor:** revisor-codigo · **Veredito:** APROVADO

## O que mudou
- **Protocolo:** `PROTOCOL = 2`. Quem está na 0.6.x é barrado com o aviso de atualizar.
- **Transmissão da câmera:** cada câmera é um `Broadcaster` próprio, com id `telao-<código>-cam-<10>`.
  - Formato: 640x360, 24 fps, 500 kbps, sem áudio.
  - Ao trocar o dispositivo com a câmera ligada, o vídeo é substituído sem derrubar ninguém.
- **Anfitrião:**
  - guarda as câmeras e as lista na mensagem `room`;
  - recusa a sétima câmera com `camera-full`;
  - repassa as câmeras na troca de anfitrião.
- **Recepção:** todo membro recebe automaticamente as câmeras ligadas, numa conexão separada da tela. Uma câmera que cai não é reconectada em laço.
- **Interface:**
  - botão de câmera na barra, com popover para escolher o dispositivo e ligar ou desligar;
  - a câmera sempre começa desligada ao entrar na sala;
  - a sua câmera aparece espelhada;
  - versão funcional do layout: faixa no canto quando há tela no palco, grade quando não há.
- **Smoke:** usa câmera falsa (`use-fake-device-for-media-stream`, só no script). O `use-fake-ui-for-media-stream` ficou de fora porque quebrava o seletor de tela.

## Testes
- `npm test`: 46/46.
- Smoke (sem a fase 0): OK. Confere que Beto e o anfitrião recebem a câmera da Caio em 640 de largura, que ela sobrevive à troca de anfitrião e que para quando a Caio sai da sala.

## Achados
- **Bloqueadores:** nenhum.
- **Importantes**, que vão para o lote 29:
  1. O botão tem `aria-pressed` e ao mesmo tempo abre um popover. O estado deve ir para o nome acessível.
  2. O `#camera-switch` fica `disabled` enquanto liga, e o foco se perde. Além disso, a mudança de estado não é anunciada ao leitor de tela.
  3. Faltam testes para: expulsão com câmera ligada, desligar pelo botão, troca de dispositivo, grade sem tela e anfitrião com câmera saindo da sala.
- **Sugestões:**
  - lista de bloqueio de expulsos no `Broadcaster`, para a tela e para a câmera;
  - comentário sobre os 15 s de acomodação na troca de anfitrião;
  - tirar o `syncCameras` de dentro do `renderRoom`;
  - fechar a chamada anterior da câmera antes de guardar a nova.

## Não verificado
Câmera real, leitor de tela e um limite de 6 câmeras com pessoas reais.
