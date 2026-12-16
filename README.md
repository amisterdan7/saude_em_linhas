# Saúde em Linhas

**Tema: Carta Anônima — Saúde Mental no Trabalho**

Projeto Integrador desenvolvido no Senac, com orientação de Prof. Ramiro Junior e Profa. Dulce.

O **Saúde em Linhas** é uma aplicação web em que a pessoa escreve, de forma anônima, um relato sobre como está se sentindo no trabalho e recebe de volta uma **carta de apoio** gerada por Inteligência Artificial, acompanhada de sugestões de músicas, livros e links de ajuda. Cada relato também recebe um **nível de urgência**, para que situações de crise sejam destacadas com recursos de apoio imediato.

---

## Funcionalidades

- **Relato anônimo** — nenhum dado pessoal é solicitado; o texto é limitado a 2.000 caracteres. O envio exige consentimento (ver `/privacidade`).
- **Carta de apoio personalizada** — resposta empática, no formato de uma carta, gerada por IA.
- **Identificação da emoção predominante** — com categoria (`crise`, `burnout`, `ansiedade`, `estresse`, `tristeza`, `geral`) e nível de risco (`baixo`, `medio`, `alto`).
- **Nível de urgência (1 a 3)**
  - `1` normal — relato cotidiano, sem sinais de crise
  - `2` médio — sofrimento moderado, estresse elevado, isolamento
  - `3` urgente — sinais de crise aguda; a interface destaca canais de ajuda (como o CVV)
- **Recomendações** — músicas, livros e links de apoio relacionados ao relato.
- **Registro no banco de dados** — relatos e emoções identificadas são armazenados para análise, sem identificar o autor.

> A IA é instruída a **nunca fazer diagnósticos clínicos** e a não usar nomes pessoais. O sistema é um apoio emocional e não substitui acompanhamento profissional.

---

## Ferramentas utilizadas

### Back-end
| Ferramenta | Uso |
|---|---|
| **Node.js** | Ambiente de execução JavaScript no servidor |
| **Express** | Framework web — rotas, API e arquivos estáticos |
| **PostgreSQL** | Banco de dados relacional |
| **pg** | Driver de conexão do Node.js com o PostgreSQL |
| **dotenv** | Carregamento das variáveis de ambiente (`.env`) |

### Inteligência Artificial
| Ferramenta | Uso |
|---|---|
| **API de LLM compatível com OpenAI / OpenRouter** | Análise do relato e geração da carta e das recomendações. Provedor, chave e modelo são configuráveis via `.env` |
| **Prompt de sistema** | Define o papel de assistente de apoio emocional e obriga a resposta em JSON estruturado |

### Front-end
| Ferramenta | Uso |
|---|---|
| **EJS** | Template engine para renderizar as páginas no servidor |
| **HTML, CSS e JavaScript puro** | Interface e interação, sem frameworks |
| **Google Fonts** | Tipografia — Nunito, Lora, Special Elite e Courier Prime (estilo de carta/máquina de escrever) |
| **SVG embutido** | Ícones (desenhos do Lucide copiados para o código, sem CDN) |

### Desenvolvimento
| Ferramenta | Uso |
|---|---|
| **npm** | Gerenciamento de dependências e scripts |
| **nodemon** | Reinício automático do servidor durante o desenvolvimento |
| **Git / GitHub** | Versionamento do código |

---

## Estrutura do projeto

```
saude_em_linhas/
├── app.js                        # Configuração do Express, middlewares e rotas
├── bin/www.js                    # Inicialização do servidor HTTP
├── controllers/
│   ├── controller.ai.js          # Integração com a API de IA (prompt + tratamento da resposta)
│   ├── controller.audio.js       # Recebe áudio em memória (multer) e devolve o texto transcrito
│   └── controller.report.js      # Recebe o relato, salva no banco e retorna a análise
├── services/
│   ├── service.db.js             # Pool de conexão com o PostgreSQL
│   ├── service.openai.js         # Cliente da IA: chat, embeddings e busca do RAG
│   ├── service.policy.js         # Versão atual da Política de Privacidade
│   └── service.transcricao.js    # Transcrição de áudio (Buffer → texto), isolado do Express
├── middleware/                   # Erros, limite de requisições e cabeçalhos de segurança
├── db/                           # migrate.js (tabelas) e database.js (base do RAG)
├── routes/index.js               # Rotas GET (página inicial, /privacidade e /api)
├── scripts/
│   ├── ingerir.js                # npm run ingerir: carrega a base de referência da IA
│   └── limpar-relatos.js         # npm run limpar-relatos: apaga relatos com mais de 6 meses
├── static/data.md                # Material de referência da IA
├── tests/                        # Testes (Jest e Supertest)
├── views/                        # Templates EJS (index, privacidade e erro)
├── public/
│   ├── javascripts/audio.js      # Gravação por voz: ao vivo (Realtime API) e plano B (MediaRecorder → /transcrever)
│   ├── javascripts/audio-pcm.js  # AudioWorklet que entrega o áudio do microfone em blocos para o modo ao vivo
│   ├── javascripts/main.js       # Lógica da interface (envio do relato, exibição da carta)
│   ├── javascripts/tema.js       # Modo claro/escuro (carregado no <head>, antes do CSS)
│   └── stylesheets/              # Estilos
└── .env.example                  # Modelo das variáveis de ambiente
```

