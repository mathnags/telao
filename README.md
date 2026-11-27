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

**Som:** na tela de escolha há três opções:
- **Sem som.**
- **Só o som da janela escolhida:** ideal para o VALORANT, porque vai só o som do jogo e o Discord fica de fora. Escolha a *janela* do jogo, não a tela inteira.
- **Todo o som do PC:** inclui o Discord, e os amigos podem ouvir eco.

Funciona também com headset em 7.1/surround. Se o Windows recusar o som, a transmissão segue só com vídeo e o app avisa.

**Microfone:** se quiser, escolha um microfone ao transmitir; sua voz vai junto com o som do jogo/PC (útil para quem não está no Discord).

**De qual saída:** no "Som do PC", escolha entre a saída padrão do Windows ou todas as saídas (fone e caixas juntos). Escolher um aparelho específico não é possível no Chromium.

**Onde o som toca (quem assiste):** no topo da tela de assistir, escolha o fone ou a caixa de som.

**Qualidade:** o padrão é **Automático**, que ajusta resolução e fps à sua internet. Se preferir travar, escolha 1080p60, 1080p30, 720p60, 720p30 ou 480p30.

**Trocar o que mostrar:** durante a transmissão, use "Trocar o que mostrar" para ir de uma janela para a tela inteira (ou outra janela, ou mudar o som e a qualidade). Ninguém cai, e o código continua o mesmo.

**Quem está assistindo:** cada amigo informa um apelido ao entrar. Você vê a lista na tela "Ao vivo", e os amigos a veem no botão "Quem assiste", que abre e fecha.

**Volume:** quem assiste tem um controle de volume e um botão Mudo.

**Upload:** cada amigo consome a taxa da qualidade escolhida (até 8 Mbps no Automático e em 1080p60, 5 em 1080p30/720p60, 2,5 em 720p30, 1,2 em 480p30).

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
