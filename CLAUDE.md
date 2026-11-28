# Telão

Projeto `telao` da empresa, criado em 2026-11-27. As regras gerais estão no `CLAUDE.md` da raiz da empresa. É um app pessoal: as fases de pesquisa e marketing foram puladas por decisão do fundador.

## Documentos
- Oportunidade: `docs/00-oportunidade.md`
- PRD + UX: `docs/01-prd.md`
- Arquitetura: `docs/03-arquitetura.md` · ADRs: `docs/adr/`
- Backlog: `docs/backlog.md` · Revisões: `docs/revisoes/`

## Estado atual
Ver `STATUS.md`.

## Stack
Electron (JavaScript puro, sem build), PeerJS (sinalização pública) e WebRTC. Testes com `node:test`. Ver ADR 0001.

## Comandos
- Instalar: `npm install`
- Rodar: `npm start`
- Testes unitários: `npm test`
- Smoke e2e (precisa de internet): `npm run smoke`
- Gerar instalador: `npm run dist` → `dist/Telao-Setup-<versão>.exe` + `latest.yml` + `.blockmap` (ignorados pelo git)
- Lançar versão: subir `version` no `package.json`, commit, `git tag vX.Y.Z`, `git push origin master` e `git push origin vX.Y.Z` (a tag é simples, então o `--follow-tags` não a envia). O workflow `.github/workflows/release.yml` testa, gera o `.exe` e publica em https://github.com/mathnags/telao/releases/latest
- Repositório público: https://github.com/mathnags/telao (branch `master`). Push só com autorização do fundador.