---

## Modo claro e escuro

O botão com ícone de sol ou lua, na página inicial e na Política de Privacidade, alterna o tema.

- **Primeira visita:** segue o sistema (`prefers-color-scheme`). Sem JavaScript, fica no escuro e o botão não aparece.
- **Escolha salva:** o clique grava `"claro"` ou `"escuro"` no `localStorage`, na chave `tema`. Ela vale mais que o sistema, fica só no navegador e não é apagada por "Revogar consentimento".
- **Como funciona:** `public/javascripts/tema.js` põe `data-tema` no `<html>`. Ele precisa ficar no `<head>`, **antes do CSS e sem `defer` nem `async`**, para a página não piscar no tema errado.
- **Cores novas:** use as variáveis do `style.css`. O `:root` é o tema escuro e o `:root[data-tema="claro"]` troca os valores. Evite cor fixa fora desses blocos, a não ser em partes iguais nos dois temas, como a caixa de erro.

---

## Rotas

| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/` | Página principal |
| `GET` | `/privacidade` | Política de Privacidade |
| `GET` | `/api` | Informações básicas da API |
| `POST` | `/relato` | Envia um relato (`{ "conteudo": "...", "consentimento": true, "consentimento_internacional": true, "versao_politica": "v3" }`) e retorna carta, emoção, urgência e recomendações |
| `POST` | `/transcrever/sessao` | Cria um token temporário para a transcrição ao vivo (o navegador fala direto com a OpenAI). Exige os mesmos aceites do `/relato` |
| `POST` | `/transcrever` | Plano B: recebe áudio em `multipart/form-data` (apenas em memória, sem salvar em disco nem no banco) e devolve `{ "texto": "...", "cortado": false }` para revisão antes do envio |

Exemplo de resposta do `POST /relato`:

```json
{
  "conselho": "Olá, ...",
  "nivel_urgencia": 1,
  "emocao": { "nome_emocao": "cansaço", "categoria": "burnout", "nivel_risco": "medio" },
  "musicas": [{ "titulo": "...", "artista": "...", "url": "..." }],
  "livros":  [{ "titulo": "...", "autor": "...", "descricao": "..." }],
  "links":   [{ "titulo": "...", "descricao": "...", "url": "..." }]
}
```

### Quando a IA erra ou demora

| Situação | O que o `POST /relato` devolve |
|---|---|
| A IA não responde em 30 segundos (`IA_TIMEOUT_MS`), dá erro HTTP ou está sem rede | `502` com `{ "erro": "Erro ao consultar a IA." }` |
| A IA responde com JSON quebrado ou sem a carta | Tenta de novo uma vez. Se falhar, `200` com uma carta padrão do servidor, que traz o telefone do CVV |
| `nivel_urgencia` fora de 1, 2 ou 3 | Vira `1` |
| Música ou link com URL que não é `https://` ou fora da base de referência (RAG) | O item é descartado |
| Recomendações ou textos demais | No máximo 3 músicas, 2 livros e 2 links, com textos cortados |

Músicas e links vêm só da base de referência (`recursos_apoio`) — qualquer URL fora do contexto do RAG é descartada pelo servidor —, enquanto livros (que não têm URL) podem ser sugeridos pela própria IA.

A carta padrão usa `nivel_urgencia: 2` para a tela mostrar o CVV, já que o relato não foi avaliado. Ela não é gravada como análise: o relato fica salvo com `ANALISE` e `NIVEL_URGENCIA` vazios.

### Transcrição ao vivo (`POST /transcrever/sessao`)

O texto aparece enquanto a pessoa fala. Como a Vercel não mantém WebSocket aberto, o servidor não faz o meio de campo do áudio:

