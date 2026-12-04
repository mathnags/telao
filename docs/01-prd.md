# PRD + UX (enxuto) — Telão

Aprovado pelo fundador em 2026-11-27 (portão da Fase 2), com PRD e UX num só documento.

## Escopo do MVP
| # | História | Critério de aceite |
|---|---|---|
| H1 | Como quem transmite, escolho uma tela ou janela | A lista mostra telas e janelas com miniatura e nome; um clique inicia a captura |
| H2 | Como quem transmite, inicio e paro a transmissão | Ao iniciar, aparece um código e o botão Copiar; ao parar, a captura para e quem está assistindo vê "A transmissão terminou." |
| H3 | Como quem assiste, entro com um código | Aceita o código com maiúsculas, espaços ou hífens; código inválido mostra erro sem conectar; código inexistente mostra "Código não encontrado" |
| H4 | Baixa latência | WebRTC P2P, prioridade de quadros (`contentHint=motion`), buffer mínimo em quem assiste |
| H5 | Som do PC (opcional) | Caixa "Incluir o som do PC", com aviso de que isso também captura as vozes do Discord; se o Windows recusar o som (saída 7.1), transmite só o vídeo e avisa como trocar para Estéreo |
| H6 | Saber quem está vendo | Contador "N pessoas assistindo" |
| H7 | Como quem assiste, vejo em tela cheia | A caixa "Assistir em tela cheia" (lembrada entre usos) abre direto em tela cheia; botão, tecla F e clique duplo alternam; ao fim da transmissão ou em erro, a tela cheia sai sozinha para mostrar a mensagem |
| H8 | Como quem transmite, levo só o som do jogo | O modo "Só o som da janela escolhida" captura apenas o processo da janela (o Discord fica de fora); exige escolher uma janela, não a tela inteira; se falhar, segue só com vídeo e avisa |
| H9 | Como quem transmite, vejo quem está assistindo | Quem entra informa um apelido (obrigatório, até 24 caracteres, lembrado); o host vê a lista de apelidos ao vivo |
| H10 | Como quem assiste, vejo o vídeo grande sem tela cheia | A tela Assistir usa a janela inteira, sem barra de rolagem (≥75% da altura) |
| H11 | Como quem assiste, ajusto o volume | Controle deslizante e botão Mudo, lembrados entre usos |
| H12 | Como quem transmite, escolho a qualidade | 1080p60, 1080p30, 720p60, 720p30 ou 480p30; resolução, fps e taxa de bits por amigo seguem a escolha |
| H13 | Como quem transmite, troco o que mostro sem parar | "Trocar o que mostrar" reabre o seletor (som e qualidade também podem mudar); quem assiste continua conectado e passa a ver a nova fonte; se a troca falhar, a transmissão segue como estava |
| H14 | Qualidade automática | "Automático (ajusta à internet)" é o padrão: captura até 1080p30 (era 1080p60; baixado em 2026-11-29 porque travava por processador) e deixa o WebRTC equilibrar resolução e fps conforme a conexão |
| H15 | Todos veem quem está assistindo | Quem assiste vê a lista de apelidos num painel sobre o canto do vídeo, aberto/fechado pelo botão "Quem assiste (N)" (lembrado entre usos) |
| H16 | Visual com personalidade, leve | Tese "o telão da sala": base escura, âmbar de marca, "No ar" em vermelho; ícones SVG inline (sem requisições), fonte de título local de 22 KB; feedback de "Copiado!"; respeita "reduzir movimento" |
| H17 | Como quem transmite, incluo meu microfone | Escolho um microfone (ou nenhum); a voz entra misturada ao som da janela/PC; o microfone é liberado ao parar ou trocar; se falhar, transmite sem ele e avisa |
| H18 | Como quem transmite, escolho de qual saída capturar | "Saída padrão do Windows" ou "Todas as saídas (fone e caixas)"; um dispositivo específico não é suportado pelo Chromium (testado) |
| H19 | Como quem assiste, escolho onde o som toca | Lista de saídas (fone, caixas), lembrada entre usos; se o dispositivo sumir, volta para a padrão |
| H20 | O app se atualiza sozinho | Instalador por usuário (sem administrador); ao abrir, o app confere a última versão no GitHub, baixa em segundo plano e mostra "Reiniciar e atualizar" (ou instala ao fechar); offline, segue funcionando |
| H21 | Como quem transmite, expulso alguém da sala | Botão × em cada nome da lista; a pessoa perde o vídeo na hora e vê "Você foi removido da sala…"; a lista atualiza para todos; sem banimento (pode reentrar com o código) |
| H22 | Sala estilo Google Meet (v0.6) | "Criar sala" gera um código; quem entra (apelido + código) vê quem está na sala e quem compartilha; qualquer um pode "Compartilhar minha tela"; a sala continua aberta sem ninguém compartilhando ("Ninguém está compartilhando…") e só termina quando o último sai |
| H23 | Assistir uma tela por vez e trocar | Cada tela compartilhada vira um chip "Nome · janela"; quem entra assiste a primeira automaticamente; clicar em outro chip troca de tela; se a tela assistida sai, passa para a próxima ou mostra "Ninguém está compartilhando" |
| H24 | O anfitrião passa o posto adiante | Se o anfitrião sair (ou cair), quem entrou primeiro depois dele assume em até ~15 s; quem assiste não perde o vídeo; quem compartilha continua no ar; o novo anfitrião ganha o × para expulsar |
| H25 | Ver e ajustar o desempenho | Painel "Diagnóstico" (placa de vídeo ou processador, fps, o que limita); "Ocultar preview"; H.264 por hardware e som estéreo 128 kbps |
| H26 | Câmeras na sala (v0.7) | Qualquer um liga a câmera (botão ou tecla C); ela começa sempre desligada; todos veem as câmeras, sem som e com até 6 ao mesmo tempo (a sétima recebe aviso de sala cheia); com uma tela no palco, as câmeras formam uma faixa no canto que pode ser escondida; sem tela, viram uma grade; quem é expulso perde também a câmera de todos; a v0.7 não conversa com a 0.6 |

A H2, a H6, a H9, a H15 e a H21 passam a valer dentro da sala da H22: parar de compartilhar não fecha a sala, e quem expulsa é o anfitrião da sala.

**Fora do escopo:** chat, voz, contas/login, gravação, link pelo navegador (fica para depois, ver ADR 0001), instalador assinado.

## Telas
1. **Início:** dois cartões, "Criar uma sala" e "Entrar numa sala" (apelido + código + "Assistir em tela cheia").
2. **Escolha:** grade de miniaturas, caixa de som, dica do VALORANT ("Janela em tela cheia"), Voltar e Atualizar lista.
3. **Sala:** barra com Sair da sala, status, código + Copiar, "Na sala (N)", saída de som, volume e Tela cheia; chips das telas e "Compartilhar minha tela"; o vídeo (com a lista de quem está na sala por cima); abaixo, quando você compartilha, o painel "Você está compartilhando" com Trocar o que mostrar, Parar de compartilhar, quem assiste a sua tela, preview e Diagnóstico.
