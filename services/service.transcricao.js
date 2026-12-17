// services/service.transcricao.js
//
// Transforma um áudio (Buffer em memória) em texto.
// Não depende do Express: é usado pelo controller de áudio e também pelo
// script de ingestão. O áudio nunca é gravado em disco nem no banco.
//
// O provedor fica isolado aqui: trocar de IA mexe só neste arquivo.
// Hoje: OpenAI.
//  - Arquivo inteiro (POST /transcrever, plano B, e script de ingestão): TRANSCRICAO_ARQUIVO_MODEL.
//  - Ao vivo (POST /transcrever/sessao → navegador direto na Realtime API): TRANSCRICAO_MODEL.
const OpenAI = require('openai');
const { baseURL, comPrazo } = require('./service.openai');

// gpt-4o-mini-transcribe será desligado em 26/02/2027: trocar pelo substituto antes disso.
const MODELO = process.env.TRANSCRICAO_ARQUIVO_MODEL || 'gpt-4o-mini-transcribe';
// Modelo recomendado pela OpenAI para transcrição em tempo real (dez/2026)
const MODELO_AO_VIVO = process.env.TRANSCRICAO_MODEL || 'gpt-live-transcribe';
const IDIOMA = process.env.TRANSCRICAO_IDIOMA || 'pt';
// O front desiste em 60 s, então o servidor precisa responder antes.
const TRANSCRICAO_TIMEOUT_MS = Number(process.env.TRANSCRICAO_TIMEOUT_MS) || 45000;

// Limite da API da OpenAI para arquivos de áudio
const TAMANHO_MAXIMO = 25 * 1024 * 1024;

// Contexto semântico e vocabulário do domínio em PT-BR para aumentar a precisão da transcrição
const PROMPT_TRANSCRICAO =
  process.env.TRANSCRICAO_PROMPT ||
  'Relato em português brasileiro sobre saúde mental, emoções, cansaço, rotina de trabalho, estudos e relacionamentos. Transcreva exatamente o que foi falado, preservando palavras, nomes comuns e pontuação natural, sem resumir nem inventar palavras.';

const KEYWORDS_TRANSCRICAO = Object.freeze([
  'burnout',
  'ansiedade',
  'estresse',
  'esgotamento',
  'sobrecarga',
  'insônia',
  'angústia',
  'depressão',
  'home office',
  'CVV',
  'CAPS',
  'UBS',
  'TCC',
  'psicólogo',
  'psiquiatra',
]);

const DELAYS_VALIDOS = new Set(['minimal', 'low', 'medium', 'high', 'extra_high']);

function usaContratoMultiIdioma(modelo) {
  const m = String(modelo || '').toLowerCase();
  return m.startsWith('gpt-live') || (m.startsWith('gpt-transcribe') && !m.includes('4o'));
}

function configuracaoArquivoTranscricao(arquivo, modelo = MODELO) {
  const params = {
    file: arquivo,
    model: modelo,
    prompt: PROMPT_TRANSCRICAO,
  };
  if (usaContratoMultiIdioma(modelo)) {
    params.languages = [IDIOMA];
    params.keywords = [...KEYWORDS_TRANSCRICAO];
  } else {
    params.language = IDIOMA;
  }
  return params;
}

// Formatos aceitos pela API → extensão usada no nome do arquivo.
// A OpenAI identifica o formato pela extensão, então ela precisa bater com o conteúdo.
const EXTENSOES = {
  'audio/webm': 'webm', // Chrome / Android (MediaRecorder)
  'video/webm': 'webm',
  'audio/mp4': 'mp4',   // Safari / iPhone (MediaRecorder)
  'video/mp4': 'mp4',
  'audio/m4a': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/aac': 'm4a',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/ogg': 'ogg',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/wave': 'wav',
  'audio/flac': 'flac',
  'audio/x-flac': 'flac',
};

