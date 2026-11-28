# Revisão — Lote 14: confirmar a tela antes de compartilhar

- **Data:** 2026-11-28
- **Escopo:** `git diff -- src/ scripts/` (não commitado), sem `.impeccable/config.json`
- **Pedido:** clicar no card só seleciona; o botão "Compartilhar tela" inicia ou troca a transmissão.
- **Verificação:** `npm test` 33/33, conferido nesta revisão. O smoke não foi rodado aqui; vale o relato do engenheiro.

## Veredito: APROVADO

A mudança é pequena e reaproveita o `pickSource` sem alterá-lo: a trava `starting` e a validação de "só o som da janela" continuam valendo. Não encontrei bloqueador.

## Bloqueadores

Nenhum.

## Importantes

1. **O aviso de atualização cobre o botão "Compartilhar tela".** O `.update-banner` (`src/style.css:228-229`) é `position: fixed; right: 16px; bottom: 16px; z-index: 10`. A barra nova (`src/style.css:161-162`) tem `z-index: 2` e o botão fica alinhado à direita (`justify-content: flex-end`). Com uma atualização baixada, o banner fica por cima do botão e ele não recebe o clique até a pessoa fechar o aviso no "X". Sugestão de uma linha: subir o banner enquanto o seletor estiver aberto (o `#picker` e o `#update-banner` são irmãos dentro do `body`, `src/index.html:64,160`):
   `#picker:not([hidden]) ~ .update-banner { bottom: 96px; }`
2. **O botão não dá retorno enquanto a captura começa.** `src/app.js:843` chama o `pickSource`, que ignora em silêncio um segundo clique durante `starting` (`src/app.js:229`). Isso evita a captura órfã, e o duplo clique está correto. Mas a captura e a abertura do peer levam segundos, e o botão continua laranja e clicável. Se a pessoa escolher outro card nesse intervalo (o `selectSource` em `src/app.js:220` não olha `starting`), o nome no rodapé muda e a seleção nova não acontece: entra a fonte antiga. Sugestão: no `pickSource`, `$('share-confirm').disabled = true` ao entrar em `starting` e de volta a `!picked` no `finally`. Opcionalmente, trocar o texto para "Começando…". Também dá para fazer o `selectSource` retornar cedo quando `starting` for verdadeiro.

## Pontos conferidos sem problema

- **Seleção velha (`picked`):** o `openPicker` zera `picked`, o botão e o rótulo de forma síncrona, antes do `await listSources()` (`src/app.js:82-84`). Assim, "Atualizar lista", "Trocar o que mostrar" e uma nova abertura nunca deixam uma seleção apontando para um card que sumiu. Se a janela fechar entre a seleção e a confirmação, a captura falha, o erro aparece em `#picker-error` e a seleção fica para uma nova tentativa, como antes.
- **Erro do modo "só o som da janela":** a seleção continua. A pessoa troca o rádio e confirma de novo, e o `selectSource` limpa o erro ao escolher outro card. Correto.
- **Barra em outras telas:** `[hidden] { display: none !important }` (`src/style.css:32`) remove também o descendente `position: fixed`, então a barra só aparece no seletor. O `padding-bottom: 120px` no `#picker` impede que ela cubra o último card ou o `#picker-error`. O `100%` do `calc` no padding de um elemento fixo usa a largura da viewport, e o alinhamento com a coluna de 1040 px está certo.
- **Especificidade:** `.source[aria-pressed="true"]` (0,2,0) empata com `.source:hover` (0,2,0) e vence por vir depois (linha 158 contra 151). A variante `:hover` (0,3,0) vence de qualquer forma. O `transform` do hover continua, o que é aceitável. O contorno de `:focus-visible` usa `outline` e convive com o anel em `box-shadow`.
- **`.primary:disabled`** (`src/style.css:90`) vem depois do `.primary:hover` com a mesma especificidade, então o botão desabilitado não acende no hover.
- **Smoke:** as três chamadas que antes começavam pelo clique no card passam pelo botão (`scripts/smoke.js:58-62, 197, 253`). O `startHost` confirma que o seletor continua aberto com um único card marcado. A espera fixa de 400 ms só prova que nada começou nesse intervalo, mas basta para pegar uma regressão que inicie direto.

## Sugestões

1. **Semântica de seleção única:** `aria-pressed` descreve botões de alternância independentes. Para escolher um entre vários, o padrão é `role="radiogroup"` no `#sources` (`src/index.html:99`), com `role="radio"` e `aria-checked` nos cards e foco itinerante pelas setas. Isso também resolve o custo do teclado: hoje, depois de escolher, é preciso passar por todos os cards restantes com Tab até chegar ao botão. Fica como melhoria; o estado atual é anunciado como "pressionado" e funciona.
2. **Anúncio do nome escolhido:** o leitor de tela já anuncia o estado no próprio card, então `aria-live` no `#picked-name` (`src/index.html:101`) seria redundante. Uma alternativa barata é ligar o botão ao nome com `aria-describedby="picked-name"`, para que o foco em "Compartilhar tela" diga o que vai ser compartilhado.
3. **Atalho:** duplo clique ou Enter num card já marcado poderia confirmar, como nos seletores nativos. Fica opcional e fora do pedido.

## Fora do escopo (já existia antes)

- Dois "Atualizar lista" seguidos executam o `openPicker` em paralelo, e as duas listas são somadas no grid, porque o `replaceChildren` acontece antes do `await`. Não é regressão deste lote.

## Correções aplicadas (orquestrador)
- Aviso de atualização sobe para `bottom: 96px` enquanto o seletor está aberto, sem cobrir o botão.
- Durante a captura, `#share-confirm` fica desabilitado e o grid fica `inert`; no fim, o botão volta a `!picked`.
- `aria-describedby="picked-name"` no botão.
- Não feito: trocar `aria-pressed` por radiogroup com setas (opcional) e o "Atualizar lista" duplo, que já existia antes deste lote.
- `npm test` 33/33; smoke OK (sem a fase 0, como no lote 13).
