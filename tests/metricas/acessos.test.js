jest.mock('dotenv', () => ({ config: jest.fn() }));
jest.mock('../../services/service.db', () => require('../mocks/db'));
jest.mock('../../controllers/controller.report', () => ({
  enviarRelato: jest.fn((req, res) => res.status(200).json({ ok: true })),
}));

const express = require('express');
const request = require('supertest');
const pool = require('../mocks/db');

const DIA = '2026-12-10';
const totais = new Map();
const visitantes = new Set();
const sais = new Map();
const variaveisOriginais = {
  TRUST_PROXY: process.env.TRUST_PROXY,
  METRICAS_VISITANTES_UNICOS: process.env.METRICAS_VISITANTES_UNICOS,
  METRICAS_FUSO: process.env.METRICAS_FUSO,
};

process.env.TRUST_PROXY = '1';
process.env.METRICAS_VISITANTES_UNICOS = 'true';
process.env.METRICAS_FUSO = 'America/Sao_Paulo';

const metricas = require('../../services/service.metricas');
const middlewareMetricas = require('../../middleware/middleware.metricas');
const app = require('../../app');

function incrementar(evento) {
  totais.set(evento, (totais.get(evento) || 0) + 1);
}

async function aguardarMetricas() {
  await new Promise(resolve => setImmediate(() => setImmediate(resolve)));
}

function chamadasDoBancoComoTexto() {
  return JSON.stringify(pool.query.mock.calls);
}

function hashesVisitantes() {
  return pool.query.mock.calls
    .filter(([sql]) => String(sql).includes('INSERT INTO visitantes_dia'))
    .map(([, parametros]) => parametros[1]);
}

beforeEach(() => {
  process.env.METRICAS_VISITANTES_UNICOS = 'true';
  pool.resetarDbMock();
  totais.clear();
  visitantes.clear();
  sais.clear();
  pool.query.mockImplementation(async (sql, parametros = []) => {
    const textoSql = String(sql);
    if (/SELECT .*NOW\(\) AT TIME ZONE \$1.*AS dia/i.test(textoSql)) {
      return { rows: [{ dia: DIA }], rowCount: 1 };
    }
    if (/DELETE FROM metricas_sal/i.test(textoSql)) {
      for (const dia of sais.keys()) {
        if (dia < parametros[0]) sais.delete(dia);
      }
      return { rows: [], rowCount: 0 };
    }
    if (/DELETE FROM visitantes_dia/i.test(textoSql)) {
      for (const chave of visitantes) {
        if (chave.slice(0, 10) < parametros[0]) visitantes.delete(chave);
      }
      return { rows: [], rowCount: 0 };
    }
    if (/INSERT INTO metricas_sal/i.test(textoSql)) {
      if (!sais.has(parametros[0])) sais.set(parametros[0], parametros[1]);
      return { rows: [], rowCount: 1 };
    }
    if (/SELECT RTRIM\(sal\) AS sal FROM metricas_sal/i.test(textoSql)) {
      const sal = sais.get(parametros[0]);
      return { rows: sal ? [{ sal }] : [], rowCount: sal ? 1 : 0 };
    }
    if (/WITH inserido AS/i.test(textoSql)) {
      const chave = `${parametros[0]}:${parametros[1]}`;
      if (!visitantes.has(chave)) incrementar('visitante_unico');
      visitantes.add(chave);
      return { rows: [], rowCount: 1 };
    }
    if (/INSERT INTO metricas_diarias/i.test(textoSql)) {
      incrementar(parametros[1]);
      return { rows: [], rowCount: 1 };
    }
    return { rows: [], rowCount: 1 };
  });
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(metricas, 'registrarVisitante');
});

afterEach(() => {
  jest.restoreAllMocks();
});

afterAll(() => {
  if (variaveisOriginais.TRUST_PROXY === undefined) delete process.env.TRUST_PROXY;
  else process.env.TRUST_PROXY = variaveisOriginais.TRUST_PROXY;
  if (variaveisOriginais.METRICAS_VISITANTES_UNICOS === undefined) {
    delete process.env.METRICAS_VISITANTES_UNICOS;
  } else {
    process.env.METRICAS_VISITANTES_UNICOS = variaveisOriginais.METRICAS_VISITANTES_UNICOS;
  }
  if (variaveisOriginais.METRICAS_FUSO === undefined) delete process.env.METRICAS_FUSO;
  else process.env.METRICAS_FUSO = variaveisOriginais.METRICAS_FUSO;
});

