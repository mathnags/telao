# Telão

Compartilhe sua tela com os amigos com pouco atraso (WebRTC). Não tem chat nem voz, porque a conversa fica no Discord.

## Baixar
Baixe o `.exe` mais recente em **https://github.com/mathnags/telao/releases/latest** (arquivo `Telao-X.Y.Z-portable.exe`, ~110 MB). Não precisa instalar: é só dar dois cliques.

O `.exe` não é assinado, então o Windows mostra "O Windows protegeu o computador". Clique em **Mais informações** → **Executar assim mesmo**.

## Rodar a partir do código (Windows)
```powershell
npm install
npm start
```

- **Transmitir:** clique em "Escolher o que mostrar", escolha a tela ou janela e mande o código aos amigos.
- **Assistir:** abra o app, cole o código e clique em Assistir. Todo mundo precisa ter o app.

**Dica VALORANT:** use o modo "Janela em tela cheia" ou compartilhe a tela inteira. No modo tela cheia exclusiva, a captura da janela pode ficar preta.

**Som do PC:** captura tudo o que toca no PC, inclusive o Discord. Se os amigos ouvirem eco, desligue.
Funciona também com headset em 7.1/surround. Se o Windows recusar o som mesmo assim, a transmissão segue só com vídeo e o app avisa.

**Upload:** cada amigo consome até ~8 Mbps do seu upload.

## Gerar o .exe localmente
```powershell
npm run dist
```
Gera `dist/Telao-<versão>-portable.exe`.

## Como lançar uma versão nova
Quando chega uma tag `vX.Y.Z`, o GitHub Actions (`.github/workflows/release.yml`) roda os testes, gera o `.exe` e publica a release. A tag precisa bater com a `version` do `package.json`; se divergir, o CI falha.
1. Suba a `version` no `package.json` (ex.: `0.2.0`) e rode `npm install` para atualizar o `package-lock.json`.
2. Faça o commit: `git commit -am "chore: release v0.2.0"`.
3. Crie a tag: `git tag v0.2.0`.
4. Envie com as tags: `git push --follow-tags`.

Em poucos minutos o link de **Baixar** passa a entregar a versão nova.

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
