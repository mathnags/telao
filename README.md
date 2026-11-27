# Telão

Compartilhe sua tela com os amigos com pouco atraso (WebRTC). Não tem chat nem voz, porque a conversa fica no Discord.

## Rodar (Windows)
```powershell
npm install
npm start
```

- **Transmitir:** clique em "Escolher o que mostrar", escolha a tela ou janela e mande o código aos amigos.
- **Assistir:** abra o app, cole o código e clique em Assistir. Todo mundo precisa ter o app.

**Dica VALORANT:** use o modo "Janela em tela cheia" ou compartilhe a tela inteira. No modo tela cheia exclusiva, a captura da janela pode ficar preta.

**Som do PC:** captura tudo o que toca no PC, inclusive o Discord. Se os amigos ouvirem eco, desligue.
Ele só funciona se a saída padrão do Windows estiver em **Estéreo**. Headset em 7.1/surround dá o erro `0x88890008` e a transmissão segue só com vídeo. Para corrigir:
1. Desligue o "7.1 virtual / surround" no software do fabricante do headset.
2. Aperte Win+R, digite `mmsys.cpl` e, na aba **Reprodução**, selecione o dispositivo → **Configurar** → **Estéreo**.
3. Se não houver a opção Estéreo, defina como padrão outra saída que seja estéreo.

**Upload:** cada amigo consome até ~8 Mbps do seu upload.

## Mandar para os amigos (.exe)
```powershell
npm run dist
```
Gera `dist/Telao-0.1.0-portable.exe` (~110 MB). Não precisa instalar: o amigo dá dois cliques no arquivo. Como passa do limite de upload grátis do Discord, mande por Google Drive ou WeTransfer.

O `.exe` não é assinado, então o Windows mostra "O Windows protegeu o computador". Clique em **Mais informações** → **Executar assim mesmo**.

## Se alguém não conectar
Copie `.env.example` para `.env` e preencha um TURN gratuito. No `.exe`, o arquivo se chama `telao.env` e fica na mesma pasta do `.exe`.

## Testes
```powershell
npm test
```
```powershell
npm run smoke
```
O `smoke` abre duas janelas, transmite a sua tela de uma para a outra pelo servidor real do PeerJS e precisa de internet.
