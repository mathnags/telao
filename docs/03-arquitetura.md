# Arquitetura — Telão

```
[Host: Electron]                                    [Amigo: Electron]
 desktopCapturer → getDisplayMedia                    Peer() ──connect(telao-código)──┐
 Peer("telao-código") ◄──── sinalização 0.peerjs.com ─────────────────────────────────┘
 Broadcaster: on connection → peer.call(amigo, stream) ══ WebRTC P2P (STUN/TURN) ══► <video>
```

| Arquivo | Papel |
|---|---|
| `src/main.js` | Processo principal: lista fontes, entrega a fonte escolhida ao `getDisplayMedia`, lê `.env`, monta o ICE |
| `src/preload.js` | Ponte mínima (`listSources`, `chooseSource`, `iceServers`), com `contextIsolation` + `sandbox` |
| `src/shared.js` | Código da sala, normalização e `Broadcaster` (ciclo de vida de quem assiste), testável em Node |
| `src/ice.js` | STUN padrão + TURN opcional, com validação |
| `src/app.js`, `index.html`, `style.css` | Interface e ligação com PeerJS/WebRTC |

Decisões: ver `adr/0001-electron-peerjs.md`. Não há API nem banco de dados.
