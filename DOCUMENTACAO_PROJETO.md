# Documentação Técnica — Saúde em Linhas

## 1. Visão Geral e Stack Tecnológica

### Objetivo

O **Saúde em Linhas** é uma aplicação web de acolhimento emocional voltada a situações relacionadas ao trabalho e à saúde mental. A interface apresenta uma área para o usuário escrever uma carta/anônimo, envia o texto ao servidor e exibe uma resposta empática, classificação de urgência, emoção predominante e recomendações de músicas, livros e links.

### Tecnologias principais

| Tecnologia | Versão declarada no `package.json` | Uso no projeto |
|---|---:|---|
| Node.js | Aplicação JavaScript executada por Node | Runtime do servidor |
| Express | `^4.22.3` | Servidor HTTP, middlewares e rotas |
| EJS | `^3.1.10` | Renderização das páginas |
| PostgreSQL | Integrado pelo `pg` | Persistência dos relatos, emoções e recursos |
| `pg` | `^8.22.0` | Pool e consultas SQL |
| Neon PostgreSQL | Variável `DATABASE_URL` | Hospedagem PostgreSQL externa |
| `pgvector` | Extensão `vector` criada por SQL | Armazenamento e busca vetorial com vetores de 1536 dimensões |
| OpenAI SDK | `^7.59.0` | Chat completions, embeddings e upload de arquivos |
| API compatível com OpenAI | Configurável por `IA_API_URL` | Chat completions usado pela análise de relatos |
| `dotenv` | `^17.4.2` | Carregamento de `.env.local` e `.env` |
| `nodemon` | `^3.1.14` | Reinício automático em desenvolvimento |
| `helmet` | `^8.3.0` | Cabeçalhos de segurança e CSP |
| `express-rate-limit` | `^8.7.5` | Limite de requisições por IP |
| `debug` | `~2.6.9` | Mensagens de depuração do servidor |
| `jest` e `supertest` | `^29.7.0` e `^7.3.2` | Testes automatizados |
| `@neon/config` | `^1.9.1` | Dependência declarada |
| `@neon/env` | `^1.6.2` | Dependência declarada |

### Integrações externas

- **PostgreSQL/Neon:** pool configurado pela `DATABASE_URL`.
- **`pgvector`:** extensão `vector` usada pela tabela `recursos_apoio`.
- **API de IA compatível com OpenAI:**
  - por padrão, o controller usa `https://api.openai.com/v1/chat/completions`;
  - o serviço OpenAI usa o SDK para o chat, os embeddings e o upload de arquivo;
  - o serviço de transcrição usa o SDK com a mesma chave e o mesmo endereço; é usado pela rota `POST /transcrever` (gravação por voz) e pelo `npm run ingerir` (áudio e vídeo);
  - os modelos podem ser configurados pelas variáveis de ambiente correspondentes.

## 2. Estrutura de Pastas e Arquitetura

```text
saude_em_linhas/
├── app.js                 # Configuração do Express, middlewares e registro das rotas
├── bin/
│   └── www.js             # Criação e inicialização do servidor HTTP
├── routes/
│   └── index.js           # Rotas GET /, /privacidade e /api
├── controllers/
│   ├── controller.ai.js   # Fluxo de análise de relatos com IA/RAG
│   ├── controller.audio.js # POST /transcrever: áudio em memória → texto para a caixa da carta
│   └── controller.report.js # Validação do relato e persistência relacionada
├── middleware/            # Erros, limite de requisições e cabeçalhos de segurança
├── services/
│   ├── service.db.js      # Pool PostgreSQL principal
│   ├── service.policy.js  # Versão atual da Política de Privacidade
│   ├── service.openai.js  # Chat, embeddings, upload/chunks e busca vetorial/RAG
│   └── service.transcricao.js # Transforma áudio em texto (usado por /transcrever e pelo ingerir)
├── db/
│   ├── database.js        # Criação da extensão/tabela de recursos e seed inicial
│   └── migrate.js         # Migração das tabelas REGISTROS e EMOCAO
├── views/
│   ├── index.ejs          # Página principal com formulário e área de resposta
│   ├── privacidade.ejs    # Política de Privacidade
│   └── error.ejs          # Template de erro do Express
├── scripts/
│   ├── ingerir.js         # npm run ingerir: carga da base de referência
│   └── limpar-relatos.js  # npm run limpar-relatos: prazo de 6 meses
├── tests/                 # Testes com Jest e Supertest
├── static/
│   └── data.md            # Base de conhecimento usada no pipeline RAG
├── public/
│   ├── javascripts/main.js # Interação da página e fallback local
│   ├── javascripts/tema.js # Modo claro/escuro
│   ├── stylesheets/        # Estilos da interface
│   ├── images/icons/       # Ícones estáticos
│   └── favicon.svg         # Favicon servido pelo Express
├── .github/
│   └── workflows/
│       ├── dependency-review.yml
│       ├── limpar-relatos.yml
│       ├── njsscan.yml
│       └── testes.yml
├── .env.example           # Modelo das variáveis necessárias
└── package.json
```

