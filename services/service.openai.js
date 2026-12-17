// services/service.openai.js
const fs = require('fs');
const path = require('path');
const OpenAI = require('openai');
const db = require('./service.db');
const { initAndSeed } = require('../db/database');

// IA_API_URL pode ser o endpoint completo (".../v1/chat/completions") ou só a base (".../v1"):
// o SDK acrescenta o caminho sozinho. Sem a variável, usa a API oficial da OpenAI.
const baseURL = (process.env.IA_API_URL || '').trim().replace(/(\/chat\/completions)?\/*$/, '') || undefined;

// Cliente único da IA: chat e embeddings
const openai = new OpenAI({
  apiKey: process.env.IA_API_KEY || process.env.OPENAI_API_KEY,
  baseURL
});

const EMBEDDING_MODEL = process.env.OPENAI_EMBEDDING_MODEL || 'text-embedding-3-small';
const IA_MODEL = process.env.IA_MODEL || 'gpt-4o-mini';
const IA_MAX_TOKENS = Number(process.env.IA_MAX_TOKENS) || 6000;
const IA_TIMEOUT_MS = Number(process.env.IA_TIMEOUT_MS) || 30000;
// A busca de contexto é opcional: se demorar, a análise segue sem ela.
// No pior caso (2 buscas + 2 tentativas do chat = 80 s) a resposta sai antes dos 90 s que o front espera.
const RAG_TIMEOUT_MS = Math.min(10000, IA_TIMEOUT_MS);

function erroCancelamento() {
  return Object.assign(new Error('Requisição cancelada.'), { name: 'AbortError', code: 'ABORT_ERR' });
}

function combinarSignals(prazoMs, externalSignal) {
  const timeoutSignal = AbortSignal.timeout(prazoMs);
  if (!externalSignal) return { signal: timeoutSignal, timeoutSignal, cleanup: () => {} };
  if (typeof AbortSignal.any === 'function') {
    return { signal: AbortSignal.any([timeoutSignal, externalSignal]), timeoutSignal, cleanup: () => {} };
  }
  const controller = new AbortController();
  const abortar = () => controller.abort();
  if (externalSignal.aborted) {
    controller.abort();
    return { signal: controller.signal, timeoutSignal, cleanup: () => {} };
  }
  timeoutSignal.addEventListener('abort', abortar, { once: true });
  externalSignal.addEventListener('abort', abortar, { once: true });
  return {
    signal: controller.signal,
    timeoutSignal,
    cleanup: () => {
      timeoutSignal.removeEventListener('abort', abortar);
      externalSignal.removeEventListener('abort', abortar);
    },
  };
}

// Faz uma chamada à IA com prazo, suporte a cancelamento externo e sem repetições automáticas do SDK.
// O erro repassado só tem metadados: a mensagem do provedor pode conter trechos do relato.
async function comPrazo(prazoMs, chamar, externalSignal) {
  if (externalSignal?.aborted) throw erroCancelamento();
  const { signal, timeoutSignal, cleanup } = combinarSignals(prazoMs, externalSignal);
  try {
    return await chamar({ signal, maxRetries: 0 });
  } catch (err) {
    if (externalSignal?.aborted) throw erroCancelamento();
    if (timeoutSignal.aborted) throw new Error(`a IA não respondeu em ${prazoMs / 1000} segundos`);
    throw new Error(`falha na chamada da IA (status ${err.status || '-'}, código ${err.code || err.cause?.code || '-'})`);
  } finally {
    cleanup();
  }
}

// 0. Conversa com a IA pedindo JSON. Devolve o texto bruto ('' se ela não mandar conteúdo).
async function conversarEmJson(mensagens, { signal } = {}) {
  const res = await comPrazo(IA_TIMEOUT_MS, opcoes => openai.chat.completions.create({
    model: IA_MODEL,
    messages: mensagens,
    // max_completion_tokens funciona tanto nos modelos antigos (gpt-4o) quanto nos novos (gpt-5/gpt-6/o-series),
    // que rejeitam o parâmetro legado max_tokens com 400 unsupported_parameter.
    max_completion_tokens: IA_MAX_TOKENS,
    response_format: { type: 'json_object' }
  }, opcoes), signal);

  const escolha = res.choices?.[0];
  if (escolha?.finish_reason === 'length') {
    console.warn(`[IA] resposta cortada no limite de ${IA_MAX_TOKENS} tokens (aumente IA_MAX_TOKENS)`);
  }
  return escolha?.message?.content || '';
}

// 1. Gera vetores de 1536 dimensões na OpenAI
async function gerarEmbeddings(textos, opcoes) {
  const entradas = Array.isArray(textos) ? textos : [textos];
  const limpas = entradas.map(t => String(t).replace(/\n+/g, ' ').trim());

  const res = await openai.embeddings.create({
    model: EMBEDDING_MODEL,
    input: limpas
  }, opcoes);
  return res.data.map(d => d.embedding);
}

// 2. Garante que os itens iniciais do banco tenham vetor (memoizado por instância; limpa em falha)
let vetoresSincronizadosPromise = null;

async function executarSincronizacaoVetores() {
  await initAndSeed();
  const { rows } = await db.query(`SELECT * FROM recursos_apoio WHERE embedding IS NULL`);
  if (rows.length === 0) return;

  const textos = rows.map(r => `${r.titulo || ''} | ${r.categoria || ''} | ${r.gatilho || ''} | ${r.conteudo}`);
  const vetores = await comPrazo(RAG_TIMEOUT_MS, opcoes => gerarEmbeddings(textos, opcoes));

  for (let i = 0; i < rows.length; i++) {
    const vetorStr = `[${vetores[i].join(',')}]`;
    await db.query(
      `UPDATE recursos_apoio SET embedding = $1::vector WHERE id = $2`,
      [vetorStr, rows[i].id]
    );
  }
}

function sincronizarVetoresBanco() {
  if (!vetoresSincronizadosPromise) {
    vetoresSincronizadosPromise = executarSincronizacaoVetores().catch(err => {
      vetoresSincronizadosPromise = null;
      throw err;
    });
  }
  return vetoresSincronizadosPromise;
}

function resetarSincronizacaoVetores() {
  vetoresSincronizadosPromise = null;
}

// 3. Faz upload do arquivo (.md) na OpenAI, extrai o file_id e salva os chunks no PostgreSQL
async function uploadArquivoEExtrairChunks(caminhoRelativo = 'static/data.md', categoria = 'Protocolo File Search') {
  await initAndSeed();
  const caminhoAbsoluto = path.resolve(process.cwd(), caminhoRelativo);

  const fileUpload = await openai.files.create({
    file: fs.createReadStream(caminhoAbsoluto),
    purpose: 'assistants'
  });

  const texto = fs.readFileSync(caminhoAbsoluto, 'utf-8');
  const chunks = texto
    .split(/(?=^##\s)/m)
    .map(c => c.trim())
    .filter(c => c.length > 20);

  const vetores = await gerarEmbeddings(chunks);

  // Remove chunks antigos da mesma categoria para evitar duplicatas no banco
  await db.query(`DELETE FROM recursos_apoio WHERE categoria = $1 AND openai_file_id IS NOT NULL`, [categoria]);

  for (let i = 0; i < chunks.length; i++) {
    const vetorStr = `[${vetores[i].join(',')}]`;
    const primeiraLinha = chunks[i].split('\n')[0].replace(/^##\s*/, '').trim();

    await db.query(
      `INSERT INTO recursos_apoio (titulo, categoria, gatilho, conteudo, openai_file_id, embedding)
       VALUES ($1, $2, $3, $4, $5, $6::vector)`,
      [
        primeiraLinha.slice(0, 140),
        categoria,
        chunks[i].slice(0, 100),
        chunks[i],
        fileUpload.id,
        vetorStr
      ]
    );
  }

  return {
    sucesso: true,
    openai_file_id: fileUpload.id,
    arquivo: caminhoRelativo,
    chunks_salvos: chunks.length
  };
}

