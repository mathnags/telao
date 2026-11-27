# ADR 0001 — Electron + WebRTC via PeerJS, sem servidor próprio

**Status:** aceito em 2026-11-27 (aprovado pelo fundador)

## Contexto
O app é de uso pessoal entre amigos, roda no Windows, precisa de baixa latência e deve ter custo zero de servidor. Não haverá backend, então a stack padrão (FastAPI/Next.js) não se aplica.

## Decisão
- **Um único app Electron** para todos, com os modos Transmitir e Assistir com código. Nada é hospedado. O Electron oferece `desktopCapturer` com seletor próprio e áudio `loopback` no Windows, e só exige Node (o Tauri exigiria Rust e o WebView2 tem captura mais limitada).
- **Sinalização:** servidor público e gratuito do PeerJS (`0.peerjs.com`). O ID da sala é `telao-<código de 10 caracteres>` (50 bits aleatórios).
- **NAT:** STUN público do Google. TURN é opcional, configurado em `.env` (`TURN_URLS`, `TURN_USERNAME`, `TURN_CREDENTIAL`), com o Metered Open Relay ou o Cloudflare TURN no plano gratuito.
- **Topologia:** malha (mesh). O host envia uma cópia para cada amigo, a até ~8 Mbps por amigo, então o upload necessário é ≈ 8 Mbps × número de amigos.
- **Testes:** `node:test` nativo para a lógica (sem dependência nova) e um smoke e2e em Electron com PeerJS real.

## Consequências
- Custo de R$0. A disponibilidade depende do servidor público do PeerJS; se ele falhar, a alternativa é subir um `peerjs-server` próprio.
- Os amigos precisam instalar o app. Para ter link no navegador, basta publicar `src/index.html` (já é HTML puro), desde que o host permita a origem, com autorização do fundador para publicar.
- A malha não escala além de ~4–5 espectadores numa conexão doméstica, o que é aceitável para o uso entre amigos.
