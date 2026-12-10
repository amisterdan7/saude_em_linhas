const metricas = require('../services/service.metricas');

const USER_AGENT_ROBO = /bot|crawl|spider|slurp|curl|wget|python-requests|httpclient|headless|lighthouse|pingdom|uptime|monitor|preview|facebookexternalhit/i;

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

function agendarEventos(eventos, ip) {
  setImmediate(() => {
    const operacoes = eventos.map(evento =>
      Promise.resolve().then(() => metricas.registrarEvento(evento))
    );
    if (ip !== undefined) {
      operacoes.push(Promise.resolve().then(() => metricas.registrarVisitante(ip)));
    }
    Promise.allSettled(operacoes);
  });
}

function middlewareMetricas(req, res, next) {
  const userAgent = req.get('user-agent');
  const eAcesso =
    req.method === 'GET' &&
    req.path === '/' &&
    typeof userAgent === 'string' &&
    Boolean(userAgent.trim()) &&
    !USER_AGENT_ROBO.test(userAgent);
  const eRelato = req.method === 'POST' && req.path === '/relato';
  const eTranscricao = req.method === 'POST' && req.path === '/transcrever';

  if (!eAcesso && !eRelato && !eTranscricao) return next();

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
  res.on('finish', () => {
    const eventos = [];
    if (eAcesso && res.statusCode === 200) {
      eventos.push('acesso');
      agendarEventos(eventos, ip);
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

    if (eventos.length) agendarEventos(eventos);
  });

  next();
}

module.exports = middlewareMetricas;
