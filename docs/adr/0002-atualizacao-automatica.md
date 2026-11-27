# ADR 0002 — Atualização automática por GitHub Releases, sem assinatura de código

**Status:** proposto em 2026-11-27, aguardando o aceite do risco pelo fundador

## Contexto
O fundador quer que os amigos não precisem baixar cada versão nova. O `.exe` portátil não consegue se substituir. O Telão é de uso pessoal entre amigos e não tem certificado de assinatura de código (custo anual alto para esse uso).

## Decisão
- O app passa a ser distribuído como **instalador NSIS por usuário** (`Telao-Setup-X.Y.Z.exe`, sem pedir administrador).
- O **`electron-updater`** confere `latest.yml` na release mais recente de `github.com/mathnags/telao` ao abrir o app, baixa a atualização em segundo plano (diferencial via `.blockmap` quando possível) e mostra "Reiniciar e atualizar". Se a pessoa adiar, a atualização é instalada quando ela fechar o app.
- O CI (`.github/workflows/release.yml`) publica o instalador, o `.blockmap` e o `latest.yml` a cada tag `v*`.

## Risco aceito (precisa do "de acordo" do fundador)
Sem assinatura, o `electron-updater` só confere o **sha512 que vem no próprio `latest.yml` da release**. Ou seja: **quem conseguir publicar uma release no repositório consegue instalar código no PC de todos os amigos**, em silêncio, inclusive ao fecharem o app. O canal em si é seguro: HTTPS, repositório público, e o downgrade é bloqueado.

## Mitigações
- **2FA** na conta do GitHub do fundador. Ação dele, mas é a mais importante.
- **Proteger as tags `v*`** com um ruleset, para que só o fundador possa criá-las.
- Opcional: um **environment** com aprovação manual no job de release.
- Se um dia houver certificado: configurar `publisherName`, e o `electron-updater` passa a verificar a assinatura também.

## Consequências
- Cada amigo instala uma vez; daí em diante as versões chegam sozinhas.
- O aviso do SmartScreen aparece só na instalação.
- O instalador tem cerca de 116 MB (o portátil tinha 105); as atualizações seguintes tendem a baixar só a diferença.
- O `telao.env` do app instalado fica em `%APPDATA%\Telao`.
