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
| **Lucide** | Biblioteca de ícones |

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
│   └── controller.report.js      # Recebe o relato, salva no banco e retorna a análise
├── services/
│   └── service.db.js             # Pool de conexão com o PostgreSQL
├── routes/index.js               # Rotas GET (página inicial e /api)
├── scripts/ingerir.js            # npm run ingerir: carrega a base de referência da IA
├── views/                        # Templates EJS (index e erro)
├── public/
│   ├── javascripts/main.js       # Lógica da interface (envio do relato, exibição da carta)
│   └── stylesheets/              # Estilos
└── .env.exemple                  # Modelo das variáveis de ambiente
```

---

## Rotas

| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/` | Página principal |
| `GET` | `/api` | Informações básicas da API |
| `POST` | `/relato` | Envia um relato (`{ "conteudo": "...", "consentimento": true, "consentimento_internacional": true, "versao_politica": "v1" }`) e retorna carta, emoção, urgência e recomendações |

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
| Música ou link com URL que não é `https://` | O item é descartado |
| Recomendações ou textos demais | No máximo 3 músicas, 2 livros e 2 links, com textos cortados |

A carta padrão usa `nivel_urgencia: 2` para a tela mostrar o CVV, já que o relato não foi avaliado. Ela não é gravada como análise: o relato fica salvo com `ANALISE` e `NIVEL_URGENCIA` vazios.

---

## Banco de dados

A aplicação utiliza duas tabelas no PostgreSQL:

- **REGISTROS** — `ID_RELATO`, `CONTEUDO`, `ANALISE`, `NIVEL_URGENCIA`, `CRIADO_EM`
- **EMOCAO** — `ID_EMOCAO`, `NOME_EMOCAO`, `CATEGORIA`, `NIVEL_RISCO`

Exemplo de criação:

```sql
CREATE TABLE REGISTROS (
  ID_RELATO      SERIAL PRIMARY KEY,
  CONTEUDO       TEXT NOT NULL,
  ANALISE        VARCHAR(100),
  NIVEL_URGENCIA INT,
  CRIADO_EM      DATE NOT NULL DEFAULT CURRENT_DATE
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
   git clone git@github.com:Carlos-iso/saude_em_linhas.git
   cd saude_em_linhas
   npm install
   ```

2. Copie `.env.exemple` para `.env` e preencha:

   ```env
   DATABASE_URL=postgresql://usuario:senha@host:5432/banco
   IA_API_URL=https://...        # endpoint de chat completions
   IA_API_KEY=sk-...
   IA_MODEL=nome-do-modelo
   PORT=3000
   NODE_ENV=development
   ```

3. Crie as tabelas no banco (ver seção **Banco de dados**).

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

# Gravar de verdade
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

Áudio (`.mp3`, `.m4a`, `.wav`, `.webm`, `.ogg`) e vídeo (`.mp4`, `.mov`) já são reconhecidos, mas só serão aceitos quando a transcrição (Branch 5) estiver na `develop`.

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
│   ├── db.js             # Pool do PostgreSQL falso (pool.query é um jest.fn)
│   └── ia.js             # SDK da OpenAI falso (chat, embeddings e arquivos)
├── paginas.test.js       # GET / e GET /api
├── relato.test.js        # POST /relato: validação, análise, corte em 2000, IA falhando
├── robustez-ia.test.js   # IA com JSON quebrado, urgência inválida, links inseguros
├── ia-timeout.test.js    # IA que não responde: SDK real contra um servidor local
├── banco-fora.test.js    # Banco inacessível: o servidor continua respondendo
├── ingerir.test.js       # npm run ingerir: divisão em trechos, tipos de arquivo, gravação
└── limpar-relatos.test.js # npm run limpar-relatos: prazo de 6 meses, --simular, banco fora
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

**Banco (`tests/mocks/db.js`)** — por padrão `pool.query` responde `[{ id_relato: 1 }]` para `INSERT ... RETURNING id_relato`, `[{ count: '1' }]` para `COUNT(*)` e `[]` para o resto. Para mudar num teste:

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
| `ia.openai.embeddings.create` / `files.create` / `responses.create` | `jest.fn` do SDK — use `mockResolvedValueOnce`, `mockRejectedValueOnce`, `toHaveBeenCalled` |

