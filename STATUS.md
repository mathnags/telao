# Status — Telão

**Fase atual:** 4 — Construção (lote 1 concluído). O MVP roda localmente no Windows.
**Atualizado em:** 2026-11-27

## Feito
- Decisões do fundador (2026-11-27): um app Electron para todos, sinalização PeerJS pública + STUN grátis (custo R$0), opção de incluir o som do PC, e pesquisa e marketing pulados.
- PRD + UX enxutos (`docs/01-prd.md`), arquitetura e ADR 0001.
- MVP (T1): escolha de tela ou janela com miniatura, transmitir e parar, código de 10 caracteres, assistir por código, contador de quem assiste, som opcional e TURN opcional via `.env`.
- Testes (T2): `npm test` passou 10/10 (código da sala, `Broadcaster`, ICE). O smoke e2e com PeerJS real passou e chegou a 1080p a ~56 fps em ~20 s.
- Revisão: aprovado com ressalvas (`docs/revisoes/2026-11-27-lote1-mvp.md`). Os 4 itens importantes foram corrigidos.

## Próximos passos
- T3: gerar um `.exe` portátil (electron-builder) para enviar aos amigos, aplicando as sugestões de empacotamento da revisão.
- Testar com um amigo de verdade, em outra rede. Se não conectar, configurar um TURN grátis no `.env`.

## Bloqueios / decisões pendentes do fundador
- Nenhum bloqueio.
- Opcional: autorizar publicar um visualizador por link (T4), só se quiser que os amigos assistam sem instalar.
- Não houve push nem publicação, e o repositório não tem remoto.
