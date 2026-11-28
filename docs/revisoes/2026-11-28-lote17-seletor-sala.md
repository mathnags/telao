# Revisão — Lote 17: seletor (#picker) e sala (#room)

**Data:** 2026-11-28 · **Revisor:** revisor-codigo · **Base:** diff não commitado em `src/` e `scripts/` · **Veredito:** APROVADO

Contexto: correções da crítica do impeccable (24/40) no seletor e na sala, os 6 itens, e a barra que some como num player, pedidos pelo fundador. Implementado pelo eng-frontend; o orquestrador acrescentou `scrollTo(0,0)` em `show()` e o modo `#room.theater`.

O revisor rodou `npm test` (33/33). O smoke e os screenshots foram rodados pelo orquestrador.

## Bloqueadores
Nenhum.

## Importantes
1. `renderViewers()` recriava a lista de quem assiste (região `aria-live`) a cada atualização da sala, e o leitor de tela repetia a lista.
2. `setStatus()` reescrevia o mesmo texto no `#watch-status` (`role=status`), arriscando anúncios repetidos. Além disso, `role=status` num `<h2>` apaga o papel de cabeçalho.
3. Em tela cheia, o gradiente do `theater` (150 px) aparecia sem barra por cima, e o painel de quem está na sala ficava deslocado (`top: 120px`).

## Sugestões
4. Um popover aberto ao entrar em tela cheia impedia o cursor e a barra de sumirem.
5. Os avisos de captura (`#live-error`) ficam abaixo da dobra.
6. O × casa membro e espectador pelo nome, que é declarado pelo espectador.
7. A numeração " (2)" segue a ordem do `listSources()`.
8. `syncPickerHints` apagava qualquer erro do seletor ao trocar o tipo de som.
9. O duplo clique para tela cheia não chega ao vídeo quando o palco mostra a própria tela.
10. Ao voltar do seletor, a sala podia ficar com a barra escondida (`idle`).

## Conferido sem achado
- Listeners e timers sem acúmulo.
- Popovers (Esc, clique fora, foco de volta, `aria-expanded`).
- `#preview` dentro do `#self` sem afetar captura e liberação de faixas.
- `stream.silent` em todos os caminhos.
- `captureError`/`reason` com detalhe no console.
- `scrollTo` inofensivo em tela cheia.
- Fluxo da sala encerrada.
- `.sub[hidden]`.
- Contas da janela mínima.
- Ajuste do smoke.

## Correções aplicadas (orquestrador)
- **1:** `renderViewers` sai cedo quando nomes, papel de anfitrião e membros não mudaram.
- **2:** `setStatus` só escreve texto diferente. O `#watch-status` virou `<span>`, com o mesmo visual via CSS.
- **3:** `.stage:fullscreen::before { display: none }` e o painel volta a `top: 12px` em tela cheia.
- **4:** os popovers fecham ao entrar em tela cheia.
- **8:** só a mensagem do próprio hint é apagada.
- **10:** `wake()` ao voltar do seletor para a sala.
- **Não feitos:**
  - 5 (não é regressão);
  - 6 (risco baixo num app pessoal; o ideal é casar pelo id quando a metadata da chamada levar o id do membro);
  - 7 (aceitável);
  - 9 (a tecla F e o botão funcionam).
- Depois das correções: `npm test` 33/33; smoke OK (sem a fase 0 da tecla F, que falha neste PC por falta de foco); `impeccable detect` sem achados; screenshots conferidos.