Para inspecionar o que foi enviado à IA: `ia.chat.mock.calls[0][0]`.

> Para testar com o pool **real** (sem mock do banco), não use o `jest.mock` do `service.db`: o `tests/setup.js` aponta o `DATABASE_URL` para um endereço que recusa conexão, como em `tests/banco-fora.test.js`.

---

## Limite de requisições e proxy

O `POST /relato` aceita, por padrão, **5 requisições por minuto por IP**. Acima disso, responde `429` com `{ "erro": "Muitas tentativas. Aguarde um pouco e tente de novo." }` e os cabeçalhos padrão `RateLimit` / `RateLimit-Policy` / `Retry-After`. Rotas `GET` não são limitadas. O IP nunca é registrado em log.

| Variável | Padrão | O que faz |
|---|---|---|
| `RATE_LIMIT_RELATO_MAX` | `5` | Máximo de requisições por janela. Valores não numéricos, zero ou negativos voltam ao padrão. |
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

- **`CSP_MODO`**: controla o modo da Content Security Policy. Por padrão (ausente ou qualquer valor diferente de `enforce`), opera em **`report-only`** (`Content-Security-Policy-Report-Only`), pois o front-end atual ainda possui handlers inline (`onclick`, `oninput`, `onmouseover`, `onmouseout`) que serão removidos na Branch 4. Após essa migração, defina `CSP_MODO=enforce` para ativar o bloqueio (`Content-Security-Policy`).
- **Diretivas da CSP e seus motivos**:
  - `default-src 'self'`: restringe por padrão qualquer tipo de recurso à própria origem.
  - `script-src 'self' https://cdnjs.cloudflare.com`: permite apenas o script local (`/javascripts/main.js`) e a biblioteca de ícones Lucide carregada via CDNJS, bloqueando `<script>` inline e `eval`.
  - `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com`: permite os estilos locais (`/stylesheets/*.css`), a folha de estilos do Google Fonts e atributos `style="..."` usados no HTML e na renderização dinâmica do front-end.
  - `font-src 'self' https://fonts.gstatic.com`: permite o carregamento dos arquivos de fonte servidos pelo Google Fonts.
  - `img-src 'self' data:`: permite imagens/ícones locais (`/favicon.svg`) e SVGs/imagens em `data:`, bloqueando rastreadores externos.
  - `connect-src 'self'`: restringe chamadas `fetch`/`XHR` à própria origem (`POST /relato`).
  - `media-src 'self' blob:`: permite reprodução de mídia local e URLs `blob:` geradas no navegador (necessário para o recurso de áudio).
  - `object-src 'none'`: desativa elementos legados como `<object>` e `<embed>`.
  - `base-uri 'self'`: impede injeção de `<base>` para sequestrar caminhos relativos.
  - `form-action 'self'`: impede envio de formulários para domínios terceiros.
  - `frame-ancestors 'none'`: impede que a aplicação seja embutida em `<iframe>` (proteção contra clickjacking).
  - `script-src-attr 'none'`: proíbe execução de código em atributos de eventos HTML (`onclick` etc.), preparando o bloqueio definitivo após a Branch 4.
  - `upgrade-insecure-requests`: incluída **somente** com `NODE_ENV=production` para forçar upgrade de HTTP para HTTPS sem quebrar `http://localhost` em desenvolvimento/teste.
- **Demais cabeçalhos**: `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, remoção de `X-Powered-By`, `Strict-Transport-Security` apenas em `production` (`max-age=15552000`, 180 dias, sem `includeSubDomains` nem `preload`) e `Permissions-Policy: camera=(), geolocation=(), microphone=(self), payment=()` (bloqueia câmera, geolocalização e pagamentos, mantendo `microphone=(self)` liberado para a Branch 5).

---

## Aviso

O Saúde em Linhas é um projeto acadêmico de apoio emocional e **não substitui atendimento psicológico ou médico**. Em caso de crise, procure ajuda: **CVV — ligue 188** (24h, gratuito) ou acesse [cvv.org.br](https://cvv.org.br).
