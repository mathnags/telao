# Revisão — Lote 15: tela inicial em tela cheia

- **Data:** 2026-11-28
- **Escopo:** diff não commitado em `src/index.html` e `src/style.css` (ignorado `.impeccable/config.json`)
- **Pedido do fundador:** tela inicial que preencha a janela, sem conteúdo todo centralizado e bordas vazias.

## Veredito: MUDANÇAS NECESSÁRIAS

Uma única correção pequena: na janela no tamanho mínimo real, a tela ainda rola e a mensagem de erro fica fora da área visível. O resto está correto.

## Verificação feita pelo revisor

Medi offscreen no Electron com `useContentSize: true`, clicando em "Criar sala" com o apelido vazio. Uma `BrowserWindow` com `minWidth: 720, minHeight: 520` (`src/main.js:71-72`) tem **área de conteúdo de 704×481**, porque o mínimo vale para a moldura. As capturas de 720×520 do lote mediam o conteúdo, então não pegaram esse caso.

| Conteúdo | scrollHeight (sem erro) | scrollHeight (com erro) | base do `#home-error` |
|---|---|---|---|
| 704×481 (janela mínima real) | **507** | **529** | **505 (fora da tela)** |
| 720×520 | 520 | **529** | 505 (visível) |
| 960×700 | 700 | 700 | 591 |
| 1280×820 | 820 | 820 | 675 |

O foco volta para o `#nickname` nos quatro casos.

## Bloqueadores

1. **`src/style.css:172-182`: rolagem e erro escondido na janela mínima.** Com 481 px de altura, a coluna `.action-stack` mede 459 px sem erro e 481 px com erro (o erro ocupa duas linhas em 340 px), mais 48 px de padding. Isso passa da altura da janela. Na janela mínima, "Entrar" com código inválido mostra o erro abaixo da dobra, e o clique parece não ter feito nada (`joinRoom` não move o foco, `src/app.js:486`). Isso vai contra o critério do próprio lote ("sem rolagem").
   *Sugestão:* acrescentar um degrau `@media (max-height: 560px)` que reduza `.action-side` para `padding: 16px 24px`, `.action-stack` para `gap: 12px` e `form .primary` para `margin-top: 4px`, por exemplo. Isso recupera cerca de 50 px. Depois, repetir a medição em 704×481 **com erro** exibido.

## Importantes

1. **`src/index.html:45` + `src/style.css:236-237`: a pílula decorativa "Ao vivo" usa `.dot`, que pisca.** O comentário em `style.css:237` define uma regra de design: "The one pulse in the app: the broadcast really is live while this shows." Agora a tela inicial pisca "ao vivo" sem nada sendo transmitido. *Sugestão:* `.big-screen__live .dot { background: #fff; animation: none; }` em `style.css:142`. (`prefers-reduced-motion` já desliga a animação, `style.css:286-288`.)

## Sugestões

1. **`src/style.css:166`:** `form .primary.wide-btn { justify-self: stretch; }` é redundante, porque `.wide-btn { width: 100% }` já ocupa a área inteira mesmo com `justify-self: start`. Pode sair.
2. **`src/style.css:164`:** `.action-side input:not([type]) { background: var(--panel-2); }` repete o valor padrão do `input` (`style.css:101`). Pode sair.
3. **`src/index.html:67,73`: regiões aninhadas.** `main` > `section[aria-label="Começar"]` > duas `section[aria-labelledby]`. Isso gera quatro landmarks de região numa tela com três controles, e o leitor de tela fica verboso. Os `h2` já estruturam o conteúdo. Trocar as duas `section.action` por `div` mantém a navegação por títulos. Não bloqueia.
4. **`src/index.html:72`:** `role="separator"` trata os filhos como apresentacionais, então o "ou" pode não ser lido. Como é decorativo, `aria-hidden="true"` no `div` é mais honesto. Opcional.
5. **Enter no apelido:** antes, o `#nickname` estava dentro do `#join-form`, e Enter enviava o form "Entrar", o que dava o erro de código quando o código estava vazio. Agora Enter no apelido não faz nada. Não é regressão prejudicial: o erro anterior era enganoso. Registro só para ficar documentado.
6. **Contraste da pílula decorativa:** texto branco sobre `rgb(0 0 0 / 28%)` em cima do laranja dá cerca de 3,1:1 a 3,9:1 em 13 px. Fica abaixo de 4,5:1, mas o elemento é `aria-hidden` e puramente decorativo (isento pela WCAG 1.4.3). Se quiser folga, use `rgb(0 0 0 / 40%)`.

