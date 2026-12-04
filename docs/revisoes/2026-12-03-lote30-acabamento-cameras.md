# Revisão — Lote 30: acabamento das câmeras

**Data:** 2026-12-03 · **Engenheiro:** eng-frontend · **Revisor:** revisor-codigo · **Veredito:** APROVADO

## O que mudou
- **CSS da faixa:**
  - a reserva do botão de esconder agora segue o tamanho real do botão: `34px + var(--gap)`;
  - a largura dos quadros nunca fica negativa: `max(48px, …)`;
  - o painel "Na sala" vai a 40% de altura enquanto a faixa está aberta (com a faixa recolhida, volta aos 60%).
- **Documentação:**
  - seção "Câmeras" no README e linha de versão atualizada: a 0.7 não conversa com a 0.6;
  - H26 no PRD;
  - lista de expulsos registrada na arquitetura.

## Testes
- `npm test`: 49/49.
- Smoke sem a fase 0: OK.
- `npm run dist`: OK, nada publicado.
- Capturas em 1280x820 e 800x560. Sem câmeras, o layout antigo não mudou.

## Achados
- **Bloqueadores:** nenhum.
- **Importante, aceito pelo COO e registrado no código como `shortcut:`:**
  - Com 6 câmeras, o painel "Na sala" cheio e a janela perto do tamanho mínimo (720x520), os quadros chegam ao piso de 48px.
  - Nesse caso a coluna passa por baixo do painel.
  - A meta de 110px por quadro não cabe numa coluna só.
  - A solução seria a faixa em 2 colunas, e só será feita se os amigos esbarrarem nisso.
  - Com o app maximizado ou com o painel fechado (tecla P), o problema não aparece.
- **Sugestões aplicadas:**
  - o aviso repetido no README foi removido;
  - o limite de 40% não vale com a faixa recolhida.

## Não verificado
Captura com 6 pessoas reais no painel na janela mínima. A conta do revisor é aritmética.