1. Ao clicar no microfone, o navegador pede a permissão e chama `POST /transcrever/sessao` com `{ "consentimento": true, "consentimento_internacional": true, "versao_politica": "v3" }`.
2. O servidor cria um token efêmero na OpenAI (`POST /v1/realtime/client_secrets`) com a sessão inteira definida aqui: só transcrição (`type: "transcription"`), modelo `TRANSCRICAO_MODEL`, idioma `pt`, PCM16 mono em 24 kHz e redução de ruído. O token vale **10 segundos** (o mínimo da OpenAI), só o tempo de abrir a conexão. A chave da API nunca sai do servidor, e o token não vai para log.
3. O navegador abre `wss://api.openai.com/v1/realtime?intent=transcription` com o token e manda o áudio (`input_audio_buffer.append`).
4. O `gpt-live-transcribe` não aceita detecção de fala no servidor (`server_vad`). Por isso o navegador detecta as pausas com os parâmetros que o servidor manda (`vad.limiar` e `vad.silencio_ms`) e envia `input_audio_buffer.commit` no fim de cada trecho.
5. O texto parcial (`conversation.item.input_audio_transcription.delta`) aparece na linha "Ouvindo: …", abaixo da caixa. Cada trecho concluído (`...completed`) entra no fim da caixa, até 2.000 caracteres. **DESFAZER** tira da caixa só o que entrou nessa gravação.

| Status | Quando acontece | Corpo devolvido |
|---|---|---|
| `200` | Token criado (resposta com `Cache-Control: no-store`) | `{ "token": "ek_...", "expira_em": 1900000000, "url": "wss://...", "amostragem": 24000, "limite_segundos": 180, "vad": { "limiar": 0.015, "silencio_ms": 700 } }` |
| `400` | Falta de aceite LGPD ou versão antiga da política | `{ "erro": "..." }` |
| `429` | Mais de 3 sessões por minuto por IP (`RATE_LIMIT_SESSAO_MAX`), com contagem separada do `/transcrever` | `{ "erro": "Muitas gravações em pouco tempo. Aguarde um minuto e tente de novo." }` |
| `502` | OpenAI fora do ar, erro ou demora de mais de 10 s | `{ "erro": "Não foi possível iniciar a transcrição ao vivo agora. Use a gravação normal ou escreva sua carta." }` |

**Plano B automático.** A página volta para o fluxo antigo (gravar → OUVIR/REGRAVAR → TRANSCREVER via `POST /transcrever`) quando:

- o navegador não tem `WebSocket`, `AudioContext` ou `AudioWorklet`;
- `POST /transcrever/sessao` falha (502, rede, prazo) ou a conexão com a OpenAI não abre em 8 s;
- a conexão cai ou a OpenAI manda um `error` no meio da gravação.

Se a falha acontece durante a gravação, ela continua no mesmo microfone, agora gravando o arquivo, e o texto que já tinha entrado na caixa fica. A página mostra uma mensagem curta e avisa o leitor de tela. Daí em diante, até recarregar, usa só o plano B. Respostas `400` e `429` da sessão não caem para o plano B: mostram a mensagem e param.

**Limite de 3 minutos.** A OpenAI não tem um campo para limitar a duração da sessão. O limite é aplicado pelo cronômetro do navegador, que encerra a conexão em 3 minutos. Um cliente modificado poderia manter a sessão aberta por mais tempo, gastando a cota da conta; o rate limit da rota limita quantas sessões cada IP abre. Por isso, defina um **limite de gasto** (budget) no projeto da OpenAI usado em produção, para que um abuso não passe de um valor combinado pelo grupo.

**Privacidade.** Neste modo a OpenAI recebe o IP da pessoa, o que não acontece no plano B. A Política de Privacidade (v3) e o item "Áudio" do consentimento explicam isso.

### `POST /transcrever` (plano B)

Recebe `multipart/form-data` com os campos de texto antes do arquivo:

- `consentimento` (`"true"`) e `consentimento_internacional` (`"true"`)
- `versao_politica` (deve bater com a versão vigente da Política de Privacidade)
- `audio` (arquivo único, até **4 MB**, formatos `audio/webm`, `audio/mp4`, `audio/mpeg`, `audio/wav` ou `audio/ogg`)

| Status | Quando acontece | Corpo devolvido |
|---|---|---|
| `200` | Áudio transcrito (texto cortado em até 2.000 caracteres) | `{ "texto": "...", "cortado": true \| false }` |
| `400` | Falta de aceite LGPD, versão antiga da política, campo `audio` ausente/vazio ou multipart inválido | `{ "erro": "..." }` |
| `413` | Arquivo maior que 4 MB | `{ "erro": "O áudio é muito grande (máximo de 4 MB). Grave um trecho menor." }` |
| `415` | Tipo MIME fora da lista aceita | `{ "erro": "Formato de áudio não aceito. Use webm, mp4, mp3, wav ou ogg." }` |
| `422` | Nenhuma fala reconhecida na transcrição | `{ "erro": "Não consegui entender o áudio. Tente gravar de novo, falando perto do microfone." }` |
| `429` | Mais de 3 requisições por minuto por IP (configurável via `RATE_LIMIT_TRANSCREVER_MAX`) | `{ "erro": "Muitas gravações em pouco tempo. Aguarde um minuto e tente de novo." }` |
| `502` | Provedor fora do ar, erro HTTP ou estouro do prazo de 45 s (`TRANSCRICAO_TIMEOUT_MS`) | `{ "erro": "Não foi possível transcrever o áudio agora. Tente de novo em alguns minutos ou escreva sua carta." }` |