describe('middleware de métricas de acesso', () => {
  test('duas visitas do mesmo IP contam dois acessos e um visitante', async () => {
    const ip = '203.0.113.50';
    const navegador = 'Mozilla/5.0 (Metrics test)';

    for (let i = 0; i < 2; i++) {
      const resposta = await request(app).get('/').set('X-Forwarded-For', ip).set('User-Agent', navegador);
      expect(resposta.status).toBe(200);
      await aguardarMetricas();
    }

    expect(totais.get('acesso')).toBe(2);
    expect(totais.get('visitante_unico')).toBe(1);
    expect(metricas.registrarVisitante).toHaveBeenCalledTimes(2);
    expect(metricas.registrarVisitante.mock.calls.every(argumentos =>
      argumentos.length === 1 && argumentos[0] === ip
    )).toBe(true);
    expect(console.error).not.toHaveBeenCalled();
    const hashes = hashesVisitantes();
    expect(hashes).toHaveLength(2);
    expect(new Set(hashes).size).toBe(1);
    expect(pool.query.mock.calls.find(([sql]) => String(sql).includes('INSERT INTO visitantes_dia'))[0])
      .toMatch(/ON CONFLICT \(dia, hash\) DO NOTHING\s+RETURNING dia/i);
    expect(chamadasDoBancoComoTexto()).not.toContain(ip);
    expect(chamadasDoBancoComoTexto()).not.toContain(navegador);
  });

  test('IPs distintos via TRUST_PROXY=1 contam visitantes distintos', async () => {
    const navegador = 'Mozilla/5.0 (Distinct visitor test)';
    for (const ip of ['203.0.113.51', '198.51.100.52']) {
      const resposta = await request(app).get('/').set('X-Forwarded-For', ip).set('User-Agent', navegador);
      expect(resposta.status).toBe(200);
      await aguardarMetricas();
    }

    expect(totais.get('acesso')).toBe(2);
    expect(metricas.registrarVisitante).toHaveBeenCalledTimes(2);
    expect(metricas.registrarVisitante.mock.calls.every(argumentos =>
      argumentos.length === 1
    )).toBe(true);
    expect(console.error).not.toHaveBeenCalled();
    const hashes = hashesVisitantes();
    expect(hashes).toHaveLength(2);
    expect(new Set(hashes).size).toBe(2);
    expect(chamadasDoBancoComoTexto()).not.toContain(navegador);
    expect(chamadasDoBancoComoTexto()).not.toContain('203.0.113.51');
    expect(chamadasDoBancoComoTexto()).not.toContain('198.51.100.52');
  });

  test('ignora robôs, user-agent ausente, HEAD, arquivos estáticos e 404', async () => {
    const robot = await request(app).get('/').set('User-Agent', 'curl/8.0');
    const semUserAgent = await request(app).get('/').unset('User-Agent');
    const head = await request(app).head('/').set('User-Agent', 'Mozilla/5.0');
    const estatico = await request(app).get('/stylesheets/style.css').set('User-Agent', 'Mozilla/5.0');
    const ausente = await request(app).get('/rota-inexistente').set('User-Agent', 'Mozilla/5.0');
    await aguardarMetricas();

    expect(robot.status).toBe(200);
    expect(semUserAgent.status).toBe(200);
    expect(head.status).toBe(200);
    expect(estatico.status).toBe(200);
    expect(ausente.status).toBe(404);
    expect(totais.size).toBe(0);
    expect(hashesVisitantes()).toHaveLength(0);
  });

  test('banco indisponível não atrasa nem rejeita a resposta', async () => {
    pool.query.mockRejectedValue(new Error('erro privado do banco'));
    const rejeicoes = [];
    const capturarRejeicao = erro => rejeicoes.push(erro);
    process.on('unhandledRejection', capturarRejeicao);

    const resposta = await request(app).get('/').set('User-Agent', 'Mozilla/5.0');
    await aguardarMetricas();
    process.removeListener('unhandledRejection', capturarRejeicao);

    expect(resposta.status).toBe(200);
    expect(rejeicoes).toHaveLength(0);
  });

  test('ignora GET / com status diferente de 200 e não adiciona cookies', async () => {
    const appErro = express();
    appErro.use(middlewareMetricas);
    appErro.get('/', (req, res) => res.status(500).send('erro'));

    const respostaErro = await request(appErro).get('/').set('User-Agent', 'Mozilla/5.0');
    await aguardarMetricas();

    expect(respostaErro.status).toBe(500);
    expect(totais.size).toBe(0);
    expect(hashesVisitantes()).toHaveLength(0);

    const respostaOk = await request(app).get('/').set('User-Agent', 'Mozilla/5.0');
    await aguardarMetricas();
    expect(respostaOk.status).toBe(200);
    expect(respostaOk.headers['set-cookie']).toBeUndefined();
  });

  test('registra a promessa no waitUntil da Vercel para concluir as escritas após a resposta', async () => {
    const simboloContexto = Symbol.for('@vercel/request-context');
    const contextoAnterior = globalThis[simboloContexto];
    const promessas = [];
    const waitUntilMock = jest.fn(promessa => {
      promessas.push(promessa);
    });
    globalThis[simboloContexto] = { get: () => ({ waitUntil: waitUntilMock }) };

    try {
      const resposta = await request(app)
        .get('/')
        .set('X-Forwarded-For', '203.0.113.77')
        .set('User-Agent', 'Mozilla/5.0');

      expect(resposta.status).toBe(200);
      expect(waitUntilMock).toHaveBeenCalledTimes(1);
      await Promise.all(promessas);

      expect(totais.get('acesso')).toBe(1);
      expect(totais.get('visitante_unico')).toBe(1);

      // Também resolve a promessa sem travar quando GET / devolve status diferente de 200
      const appErro = express();
      appErro.use(middlewareMetricas);
      appErro.get('/', (req, res) => res.status(500).send('erro'));
      const erroRes = await request(appErro).get('/').set('User-Agent', 'Mozilla/5.0');
      expect(erroRes.status).toBe(500);
      expect(waitUntilMock).toHaveBeenCalledTimes(2);
      await Promise.all(promessas);
    } finally {
      if (contextoAnterior === undefined) delete globalThis[simboloContexto];
      else globalThis[simboloContexto] = contextoAnterior;
    }
  });
});
