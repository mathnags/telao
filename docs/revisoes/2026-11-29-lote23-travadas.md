# Revisão — Lote 23: travadas de quem assiste

**Data:** 2026-11-29 · **Revisor:** revisor-codigo · **Veredito inicial:** MUDANÇAS NECESSÁRIAS · **Depois das correções:** aprovado pelo orquestrador (corrigido como pedido; conferido com testes, smoke, detector e screenshots)

Contexto: o fundador relatou travadas momentâneas na transmissão, mesmo com uma pessoa só assistindo. Quem assiste usava `jitterBufferTarget = 0` (nenhuma folga para a rede) e não tinha nenhuma medição.

## O que o lote faz
- `jitterBufferTarget` de 0 → 120 ms em vídeo e áudio (`Telao.JITTER_BUFFER_MS`).
- Medição de quem assiste a cada 2 s (`linkSample`, `pushLinkSample`, `summarizeLink`, `linkReport`) e linha "Conexão" no popover de Som, com "Copiar detalhes" e diagnóstico em linguagem comum.
- `console.warn` a cada travada.

## Bloqueador
- **B1:** o estado "Poucos quadros (normal se a tela estiver parada)" escondia travadas reais: numa travada chega fps ~0 sem perda, e a linha omitia a contagem de travadas.

## Importantes
- **I1:** amostras sem `inbound-rtp` de vídeo faziam o histórico crescer sem limite.
- **I2:** contadores que voltam para trás (SSRC novo) geravam números negativos.
- **I3:** jitter de vídeo ≥ 30 ms dá falso "oscilando" com vídeo de tela.
- **I4:** "Medindo…" eterno para quem só compartilha.

## Conferido sem achado
- `jitterBufferTarget`: unidade em ms, faixa de 0 a 4000, sincronia A/V e nenhum outro ponto que zere o valor.
- Contas de `summarizeLink`: unidades, divisão por zero, perda negativa, RTT do par selecionado e detecção de relay.
- Timer sem sobreposição e parado em todos os caminhos.
- Custo.
- Privacidade: o "Copiar detalhes" não leva IP, porta nem candidato.
- Ids do smoke.

## Correções aplicadas (eng-frontend, conferidas pelo orquestrador)
- **B1:** as travadas do último minuto aparecem sempre. Pedido de quadro-chave (PLI/FIR) na janela tira do estado "Poucos quadros" e marca "Instável". Teste para fps 0 com travadas e PLI.
- **I1:** amostra sem vídeo é descartada.
- **I2:** o histórico recomeça se um contador volta para trás. Há teste.
- **I3:** "oscilando" usa o jitter do áudio, na janela. Sem áudio, exige jitter ≥ 30 ms e perda ≥ 1%.
- **I4:** a linha "Conexão" fica oculta quando não há nada sendo assistido.
- **S1, S2:** checagem do timer no smoke corrigida; "N travadas na sessão".

Depois das correções: `npm test` 38/38; smoke OK (sem a fase 0 da tecla F, que falha neste PC por falta de foco); `impeccable detect` sem achados.

Sem verificação: se a folga de 120 ms resolve as travadas reais pela internet (o smoke roda em loopback). Os limiares (2% de perda, 30 ms de jitter, 15 fps) não foram calibrados com rede real.
