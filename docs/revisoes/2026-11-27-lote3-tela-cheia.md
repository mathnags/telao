# Revisão: Lote 3 (tela cheia para quem assiste)

- **Data:** 2026-11-27
- **Revisor:** revisor-codigo
- **Escopo:** diff não commitado de `src/app.js`, `src/index.html` e `scripts/smoke.js` (base `7baab38`)
- **Veredito:** **APROVADO**, com 2 itens Importantes para corrigir logo

## Verificações feitas

- Li o diff inteiro e o `src/app.js` completo. Conferi `src/style.css` (as classes `.check`, `.muted` e `.small` já existem) e os tipos de erro do PeerJS 1.5.5 em `node_modules/peerjs/dist`.
- Não rodei nada. O orquestrador já informou `npm test` 10/10 e `npm run smoke` OK. Não rodei o smoke porque ele captura a tela.

## Pontos conferidos que estão corretos

- **Gesto do usuário:** `requestFullscreen` (`src/app.js:120`) roda antes do primeiro `await` de `watch()`, ainda dentro da ativação do submit. O smoke usa `userGesture=true` (`scripts/smoke.js:39`) para simular isso.
- **Atalho F enquanto alguém digita:** o handler (`src/app.js:179-181`) só age com a view `watch` visível. Essa view não tem campo de texto, e o campo `#code` fica na `home`, que está oculta nesse momento. Ele ignora `e.repeat` e Ctrl/Alt/Meta, então Ctrl+F e a tecla segurada não disparam o atalho. Não encontrei bug aqui.
- **Storage:** leitura (`src/app.js:185-189`) e escrita (`src/app.js:114-118`) estão em try/catch com o motivo comentado. Quando a leitura falha, a caixa fica desmarcada, que é um padrão seguro.
- **Saída da tela cheia:** `endWatch` e `leave` só chamam `exitFullscreen` quando existe `fullscreenElement`, e o `.catch` impede uma rejeição sem tratamento. O rótulo do botão é atualizado por `fullscreenchange`, então o Esc nativo também é coberto.
- **Acessibilidade:** a caixa está dentro de um `<label>`, o botão tem texto visível e o atalho também está escrito em texto (`src/index.html:73`), não só em `title`.
- **Convenções:** código e comentários em inglês, textos da interface em pt-BR, nenhum segredo, comentários explicam o porquê.

## Bloqueadores

Nenhum.

## Importantes

1. **`src/app.js:147`: um erro não fatal do PeerJS tira o espectador da tela cheia com o vídeo ainda rodando.**
   `peer.on('error')` agora chama `endWatch` para qualquer erro. O PeerJS emite `network` ("Lost connection to server.") quando cai só o WebSocket do servidor de sinalização (`bundler.mjs:1537`), mas a chamada WebRTC continua ponto a ponto. Com isso, uma oscilação do servidor no meio da partida tira o espectador da tela cheia e troca "Assistindo" por uma mensagem de erro enquanto o vídeo continua tocando. O fim real da transmissão já é tratado pelo `conn.on('close')` (`src/app.js:135`). O handler também não confere `peer === viewerPeer`, ao contrário da linha 135.
   **Sugestão:** só encerrar se ainda não chegou vídeo e se o peer é o atual, por exemplo:
   `peer.on('error', (err) => peer === viewerPeer && !$('remote').srcObject && endWatch(Telao.errorMessage(err.type)));`
   Se a ideia for avisar sobre a queda mesmo assim, mude só o texto e não saia da tela cheia.

2. **`docs/backlog.md`: o lote não tem tarefa no backlog.**
   As tarefas vão de T1 a T4 e nenhuma cobre a tela cheia. Pelo processo do `CLAUDE.md`, cada lote sai do backlog. Registre uma tarefa (por exemplo, T5 "Tela cheia para quem assiste") com o critério de aceite que o smoke já cobre, marque como feita no commit e atualize o `STATUS.md`.

## Sugestões

1. **`src/app.js:120` com `src/app.js:128`, `:153` e `:164`: corrida com uma tela cheia ainda pendente.** `requestFullscreen` resolve de forma assíncrona. Se `newPeer()` falhar logo (IPC de `iceServers`) ou se a pessoa clicar em Sair antes da janela terminar de entrar em tela cheia, `fullscreenElement` ainda é `null`, a saída é pulada e a tela cheia entra depois, já com erro ou na home. A probabilidade é baixa e o Esc resolve. Uma correção curta é sair dentro do `then` quando a tentativa já acabou: `.then(() => viewerPeer === null || $('watch').hidden ? document.exitFullscreen() : 0)`, ou algo equivalente.
2. **`src/app.js:183`: o rótulo "Sair da tela cheia (F)" quase nunca aparece.** O elemento em tela cheia é o `<video>`, então o botão fica escondido enquanto o rótulo está ativo. Não causa dano. Dá para manter um rótulo fixo ou deixar como está.
3. **`src/index.html:70`: acrescentar `aria-keyshortcuts="F"` ao botão `#fullscreen`**, para que leitores de tela anunciem o atalho.
4. **`src/app.js:115`:** `removeItem` deixaria a intenção mais clara do que gravar `''` quando a caixa está desmarcada. É só legibilidade; o comportamento é o mesmo.

---

## Correções aplicadas pelo COO (2026-11-27)
- **Importante 1:** o erro do peer só encerra a sessão se ela for a atual e o vídeo ainda não tiver começado. Uma queda do servidor de sinalização não tira mais o espectador da tela cheia (`src/app.js`).
- **Importante 2:** criei a T5 em `docs/backlog.md` e a H7 em `docs/01-prd.md`, e atualizei o `STATUS.md`.
- **Sugestão:** `aria-keyshortcuts="F"` aplicado. As outras ficaram de fora porque têm impacto baixo (o Esc resolve a corrida).

Verificação: `npm test` passou 10/10. `npm run smoke` passou, conferindo que a caixa abre em tela cheia, que F alterna e que a tela cheia sai quando a transmissão termina. Reconstruí o `.exe` e o conferi pelo CDP.
