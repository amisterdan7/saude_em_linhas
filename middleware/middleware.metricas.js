const metricas = require('../services/service.metricas');

const USER_AGENT_ROBO = /bot|crawl|spider|slurp|curl|wget|python-requests|httpclient|headless|lighthouse|pingdom|uptime|monitor|preview|facebookexternalhit/i;

function middlewareMetricas(req, res, next) {
  const userAgent = req.get('user-agent');
  if (
    req.method !== 'GET' ||
    req.path !== '/' ||
    typeof userAgent !== 'string' ||
    !userAgent.trim() ||
    USER_AGENT_ROBO.test(userAgent)
  ) {
    return next();
  }

  const ip = req.ip;
  res.on('finish', () => {
    if (res.statusCode !== 200) return;

    setImmediate(() => {
      Promise.allSettled([
        Promise.resolve().then(() => metricas.registrarEvento('acesso')),
        Promise.resolve().then(() => metricas.registrarVisitante(ip)),
      ]);
    });
  });

  next();
}

module.exports = middlewareMetricas;
