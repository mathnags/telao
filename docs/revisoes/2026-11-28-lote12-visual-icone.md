# Revisão — Lote 12: visual minimalista e ícone do app (2026-11-28)

**Revisor:** `revisor-codigo`.
**Veredito:** aprovado com ressalvas. As duas ressalvas importantes foram corrigidas.

## Escopo
- **`src/style.css` reescrito no estilo Apple.**
  - Paleta neutra escura (#111113, #1c1c1e e #2c2c2e) e fonte do sistema (Segoe UI Variable).
  - Botões em pílula sem borda e cards sem borda e sem gradiente.
  - Painéis sobre o vídeo com fundo translúcido desfocado.
  - Um único destaque: o laranja do telão.
- **Fonte Bricolage Grotesque removida** (`src/fonts/`).
- **Ícone novo:**
  - `src/icon.svg`: monitor laranja sobre um quadrado arredondado escuro.
  - `src/icon.png` (512 px), gerado por `scripts/make-icon.js`.
  - O ícone aparece na janela, na barra de tarefas, no `.exe`, no instalador e no topo da tela inicial.
- **Tela inicial:** marca centralizada e sem a arte decorativa.
- **Seletor de telas:** cada fonte mostra o nome completo ao passar o mouse.
- **Smoke:** a fase 2 compartilha a janela de teste pelo título. Antes, ela pegava a primeira janela da lista e falhava quando outro app estava aberto no PC.

## Achados e tratamento
| # | Achado | Tratamento |
|---|---|---|
| 1 | O botão "Parar de compartilhar" (branco sobre #ff453a) tinha ~3,4:1, abaixo do AA. | **Corrigido.** `--danger` virou #d70015 (~5,3:1); o hover escurece. O #ff453a continua só na luz "no ar". |
| 2 | Com `signAndEditExecutable: false`, o ícone não seria gravado no `.exe`. | **Corrigido.** Passou para `true`. Sem certificado, o build só pula a assinatura. O `npm run dist` passou, e o ícone extraído do `Telao.exe` e do instalador é o novo. |
| 3–7 | CSP, seletores usados pelo JS e pelo smoke, contraste das cores novas, foco visível e referências à fonte removida. | Conferidos, sem problema. |
| 8 | O seletor do smoke exige o título exato. | Aceito: funciona e é explícito. |

## Testes
- `npm test`: 33/33.
- `npm run smoke`: OK. Antes do ajuste da fase 2, falhou 2 vezes, pelo motivo descrito acima.
- Screenshots conferidos da tela inicial, da sala e do seletor.
- `npm run dist`: OK, com o ícone embutido.