A aplicação segue uma separação em camadas:

1. **Rotas** recebem as requisições HTTP.
2. **Controllers** validam entradas e coordenam serviços.
3. **Services** acessam PostgreSQL e provedores de IA.
4. **Banco** contém relatos, emoções e recursos vetorizados.
5. **Views e `public`** compõem a interface apresentada ao navegador.

## 3. Como o Sistema Funciona

### Fluxo ponta a ponta

#### Página inicial

1. `bin/www.js` carrega `app.js`, obtém a porta de `PORT` ou usa `3000` e inicia o servidor em `0.0.0.0`.
2. `app.js` carrega as variáveis com `dotenv`, configurando a procura por `.env.local` e depois `.env`.
3. `app.js` cria o pool PostgreSQL por meio de `require('./services/service.db')`.
4. O Express configura EJS, JSON, formulários URL-encoded e arquivos estáticos de `public`.
5. `GET /` renderiza `views/index.ejs` com os valores iniciais `erro: null` e `resultado: null`.
6. `views/index.ejs` apresenta o formulário de carta e carrega `public/javascripts/main.js`.

#### Tema claro e escuro

1. As três páginas (`index`, `privacidade` e `error`) carregam `public/javascripts/tema.js` no `<head>`, antes do CSS.
2. O script lê a chave `tema` do `localStorage`. Se estiver vazia, inválida ou bloqueada, usa `prefers-color-scheme`.
3. O resultado vai para o atributo `data-tema` do `<html>`. Em `style.css`, `:root` define o tema escuro e `:root[data-tema="claro"]` troca os valores das variáveis.
4. O botão `#temaBtn` alterna o tema, salva a escolha e atualiza o `aria-label`. Outras abas abertas acompanham a troca.
5. A preferência fica só no navegador: não é enviada ao servidor.

#### Envio de um relato

1. O JavaScript limita o texto no navegador a 2000 caracteres e só libera o botão com as três caixas de consentimento marcadas.
2. `handleSend()` realiza `POST /relato` com JSON `{ "conteudo": "...", "consentimento": true, "consentimento_internacional": true, "versao_politica": "v3" }`.
3. `app.js` encaminha a requisição ao controller `enviarRelato`.
4. `controller.report.js` exige pelo menos 10 caracteres após remover espaços das extremidades.
5. O texto é recortado para no máximo 2000 caracteres.
6. Banco e IA são acionados em paralelo com `Promise.allSettled`:
   - uma inserção em `REGISTROS`, com a versão da política aceita;
   - `analisarRelato(textoLimpo)`.
7. Se a IA não responder (timeout de 30 segundos, erro HTTP ou rede), a API responde HTTP `502` com `{ "erro": "Erro ao consultar a IA." }`.
8. Se a IA responder algo inválido, o servidor tenta de novo uma vez e, se falhar, devolve uma carta padrão, que não é gravada como análise. Se a resposta for válida, o controller atualiza o registro com análise e urgência e faz o upsert de uma emoção por nome.
9. Em caso de falha apenas no banco de relato, a resposta da IA ainda é enviada ao cliente.
10. O front-end usa os dados retornados para exibir cartão de emoção, carta, músicas, livros e links.
11. Se a IA, o servidor ou a rede falharem, o JavaScript mostra o erro e uma carta local simples, com o selo "RESPOSTA OFFLINE" e o contato do CVV. Erros 400 e 429 mostram só o aviso.

### Pipeline RAG

