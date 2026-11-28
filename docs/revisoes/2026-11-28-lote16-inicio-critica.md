# Revisão — Lote 16: correções da crítica na tela inicial

- **Data:** 2026-11-28
- **Escopo:** diff não commitado em `src/` e `scripts/` (`.impeccable/` ignorado)
- **Arquivos:** `src/app.js`, `src/index.html`, `src/style.css`, `scripts/smoke.js`
- **Verificação do revisor:** `npm test` deu 33/33. O smoke não foi rodado de novo (a fase 0 depende do foco no PC remoto); fico com o resultado relatado pelo orquestrador.

## Veredito: APROVADO

Nenhum bloqueador. As 5 correções pedidas estão no diff e batem com a descrição do lote.

## Bloqueadores

Nenhum.

## Importantes

1. **Ninguém mais escreve no `#home-error`.**
   - Depois da mudança, os únicos usos em `src/app.js` são limpezas: `src/app.js:75` (`openPicker`) e `src/app.js:505` (`enterRoom`).
   - As falhas de entrada vão para `endRoom()`, que usa `setStatus` na tela da sala (`src/app.js:523`, `src/app.js:778`), não para a home.
   - Resultado: o `<p id="home-error">` (`src/index.html:82`) e as regras `src/style.css:167-168` não são usados, ao contrário do que diz "`#home-error` ficou para os outros erros".
   - Também não sobrou nenhum caminho de erro de campo que ainda escreva nele, então esse ponto da checagem está ok.
   - Sugestão: remover o elemento, as duas regras CSS e as duas limpezas. Se a ideia for guardá-lo para erros futuros, registre isso num comentário.

2. **A borda vermelha do campo inválido nunca aparece enquanto o campo está focado.**
   - `input[aria-invalid="true"]` (`src/style.css:164`) tem especificidade 0,1,1.
   - Perde para `input:not([type]):focus-visible` (`src/style.css:110`, 0,2,1) e para `input:not([type]):hover` (`src/style.css:108`, 0,2,1).
   - Como `fieldError()` foca o campo, e campo de texto sempre casa com `:focus-visible` no Chromium, a borda vermelha só aparece depois do blur. Com o mouse em cima, ela também some.
   - O texto do erro continua visível, então a falha é só visual.
   - Sugestão: `input:not([type])[aria-invalid="true"] { border-color: var(--error); }`, com especificidade 0,2,1 e declarada depois de 108/110. O anel laranja do foco continua visível pelo `box-shadow`. Outra saída é trocar também o anel para o vermelho no estado inválido.

## Sugestões

1. **Duplicação:** `.secondary.big` (`src/style.css:160`) é igual a `.primary.big` (`src/style.css:89`). Uma regra `.big { padding: 12px 24px; font-size: 16px; }` resolve os dois casos; a media query já usa `.action-side .big` (`src/style.css:190`).
2. **Anúncio duplo no leitor de tela:** os parágrafos de erro têm `role="alert"` (`src/index.html:64`, `src/index.html:72`). Junto com o `focus()` e o `aria-describedby`, o NVDA tende a ler a mensagem duas vezes: uma pelo alerta e outra pela descrição do campo focado. Como o foco já leva à mensagem, dá para tirar o `role="alert"` dos `.field-error` e manter só o `aria-describedby`. Não bloqueia; vale testar com leitor de tela.
3. **Erro antigo no código:** se o código já mostra um erro e o usuário esvazia o apelido e envia, o erro do código continua na tela, porque `joinRoom` sai antes de validar o código (`src/app.js:489-490`). Não chega a enganar, porque o código continua inválido.

## Itens conferidos sem achado

- **Script e DOM:** `app.js` é carregado no fim do `<body>` (`src/index.html:192`), e `$` é definido em `src/app.js:2`. O `addEventListener` de `src/app.js:469` roda com o DOM pronto e sem problema de TDZ.
- **Foco em "Criar uma sala" com o apelido vazio:** `createRoom()` chama `nickname()`, que foca o campo de apelido. Esse campo fica acima e é justamente o que falta preencher, então o foco ajuda. No submit de "Entrar", o retorno antecipado evita focar dois campos.
- **Limpeza dos erros:** o evento `input` limpa só o campo editado. `enterRoom` limpa os dois (`src/app.js:506-507`), o que cobre o smoke, que preenche `value` por script sem disparar `input` (`scripts/smoke.js:27`, `33`, `130`).
- **CSS morto:** `.logo`, `.big-screen__live` e `.action p` saíram do CSS e do HTML. `.dot` continua em uso em outro ponto (`src/style.css:245`), e `icon.svg` continua sendo usado por `scripts/make-icon.js`. O id `host-title` saiu e não há nenhum `aria-labelledby` apontando para ele.
- **Especificidade de `.secondary`:**
  - em repouso, `.secondary` (0,1,0) vence `button` (0,0,1);
  - no hover, `.secondary:hover` (0,2,0) vence `button:hover` (0,1,1);
  - os dois usam `--panel-3`, então o resultado é o mesmo.
- **Foco visível:** o `.secondary` herda `button:focus-visible` (`src/style.css:84`), um contorno laranja de 2 px.
- **Contraste sobre `--panel` (#1c1c1e):**
  - `.hint` (`--muted` #98989d) tem cerca de 5,9:1;
  - `.field-error` (`--error` #ff6961) tem cerca de 6,0:1;
  - os dois passam no AA para texto de 13 px.
- **Smoke:** os seletores `#nickname`, `#code`, `#create-room`, `#join-form` e `#nickname-error` existem no HTML. O `includes('apelido')` bate com a mensagem de `src/app.js:474`.
- **`normalizeRoomCode`:** não mudou, como esperado.

## Correções aplicadas (orquestrador)
- `#home-error` removido (HTML, CSS e as duas limpezas): nada mais escrevia nele.
- Borda de erro: `input:not([type])[aria-invalid="true"]`, que agora vence o hover e o foco (vem depois e tem a mesma especificidade).
- `.primary.big` e `.secondary.big` viraram uma regra `.big`.
- `role="alert"` tirado dos `.field-error`: o foco e o `aria-describedby` já anunciam o erro.
- `npm test` 33/33; smoke OK (sem a fase 0); as 5 medidas de janela continuam sem rolagem.
