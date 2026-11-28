# Plano v0.6 — várias telas na mesma sala (esqueleto)

**Estado:** implementado no formato **uma tela por vez** (lotes 10 e 11). A grade com todas as telas fica como opção futura.

## Andamento
- **Lote 10 (2026-11-28), feito:** o bug da lista de espectadores, o som (estéreo a 128 kbps, sem filtros de voz), o H.264 (o smoke mostrou o codificador NVIDIA por hardware), o painel "Diagnóstico" e o botão "Ocultar preview" na tela ao vivo. Ver `docs/revisoes/2026-11-28-lote10-som-desempenho.md`.
- **Lote 11 (2026-11-28), feito:** a sala com várias telas (tarefas 1 a 6): criar e entrar, chips das telas, compartilhar sem fechar a sala, expulsar pelo anfitrião e a sucessão do anfitrião sem cortar o vídeo. De quebra, foi corrigido um bug: depois do `destroy()`, o peer do PeerJS reconectava e segurava o id. Ver `docs/revisoes/2026-11-28-lote11-sala.md`.
- **Falta:** a qualidade limitada com muitos espectadores, o teste de captura WGC e o diagnóstico do lado de quem assiste. Limites aceitos: não há banimento (quem é expulso pode voltar com o código), nem segundo sucessor (se o sucessor também cair, a sala termina), nem limite de ritmo de mensagens.

## Ideia central (reaproveitar o que já existe)
- **Modelo "Google Meet"** (pedido do fundador): o anfitrião cria a sala, os outros entram e qualquer um pode compartilhar a tela. **A sala continua aberta mesmo quando ninguém está compartilhando**: ela só acaba quando a última pessoa sai. Se o anfitrião sair, o posto passa para outra pessoa (ver tarefa 5). Sem ninguém transmitindo, o palco mostra "Ninguém está compartilhando — clique em Compartilhar minha tela".
- A **sala** passa a ser um *diretório*. Quem cria a sala vira o **anfitrião**, no peer `telao-<código>` (o mesmo `peerIdFor` de hoje). O anfitrião guarda quem está na sala e quem está transmitindo. Ele pode transmitir ou não.
- **Cada pessoa que transmite** roda o `Broadcaster` de hoje, sem mudanças, no próprio peer `telao-<código>-<aleatório>`. O fluxo de assistir continua o mesmo: quem assiste conecta direto no peer de quem transmite.
- **Assistir uma tela por vez:** trocar de tela = sair de um `Broadcaster` e entrar em outro. Cada transmissor só envia vídeo para quem está olhando para ele, então a banda fica igual à de hoje.

## Mensagens (data channel com o anfitrião)
Todas são validadas por funções puras em `shared.js`, no mesmo padrão de `parseViewersMessage`:

| De → para | Mensagem |
|---|---|
| membro → anfitrião | conexão com `metadata {name}` (a mesma entrada de hoje) |
| membro → anfitrião | `{type:'share', peerId, label}` / `{type:'unshare'}` |
| anfitrião → todos | `{type:'room', members:[{id,name}], sharers:[{id,name,label}]}` |
| anfitrião → membro | `{type:'kicked'}` (como hoje) |
| anfitrião → transmissores | `{type:'kick', peerId}`: o transmissor chama `broadcaster.kick(peerId)` |

Validações:
- `peerId` de transmissor precisa começar com `telao-<código>-` e ter um tamanho máximo;
- só o anfitrião pode mandar `room` e `kick`, ou seja, as mensagens só são aceitas da conexão com o anfitrião;
- `label` e `name` passam por `sanitizeName`.

## Tarefas
1. **`shared.js`, classe `Room`** (lógica pura, com testes): `join`, `leave`, `setSharer`, `clearSharer`, `kick`, `snapshot()`, mais os parsers das mensagens acima. Reaproveitar `MAX_LISTED` e `sanitizeName`.
2. **`app.js`, tela inicial:** "Criar sala" (vira anfitrião) e "Entrar" (apelido + código). As duas levam à mesma tela da sala.
3. **`app.js`, tela da sala:**
   - lista de telas (chips com nome e rótulo) e um botão "Compartilhar minha tela", que abre o seletor atual (`openPicker`/`captureSource`);
   - o vídeo assistido fica no `#stage`; clicar em outro chip troca de tela;
   - a própria transmissão aparece num preview pequeno, com o botão **"Ocultar preview"** (pedido do fundador, para ganhar desempenho). Ao ocultar: `preview.srcObject = null` e o elemento fica `hidden`, o que para a decodificação e a renderização locais, mas não mexe no envio. A escolha fica salva com `pref`. Vale também para o `#preview` da tela "ao vivo" de hoje. Teste no smoke: com o preview oculto, a transmissão continua chegando a quem assiste.
4. **Expulsar:** só o anfitrião vê o ×. Ele expulsa da sala e manda `kick` para os transmissores.
5. **Saída do anfitrião, que é passada adiante** (decisão do fundador):
   - **Sucessor determinístico:** é o membro mais antigo da lista `members` do último `room`, que está em ordem de entrada. Todo mundo conhece essa lista, então ninguém precisa votar.
   - **Saída normal:** o anfitrião manda `{type:'handoff', to:id}` e desconecta.
   - **Queda** (o canal do anfitrião fecha): vale a mesma regra.
   - **O sucessor assume o peer `telao-<código>`.** O servidor do PeerJS demora alguns segundos para liberar o id, então ele tenta de novo com espera crescente, por até ~15 s.
   - **Os demais se reconectam** ao `telao-<código>`, também tentando de novo. O novo anfitrião remonta a sala a partir de quem reconecta. Cada transmissor reenvia `share`, e a transmissão não cai, porque o vídeo vai direto de quem transmite para quem assiste.
   - **Durante a troca,** a tela mostra "Trocando de anfitrião…".
   - **Testes:** a regra do sucessor e o `handoff` ficam na classe `Room` (lógica pura). O smoke ganha uma fase em que o anfitrião sai e a sala continua.
