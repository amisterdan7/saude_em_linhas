// controllers/controller.audio.js
// POST /transcrever: recebe um áudio gravado no navegador e devolve { texto, cortado }.
// O áudio fica só em memória (multer memoryStorage) e é descartado ao fim da requisição:
// nada vai para o disco nem para o banco. O texto volta para a caixa do relato,
// a pessoa revisa e envia pelo fluxo normal do POST /relato.
//
// Nunca registrar em log o conteúdo do áudio nem da transcrição: só metadados.

const multer = require('multer');
const {
  transcrever,
  criarSessaoAoVivo,
  URL_AO_VIVO,
  AMOSTRAGEM_AO_VIVO,
  LIMITE_AO_VIVO_SEGUNDOS,
  VAD_AO_VIVO,
} = require('../services/service.transcricao');
const { VERSAO_POLITICA } = require('../services/service.policy');

const TAMANHO_MAXIMO = 4 * 1024 * 1024; // 4 MB (Vercel limita o corpo em 4,5 MB)
const MAX_CARACTERES = 2000;            // mesmo limite do relato
const TIPOS_ACEITOS = ['audio/webm', 'audio/mp4', 'audio/mpeg', 'audio/wav', 'audio/ogg'];

const MENSAGENS = {
  semArquivo: 'Envie um arquivo de áudio.',
  grande: 'O áudio é muito grande (máximo de 4 MB). Grave um trecho menor.',
  tipo: 'Formato de áudio não aceito. Use webm, mp4, mp3, wav ou ogg.',
  invalido: 'Requisição inválida.',
  consentimento: 'É preciso aceitar os termos de consentimento antes de enviar.',
  politica: 'A Política de Privacidade mudou. Recarregue a página e aceite novamente.',
  vazio: 'Não consegui entender o áudio. Tente gravar de novo, falando perto do microfone.',
  provedor: 'Não foi possível transcrever o áudio agora. Tente de novo em alguns minutos ou escreva sua carta.',
  sessao: 'Não foi possível iniciar a transcrição ao vivo agora. Use a gravação normal ou escreva sua carta.',
};

// "audio/webm;codecs=opus" → "audio/webm"
const tipoBase = mime => String(mime || '').split(';')[0].trim().toLowerCase();

class ErroTipo extends Error {
  constructor() {
    super('tipo de áudio não aceito');
    this.code = 'TIPO_NAO_ACEITO';
  }
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: TAMANHO_MAXIMO,
    files: 1,
    fields: 6,
    fieldSize: 100,
    parts: 7,
  },
  fileFilter(req, file, cb) {
    if (file.fieldname !== 'audio') return cb(new multer.MulterError('LIMIT_UNEXPECTED_FILE', file.fieldname));
    if (!TIPOS_ACEITOS.includes(tipoBase(file.mimetype))) return cb(new ErroTipo());
    cb(null, true);
  },
}).single('audio');

// Roda o multer e traduz os erros dele para respostas com mensagem clara
function receberAudio(req, res, next) {
  upload(req, res, err => {
    if (!err) return next();
    if (err instanceof ErroTipo) return res.status(415).json({ erro: MENSAGENS.tipo });
    if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ erro: MENSAGENS.grande });
    if (err instanceof multer.MulterError) return res.status(400).json({ erro: MENSAGENS.invalido });
    // corpo multipart malformado e afins
    console.error('[AUDIO] falha ao receber o áudio:', err.name || '-');
    return res.status(400).json({ erro: MENSAGENS.invalido });
  });
}

async function transcreverAudio(req, res) {
  res.set('Cache-Control', 'no-store');
  const { consentimento_ia, consentimento_internacional, aceite_politica, versao_politica } = req.body || {};

  // LGPD: mesmos aceites obrigatórios do POST /relato (no multipart chegam como texto "true")
  if (consentimento_ia !== 'true' || consentimento_internacional !== 'true' || aceite_politica !== 'true')
    return res.status(400).json({ erro: MENSAGENS.consentimento });

  if (versao_politica !== VERSAO_POLITICA)
    return res.status(400).json({ erro: MENSAGENS.politica });

  if (!req.file || !req.file.buffer || req.file.buffer.length === 0)
    return res.status(400).json({ erro: MENSAGENS.semArquivo });

  let texto;
  try {
    texto = await transcrever(req.file.buffer, req.file.originalname, req.file.mimetype);
  } catch (err) {
    // Só o status e o tipo do erro: a mensagem pode carregar detalhes do provedor
    console.error('[AUDIO] transcrição falhou:', err.status || '-', err.name || '-');
    if (err.status === 400) return res.status(415).json({ erro: MENSAGENS.tipo });
    return res.status(502).json({ erro: MENSAGENS.provedor });
  } finally {
    // solta a referência ao áudio o quanto antes
    req.file.buffer = null;
  }

  if (!texto) return res.status(422).json({ erro: MENSAGENS.vazio });

  const cortado = texto.length > MAX_CARACTERES;
  return res.json({ texto: texto.slice(0, MAX_CARACTERES), cortado });
}

// POST /transcrever/sessao: cria o token efêmero para o navegador transcrever ao vivo,
// falando direto com a OpenAI. Devolve só o token e os dados da sessão, nunca a chave da API.
// O token não vai para log; a resposta não pode ficar em cache.
async function criarSessao(req, res) {
  res.set('Cache-Control', 'no-store');
  const { consentimento_ia, consentimento_internacional, aceite_politica, versao_politica } = req.body || {};

  // LGPD: mesmos aceites obrigatórios do POST /relato (aqui o corpo é JSON, então são booleanos)
  if (consentimento_ia !== true || consentimento_internacional !== true || aceite_politica !== true)
    return res.status(400).json({ erro: MENSAGENS.consentimento });

  if (versao_politica !== VERSAO_POLITICA)
    return res.status(400).json({ erro: MENSAGENS.politica });

  let sessao;
  try {
    sessao = await criarSessaoAoVivo();
  } catch (err) {
    console.error('[AUDIO] sessão ao vivo falhou:', err.status || '-', err.name || '-');
    return res.status(502).json({ erro: MENSAGENS.sessao });
  }

  res.set('Cache-Control', 'no-store');
  return res.json({
    token: sessao.token,
    expira_em: sessao.expira_em,
    url: URL_AO_VIVO,
    amostragem: AMOSTRAGEM_AO_VIVO,
    limite_segundos: LIMITE_AO_VIVO_SEGUNDOS,
    vad: VAD_AO_VIVO,
  });
}

module.exports = {
  receberAudio,
  transcreverAudio,
  criarSessao,
  TAMANHO_MAXIMO,
  TIPOS_ACEITOS,
  MENSAGENS,
};
