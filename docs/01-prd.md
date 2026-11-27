# PRD + UX (enxuto) — Telão

Aprovado pelo fundador em 2026-11-27 (portão da Fase 2), com PRD e UX num só documento.

## Escopo do MVP
| # | História | Critério de aceite |
|---|---|---|
| H1 | Como quem transmite, escolho uma tela ou janela | A lista mostra telas e janelas com miniatura e nome; um clique inicia a captura |
| H2 | Como quem transmite, inicio e paro a transmissão | Ao iniciar, aparece um código e o botão Copiar; ao parar, a captura para e quem está assistindo vê "A transmissão terminou." |
| H3 | Como quem assiste, entro com um código | Aceita o código com maiúsculas, espaços ou hífens; código inválido mostra erro sem conectar; código inexistente mostra "Código não encontrado" |
| H4 | Baixa latência | WebRTC P2P, prioridade de quadros (`contentHint=motion`), buffer mínimo em quem assiste |
| H5 | Som do PC (opcional) | Caixa "Incluir o som do PC", com aviso de que isso também captura as vozes do Discord; se o Windows recusar o som (saída 7.1), transmite só o vídeo e avisa como trocar para Estéreo |
| H6 | Saber quem está vendo | Contador "N pessoas assistindo" |
| H7 | Como quem assiste, vejo em tela cheia | A caixa "Assistir em tela cheia" (lembrada entre usos) abre direto em tela cheia; botão, tecla F e clique duplo alternam; ao fim da transmissão ou em erro, a tela cheia sai sozinha para mostrar a mensagem |

**Fora do escopo:** chat, voz, contas/login, gravação, link pelo navegador (fica para depois, ver ADR 0001), instalador assinado.

## Telas
1. **Início:** dois cartões, "Transmitir" (botão "Escolher o que mostrar") e "Assistir" (campo de código + botão).
2. **Escolha:** grade de miniaturas, caixa de som, dica do VALORANT ("Janela em tela cheia"), Voltar e Atualizar lista.
3. **Ao vivo:** código grande + Copiar, contador, prévia e "Parar transmissão".
4. **Assistindo:** vídeo, status, Tela cheia e Sair.