Variáveis opcionais da transcrição (usa `IA_API_KEY` / `OPENAI_API_KEY` e `IA_API_URL`):

| Variável | Padrão | O que faz |
|---|---|---|
| `TRANSCRICAO_MODEL` | `gpt-live-transcribe` | Modelo da transcrição **ao vivo** (recomendado pela OpenAI em dez/2026) |
| `TRANSCRICAO_ARQUIVO_MODEL` | `gpt-4o-mini-transcribe` | Modelo do **plano B** e do `npm run ingerir` (arquivo inteiro). Será desligado em 26/02/2027: trocar antes |
| `TRANSCRICAO_IDIOMA` | `pt` | Idioma esperado do áudio |
| `TRANSCRICAO_TIMEOUT_MS` | `45000` | Prazo em ms da chamada ao provedor no plano B (`maxRetries: 0`) |
| `TRANSCRICAO_TOKEN_SEGUNDOS` | `10` | Vida do token da sessão ao vivo (entre 10 e 60) |
| `RATE_LIMIT_SESSAO_MAX` | `3` | Sessões ao vivo por minuto por IP |

---

## Banco de dados

A aplicação utiliza três tabelas no PostgreSQL:

- **REGISTROS** — `ID_RELATO`, `CONTEUDO`, `ANALISE`, `NIVEL_URGENCIA`, `CRIADO_EM`, `VERSAO_POLITICA` (versão da política que a pessoa aceitou; vazia nos relatos antigos)
- **EMOCAO** — `ID_EMOCAO`, `NOME_EMOCAO`, `CATEGORIA`, `NIVEL_RISCO`
- **recursos_apoio** — base de referência da IA, criada sozinha na subida do servidor (precisa da extensão `pgvector`)

O comando `npm run db:migrate` cria `REGISTROS` e `EMOCAO` e acrescenta as colunas que faltarem. Pode ser rodado mais de uma vez. **Rode antes de publicar uma versão que muda o banco:** sem a coluna `VERSAO_POLITICA`, os relatos não são salvos. O resultado equivale a:

```sql
CREATE TABLE REGISTROS (
  ID_RELATO      SERIAL PRIMARY KEY,
  CONTEUDO       TEXT NOT NULL,
  ANALISE        VARCHAR(100),
  NIVEL_URGENCIA INT,
  CRIADO_EM      DATE NOT NULL DEFAULT CURRENT_DATE,
  VERSAO_POLITICA VARCHAR(20)
);
CREATE INDEX IDX_REGISTROS_CRIADO_EM ON REGISTROS (CRIADO_EM);

CREATE TABLE EMOCAO (
  ID_EMOCAO   SERIAL PRIMARY KEY,
  NOME_EMOCAO VARCHAR(100) NOT NULL,
  CATEGORIA   VARCHAR(20),
  NIVEL_RISCO VARCHAR(10)
);
```

---

## Como executar

**Pré-requisitos:** Node.js, um banco PostgreSQL e uma chave de API de um provedor de IA compatível com OpenAI.

1. Clone o repositório e instale as dependências:

   ```bash
   git clone https://github.com/amisterdan7/saude_em_linhas.git
   cd saude_em_linhas
   npm install
   ```

2. Copie `.env.example` para `.env` e preencha:

   ```env
   DATABASE_URL=postgresql://usuario:senha@host:5432/banco
   IA_API_URL=https://...        # endpoint de chat completions
   IA_API_KEY=sk-...
   IA_MODEL=nome-do-modelo
   PORT=3000
   NODE_ENV=development
   ```

3. Crie as tabelas no banco: `npm run db:migrate` (ver seção **Banco de dados**).

4. Inicie o servidor:

   ```bash
   npm run dev     # desenvolvimento (nodemon)
   npm start       # produção
   ```

5. Acesse `http://localhost:3000`.

---

## Como alimentar a base de referência

A IA consulta a tabela `recursos_apoio` antes de responder a um relato (RAG). O comando `npm run ingerir` carrega um arquivo nessa tabela: ele divide o texto em trechos, gera um embedding para cada trecho na OpenAI e grava tudo no banco do `.env`.

