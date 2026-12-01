# Revisão — Lote 26: aviso de versão incompatível

**Data:** 2026-11-30 · **Revisor:** revisor-codigo · **Veredito:** APROVADO (1 item importante, que já existia antes, corrigido pelo orquestrador)

Decisão do fundador: mandar um número de protocolo na entrada da sala e bloquear a entrada, com mensagem clara, quando ele não bater. Campo ausente conta como 1, para não barrar quem está na 0.6.5.

## O que o lote faz
- `Telao.PROTOCOL = 1`. Quem entra manda `protocol` no metadata do `peer.connect`.
- `RoomHost.#accept` recusa com `{type:'refused', protocol}`, fora de `members`, e fecha depois de `kickCloseDelayMs`. Também chama `onRefused(nome)`, que mostra um toast ao anfitrião.
- Quem entra recebe a recusa e cai em `endRoom(refusalText(p))`: o app volta com a mensagem, sem tentar de novo.
- Funções puras `protocolOf`, `parseRefusal` e `refusalText`, com 2 testes. O smoke ganhou a fase 3c, com um peer de protocolo 999.

## Conferido sem achado
- Compatibilidade com a 0.6.5 nos dois sentidos.
- O estado de quem é recusado: sem retentativa, sem timers e com a mensagem visível.
- O recusado não ocupa vaga.
- Validação do campo vindo de outro app (NaN, null, objeto).
- Sucessão de anfitrião.
- Nenhuma conexão fica aberta.

## Importante (corrigido)
1. `hostLost` com `r.last === null`: a conexão fechava antes de a lista da sala chegar, o que acontece com sala cheia ou com um anfitrião antigo que recusa. Isso gerava um TypeError, e a pessoa ficava presa em "procurando". Agora o app volta com "Não deu para entrar na sala: ela pode estar cheia ou ter acabado."

Quem estiver na 0.6.5 quando o PROTOCOL subir vai ignorar a recusa e cair nesse caminho, sem a correção. Lá a pessoa fica presa no Cancelar.

## Sugestões não aplicadas
- Uma mensagem própria de sala cheia.
- Um limite de frequência para os toasts de recusa.
- Uma asserção de que a conexão recusada fecha.

Depois das correções: `npm test` 40/40; smoke OK (sem a fase 0).
