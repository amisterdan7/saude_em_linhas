// services/service.transcricao.js
//
// Transforma um áudio (Buffer em memória) em texto.
// Não depende do Express: é usado pelo controller de áudio e também pelo
// script de ingestão. O áudio nunca é gravado em disco nem no banco.
//
// O provedor fica isolado aqui: trocar de IA mexe só neste arquivo.
// Hoje: OpenAI (gpt-4o-mini-transcribe).
const OpenAI = require('openai');
const { baseURL, comPrazo } = require('./service.openai');

const MODELO = process.env.TRANSCRICAO_MODEL || 'gpt-4o-mini-transcribe';
const IDIOMA = process.env.TRANSCRICAO_IDIOMA || 'pt';
// O front desiste em 60 s, então o servidor precisa responder antes.
const TRANSCRICAO_TIMEOUT_MS = Number(process.env.TRANSCRICAO_TIMEOUT_MS) || 45000;

// Limite da API da OpenAI para arquivos de áudio
const TAMANHO_MAXIMO = 25 * 1024 * 1024;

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
    resposta = await comPrazo(TRANSCRICAO_TIMEOUT_MS, opcoes => obterCliente().audio.transcriptions.create({
      file: arquivo,
      model: MODELO,
      language: IDIOMA,
    }, opcoes));
  } catch (err) {
    // comPrazo() já descarta err.message do provedor (mantém só o prazo ou status/código)
    throw new ErroTranscricao(`Falha ao transcrever o áudio: ${err.message}`, 502);
  }

  const texto = typeof resposta === 'string' ? resposta : resposta?.text;
  return String(texto || '').trim();
}

module.exports = {
  transcrever,
  ErroTranscricao,
  TAMANHO_MAXIMO,
  FORMATOS_ACEITOS: Object.keys(EXTENSOES),
};
