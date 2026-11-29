# Revisão — Lote 24: travadas por processador

**Data:** 2026-11-29 · **Revisor:** revisor-codigo · **Veredito:** APROVADO (com 2 itens importantes, corrigidos pelo orquestrador)

Contexto: com rede limpa (0% de perda, RTT de 20 ms, rota direta), quem assiste recebia 1080p a 20 fps com 17 travadas por minuto. O fundador confirmou que baixar a resolução quase resolve. A causa é o processador de quem compartilha.

## O que o lote faz
- `tuneSdp`: entre as variantes H.264, vem primeiro `packetization-mode=1` com `42e01f`. O H.264 já vinha na frente dos outros codecs desde antes.
- O diagnóstico do "no ar" ganha a dica "tente 720p ou 30 fps" quando o processador limita e a codificação não é na placa de vídeo.
- O smoke registra codec, `encoderImplementation` e `powerEfficientEncoder`.
- O tooltip do vídeo saiu, e a barra não some com o mouse sobre um botão (revisado à parte: APROVADO).

## Conferido sem achado
- O SDP só reordena payloads. Nada se perde, e rtx, fmtp e rtcp-fb continuam associados.
- Oferta e resposta usam o mesmo transform.
- Não há como cair num perfil que o outro lado não decodifica.

## Importantes (corrigidos)
1. A dica vinha antes da resolução e ficava confusa. Agora vai no fim da linha.
2. A dica aparecia mesmo já em 720p30 ou 480p30. Agora só aparece quando a qualidade escolhida está acima de 720p30.

Sugestão aplicada: comentário sobre o 42e01f corrigido. Ficaram de fora: o teste com rtx e red misturados e a mensagem do smoke sem `outbound-rtp`.

Depois das correções: `npm test` 38/38; smoke OK (sem a fase 0).

Sem verificação: a codificação na placa de vídeo. No terminal deste PC o Electron fica sem aceleração de GPU e usa OpenH264.
