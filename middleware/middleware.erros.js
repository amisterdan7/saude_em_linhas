// middleware/middleware.erros.js
// 404 e handler global de erros: mensagens fixas, sem stack fora de development
// e sem registrar em log conteúdo enviado pelo usuário.

const ROTAS_JSON = /^\/(relato|api|transcrever)(\/|$)/;

function querJson(req) {
  const caminho = req.path || '';
  if (ROTAS_JSON.test(caminho)) return true;
  return !req.accepts('html');
}

function mensagemPorStatus(status, err) {
  if (status === 404) return 'Rota não encontrada.';
  if (status === 413) return 'Texto muito grande.';
  if (status >= 500) return 'Erro interno. Tente novamente.';
  if (status === 400 || (err && err.type === 'entity.parse.failed')) return 'Requisição inválida.';
  return 'Requisição inválida.';
}

function naoEncontrado(req, res, next) {
  const err = new Error('Rota não encontrada.');
  err.status = 404;
  next(err);
}

// Encaminha rejeições de handlers assíncronos ao tratarErro (Express 4 não faz isso sozinho)
const capturarErros = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function tratarErro(err, req, res, next) {
  if (res.headersSent) return next(err);

  let status = Number((err && (err.status || err.statusCode)) || 500);
  if (!Number.isInteger(status) || status < 400 || status > 599) status = 500;

  const mensagem = mensagemPorStatus(status, err);
  const desenvolvimento = process.env.NODE_ENV === 'development';

  // Somente metadados: nunca err.message, err.body, req.body nem query string
  console.error(
    '[ERRO]',
    status,
    (err && err.type) || '-',
    (err && err.name) || '-',
    `${req.method} ${req.path}`
  );

  res.status(status);

  if (querJson(req)) {
    return res.json({ erro: mensagem });
  }

  return res.render('error', {
    message: mensagem,
    status,
    stack: desenvolvimento && err && err.stack ? err.stack : null,
  });
}

module.exports = { naoEncontrado, tratarErro, capturarErros };