class ErroTranscricao extends Error {
  // status: 400 = áudio inválido (culpa de quem enviou); 502 = falha no provedor
  constructor(mensagem, status = 502) {
    super(mensagem);
    this.name = 'ErroTranscricao';
    this.status = status;
  }
}

let cliente;
function obterCliente() {
  if (!cliente) {
    cliente = new OpenAI({
      apiKey: process.env.IA_API_KEY || process.env.OPENAI_API_KEY,
      baseURL,
    });
  }
  return cliente;
}

// "audio/webm;codecs=opus" → "audio/webm"
function normalizarMime(mimeType) {
  return String(mimeType || '').split(';')[0].trim().toLowerCase();
}

// Garante um nome com a extensão correspondente ao mimeType
function nomeComExtensao(nomeArquivo, extensao) {
  const base = String(nomeArquivo || 'audio')
    .split(/[\\/]/).pop()            // descarta qualquer caminho
    .replace(/\.[^.]*$/, '')         // descarta a extensão original
    .replace(/[^\w-]/g, '_')
    .slice(0, 60) || 'audio';
  return `${base}.${extensao}`;
}

/**
 * Transcreve um áudio para texto.
 * @param {Buffer} buffer       conteúdo do áudio
 * @param {string} nomeArquivo  nome original (só para referência; a extensão é corrigida pelo mimeType)
 * @param {string} mimeType     ex.: "audio/webm;codecs=opus", "audio/mp4"
 * @returns {Promise<string>}   texto transcrito (sem espaços nas pontas)
 * @throws {ErroTranscricao}
 */
async function transcrever(buffer, nomeArquivo, mimeType) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0)
    throw new ErroTranscricao('Áudio vazio.', 400);

  if (buffer.length > TAMANHO_MAXIMO)
    throw new ErroTranscricao('Áudio muito grande (máximo de 25 MB).', 400);

  const mime = normalizarMime(mimeType);
  const extensao = EXTENSOES[mime];
  if (!extensao)
    throw new ErroTranscricao(`Formato de áudio não suportado: ${mime || 'desconhecido'}.`, 400);

  const arquivo = new File([buffer], nomeComExtensao(nomeArquivo, extensao), { type: mime });

  let resposta;
  try {
    resposta = await comPrazo(TRANSCRICAO_TIMEOUT_MS, opcoes => obterCliente().audio.transcriptions.create(
      configuracaoArquivoTranscricao(arquivo, MODELO),
      opcoes,
    ));
  } catch (err) {
    // comPrazo() já descarta err.message do provedor (mantém só o prazo ou status/código)
    throw new ErroTranscricao(`Falha ao transcrever o áudio: ${err.message}`, 502);
  }

  const texto = typeof resposta === 'string' ? resposta : resposta?.text;
  return String(texto || '').trim();
}

// ── Transcrição ao vivo ──────────────────────────────────────────────────────
// O navegador fala direto com a OpenAI (a Vercel não mantém WebSocket aberto).
// Aqui só se cria o token efêmero, com a sessão inteira definida pelo servidor:
// só transcrição, idioma, modelo, formato do áudio e detecção de fala.
const URL_AO_VIVO = 'wss://api.openai.com/v1/realtime?intent=transcription';
const AMOSTRAGEM_AO_VIVO = 24000; // a API só aceita PCM16 mono em 24 kHz
const LIMITE_AO_VIVO_SEGUNDOS = 180;
const SESSAO_TIMEOUT_MS = 10000;

// Vida do token: o mínimo que a OpenAI aceita é 10 s (máximo 7200 s).
// Ele só precisa durar até o navegador abrir a conexão, logo depois de recebê-lo.
function segundosDoToken() {
  const n = Number(process.env.TRANSCRICAO_TOKEN_SEGUNDOS);
  return Number.isInteger(n) ? Math.min(Math.max(n, 10), 60) : 10;
}