```bash
# Ver quantos trechos seriam gravados, sem chamar a OpenAI nem o banco
npm run ingerir -- static/data.md --simular

# Gravar de verdade (texto, áudio ou vídeo)
npm run ingerir -- static/data.md --categoria "Protocolos" --fonte "Equipe Saúde em Linhas" --licenca "Própria"
```

| Opção | Obrigatória | O que faz |
|---|---|---|
| `--fonte` | sim (menos no `--simular`) | Quem publicou o material |
| `--licenca` | sim (menos no `--simular`) | Licença do material (ex.: `Própria`, `Domínio público`, `CC BY 4.0`) |
| `--categoria` | não | Categoria dos trechos (padrão: `Base de referência`) |
| `--simular` | não | Só conta os trechos |

**Como o texto é dividido:** arquivos `.md` e `.txt` com títulos `##` viram um trecho por título. Sem títulos, o texto é cortado em trechos de até ~800 caracteres, com sobreposição de ~150 entre um trecho e o seguinte, para nenhuma ideia ficar partida ao meio.

**Reprocessar é seguro:** cada trecho guarda o nome do arquivo na coluna `origem`. Rodar o comando de novo com o mesmo arquivo apaga os trechos antigos dele e grava os novos, sem duplicar. Por isso, dois arquivos diferentes não podem ter o mesmo nome. Se a OpenAI falhar, nada é apagado.

**Áudio e vídeo:** aceita `.mp3`, `.m4a`, `.wav`, `.webm`, `.ogg`, `.mp4` e `.mov`. O `ffmpeg-static` extrai o som e o divide em partes de 5 minutos, que são transcritas pela OpenAI (`services/service.transcricao.js`). O texto é cortado por tamanho, como um arquivo sem títulos.

- As partes ficam bem abaixo do limite de 25 MB da OpenAI. Os 5 minutos existem porque o modelo devolve no máximo 2.000 tokens por chamada: um áudio maior voltaria com o texto cortado.
- O corte é por tempo, então uma palavra pode se perder na emenda entre duas partes.
- Com `--simular`, o comando confere o arquivo e conta as partes, sem transcrever. O número de trechos só é conhecido depois da transcrição.
- Os arquivos temporários são apagados no fim, mesmo com erro.
- O `ffmpeg-static` é dependência de desenvolvimento. Se aparecer "ffmpeg não encontrado", rode `npm rebuild ffmpeg-static`.

### Transcrição de áudio

`services/service.transcricao.js` exporta `transcrever(buffer, nomeArquivo, mimeType)`, que devolve o texto do áudio. O áudio não é gravado em disco nem no banco. A função é usada pelo `npm run ingerir` (áudio e vídeo da base de referência) e pela rota `POST /transcrever` (gravação por voz na página inicial). Ela usa a mesma `IA_API_KEY` e `IA_API_URL` do chat, então o provedor precisa oferecer transcrição.

| Variável | Padrão | O que faz |
|---|---|---|
| `TRANSCRICAO_ARQUIVO_MODEL` | `gpt-4o-mini-transcribe` | Modelo de transcrição de arquivos (era `TRANSCRICAO_MODEL`, que agora é o do modo ao vivo) |
| `TRANSCRICAO_IDIOMA` | `pt` | Idioma do áudio |
| `TRANSCRICAO_TIMEOUT_MS` | `45000` | Prazo da transcrição, em milissegundos. Aumente para arquivos longos |

O limite é de 25 MB por arquivo. Áudio vazio, grande demais ou de formato não aceito gera erro com `status` 400; falha ou demora da IA, com `status` 502.

### Material da base

Só entra material próprio, de domínio público ou com licença aberta. Registre aqui cada arquivo carregado:

| Arquivo | Fonte | Licença |
|---|---|---|
| `static/data.md` | Equipe Saúde em Linhas | Própria |

## Exclusão automática dos relatos (prazo de 6 meses)

A Política de Privacidade (`/privacidade`) diz que cada relato fica guardado por **6 meses** e depois é apagado. Para isso, a tabela `REGISTROS` tem a coluna `CRIADO_EM`, preenchida pelo próprio banco no momento do envio. Ela guarda **só a data, sem o horário** (minimização de dados). Relatos que já existiam antes da coluna receberam a data em que ela foi criada.

```bash
# Ver quantos relatos seriam apagados, sem apagar nada
npm run limpar-relatos -- --simular

# Apagar os relatos com mais de 6 meses
npm run limpar-relatos
```