## Itens conferidos sem achado

- **`#nickname` fora do `<form>`:** `nickname()` lê e foca pelo id (`src/app.js:463-468`). `createRoom` e `joinRoom` continuam funcionando. O smoke (`scripts/smoke.js:27,33,123-130`) usa só ids. O envio implícito do `#join-form` por Enter no `#code` continua funcionando, porque o form tem botão submit.
- **Fatos:** "Sem cadastro" é verdade (só apelido local). "Direto de PC para PC" é verdade: WebRTC P2P, com o PeerJS só na sinalização e TURN opcional (`docs/03-arquitetura.md:20,28`). "Com o som do PC ou só do jogo" bate com os modos `system` e `window` (`src/main.js:30-40`) e com o texto do seletor "Só o som da janela escolhida (ex.: só o jogo)" (`src/index.html:97`).
- **Contraste:** `--muted` #98989d sobre `--panel` #1c1c1e dá cerca de 5,8:1. Sobre o fundo do palco (#151517/#111113) dá cerca de 6:1. O lede #c7c7cc sobre o palco passa de 10:1. `--error` #ff6961 sobre `--panel` dá cerca de 6:1. O placeholder sobre `--panel-2` dá cerca de 4,7:1.
- **`#home-error`:** fica visível em 720×520 ou mais (ver tabela). `role="alert"` mantido. `.error { min-height: 1.5em }` reserva a linha.
- **Regras mortas:** `.brand`, `.home-grid`, `.host-panel`, o `#home-error { text-align }` antigo e a media query de 760 px foram removidos. `.panel` continua em uso (`#live`, `src/index.html:159`). `.logo` está em uso.
- **`.view` no `#home`:** não é mais necessário. `show()` alterna por id/`hidden` (`src/app.js:3-7`), e `[hidden] { display: none !important }` (`style.css:32`) vence o `display: grid` do `#home`.
- **`calc` com `100vh`:** com alturas abaixo de 360 px, o termo fica negativo e o `width` vai para 0. Isso não acontece, porque a janela mínima tem 481 px de conteúdo. Na faixa de 641 a cerca de 700 px de altura, a regra sem media query dá telão de cerca de 250 a 360 px, que é aceitável. A rolagem que existe vem da coluna da direita, não do telão.
- **Landmarks:** um único `main` visível, `h1` antes dos `h2`, e a ordem do DOM (palco e depois ações) bate com a leitura visual. O logo tem `alt=""` e o telão tem `aria-hidden`.
- **Testes:** os resultados de `npm test` 33/33 e do smoke são os informados pelo lote. O revisor não os rodou de novo; fez só a medição de layout acima.

## Correções aplicadas (orquestrador)
- Bloqueador: novo degrau `@media (max-height: 560px)` (menos padding e espaço). Medido offscreen com o erro visível: 704×481 → página de 481 px, erro termina em 459 px; 720×520 → 520/479; 960×700, 1280×820 e 1920×1080 também sem rolagem.
- O ponto da pílula "Ao vivo" do telão desenhado não pisca mais (`animation: none`).
- `section.action` virou `div`; o "ou" tem `aria-hidden`; as duas regras sem efeito saíram.
- A janela desenhada desce para `max(22%, 46px)` e não encosta mais na pílula quando o telão é pequeno.
- O hook de design apontou o brilho laranja da sombra do telão (`dark-glow`): trocado por uma sombra neutra; a luz da sala fica só no gradiente de fundo.
- `npm test` 33/33; smoke OK (sem a fase 0).
