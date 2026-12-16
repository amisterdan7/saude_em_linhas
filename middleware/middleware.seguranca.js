// middleware/middleware.seguranca.js
// Cabeçalhos HTTP de segurança via Helmet (CSP bloqueando por padrão) e Permissions-Policy.

const helmet = require('helmet');

const HSTS_180_DIAS = 180 * 24 * 60 * 60; // 15552000 segundos
const PERMISSIONS_POLICY = 'camera=(), geolocation=(), microphone=(self), payment=()';

function montarDiretivasCsp(emProducao) {
  const diretivas = {
    'default-src': ["'self'"],
    'script-src': ["'self'"],
    'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
    'font-src': ["'self'", 'https://fonts.gstatic.com'],
    'img-src': ["'self'", 'data:'],
    // Transcrição ao vivo: o navegador abre um WebSocket direto com a OpenAI (só esse host)
    'connect-src': ["'self'", 'wss://api.openai.com'],
    'media-src': ["'self'", 'blob:'],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'none'"],
    'script-src-attr': ["'none'"],
  };

  if (emProducao) {
    diretivas['upgrade-insecure-requests'] = [];
  }

  return diretivas;
}

function criarInstanciaHelmet(emProducao, somenteRelatorio) {
  return helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      reportOnly: somenteRelatorio,
      directives: montarDiretivasCsp(emProducao),
    },
    strictTransportSecurity: emProducao
      ? { maxAge: HSTS_180_DIAS, includeSubDomains: false, preload: false }
      : false,
    referrerPolicy: { policy: 'no-referrer' },
    xPoweredBy: true,
  });
}

function cabecalhosSeguranca() {
  const cache = new Map();

  return function middlewareSeguranca(req, res, next) {
    const emProducao = process.env.NODE_ENV === 'production';
    const somenteRelatorio = process.env.CSP_MODO === 'report-only';
    const chave = `${emProducao}:${somenteRelatorio}`;

    let instancia = cache.get(chave);
    if (!instancia) {
      instancia = criarInstanciaHelmet(emProducao, somenteRelatorio);
      cache.set(chave, instancia);
    }

    res.setHeader('Permissions-Policy', PERMISSIONS_POLICY);
    return instancia(req, res, next);
  };
}

module.exports = { cabecalhosSeguranca };
