# Arquitetura — Telão

## v0.7 — câmeras na sala (protocolo 2)
- Quem liga a câmera roda um segundo `Broadcaster` em `telao-código-cam-xxxxxxxxxx` (640×360, 24 fps, só vídeo, ~500 kbps por amigo, `contentHint` 'motion').
- Membro → RoomHost: `camera{peerId}` | `camera-off`. RoomHost → todos: `room{…, cameras:[{id,name,peerId}]}`; no máximo 6 câmeras, a sétima recebe `camera-full`.
- Cada membro assiste todas as câmeras da lista, menos a sua, numa conexão por câmera, separada da tela assistida. Câmera que cai não é conectada de novo até chegar uma lista nova (`r.camDead`, como `r.dead`).
- Sucessão: o novo anfitrião herda os donos das câmeras (`prev.cameras`), e quem está com a câmera ligada se reanuncia.
- Expulsar alguém (`kick`) vale para a tela e para a câmera: o `Broadcaster` guarda os expulsos em `kicked` (mesmo antes de a pessoa conectar, porque o aviso pode chegar antes da conexão) e fecha qualquer conexão deles, na tela e na câmera. Não é banimento: quem reentra na sala com o código volta a ver tudo.
- A câmera sempre começa desligada ao entrar na sala; só o dispositivo escolhido fica salvo.

## v0.6 — sala com várias telas
```
Membro (todos, inclusive o anfitrião): Peer(aleatório) ──conexão de dados──► RoomHost em Peer("telao-código") (só no anfitrião)
   RoomHost → todos: room{hostId, members, sharers}, kick{peerId}, kicked, host-left
   membro → RoomHost: share{peerId,label} | unshare | leave | kick (só o dono)
Quem compartilha: Broadcaster em Peer("telao-código-xxxxxxxxxx")  ══ WebRTC P2P ══►  quem escolheu essa tela
```
- **Uma tela por vez:** quem assiste conecta direto no peer de quem compartilha (a banda é igual à da v0.5).
- **Sucessão:** se a conexão com o anfitrião cai (ou chega `host-left`), o membro mais antigo depois dele (`nextHost`) reivindica `telao-código` com espera crescente (até ~15 s) e os demais reconectam (até ~20 s). Quem compartilha se reanuncia; quem assiste não larga a tela enquanto isso.
- **Quem cai:** `watchConnection` remove em `failed`/`closed`, ou após 5 s em `disconnected` (~13 s no total quando o app morre).
- **Incompatível com a v0.5:** o membro avisa "versão antiga" se a sala não mandar a lista em 8 s.

## v0.5 (uma transmissão por código)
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
| `src/shared.js` | Código da sala, `RoomHost` (diretório da sala, sucessão), `Broadcaster` (quem assiste uma tela), `tuneSdp`, validação das mensagens; testável em Node |
| `src/ice.js` | STUN padrão + TURN opcional, com validação |
| `src/app.js`, `index.html`, `style.css` | Interface e ligação com PeerJS/WebRTC |

Decisões: ver `adr/0001-electron-peerjs.md`. Não há API nem banco de dados.