// 4. Busca no PostgreSQL os chunks mais próximos semanticamente da mensagem do usuário
async function buscarContextoSimilar(mensagemUsuario, limite = 3, { signal } = {}) {
  if (signal?.aborted) throw erroCancelamento();
  await sincronizarVetoresBanco();
  if (signal?.aborted) throw erroCancelamento();

  const [vetorMsg] = await comPrazo(
    RAG_TIMEOUT_MS,
    opcoes => gerarEmbeddings([mensagemUsuario], opcoes),
    signal,
  );
  if (signal?.aborted) throw erroCancelamento();

  const vetorStr = `[${vetorMsg.join(',')}]`;

  const { rows: similares } = await db.query(
    `SELECT id, titulo, categoria, conteudo, musica_url, video_url, openai_file_id,
            1 - (embedding <=> $1::vector) AS similaridade
     FROM recursos_apoio
     WHERE embedding IS NOT NULL
     ORDER BY embedding <=> $1::vector
     LIMIT $2`,
    [vetorStr, limite]
  );

  return similares;
}

module.exports = {
  baseURL,
  comPrazo,
  conversarEmJson,
  gerarEmbeddings,
  sincronizarVetoresBanco,
  resetarSincronizacaoVetores,
  uploadArquivoEExtrairChunks,
  buscarContextoSimilar
};
