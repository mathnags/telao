# Telão

Compartilhe sua tela com os amigos com pouco atraso (WebRTC). Não tem chat nem voz, porque a conversa fica no Discord.

## Baixar e instalar
Baixe o **`Telao-Setup-X.Y.Z.exe`** em **https://github.com/mathnags/telao/releases/latest** e dê dois cliques. A instalação é só para o seu usuário, sem pedir administrador, e cria um atalho.

O instalador não é assinado, então o Windows mostra "O Windows protegeu o computador". Clique em **Mais informações** → **Executar assim mesmo**. Isso só acontece na instalação.

**Atualizações são automáticas.** Ao abrir, o Telão confere se há versão nova, baixa em segundo plano e mostra "Reiniciar e atualizar". Se você clicar em "Depois", ele instala quando você fechar o app.

Quem ainda usa o `.exe` portátil (v0.4 ou anterior) precisa baixar o instalador uma vez. Depois disso, não precisa mais.

## Rodar a partir do código (Windows)
```powershell
npm install
npm start
```

- **Criar uma sala:** escreva seu apelido, clique em "Criar sala" e mande o código no Discord.
- **Entrar:** informe o apelido e o código e clique em Entrar. Todo mundo precisa ter o app, e na mesma versão: a 0.7 não conversa com a 0.6. Se a versão não bater, o app avisa quem precisa atualizar.
- **Compartilhar:** dentro da sala, qualquer um pode clicar em "Compartilhar minha tela". Várias pessoas podem compartilhar ao mesmo tempo. Cada tela vira um botão no topo, e você assiste uma por vez, clicando para trocar.
- **A sala fica aberta** mesmo sem ninguém compartilhando e só termina quando o último sai. Se o anfitrião sair, quem entrou logo depois dele assume, sem derrubar ninguém.

**Câmeras:**
- Qualquer um liga a câmera pelo botão de câmera na sala ou pela tecla **C**. Ela começa sempre desligada.
- Todos na sala veem as câmeras, em até 6 ao mesmo tempo e sem som.
- Com uma tela no palco, as câmeras aparecem numa faixa sobre ela, que dá para esconder. Quando ninguém compartilha, viram uma grade.

**Dica VALORANT:** use o modo "Janela em tela cheia" ou compartilhe a tela inteira. No modo tela cheia exclusiva, a captura da janela pode ficar preta.

**Som:** na tela de escolha há três opções:
- **Sem som.**
- **Só o som da janela escolhida:** ideal para o VALORANT, porque vai só o som do jogo e o Discord fica de fora. Escolha a *janela* do jogo, não a tela inteira.
- **Todo o som do PC:** inclui o Discord, e os amigos podem ouvir eco.

Funciona também com headset em 7.1/surround. Se o Windows recusar o som, a transmissão segue só com vídeo e o app avisa.

**Microfone:** se quiser, escolha um microfone ao transmitir; sua voz vai junto com o som do jogo/PC (útil para quem não está no Discord).

**De qual saída:** no "Som do PC", escolha entre a saída padrão do Windows ou todas as saídas (fone e caixas juntos). Escolher um aparelho específico não é possível no Chromium.

**Onde o som toca (quem assiste):** no topo da sala, escolha o fone ou a caixa de som.

**Qualidade:** o padrão é **Automático**, que ajusta resolução e fps à sua internet, até 1080p a 30 fps. Se preferir travar, escolha 1080p60, 1080p30, 720p60, 720p30 ou 480p30.

**Trocar o que mostrar:** enquanto compartilha, use "Trocar o que mostrar" para ir de uma janela para a tela inteira (ou outra janela, ou mudar o som e a qualidade). Ninguém cai.

**Quem está na sala:** cada um informa um apelido ao entrar. O botão "Na sala (N)" abre a lista, e o anfitrião pode remover alguém pelo ×. Quem compartilha vê no painel "Você está compartilhando" quem assiste a sua tela.

**Desempenho:** "Ocultar preview" deixa o PC de quem compartilha mais leve. O painel "Diagnóstico" mostra se o vídeo está sendo codificado pela placa de vídeo ou pelo processador, os fps e o que limita a qualidade.

**Volume:** quem assiste tem um controle de volume e um botão Mudo.

**Upload:** cada amigo consome a taxa da qualidade escolhida (até 8 Mbps em 1080p60, 5 no Automático, em 1080p30 e em 720p60, 2,5 em 720p30, 1,2 em 480p30).

## Gerar o instalador localmente
```powershell
npm run dist
```
Gera `dist/Telao-Setup-<versão>.exe`, `latest.yml` e o `.blockmap` (os dois últimos são o que o app consulta para se atualizar).

## Como lançar uma versão nova
Quando chega uma tag `vX.Y.Z`, o GitHub Actions (`.github/workflows/release.yml`) roda os testes, gera o `.exe` e publica a release. A tag precisa bater com a `version` do `package.json`; se divergir, o CI falha.
1. Suba a `version` no `package.json` (ex.: `0.2.0`) e rode `npm install` para atualizar o `package-lock.json`.
2. Faça o commit: `git commit -am "chore: release v0.2.0"`.
3. Crie a tag: `git tag v0.2.0`.
4. Envie com as tags: `git push --follow-tags`.

Em poucos minutos o link de **Baixar** passa a entregar a versão nova.

## Se alguém não conectar
Copie `.env.example` para `.env` e preencha um TURN gratuito. No app instalado, o arquivo se chama `telao.env` e fica em `%APPDATA%\Telao` (cole esse caminho no Explorer). Quem usava o `telao.env` ao lado do `.exe` portátil deve movê-lo para essa pasta.

## Testes
```powershell
npm test
```
```powershell
npm run smoke
```
O `smoke` abre duas janelas, transmite a sua tela de uma para a outra pelo servidor real do PeerJS e precisa de internet.
