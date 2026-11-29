# Revisão — Lote 21: rodada de simplificação

**Data:** 2026-11-29 · **Revisor:** revisor-codigo · **Veredito inicial:** MUDANÇAS NECESSÁRIAS · **Depois das correções:** aprovado pelo orquestrador (corrigido como pedido; conferido com testes, smoke, detector e screenshots)

Contexto: a quinta medição do impeccable deu 28/40 nas duas telas, e a nota parou de subir porque os recursos novos disputavam espaço. O fundador escolheu publicar a v0.6.3 e depois simplificar. A regra do lote foi tirar e unificar.

## Bloqueadores
1. A pref `fullscreen` era gravada no `fullscreenchange`. No fluxo comum (Esc e depois Sair) ela virava `''`, e a entrada em tela cheia deixava de funcionar, já que a caixa saiu da tela inicial.
2. O popover de opções do seletor ficava com o topo cortado sob o cabeçalho fixo em 704×481, porque o `max-height` não considerava o rodapé de duas linhas.

## Importantes
1. O conserto do aviso, o S e o "Trocar" abriam o seletor fora da tela cheia.
2. O foco se perdia ao fechar a folha de atalhos aberta pela tecla "?".
3. Quem assiste não descobria a folha de atalhos.
4. Colar um código com espaços ("k7mq 2xpa") era bloqueado.
5. P e clique no modo teatro gravavam a pref do painel.
6. Um aviso de erro vazava para a próxima sala.

## Conferido sem achado
- Fila de notificações: prioridade, timers, papéis ARIA e tela cheia.
- Nenhuma referência aos ids removidos.
- `FIXES.mic` e o foco no `#mic`.
- `#last-room` com `requestSubmit` dentro do gesto.
- `codeNotFound`.
- `ResizeObserver` sem vazamento.
- Deslizamento da grade sem transição.
- Ids do smoke.
- Barra da sala a 704 px.

## Correções aplicadas (eng-frontend, conferidas pelo orquestrador)
1. A pref de tela cheia é gravada só em `toggleFullscreen()` (botão, F, clique duplo). O Esc e o Sair não a alteram. O smoke confere que a saída sem o botão mantém a escolha.
2. `.popover.up` com `max-height: calc(100vh - var(--footer-h) - 80px)` e rolagem interna (screenshot `v32/d2`).
3. `openPicker` sai da tela cheia antes.
4. `popover()` com `returnFocus` na folha de atalhos.
5. A dica de quem assiste inclui "? atalhos".
6. O bloqueio de colagem só vale com mais de 3 grupos ou mais de 14 caracteres alfanuméricos.
7. No modo teatro, o painel não grava a pref.
8. `endRoom` limpa o aviso.

Sugestões aplicadas: comentário do CSS atualizado, CSS morto removido e assert da dica com toast ativo.

Depois das correções: `npm test` 37/37; smoke OK (sem a fase 0 da tecla F, que falha neste PC por falta de foco); `impeccable detect` sem achados.
