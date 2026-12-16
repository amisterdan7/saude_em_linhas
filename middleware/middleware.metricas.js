const { waitUntil } = require('@vercel/functions');
const metricas = require('../services/service.metricas');

const PADROES_ROBO = [
  'bot',
  'crawl',
  'spider',
  'slurp',
  'curl',
  'wget',
  'python-requests',
  'httpclient',
  'headless',
  'lighthouse',
  'pingdom',
  'uptime',
  'monitor',
  'preview',
  'facebookexternalhit',
];

function eRobo(userAgent) {
  const normalizado = userAgent.toLowerCase();
  return PADROES_ROBO.some(padrao => normalizado.includes(padrao));
}

function eventoDeEmocao(emocao) {
  if (typeof emocao !== 'string' || !emocao.trim()) return null;

  const slug = emocao
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

  return metricas.EMOCOES_VALIDAS.includes(slug) ? `emocao_${slug}` : 'emocao_outra';
}

function registrarNoWaitUntil(promessa) {
  try {
    waitUntil(promessa);
  } catch {
    // Fora da Vercel, a promessa continua normalmente em segundo plano.
  }
}

function agendarEventos(eventos, ip, aoConcluir) {
  setImmediate(() => {
    const operacoes = eventos.map(evento =>
      Promise.resolve().then(() => metricas.registrarEvento(evento))
    );
    if (ip !== undefined) {
      operacoes.push(Promise.resolve().then(() => metricas.registrarVisitante(ip)));
    }
    Promise.allSettled(operacoes).finally(aoConcluir);
  });
}

function middlewareMetricas(req, res, next) {
  const userAgent = req.get('user-agent');
  const eAcesso =
    req.method === 'GET' &&
    req.path === '/' &&
    typeof userAgent === 'string' &&
    Boolean(userAgent.trim()) &&
    !eRobo(userAgent);
  const eRelato = req.method === 'POST' && req.path === '/relato';
  // Uso do áudio: o modo ao vivo começa em /transcrever/sessao; /transcrever é o plano B.
  const eTranscricao =
    req.method === 'POST' && (req.path === '/transcrever' || req.path === '/transcrever/sessao');

  if (!eAcesso && !eRelato && !eTranscricao) return next();

  // Registra a promessa ainda dentro do contexto da requisição para que a Vercel
  // não congele a função antes de concluir os INSERTs após o envio da resposta.
  let concluir;
  const promessaMetricas = new Promise(resolve => {
    concluir = resolve;
  });
  registrarNoWaitUntil(promessaMetricas);

  let urgencia;
  let eventoEmocao;
  if (eRelato) {
    const jsonOriginal = res.json;
    res.json = function capturarDadosDeMetrica(resposta) {
      if (typeof resposta?.nivel_urgencia === 'number') {
        urgencia = resposta.nivel_urgencia;
      }
      eventoEmocao = eventoDeEmocao(resposta?.emocao?.categoria);
      return jsonOriginal.call(this, resposta);
    };
  }

  const ip = eAcesso ? req.ip : undefined;
  res.on('close', () => {
    if (!res.writableEnded) concluir();
  });
  res.on('finish', () => {
    const eventos = [];
    if (eAcesso && res.statusCode === 200) {
      eventos.push('acesso');
      agendarEventos(eventos, ip, concluir);
      return;
    }

    if (eRelato) {
      if (res.statusCode === 502) eventos.push('falha_ia');
      if (res.statusCode === 200) {
        eventos.push('relato_enviado');
        if ([1, 2, 3].includes(urgencia)) eventos.push(`urgencia_${urgencia}`);
        if (eventoEmocao) eventos.push(eventoEmocao);
      }
    } else if (eTranscricao && res.statusCode === 200) {
      eventos.push('audio_usado');
    }

    if (eventos.length) {
      agendarEventos(eventos, undefined, concluir);
    } else {
      concluir();
    }
  });

  next();
}

module.exports = middlewareMetricas;