#### Inicialização dos recursos

`sincronizarVetoresBanco()` chama `initAndSeed()`:

- cria a extensão PostgreSQL `vector`, se necessário;
- cria `recursos_apoio`;
- insere no banco um catálogo inicial somente quando a tabela está vazia;
- busca registros de `recursos_apoio` com `embedding IS NULL`;
- gera embeddings para `titulo`, `categoria`, `gatilho` e `conteudo`;
- atualiza cada recurso com o vetor na coluna `embedding`.

Os vetores gerados têm 1536 dimensões, correspondente ao modelo padrão `text-embedding-3-small`.

#### Indexação de `static/data.md`

`uploadArquivoEExtrairChunks()` (sem rota HTTP exposta):

1. `initAndSeed()` garante a extensão, a tabela e o seed.
2. O caminho recebido é resolvido a partir do diretório atual do processo; o padrão é `static/data.md`.
3. O arquivo Markdown é enviado ao serviço OpenAI com finalidade `assistants`.
4. O ID retornado pelo upload é usado como `openai_file_id`.
5. O conteúdo é dividido em chunks pelo início de títulos Markdown do tipo `##`.
6. Chunks com 20 caracteres ou menos são descartados.
7. Os chunks restantes são enviados ao serviço de embeddings.
8. Chunks antigos da mesma categoria são removidos para evitar duplicatas.
9. Cada chunk é salvo em `recursos_apoio` com título, categoria, gatilho, conteúdo, `openai_file_id` e vetor.

O arquivo atual possui casos separados por títulos `##`, incluindo exaustão/burnout, ansiedade, estresse, tristeza e crise.

#### Busca por similaridade

Quando um relato é analisado:

1. `buscarContextoSimilar()` chama a sincronização dos vetores.
2. O texto do relato é convertido em um vetor pelo mesmo serviço de embeddings.
3. A consulta calcula a similaridade por distância cosseno com o operador `embedding <=> $1::vector`.
4. A similaridade apresentada é calculada como `1 - (embedding <=> vetor)`.
5. São recuperados até três recursos com `embedding IS NOT NULL`, ordenados pela menor distância.

#### Montagem do prompt e respostas

O caminho de geração existente é:

- **Análise de `POST /relato`:** o contexto RAG é incluído no prompt enviado ao endpoint de chat completions junto ao relato. A API deve retornar somente JSON válido. Se não houver contexto porque a busca falhou, o controller mantém a análise padrão com apenas o relato.

O fallback em caso de erro no RAG é a continuação da análise sem contexto vetorial. Caso a consulta ao banco falhe durante `buscarContextoSimilar()`, o erro é registrado em `analisarRelato()` e o fluxo segue para a IA. Já no front-end, falha da IA, do servidor ou da rede mostra um aviso e uma carta local com o selo "RESPOSTA OFFLINE" e o contato do CVV; erros 400 e 429 mostram só o aviso.

## 4. Banco de Dados e Variáveis de Ambiente

### Tabelas e extensão

#### Extensão

| Nome | Comando |
|---|---|
| `vector` | `CREATE EXTENSION IF NOT EXISTS vector` |

A extensão é criada por `initAndSeed()` em `db/database.js`.

#### `REGISTROS`

Criada por `db/migrate.js`.

| Coluna | Tipo | Observação |
|---|---|---|
| `ID_RELATO` | `SERIAL PRIMARY KEY` | Identificador |
| `CONTEUDO` | `TEXT NOT NULL` | Texto limpo do relato |
| `ANALISE` | `VARCHAR(100)` | Conselho da IA limitado a 100 caracteres na atualização |
| `NIVEL_URGENCIA` | `INT` | Valor normalizado para `1`, `2` ou `3` |
| `CRIADO_EM` | `DATE NOT NULL` | Dia do envio, sem horário; base da exclusão após 6 meses |
| `VERSAO_POLITICA` | `VARCHAR(20)` | Versão da política aceita no envio; vazia nos relatos antigos |

#### `EMOCAO`

Criada por `db/migrate.js`.

