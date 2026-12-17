# Polidados online (hospedagem própria)

Servidor sem dependências: só precisa de **Node 16+** (recomendado 20). Não usa nada do Claude.

## Rodar
    node server.js        # http://localhost:3000   (PORT=8080 node server.js muda a porta)

Cada jogador abre o endereço do servidor, digita o nome e escolhe **Criar sala** (código de 4 letras)
ou **Entrar** com o código. Até 6 jogadores por sala; o anfitrião clica em **Começar**.

## Colocar no ar
- **Render / Railway / Fly.io / Koyeb**: serviço Node apontando para esta pasta, comando `node server.js`
  (PORT já é respeitada). Há `Dockerfile` (roda como usuário não-root, com healthcheck em `/healthz`).
- **VPS**: `TRUST_PROXY=1 PORT=3000 node server.js` (ou `pm2 start server.js`) atrás de um proxy HTTPS.
  Exemplos prontos: `Caddyfile.example` (HTTPS automático) e `nginx.conf.example`.

## Variáveis de ambiente
| Variável | Para quê |
|---|---|
| `PORT`, `HOST` | porta e interface (padrão 3000 / 0.0.0.0) |
| `TRUST_PROXY=1` | **só** atrás de proxy que sobrescreve `X-Forwarded-For/Proto`: usa o IP real e detecta HTTPS |
| `FORCE_HTTPS=1` | redireciona HTTP→HTTPS (exige `TRUST_PROXY=1` atrás de proxy) |
| `ALLOWED_ORIGINS` | origens extras aceitas nos POST, separadas por vírgula (ex.: `https://jogo.exemplo.com`) |
| `MAX_ROOMS` | máximo de salas simultâneas (padrão 500) |

## Segurança incluída
**Navegador (cabeçalhos):** Content-Security-Policy estrita (script só pelo hash do próprio código, `default-src 'none'`,
sem iframes, sem formulários externos, `connect-src 'self'`), `Strict-Transport-Security` (em HTTPS), `X-Content-Type-Options`,
`X-Frame-Options: DENY` + `frame-ancestors 'none'`, `Referrer-Policy: no-referrer`, `Permissions-Policy` (câmera, microfone,
localização, pagamento… desligados), `Cross-Origin-Opener-Policy` e `Cross-Origin-Resource-Policy: same-origin`, `no-store` na API.
**Contra ataques:** verificação de `Origin` em todo POST (anti-CSRF), exigência de `Content-Type: application/json`,
limite de corpo (256 KB) e de estado (200 KB), validação de formato de id/chave/código de sala, limites por IP
(requisições, criação de salas, tentativas de entrada contra força-bruta, conexões em tempo real), teto de salas,
timeouts de cabeçalho/requisição (anti-slowloris), tratamento de erros sem vazar detalhes, encerramento limpo.
**Identidade e jogo:** cada navegador tem id público + chave secreta aleatória (Web Crypto) — o servidor guarda só o
hash SHA-256 e compara em tempo constante; só o jogador da vez grava; ninguém altera os dados dos outros jogadores nem
os ids da sala; só o anfitrião inicia; nomes são limpos no servidor e todo texto recebido é escapado no cliente (anti-XSS).
**Dados:** nada é gravado em disco, sem cookies, sem rastreadores, sem recursos externos.

## Limites conhecidos (seja honesto com seus jogadores)
- As regras rodam no navegador; o servidor garante quem joga e de quem é a vez, mas não valida cada jogada
  (alguém técnico poderia trapacear no próprio turno).
- Salas ficam na memória: reiniciar o servidor perde partidas; planos grátis que "dormem" também.
- Rate limit é por IP em memória (uma instância). Para várias instâncias, ponha o limite no proxy/CDN.
- Use sempre HTTPS em servidor público e mantenha o Node atualizado.

## Artes oficiais (pasta `public/img/`)
| Arquivo | O que é |
|---|---|
| `cartas/c01.webp … c40.webp` | frente das 40 cartas (56 × 88 mm, versão PT corrigida) |
| `verso.webp` | verso das cartas (baralho) |
| `logo.png` | logotipo |
| `ficha.jpg` | ficha de pontuação — o jogo desenha a grade, as peças e os números **por cima** da arte |
| `poderes.jpg` | carta "Poderes da Estrela" |
Para trocar uma arte, substitua o arquivo mantendo o nome e a proporção (cartas 56:88; ficha 1280 × 908) e atualize a página (Ctrl+F5).
Os blocos de cada carta (cor, valor, posição em %) e a habilidade ficam em `const CARDS=[…]` no início do `<script>` de `public/index.html`.

## Regras implementadas (Manual Definitivo + esclarecimentos)
- **Preparação:** cada jogador compra 5 cartas e escolhe 3; 4 Luas e 1 Estrela.
- **Rodada:** Draft (rolagem de 2n+1 dados → habilidades DRAFT/★ rerolar → snake draft; o dado que sobra vai ao descarte com a face rolada) → Alocação de cada jogador (Luas ±1 com volta 1↔6, habilidades ALOCAÇÃO, encaixe obrigatório, “nenhum dado alocado” = +1 Lua) → Encerramento de cada jogador (desenhar peças com girar/espelhar, bônus, linhas/colunas, habilidades FIM, limite de 2 habilidades, combo de 3 cartas, reposição) → a bag passa ao jogador à esquerda.
- **Fim:** imediato quando um grid enche. Pontos: peças + linhas (1) + colunas (1) + ★ (3 cada) + maioria de ★ (+5; empate: todos) − espaços vazios (1 cada). Desempate: mais ★, depois mais ☾.
- **Cortar bloco:** o bloco cortado deixa de ser desenhado; se a peça se dividir, os pontos são divididos (arredondando para baixo).
- **Escolhas que o manual não cobre** (veja e ajuste em `index.html` se quiser): botão “Sem espaço: descartar carta” quando uma peça não cabe de jeito nenhum; ★ de rerolar usada na janela “Habilidades de Draft”; Fura-Fila consome uma das 2 escolhas do jogador; com 5–6 jogadores os dados presos em cartas incompletas podem esvaziar a bag (o draft então tem menos dados).