O comando usa o banco do `.env` (`DATABASE_URL_UNPOOLED` ou, sem ela, `DATABASE_URL`) e apaga os relatos com `CRIADO_EM` anterior a `CURRENT_DATE - INTERVAL '6 months'`. Um relato que completa 6 meses hoje ainda fica; ele sai na execução de amanhã. A saída mostra **só a quantidade** de relatos: o script nunca lê a coluna `CONTEUDO`. Se o banco estiver fora do ar, ele mostra o erro e termina com código 1 (desiste depois de 15 s sem conexão).

**Quando roda sozinho:** todo dia às 03:00 (horário de Brasília), pelo GitHub Actions (`.github/workflows/limpar-relatos.yml`). O workflow usa o secret `DATABASE_URL` do repositório e só é agendado a partir da `main`. Para rodar na hora: aba **Actions → Limpar relatos antigos → Run workflow** (marque "Só contar, sem apagar" para simular).

**Antes do primeiro uso**, rode `npm run db:migrate` para criar a coluna `CRIADO_EM` e o índice.

---

## Testes

Os testes usam **Jest** e **Supertest** e **não precisam de banco real, de chave da OpenAI nem de `.env`**: o banco e a IA são substituídos por mocks.

```bash
npm install
npm test                         # roda todos os testes
npx jest tests/relato.test.js    # roda um arquivo só
npx jest -t "IA falhando"        # roda só os testes cujo nome contém o texto
```

O GitHub roda `npm ci` + `npm test` em todo Pull Request para `develop` e `main` (`.github/workflows/testes.yml`). **O PR só pode ser aprovado com esse check verde.**

### Organização

```
tests/
├── setup.js              # Define variáveis de ambiente falsas antes de cada arquivo
├── mocks/
│   ├── consentimento.js  # Campos de aceite usados nos envios de teste
│   ├── db.js             # Pool do PostgreSQL falso (pool.query é um jest.fn)
│   └── ia.js             # SDK da OpenAI falso (chat, embeddings, arquivos e transcrição)
├── seguranca/            # Cabeçalhos, limites, erros e rotas removidas
├── paginas.test.js       # GET / e GET /api
├── tema.test.js          # Modo claro/escuro: as três páginas e a lógica do tema.js
├── relato.test.js        # POST /relato: validação, análise, corte em 2000, IA falhando
├── robustez-ia.test.js   # IA com JSON quebrado, urgência inválida, links inseguros
├── ia-timeout.test.js    # IA que não responde: SDK real contra um servidor local
├── dados-pessoais.test.js # Aviso de e-mail, CPF e telefone no texto da carta
├── banco-fora.test.js          # Banco inacessível: o servidor continua respondendo
├── ingerir.test.js             # npm run ingerir: divisão em trechos, tipos de arquivo, gravação
├── limpar-relatos.test.js      # npm run limpar-relatos: prazo de 6 meses, --simular, banco fora
├── transcricao.test.js         # service.transcricao.js: formatos, tamanho, erros sanitizados
├── transcricao-timeout.test.js # service.transcricao.js: baseURL e timeout contra servidor local
├── audio.test.js               # POST /transcrever: 200/400/413/415/422/429/502, privacidade e UI
├── sessao-ao-vivo.test.js      # POST /transcrever/sessao: 200 sem chave, 400, 429, 502, logs, páginas v3
├── audio-front.test.js         # main.js + audio.js (sem WebSocket = plano B): duplo clique, revogação, Nova Carta e envio
└── audio-ao-vivo.test.js       # audio.js ao vivo com WebSocket falso: parcial, trechos, 2000, DESFAZER, cancelamento, plano B
```

Novos testes devem ficar em `tests/` com o nome terminando em `.test.js`.

### Como usar os mocks

No topo do arquivo de teste, **antes** de importar o `app`:

```js
jest.mock('../services/service.db', () => require('./mocks/db'));
jest.mock('openai', () => require('./mocks/ia').OpenAIMock);

const request = require('supertest');
const app  = require('../app');
const pool = require('../services/service.db'); // é o mock
const ia   = require('./mocks/ia');

beforeEach(() => {
  pool.resetarDbMock();  // volta o banco ao comportamento padrão
  ia.resetarIaMock();    // volta a IA a responder a análise padrão
});
```

**Banco (`tests/mocks/db.js`)** — por padrão `pool.query` responde `[{ id_relato: 1 }]` para `INSERT ... RETURNING id_relato`, `[{ count: '1' }]` para `COUNT(*)`, um trecho padrão do RAG para a busca em `recursos_apoio` (ajustável com `pool.mockRag([...])`) e `[]` para o resto. Para mudar num teste:

```js
pool.query.mockRejectedValueOnce(new Error('banco fora'));           // próxima query falha
pool.query.mockResolvedValueOnce({ rows: [{ id_emocao: 5 }] });      // próxima query devolve isso
expect(pool.query).toHaveBeenCalledWith(expect.stringMatching(/INSERT INTO REGISTROS/), ['texto']);
```