| Coluna | Tipo | Observação |
|---|---|---|
| `ID_EMOCAO` | `SERIAL PRIMARY KEY` | Identificador |
| `NOME_EMOCAO` | `VARCHAR(100) NOT NULL` | Nome da emoção |
| `CATEGORIA` | `VARCHAR(20)` | Categoria apresentada pela IA |
| `NIVEL_RISCO` | `VARCHAR(10)` | Nível apresentado pela IA |

O controller consulta uma emoção existente por nome sem distinguir maiúsculas de minúsculas. Uma emoção nova é inserida apenas quando não encontra uma correspondência.

#### `recursos_apoio`

Criada por `db/database.js`.

| Coluna | Tipo | Observação |
|---|---|---|
| `id` | `SERIAL PRIMARY KEY` | Identificador |
| `titulo` | `VARCHAR(150)` | Título do recurso/chunk |
| `categoria` | `VARCHAR(100)` | Categoria do recurso |
| `gatilho` | `TEXT` | Gatilho ou trecho inicial usado na sincronização |
| `conteudo` | `TEXT` | Conteúdo completo do recurso/chunk |
| `musica_url` | `TEXT` | URL de música do seed |
| `video_url` | `TEXT` | URL de vídeo do seed |
| `openai_file_id` | `VARCHAR(120)` | ID do arquivo enviado ao OpenAI |
| `embedding` | `VECTOR(1536)` | Vetor para busca de similaridade |
| `origem` | `TEXT` | Arquivo de onde veio o trecho (`npm run ingerir`) |
| `fonte` | `TEXT` | Quem publicou o material |
| `licenca` | `TEXT` | Licença do material |

O seed inicial contém dois recursos:

- “Pausa e Desaceleração”, categoria `burnout`;
- “Aterramento 5-4-3-2-1”, categoria `ansiedade`.

Os recursos são semeados somente quando a tabela não contém registros.

### Scripts de banco

- `npm run db:migrate`: executa `db/migrate.js` e cria `REGISTROS` e `EMOCAO`, acrescentando as colunas que faltarem.
- `npm run ingerir`: carrega arquivos de texto, áudio ou vídeo em `recursos_apoio`. Áudio e vídeo passam pelo `ffmpeg-static` e pela transcrição.
- `npm run limpar-relatos`: apaga os relatos com mais de 6 meses.
- `initAndSeed()` roda uma vez, na subida do servidor (`bin/www.js`), para criar a extensão `vector`, criar `recursos_apoio` e inserir o catálogo inicial.

### Variáveis de ambiente

| Variável | Obrigatoriedade | Finalidade |
|---|---|---|
| `DATABASE_URL` | Obrigatória para a aplicação se conectar ao PostgreSQL | URL do pool Neon/PostgreSQL usada por `services/service.db.js` |
| `DATABASE_URL_UNPOOLED` | Opcional no código; preferida por `db/migrate.js` | URL direta sem pool usada pela migração |
| `IA_API_URL` | Opcional | Endpoint compatível com a OpenAI (`.../v1/chat/completions` ou só `.../v1`), usado no chat e nos embeddings |
| `IA_API_KEY` | Necessária para autenticar o serviço de IA, quando não usada `OPENAI_API_KEY` | Chave usada pelo SDK OpenAI |
| `OPENAI_API_KEY` | Alternativa à `IA_API_KEY` | Chave usada pelo SDK quando não há `IA_API_KEY` |
| `IA_MODEL` | Opcional | Modelo usado pela API de chat |
| `IA_MAX_TOKENS` | Opcional | Limite máximo de tokens usado no Chat Completions |
| `IA_TIMEOUT_MS` | Opcional | Prazo de cada chamada do chat, em milissegundos; padrão `30000` |
| `OPENAI_EMBEDDING_MODEL` | Opcional | Modelo usado para gerar embeddings |
| `TRANSCRICAO_MODEL` | Opcional | Modelo da transcrição ao vivo; padrão `gpt-live-transcribe` |
| `TRANSCRICAO_ARQUIVO_MODEL` | Opcional | Modelo do plano B (`POST /transcrever`) e do `npm run ingerir`; padrão `gpt-4o-mini-transcribe` |
| `TRANSCRICAO_IDIOMA` | Opcional | Idioma do áudio; padrão `pt` |
| `TRANSCRICAO_TIMEOUT_MS` | Opcional | Prazo da transcrição, em milissegundos; padrão `45000` |
| `PORT` | Opcional | Porta HTTP; padrão `3000` |
| `NODE_ENV` | Opcional | `production` liga o HSTS; `development` mostra o stack trace na página de erro |
| `CSP_MODO` | Opcional | A CSP bloqueia por padrão; `report-only` só registra as violações |
| `RATE_LIMIT_RELATO_MAX` e `RATE_LIMIT_JANELA_MS` | Opcional | Limite do `POST /relato`; padrão de 5 por minuto por IP |
| `TRUST_PROXY` | Necessária atrás de proxy (ex.: Vercel) | Número de proxies à frente do app, para o limite usar o IP certo |
| `RATE_LIMIT_ATIVO` | Só para testes | Com `NODE_ENV=test` o limite fica desligado, salvo com `true` |

