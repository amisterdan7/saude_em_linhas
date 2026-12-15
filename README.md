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

---

## Banco de dados

A aplicação utiliza duas tabelas no PostgreSQL:

- **REGISTROS** — `ID_RELATO`, `CONTEUDO`, `ANALISE`, `NIVEL_URGENCIA`
- **EMOCAO** — `ID_EMOCAO`, `NOME_EMOCAO`, `CATEGORIA`, `NIVEL_RISCO`

Exemplo de criação:

```sql
CREATE TABLE REGISTROS (
  ID_RELATO      SERIAL PRIMARY KEY,
  CONTEUDO       TEXT NOT NULL,
  ANALISE        VARCHAR(100),
  NIVEL_URGENCIA INT
);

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
│   └── ia.js             # fetch do chat completions + SDK da OpenAI falsos
├── paginas.test.js       # GET / e GET /api
├── relato.test.js        # POST /relato: validação, análise, corte em 2000, IA falhando
├── banco-fora.test.js    # Banco inacessível: o servidor continua respondendo
└── ingerir.test.js       # npm run ingerir: divisão em trechos, tipos de arquivo, gravação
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
| `ia.mockFetchIA()` | A IA responde `ia.analisePadrao` (JSON válido) |
| `ia.mockFetchIA({ nivel_urgencia: 3 })` | Igual, sobrescrevendo campos |
| `ia.mockFetchIAConteudo('texto bruto')` | A IA responde exatamente esse texto (ex.: JSON inválido) |
| `ia.mockFetchIAFalha(500)` | A IA responde com erro HTTP |
| `ia.mockFetchIAFalhaRede()` | O `fetch` rejeita (sem rede) |
| `ia.openai.embeddings.create` / `files.create` / `responses.create` | `jest.fn` do SDK — use `mockResolvedValueOnce`, `mockRejectedValueOnce`, `toHaveBeenCalled` |

Para inspecionar o que foi enviado à IA: `JSON.parse(global.fetch.mock.calls[0][1].body)`.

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

## Métricas de uso

As métricas mostram, por dia e em totais, acessos à página inicial, visitantes únicos aproximados, relatos enviados, uso do áudio, taxa de envio (cartas ÷ visitantes únicos), falhas da IA, níveis de urgência e categorias de emoção (`crise`, `burnout`, `ansiedade`, `estresse`, `tristeza`, `geral` e `outra`). Os relatórios ocultam contagens de urgência e emoção menores que 5 (`<5`, inclusive no CSV); use `--exato` para exibir os valores reais.

O sistema de métricas não cria cookies, não faz fingerprinting nem usa identificadores persistentes. Não armazena o IP puro, o user-agent, o texto do relato, query string ou horário exato. Para estimar visitantes únicos, calcula um HMAC-SHA256 só do IP (normalizando `::ffff:1.2.3.4` para `1.2.3.4`) usando um sal aleatório diário. O hash e a data ficam em `visitantes_dia`; o sal fica em `metricas_sal` para que instâncias diferentes usem a mesma chave durante o dia. Ao detectar um novo dia, a aplicação apaga os sais e hashes de dias anteriores, mantendo as contagens agregadas em `metricas_diarias`. O user-agent é usado somente em memória para filtrar robôs e nunca é guardado nem enviado ao serviço de métricas. Pessoas que compartilham o mesmo IP no mesmo dia (como em uma escola ou empresa) contam como um único visitante, então o número é aproximado; mudanças de IP também podem fazer a mesma pessoa contar mais de uma vez. O limitador de requisições usa o IP em memória.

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
