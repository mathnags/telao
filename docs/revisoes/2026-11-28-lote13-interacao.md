# Revisão — Lote 13: polimento de interação (2026-11-28)

**Revisor:** `revisor-codigo`.
**Veredito:** aprovado com ressalvas. Nada quebra o layout nem a acessibilidade, mas dois comportamentos pedidos não saem como descritos (achados 1 e 2).

## Escopo
- `src/style.css`: tokens de movimento (`--ease`, `--m-in`, `--m-out`, `--m-press`), `--control-h` de 40 px, hover e clique dos botões, anel de foco, foco dos campos, card de fonte com miniatura em `.thumb` e entrada da tela inicial.
- `src/app.js` `openPicker`: a miniatura passa a ficar dentro de `<span class="thumb">`.
- Diff revisado: `git diff -- src/` (não commitado). `.impeccable/config.json` ficou de fora.

## Achados

### Importantes
| # | Onde | Problema | Sugestão |
|---|---|---|---|
| 1 | `src/style.css:81`, `:83` vs `:151`, `:152` | Especificidade: `button:not(:disabled):hover` e `button:not(:disabled):active` valem (0,2,1), porque o `:not(:disabled)` conta como pseudo-classe. `.source:hover` e `.source:active` valem só (0,2,0). As regras genéricas ganham, mesmo vindo antes no arquivo. Resultado: o card sobe 1 px em vez de 2, e no clique faz `translateY(1px) scale(.985)` em vez de `scale(.985)`. As regras das linhas 151 e 152 não têm efeito. | Subir a especificidade do card: `.source:not(:disabled):hover { transform: translateY(-2px); }` dentro do media e `.source:not(:disabled):active { ... }`, ambas com (0,3,0). Ou, se 1 px for aceitável, apagar as duas linhas e o "lifts 2px" do comentário da linha 148. |
| 2 | `src/style.css:117-121`, `src/app.js:4`, `:755`, `:827` | A entrada da tela inicial não acontece "uma vez só", como diz o comentário. `show()` alterna o `hidden`, que vira `display:none !important`. Cada vez que `#home` volta a aparecer (Sair da sala em `leaveRoom`, Voltar do seletor sem sala, `startBroadcast` sem sala), as animações recomeçam. A marca e os painéis somem e sobem de novo por ~700 ms, e com o `both` os painéis ficam invisíveis durante o atraso de 120 a 180 ms. Isso é tolerável na primeira abertura e repetitivo ao sair de uma sala. | Prender a animação a uma classe de abertura: `<main id="home" class="view intro">` com os seletores `#home.intro ...`, e em `show()` remover a classe quando a tela inicial sair, com `$('home').classList.remove('intro')`, uma linha. Quem preferir a repetição deve ao menos corrigir o comentário. |

### Sugestões
| # | Onde | Observação |
|---|---|---|
| 3 | `src/style.css:97-104` | A "altura única" não vale para os campos. Com `padding: 9px 12px`, a borda de 2 px e o line-height de 22,5 px, o select fica com ~42,5 px e o `input.mono`, de 16 px, com ~44 px, acima dos 40 px. O `min-height` não tem efeito nesses campos. Isso não aparece porque campos e botões não ficam lado a lado, exceto o `.sink select`, que fica com 40 px, certo. Para a altura valer de fato, use `padding-block: 0` com `min-height: var(--control-h)`. |
| 4 | `src/style.css:231` | No chip, `min-height: 36px` não tem efeito: o padding de 7+7 com o line-height de 22,5 já dá ~36,5 px. Ele só funciona como piso. |
| 5 | `src/style.css:84` | O `transition: none` no `:focus-visible` desliga todas as transições do botão focado pelo teclado, não só a do anel. O outline nunca esteve na lista de transições. O efeito prático é pequeno: o hover e o clique de um botão focado pelo teclado ficam secos. Dá para remover a declaração sem perder nada. |
| 6 | `src/style.css:105` | `140ms` fixo nos campos. Use os tokens `--m-in` e `--m-out` para manter a escala única. |
| 7 | `src/style.css:109` | O foco do campo é uma borda de 1 px na cor de destaque com um anel de 14 % de opacidade. Passa no AA, porque a borda laranja sobre #2c2c2e tem bom contraste, mas é mais sutil que o outline de 2 px dos botões. Para o AAA (2.4.13), use um anel de 2 px sólido ou um alfa maior. |

## Pontos conferidos, sem problema
- **Barra da sala:** os botões ghost passam de 38,5 para 40 px. O `.ticket` com `#copy` passa de ~46,5 para 48 px (o padding de 4 px se mantém), e o `.sink select` de ~36,5 para 40 px. Com o botão "Compartilhar minha tela" também em 40 px, a pilha vertical cresce ~3 px e continua cabendo no `calc(100vh - 172px)` do `#remote`, com ~12 px de folga na conta. O `#mute` e o `#update-later` (`.icon-only`) ficam quadrados, com 40×40 px.
- **`.kick`:** o `min-height: 0` (0,1,0) ganha do `button` (0,0,1), e o × continua com ~20 px. Nenhum dos botões tinha transform próprio; o `arrive` anima o `li`, não o botão. Não há conflito.
- **`.chip:disabled`:** fica fora do hover e do clique por causa do `:not(:disabled)`. Correto.
- **`.thumb` em `display:block` dentro do `.source`:** o `.source` é um grid de uma coluna (`minmax(0,1fr)`), então o span vira um item do grid esticado na largura, e o `overflow:hidden` com `border-radius` corta o zoom da imagem. Não quebra o layout. O seletor `.source > span:not(.thumb)` só pega o rótulo, e a classe `.thumb` não colide com mais nada: o `s.thumb` do JS é um dado e o `::-webkit-scrollbar-thumb` é outro seletor.
- **Foco visível:** `button`, `input` (inclusive o range `#volume`, os checkboxes e os rádios), `select` e `summary` têm anel. Os campos de texto e os selects usam borda e anel. O outline dos chips não é cortado pelo `overflow:hidden` deles, e nenhum controle focável está dentro de um contêiner com overflow.
- **`prefers-reduced-motion`** (`src/style.css:213`) zera as novas animações e transições com `!important`.
- **`src/app.js:89-94`:** usa só `createElement`/`append`, sem HTML injetado.

## Testes
- `npm test`: 33/33, rodado de novo nesta revisão.
- Smoke (informado pelo orquestrador): passa, menos a fase 0, que falha do mesmo jeito no HEAD por falta de foco na janela no PC remoto.
- Não verificado: aparência real, porque não houve screenshots (`capturePage` deu UnknownVizError). As alturas acima vêm do cálculo pelo CSS, não de medição na tela.

## Correções aplicadas (orquestrador)
- Card de fonte: `.source:not(:disabled):hover/:active` (0,3,0), agora vence a regra genérica de botão → sobe 2 px e, no clique, só scale .985.
- Entrada da tela inicial: classe `intro` em `#home`, removida em `show()` quando outra tela aparece → toca só uma vez por abertura do app.
- Campos com `padding-block: 0` (ficam nos 40 px), `min-height` do chip removido, `transition: none` do foco removido, campos usando o token `--m-in`.
- O anel dos campos segue em 14 % (AA garantido pela borda laranja).