O arquivo `.env.example` lista todas essas variáveis, menos `OPENAI_API_KEY` e `OPENAI_EMBEDDING_MODEL`, que o código reconhece diretamente.

O projeto procura `.env.local` e `.env`, nessa ordem de caminho no `dotenv`.

## 5. Catálogo Completo de Endpoints

### `GET /`

- **Finalidade:** renderizar a página principal.
- **Parâmetros:** nenhum.
- **Controller:** handler local em `routes/index.js`.
- **Respostas:**
  - `200`: renderização de `views/index.ejs`;
  - não há captura explícita de erro HTTP nesse handler.

### `GET /api`

- **Finalidade:** informar o estado básico da API.
- **Parâmetros:** nenhum.
- **Controller:** handler local em `routes/index.js`.
- **Resposta JSON de sucesso (`200`):**

```json
{
  "endpoint": "/api",
  "banco": "PostgreSQL",
  "description": "API para o projeto Saúde em Linhas"
}
```

### `GET /privacidade`

- **Finalidade:** mostrar a Política de Privacidade, com a versão definida em `services/service.policy.js`.
- **Parâmetros:** nenhum.
- **Resposta:** `200` com `views/privacidade.ejs`.

### `POST /relato`

- **Finalidade:** salvar e analisar um relato emocional.
- **Parâmetros, todos obrigatórios:** `conteudo`, `consentimento: true`, `consentimento_internacional: true` e `versao_politica` igual à versão atual.
- Exemplo:

```json
{
  "conteudo": "Estou muito cansado e preocupado com o trabalho.",
  "consentimento": true,
  "consentimento_internacional": true,
  "versao_politica": "v3"
}
```

- **Controller:** `enviarRelato`.
- **Services:** `pool.query` em `service.db.js` e `analisarRelato` em `controller.ai.js`, que pode consultar `service.openai.js`.
- **Respostas:**
  - `400` quando falta um aceite ou a versão da política é antiga (nada é salvo nem enviado à IA);
  - `413` quando o corpo passa de 10 kb e `429` acima de 5 envios por minuto por IP;
  - `400` quando o texto não existe ou possui menos de 10 caracteres após `trim`:

```json
{
  "erro": "Texto muito curto."
}
```

  - `502` quando a IA é rejeitada:

```json
{
  "erro": "Erro ao consultar a IA."
}
```

  - `200` quando a IA responde:

```json
{
  "conselho": "texto",
  "nivel_urgencia": 1,
  "emocao": {
    "nome_emocao": "nome",
    "categoria": "geral",
    "nivel_risco": "baixo"
  },
  "musicas": [],
  "livros": [],
  "links": []
}
```

Falhas da inserção ou atualização no banco não transformam automaticamente essa rota em erro HTTP: a resposta da IA ainda pode ser enviada. Atualizações e inserções de emoção têm tratamento separado por logs no servidor.

## 6. Regras de Negócio, Segurança e CI/CD

### Regras de negócio

- O relato deve possuir pelo menos 10 caracteres após remoção de espaços nas extremidades.
- O front-end e o servidor limitam o texto a 2000 caracteres.
- O nível de urgência é limitado pelo controller a `1`, `2` ou `3`. Valores fora dessa lista são convertidos para `1`.
- As urgências `2` e `3` mostram a faixa do CVV acima da carta; a `3` também põe o CVV como primeira recomendação.
- A resposta da IA no fluxo de chat deve ser JSON válido, sem Markdown ou texto externo.
- Resposta sem `conselho` é tratada como inválida. Os outros campos ausentes recebem valores padrão:
  - `nome_emocao`: `Indefinida`;
  - `categoria`: `geral`;
  - `nivel_risco`: `baixo`;
  - listas: arrays vazios.
