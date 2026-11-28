# Revisão — Lote 10: lista de espectadores, som e desempenho (2026-11-28)

**Revisor:** `revisor-codigo` · **Veredito:** aprovado com ressalvas, sem nenhum bloqueador.

## Escopo
- **Lista de espectadores:** o `Broadcaster` passa a remover quem cai. Ele observa a conexão (`connectionstatechange`): remove na hora em `failed` ou `closed`, e remove depois de 5 s quando o estado fica em `disconnected`.
- **`tuneSdp`:** o Opus vai em estéreo a 128 kbps e o H.264 vira o primeiro codec de vídeo. O ajuste vale nos dois lados, via `sdpTransform`.
- **Captura de áudio:** sai sem cancelamento de eco, sem redução de ruído e sem ganho automático. O áudio leva `contentHint 'music'` e um `maxBitrate` de 128 kbps.
- **Tela ao vivo:** ganhou o botão "Ocultar preview" (a escolha fica salva) e o painel "Diagnóstico".

## Achados e tratamento
1. O timer do diagnóstico continuava depois de parar a transmissão. **Corrigido:** `stopBroadcast` fecha o painel e zera o estado.
2. A primeira leitura de `getStats` não tratava erro. **Corrigido:** um único `tick` com `catch`.
3. O ajuste da SDP local antes do `setLocalDescription` (munging) é uma prática que o Chromium está restringindo. **Aceito:** o Electron está fixo e o smoke confere H.264 e estéreo a cada mudança. Ao subir o Electron, vale migrar a ordem dos codecs de vídeo para `setCodecPreferences`. O estéreo do Opus não tem alternativa.
4. Um teste não conferia o que o comentário dizia. **Corrigido:** agora compara com `assert.equal`.
5. Os payloads são lidos da SDP inteira, não de cada seção. **Aceito:** o Chromium não repete números de payload entre seções.
6. Um Opus sem linha `a=fmtp` não seria ajustado. **Aceito:** o Chromium sempre manda essa linha, e o painel mostraria "mono".
7. Num PC sem H.264 por hardware, o vídeo cai para o OpenH264 em software. **A observar:** o painel mostra o codificador em uso.
8. O lado de quem assiste ainda não tem diagnóstico. **Fica para depois:** o smoke já confere `stereo=1` na resposta.
9. Faltava `aria-pressed` no botão de preview. **Corrigido.**
10. A `Room` da 0.6 vai precisar do mesmo vigia de conexão. **Fica registrado no plano.**

## Testes
- `npm test`: 25/25.
- `npm run smoke`: OK.
  - **Codificação:** H.264 pela placa de vídeo (NVIDIA H.264 Encoder MFT).
  - **Som:** Opus estéreo a 128 kbps.
  - **Preview oculto:** quem assiste continua recebendo.
  - **App derrubado:** o espectador sai da lista em 10–16 s.
- Numa das rodadas, a fase 0 (tela cheia, que depende do foco da janela) falhou uma vez sem relação com o lote e passou ao rodar de novo.