**IA (`tests/mocks/ia.js`)**:

| Função | O que faz |
|---|---|
| `ia.mockIA()` | A IA responde `ia.analisePadrao` (JSON válido) |
| `ia.mockIA({ nivel_urgencia: 3 })` | Igual, sobrescrevendo campos |
| `ia.mockIAConteudo('texto bruto')` | A IA responde exatamente esse texto (ex.: JSON inválido). Com mais de um argumento, responde um por tentativa |
| `ia.mockIAFalha(500)` | A IA responde com erro HTTP |
| `ia.mockIAFalhaRede()` | A chamada falha (sem rede) |
| `ia.chat` | `jest.fn` da chamada do chat |
| `ia.openai.embeddings.create` / `files.create` / `responses.create` / `audio.transcriptions.create` | `jest.fn` do SDK — use `mockResolvedValueOnce`, `mockRejectedValueOnce`, `toHaveBeenCalled` |

Para inspecionar o que foi enviado à IA: `ia.chat.mock.calls[0][0]`.

> Para testar com o pool **real** (sem mock do banco), não use o `jest.mock` do `service.db`: o `tests/setup.js` aponta o `DATABASE_URL` para um endereço que recusa conexão, como em `tests/banco-fora.test.js`.

---

## Limite de requisições e proxy

O `POST /relato` aceita, por padrão, **5 requisições por minuto por IP**. Acima disso, responde `429` com `{ "erro": "Muitas tentativas. Aguarde um pouco e tente de novo." }` e os cabeçalhos padrão `RateLimit` / `RateLimit-Policy` / `Retry-After`. Rotas `GET` não são limitadas. O IP nunca é registrado em log.

| Variável | Padrão | O que faz |
|---|---|---|
| `RATE_LIMIT_RELATO_MAX` | `5` | Máximo de requisições por janela no `POST /relato`. Valores não numéricos, zero ou negativos voltam ao padrão. |
| `RATE_LIMIT_TRANSCREVER_MAX` | `3` | Máximo de requisições por janela no `POST /transcrever` (contagem separada do `/relato`). |
| `RATE_LIMIT_JANELA_MS` | `60000` | Tamanho da janela, em milissegundos. Mesma regra de validação. |
| `TRUST_PROXY` | vazio (desligado) | Número de proxies à frente do app (ex.: `1` atrás de um único proxy reverso). Só com ele o `X-Forwarded-For` é usado para descobrir o IP. Valores como `true`, `*` ou texto são ignorados (com um aviso no log). |
| `RATE_LIMIT_ATIVO` | — | **Só para testes.** Com `NODE_ENV=test` o limite fica desligado, a menos que `RATE_LIMIT_ATIVO=true`. |

> **Atenção:** o contador fica **em memória** — zera quando o servidor reinicia e **não é compartilhado** entre várias instâncias. Além disso, muitas pessoas atrás do mesmo IP (rede de escola, empresa, operadora com CGNAT) **dividem o mesmo limite**.

Para limitar outra rota, crie um limitador próprio com `criarLimitador` (de `middleware/middleware.limites.js`):

```js
app.post('/transcrever', criarLimitador({ max: 3 }), capturarErros(...));
```

---

## Cabeçalhos de segurança

O middleware `cabecalhosSeguranca()` (`middleware/middleware.seguranca.js`) é registrado antes do `express.static` para aplicar cabeçalhos de proteção tanto nas páginas e rotas da API quanto nos arquivos estáticos:

- **`CSP_MODO`**: controla o modo da Content Security Policy. Por padrão ela **bloqueia** (`Content-Security-Policy`). Com `CSP_MODO=report-only`, só registra as violações no console do navegador (`Content-Security-Policy-Report-Only`), o que ajuda a investigar algo que parou de carregar.
- **Diretivas da CSP e seus motivos**:
  - `default-src 'self'`: restringe por padrão qualquer tipo de recurso à própria origem.
  - `script-src 'self'`: permite apenas os scripts do próprio site (`/javascripts/`), bloqueando CDNs, `<script>` inline e `eval`.
  - `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com`: permite os estilos locais (`/stylesheets/*.css`), a folha de estilos do Google Fonts e atributos `style="..."` usados no HTML e na renderização dinâmica do front-end.
  - `font-src 'self' https://fonts.gstatic.com`: permite o carregamento dos arquivos de fonte servidos pelo Google Fonts.
  - `img-src 'self' data:`: permite imagens/ícones locais (`/favicon.svg`) e SVGs/imagens em `data:`, bloqueando rastreadores externos.
  - `connect-src 'self' wss://api.openai.com`: restringe `fetch`/`XHR` à própria origem (`POST /relato`, `/transcrever`, `/transcrever/sessao`) e abre só o WebSocket da OpenAI usado na transcrição ao vivo.
  - `media-src 'self' blob:`: permite reprodução de mídia local e URLs `blob:` geradas no navegador (necessário para o recurso de áudio).
  - `object-src 'none'`: desativa elementos legados como `<object>` e `<embed>`.
  - `base-uri 'self'`: impede injeção de `<base>` para sequestrar caminhos relativos.
  - `form-action 'self'`: impede envio de formulários para domínios terceiros.
  - `frame-ancestors 'none'`: impede que a aplicação seja embutida em `<iframe>` (proteção contra clickjacking).
  - `script-src-attr 'none'`: proíbe execução de código em atributos de eventos HTML (`onclick` etc.). Use `addEventListener`.
  - `upgrade-insecure-requests`: incluída **somente** com `NODE_ENV=production` para forçar upgrade de HTTP para HTTPS sem quebrar `http://localhost` em desenvolvimento/teste.
