// middleware/middleware.limites.js
// Rate limit (contagem em memória, por IP) e configuração de trust proxy.
// Nunca registra IP, corpo nem query string.

const { rateLimit } = require('express-rate-limit');

const JANELA_PADRAO_MS = 60000;
const MAX_PADRAO = 5;
const MENSAGEM_PADRAO = 'Muitas tentativas. Aguarde um pouco e tente de novo.';

// Inteiro positivo ou undefined (não numérico, zero ou negativo → undefined)
function inteiroPositivo(valor) {
  if (valor === undefined || valor === null || valor === '') return undefined;
  const texto = String(valor).trim();
  if (!/^\d+$/.test(texto)) return undefined;
  const n = Number(texto);
  return Number.isSafeInteger(n) && n >= 1 ? n : undefined;
}

function criarLimitador({ janelaMs, max, mensagem } = {}) {
  const janela =
    inteiroPositivo(janelaMs) ?? inteiroPositivo(process.env.RATE_LIMIT_JANELA_MS) ?? JANELA_PADRAO_MS;
  const limite =
    inteiroPositivo(max) ?? inteiroPositivo(process.env.RATE_LIMIT_RELATO_MAX) ?? MAX_PADRAO;
  const texto = typeof mensagem === 'string' && mensagem ? mensagem : MENSAGEM_PADRAO;

  return rateLimit({
    windowMs: janela,
    limit: limite,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    // Em testes, só limita quando RATE_LIMIT_ATIVO=true
    skip: () => process.env.NODE_ENV === 'test' && process.env.RATE_LIMIT_ATIVO !== 'true',
    handler: (req, res, next, opcoes) => {
      res.status(opcoes.statusCode).json({ erro: texto });
    },
    // A validação "ip" da biblioteca registra o valor de req.ip quando ele é inválido;
    // "forwardedHeader" dispara ValidationError na Vercel, que envia Forwarded junto com X-Forwarded-For.
    validate: { ip: false, forwardedHeader: false },
  });
}

const limitadorRelato = criarLimitador();

// Transcrição custa mais (áudio + IA): 3 por minuto por IP, com contagem própria
const limitadorTranscricao = criarLimitador({
  max: process.env.RATE_LIMIT_TRANSCREVER_MAX || 3,
  mensagem: 'Muitas gravações em pouco tempo. Aguarde um minuto e tente de novo.',
});

// Sessões ao vivo também custam IA: 3 por minuto por IP, com contagem separada da do /transcrever
const limitadorSessao = criarLimitador({
  max: process.env.RATE_LIMIT_SESSAO_MAX || 3,
  mensagem: 'Muitas gravações em pouco tempo. Aguarde um minuto e tente de novo.',
});

// Autoexclusão de relato: 5 por minuto por IP, com contagem própria (evita tentativa e erro de códigos)
const limitadorExclusao = criarLimitador({
  max: process.env.RATE_LIMIT_EXCLUSAO_MAX || 5,
  mensagem: 'Muitas tentativas de exclusão. Aguarde um minuto e tente de novo.',
});

function configurarProxy(app) {
  const valor = process.env.TRUST_PROXY;
  if (valor === undefined || String(valor).trim() === '') return;

  const n = inteiroPositivo(valor);
  if (n !== undefined) {
    app.set('trust proxy', n);
    return;
  }
  console.warn('TRUST_PROXY inválido (use um número de proxies)');
}

module.exports = {
  criarLimitador,
  limitadorRelato,
  limitadorExclusao,
  limitadorTranscricao,
  limitadorSessao,
  configurarProxy,
};