// O gpt-live-transcribe não aceita detecção de fala no servidor (server_vad/semantic_vad):
// o fim de cada trecho é detectado no navegador, com histerese e pré-fala definidos aqui.
const VAD_AO_VIVO = Object.freeze({
  limiar: 0.015,                 // compatibilidade com clientes antigos (igual a limiar_inicio)
  limiar_inicio: 0.015,          // volume (RMS de 0 a 1) a partir do qual inicia a fala
  limiar_fim: 0.009,             // histerese: mantém a fala ativa em consoantes finais suaves
  silencio_ms: 1300,             // pausa natural (1,3 s) antes de fechar o trecho
  pre_roll_ms: 350,              // áudio anterior ao início da fala enviado junto (preserva 1ª sílaba)
  duracao_minima_fala_ms: 250,   // ignora ruídos/cliques curtos sem disparar commit
  duracao_maxima_trecho_ms: 22000, // commit seguro em falas contínuas longas sem pausa
});

function reducaoRuidoAoVivo() {
  const valor = String(process.env.TRANSCRICAO_REDUCAO_RUIDO || 'near_field').trim().toLowerCase();
  if (valor === 'off' || valor === 'none' || valor === 'false') return null;
  if (valor === 'far_field') return { type: 'far_field' };
  return { type: 'near_field' };
}

function configuracaoTranscricao(modelo = MODELO_AO_VIVO) {
  const config = {
    model: modelo,
    prompt: PROMPT_TRANSCRICAO,
  };
  // gpt-live-transcribe usa "languages" (lista) e "keywords"; os demais modelos usam "language"
  if (usaContratoMultiIdioma(modelo)) {
    config.languages = [IDIOMA];
    config.keywords = [...KEYWORDS_TRANSCRICAO];
    const delay = String(process.env.TRANSCRICAO_DELAY || '').trim().toLowerCase();
    if (delay && DELAYS_VALIDOS.has(delay)) config.delay = delay;
  } else {
    config.language = IDIOMA;
  }
  return config;
}

/**
 * Cria um token efêmero para uma sessão de transcrição ao vivo.
 * Nunca devolve nem registra a chave da API. O token também não pode ir para log.
 * @returns {Promise<{ token: string, expira_em: number|null }>}
 * @throws {ErroTranscricao} status 502 quando a OpenAI falha
 */
async function criarSessaoAoVivo() {
  let resposta;
  try {
    resposta = await comPrazo(SESSAO_TIMEOUT_MS, opcoes => obterCliente().realtime.clientSecrets.create({
      expires_after: { anchor: 'created_at', seconds: segundosDoToken() },
      session: {
        type: 'transcription',
        audio: {
          input: {
            format: { type: 'audio/pcm', rate: AMOSTRAGEM_AO_VIVO },
            noise_reduction: reducaoRuidoAoVivo(),
            transcription: configuracaoTranscricao(),
            turn_detection: null,
          },
        },
      },
    }, opcoes));
  } catch (err) {
    // comPrazo() já descarta a mensagem do provedor (mantém só prazo ou status/código)
    throw new ErroTranscricao(`Falha ao criar a sessão ao vivo: ${err.message}`, 502);
  }

  const token = typeof resposta?.value === 'string' ? resposta.value : '';
  if (!token) throw new ErroTranscricao('A OpenAI não devolveu o token da sessão.', 502);
  return { token, expira_em: Number.isInteger(resposta.expires_at) ? resposta.expires_at : null };
}

module.exports = {
  transcrever,
  criarSessaoAoVivo,
  configuracaoTranscricao,
  configuracaoArquivoTranscricao,
  reducaoRuidoAoVivo,
  PROMPT_TRANSCRICAO,
  KEYWORDS_TRANSCRICAO,
  URL_AO_VIVO,
  AMOSTRAGEM_AO_VIVO,
  LIMITE_AO_VIVO_SEGUNDOS,
  VAD_AO_VIVO,
  ErroTranscricao,
  TAMANHO_MAXIMO,
  FORMATOS_ACEITOS: Object.keys(EXTENSOES),
};
