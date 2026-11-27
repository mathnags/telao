# Status — Telão

**Fase atual:** 4 — Construção (lotes 1–3 concluídos). O `.exe` portátil está pronto, com tela cheia para quem assiste.
**Atualizado em:** 2026-11-27

## Feito
- Decisões do fundador (2026-11-27): um app Electron para todos, sinalização PeerJS pública + STUN grátis (custo R$0), opção de incluir o som do PC, e pesquisa e marketing pulados.
- PRD + UX enxutos (`docs/01-prd.md`), arquitetura e ADR 0001.
- MVP (T1): escolha de tela ou janela com miniatura, transmitir e parar, código de 10 caracteres, assistir por código, contador de quem assiste, som opcional e TURN opcional via `.env`.
- Testes (T2): `npm test` passou 10/10 (código da sala, `Broadcaster`, ICE). O smoke e2e com PeerJS real passou e chegou a 1080p a ~56 fps em ~20 s.
- Revisão: aprovado com ressalvas (`docs/revisoes/2026-11-27-lote1-mvp.md`). Os 4 itens importantes foram corrigidos.
- Lote 2 (T3): `npm run dist` gera `dist/Telao-0.1.0-portable.exe` (~110 MB, sem instalação), conferido rodando. No `.exe`, o TURN opcional vai em `telao.env` ao lado do arquivo. Revisão: aprovado (`docs/revisoes/2026-11-27-lote2-exe.md`).
- Lote 3 (T5): tela cheia para quem assiste. A caixa "Assistir em tela cheia" fica lembrada; botão, tecla F e clique duplo alternam; a tela cheia sai sozinha quando a transmissão acaba. Conferido no smoke e2e. Revisão: aprovado (`docs/revisoes/2026-11-27-lote3-tela-cheia.md`).

## Próximos passos
- Mandar o `.exe` a um amigo (por Google Drive ou WeTransfer, porque passa do limite grátis do Discord) e testar em outra rede. Se não conectar, configurar um TURN grátis em `telao.env`.
- O `.exe` não é assinado: o amigo verá o alerta do SmartScreen (Mais informações → Executar assim mesmo).

## Bloqueios / decisões pendentes do fundador
- Nenhum bloqueio.
- Opcional: autorizar publicar um visualizador por link (T4), só se quiser que os amigos assistam sem instalar.
- Não houve push nem publicação, e o repositório não tem remoto.