- **Demais cabeçalhos**: `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, remoção de `X-Powered-By`, `Strict-Transport-Security` apenas em `production` (`max-age=15552000`, 180 dias, sem `includeSubDomains` nem `preload`) e `Permissions-Policy: camera=(), geolocation=(), microphone=(self), payment=()` (bloqueia câmera, geolocalização e pagamentos, mantendo `microphone=(self)` liberado para a Branch 5).

---

## Métricas de uso

As métricas mostram, por dia e em totais, acessos à página inicial, visitantes únicos aproximados, relatos enviados, uso do áudio (cada `POST /transcrever/sessao` ou `POST /transcrever` com resposta 200; se o modo ao vivo cair para o plano B na mesma gravação, ela conta duas vezes), taxa de envio (cartas ÷ visitantes únicos), falhas da IA, níveis de urgência e categorias de emoção (`crise`, `burnout`, `ansiedade`, `estresse`, `tristeza`, `geral` e `outra`). Os relatórios ocultam contagens de urgência e emoção menores que 5 (`<5`, inclusive no CSV); use `--exato` para exibir os valores reais.

O sistema de métricas não cria cookies, não faz fingerprinting nem usa identificadores persistentes. Não armazena o IP puro, o user-agent, o texto do relato, query string ou horário exato. Para estimar visitantes únicos, calcula um HMAC-SHA256 só do IP (normalizando `::ffff:1.2.3.4` para `1.2.3.4`) usando um sal aleatório diário — pela LGPD, esse código é um dado **pseudonimizado** (não anônimo) enquanto a chave do dia existe no banco. O hash e a data ficam em `visitantes_dia`; o sal fica em `metricas_sal` para que instâncias diferentes usem a mesma chave durante o dia. Ao detectar um novo dia (e também na rotina diária `npm run limpar-relatos`), os sais e hashes de dias anteriores são apagados, mantendo apenas as contagens agregadas em `metricas_diarias`. Na Vercel, as escritas de métricas usam `waitUntil` (`@vercel/functions`) para concluir mesmo após o envio da resposta. O user-agent é usado somente em memória para filtrar robôs e nunca é guardado nem enviado ao serviço de métricas. Pessoas que compartilham o mesmo IP no mesmo dia (como em uma escola ou empresa) contam como um único visitante, então o número é aproximado; mudanças de IP também podem fazer a mesma pessoa contar mais de uma vez. O limitador de requisições usa o IP em memória.

| Variável | Padrão | O que faz |
|---|---|---|
| `METRICAS_FUSO` | `America/Sao_Paulo` | Fuso usado para definir o dia das contagens. |
| `METRICAS_VISITANTES_UNICOS` | habilitado | Defina `false` para desativar a geração e contagem de visitantes únicos. |

As tabelas precisam ser criadas antes de publicar a aplicação. Execute `npm run db:migrate` no banco de **staging** e no de **produção** antes do deploy. Atrás de um proxy, configure `TRUST_PROXY` com o número de proxies confiáveis; sem isso, a aplicação pode enxergar o endereço do proxy como IP de todos os visitantes.

Para consultar os últimos 30 dias:

```bash
npm run metricas
npm run metricas -- --dias 7
npm run metricas -- --dias 30 --csv
npm run metricas -- --dias 30 --exato
```

O comando é somente leitura e encerra a conexão com o banco ao terminar.

## Aviso

O Saúde em Linhas é um projeto acadêmico de apoio emocional e **não substitui atendimento psicológico ou médico**. Em caso de crise, procure ajuda: **CVV — ligue 188** (24h, gratuito) ou acesse [cvv.org.br](https://cvv.org.br).