- Categorias esperadas da emoção: `crise`, `burnout`, `ansiedade`, `estresse`, `tristeza` e `geral`.
- Níveis de urgência usados pelo prompt:
  - `1`: cotidiano;
  - `2`: sofrimento moderado;
  - `3`: automutilação, ideação suicida ou crise aguda.

### Privacidade e anonimato

- O projeto define `POST /relato` como “único endpoint de escrita — anônimo por design”.
- O envio exige consentimento específico, conferido no servidor. A versão aceita fica salva junto do relato.
- A página não pede nome nem cadastro, mas avisa que o texto pode identificar a pessoa, e alerta quando encontra e-mail, CPF ou telefone.
- Os relatos são apagados após 6 meses.
- O prompt manda que a IA nunca use nomes pessoais e nunca faça diagnósticos clínicos.
- Os arquivos não implementam autenticação, cookies de usuário ou vínculo do relato a uma identidade.

### Tratamento de erros e fallbacks

- Se o PostgreSQL estiver fora do ar, o servidor continua no ar: a conexão só é aberta na primeira consulta.
- A busca RAG pode falhar isoladamente: `analisarRelato()` registra um aviso e continua sem contexto RAG.
- Se a IA não responder no `POST /relato` (timeout, erro HTTP ou rede), o servidor retorna `502`.
- Se o JSON da IA não puder ser interpretado ou vier sem a carta, `analisarRelato()` tenta de novo uma vez e depois devolve uma carta padrão com o contato do CVV.
- Músicas e links com URL que não seja `https://` são descartados.
- O navegador executa um fallback local por palavras-chave quando `/relato` não responde corretamente. Esse fallback usa cartas e categorias locais já presentes no JavaScript.
- A conexão SSL do pool usa `rejectUnauthorized: false`.

### CI/CD

| Workflow | Quando roda | O que faz |
|---|---|---|
| `testes.yml` | PR para `develop` e `main` | `npm ci` e `npm test` |
| `dependency-review.yml` | PR para `develop` e `main` | Revisa mudanças de dependências e comenta no PR |
| `njsscan.yml` | PR e push em `develop` e `main`, e toda semana | Procura falhas de segurança no código |
| `limpar-relatos.yml` | Todo dia às 03:00 (Brasília), a partir da `main` | Apaga os relatos com mais de 6 meses; usa o secret `DATABASE_URL` |

O deploy é feito pela Vercel, fora do GitHub Actions.

## 7. Como Executar Localmente

### Pré-requisitos

- Node.js e npm;
- acesso a um banco PostgreSQL compatível com `pgvector`;
- uma chave da API de IA ou de uma API compatível;
- dependências listadas em `package.json`.

### Instalação

Na raiz do projeto:

```bash
npm install
```

### Configuração de ambiente

Copie o modelo:

```bash
cp .env.example .env
```

Preencha as variáveis sem compartilhar valores reais em arquivos versionados. Como mínimo técnico para os recursos usados:

- `DATABASE_URL` para o pool PostgreSQL;
- `DATABASE_URL_UNPOOLED` para o script de migração, quando disponível;
- `IA_API_KEY` ou `OPENAI_API_KEY` para a IA;
- opcionalmente `IA_API_URL`, `IA_MODEL`, `IA_MAX_TOKENS`, `OPENAI_EMBEDDING_MODEL`, `PORT` e `NODE_ENV`.

O carregamento procura `.env.local` e `.env`.

### Banco de dados

Aplicar as tabelas de relatos e emoções:

```bash
npm run db:migrate
```

A inicialização vetorial acontece uma vez, na subida do servidor, com `initAndSeed()`. Se o banco estiver fora, a próxima busca do RAG tenta de novo. Ela:

- cria a extensão `vector`;
- cria `recursos_apoio`;
- cria os dois recursos iniciais caso a tabela esteja vazia.

### Executar o servidor

Produção/local simples:

```bash
npm start
```

Com reinício automático:

```bash
npm run dev
```

Por padrão, o servidor atende em `http://localhost:3000`.
