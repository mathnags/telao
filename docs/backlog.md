# Backlog técnico — Telão

| ID | Tarefa | Agente | Histórias | Depende de | Paralelo? | Status |
|---|---|---|---|---|---|---|
| T1 | App Electron: seletor de tela/janela, transmitir/parar, assistir por código, som opcional | COO | H1–H6 | — | — | feito |
| T2 | Testes da lógica (`node:test`) + smoke e2e | COO | H2, H3 | T1 | — | feito |
| T3 | Instalador/portátil `.exe` (electron-builder) para enviar aos amigos | COO | — | T1 | sim | feito (`npm run dist`) |
| T4 | (Opcional) Visualizador por link no navegador | eng-frontend | — | T1 | sim | a fazer — exige autorização para publicar |
| T5 | Tela cheia para quem assiste (H7) | COO | H7 | T1 | — | feito |
| T6 | v0.2: som só da janela, apelidos e lista, vídeo maior, volume, qualidade | COO | H8–H12 | T1 | — | feito |
| T7 | v0.3: trocar fonte ao vivo, qualidade automática, lista visível para todos | COO | H13–H15 | T6 | — | feito |
| T8 | v0.4: novo visual (impeccable) + microfone, saída capturada e saída de quem assiste | COO | H16–H19 | T7 | — | feito |
| T9 | v0.5: instalador + atualização automática (electron-updater) e expulsar da sala | COO | H20–H21 | T8 | — | feito |