6. **Smoke:** nova fase com 3 janelas (anfitrião, transmissor A, transmissor B). O espectador troca de A para B, conferindo o track e o fim do stream anterior. Também cobre a expulsão.
7. Atualizar PRD (história nova), arquitetura, README, `STATUS.md` e uma revisão em `docs/revisoes/`. Passa pelo `revisor-codigo`.

## Riscos e observações
- **A 0.6 não conversa com a 0.5.** O formato da sala muda, então todos precisam estar na 0.6. A atualização automática resolve, e este é o primeiro teste real dela. Vale a tela de entrada mostrar "versões diferentes" quando a mensagem `room` não chegar.
- No formato **grade**, cada transmissor envia para todos os espectadores. Se essa opção vier, a qualidade dos quadrados precisa ser limitada (`maxBitrate` baixo + 720p).
- O servidor público do PeerJS não garante que um id fique livre. Se o `telao-<código>-<aleatório>` colidir, gerar outro.

## Desempenho (para comparar com o Discord)
Em ordem de ganho por esforço. **Medir antes de mudar:** `getStats()` → `outbound-rtp` nos campos `encoderImplementation`, `powerEfficientEncoder`, `qualityLimitationReason` e fps enviados. Vale mostrar isso num painel "diagnóstico" escondido.
1. **Codificação por hardware (H.264).** Hoje o WebRTC provavelmente escolhe VP8/VP9 por software (`libvpx`), o que gasta CPU e trava junto com o jogo. A ideia é forçar H.264 com `RTCRtpTransceiver.setCodecPreferences` para usar a GPU (NVENC/AMF/QuickSync via Media Foundation). Conferir se `encoderImplementation` deixa de ser `libvpx`. É o maior ganho provável.
2. **Uma codificação por espectador.** Na malha, cada conexão tem o próprio codificador, então 4 pessoas assistindo = 4 codificações. O Discord codifica uma vez e um servidor (SFU) distribui. Opções:
   - **sem servidor:** limitar a qualidade quando houver muitos espectadores (por exemplo, acima de 3 → 720p);
   - **com servidor** (custo/infra, ADR nova): uma SFU como LiveKit ou mediasoup. Só se o fundador quiser.
3. **Captura:** testar se o Chromium está usando o Windows Graphics Capture e não o GDI para janelas (flags do Electron). Também testar capturar a tela inteira em vez da janela do jogo, que costuma ser mais leve em tela cheia exclusiva.
4. **Ocultar o preview** (já previsto acima): ganho pequeno.

## Bug encontrado na 0.5 (corrigir antes de tudo)
**Quem sai continua aparecendo na lista de espectadores.** Relato do fundador: os amigos saíram e os nomes ficaram na sala.
- **Causa provável:** o `Broadcaster` (`src/shared.js:120-122`) só remove o espectador nos eventos `close`/`error` do PeerJS. Esses eventos não disparam de forma confiável quando o outro lado fecha o app de repente, nem quando a rede cai (problema conhecido do PeerJS).
- **Correção:** também ouvir `call.peerConnection` → `connectionstatechange` e remover quando o estado for `failed` ou `closed`. Para `disconnected`, esperar uns ~5 s e remover se não voltar. Vale também na `Room` da 0.6.
- **Teste:** um teste unitário com um `peerConnection` falso que muda de estado, e uma fase do smoke em que o espectador fecha a janela sem clicar em "Sair". O nome tem que sumir da lista do host em até ~10 s.

## Som abafado (relato do fundador)
Causas prováveis, da mais para a menos provável:
1. **Opus no padrão de voz do WebRTC:** mono e ~32 kbps, porque a SDP não pede estéreo. Música e som de jogo ficam abafados.
   - **Correção:** usar o `sdpTransform` do PeerJS (nas opções de `call` e `answer`) para pôr `stereo=1;sprop-stereo=1;maxaveragebitrate=128000` no `fmtp` do Opus;
   - no sender de áudio, `setParameters` com `encodings[0].maxBitrate = 128000`;
   - `contentHint = 'music'` na faixa de áudio que sai.
2. **Processamento de voz na captura do jogo:** hoje `src/app.js:123` só passa `restrictOwnAudio`. A ideia é passar explicitamente `echoCancellation:false, noiseSuppression:false, autoGainControl:false`, para o Chromium não tratar o som do jogo como voz.
3. *(Descartada como causa do relato: o fundador transmite sem microfone. Vale só como melhoria.)* **Microfone com cancelamento de eco** (`app.js:152`): o AEC pode "abaixar" o som do PC enquanto alguém fala. Se ainda abafar com o microfone ligado, trocar para `echoCancellation:false`. O áudio de voz do grupo continua no Discord.
4. **Lado de quem assiste:** `jitterBufferTarget = 0` deixa o atraso mínimo, mas pode causar pequenos cortes no áudio. Se os itens 1 a 3 não resolverem, testar 50–100 ms só no áudio.

**Teste:** o painel de diagnóstico mostra `inbound-rtp` de áudio, com `audioLevel`, os bytes/s (deve ficar ~128 kbps) e os `channels` do codec negociado (2). No smoke, conferir que a SDP final tem `stereo=1`.
