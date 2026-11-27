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

**Upload:** cada amigo consome até ~8 Mbps do seu upload.

## Se alguém não conectar
Copie `.env.example` para `.env` e preencha um TURN gratuito.

## Testes
```powershell
npm test
```
```powershell
npm run smoke
```
O `smoke` abre duas janelas, transmite a sua tela de uma para a outra pelo servidor real do PeerJS e precisa de internet.
