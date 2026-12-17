// Tarefa 2 — 404 e handler global de erros sem stack trace.

jest.mock('dotenv', () => ({ config: jest.fn() }));
jest.mock('../../services/service.db', () => ({
  query: jest.fn().mockResolvedValue({ rows: [] }),
  connect: jest.fn(),
}));
jest.mock('../../db/database', () => ({
  initAndSeed: jest.fn().mockResolvedValue(),
  initVectorDatabase: jest.fn().mockResolvedValue(),
}));
jest.mock('openai', () =>
  jest.fn().mockImplementation(() => ({
    embeddings: { create: jest.fn() },
    files: { create: jest.fn() },
    responses: { create: jest.fn() },
  }))
);
// T4: controller de /relato substituído para simular rejeição assíncrona
jest.mock('../../controllers/controller.report', () => ({
  enviarRelato: jest.fn(),
  excluirRelato: jest.fn(),
}));

const request = require('supertest');
const app = require('../../app');
const { tratarErro } = require('../../middleware/middleware.erros');
const { enviarRelato } = require('../../controllers/controller.report');

const NODE_ENV_ORIGINAL = process.env.NODE_ENV;

function reqFalso({ path = '/pagina', accept = 'html', method = 'GET' } = {}) {
  return {
    method,
    path,
    originalUrl: path + '?q=segredo',
    body: { conteudo: 'MARCADOR-SENSIVEL' },
    accepts: jest.fn(tipo => (accept === 'html' && tipo === 'html' ? 'html' : false)),
  };
}

function resFalso() {
  const res = { headersSent: false };
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  res.render = jest.fn(() => res);
  return res;
}

let espiaoErro;
beforeEach(() => {
  espiaoErro = jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  espiaoErro.mockRestore();
  if (NODE_ENV_ORIGINAL === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = NODE_ENV_ORIGINAL;
});

describe('Tarefa 2 — 404 e handler de erros', () => {
  test('a) GET /rota-inexistente (HTML) → 404 sem stack', async () => {
    delete process.env.NODE_ENV;
    const res = await request(app).get('/rota-inexistente').set('Accept', 'text/html');
    expect(res.status).toBe(404);
    expect(res.headers['content-type']).toMatch(/html/);
    expect(res.text).not.toContain('node_modules');
    expect(res.text).not.toMatch(/^\s{4}at /m);
  });

  test('b) GET /api/inexistente (JSON) → 404 com chave erro, sem stack', async () => {
    const res = await request(app).get('/api/inexistente').set('Accept', 'application/json');
    expect(res.status).toBe(404);
    expect(res.headers['content-type']).toMatch(/json/);
    expect(res.body).toEqual({ erro: 'Rota não encontrada.' });
    expect(res.text).not.toMatch(/stack|node_modules|\s{4}at /);
  });

  test('c) erro 500 em production não vaza mensagem nem stack; em development a view recebe stack', () => {
    process.env.NODE_ENV = 'production';
    const err = new Error('SEGREDO-INTERNO');

    // JSON
    let res = resFalso();
    tratarErro(err, reqFalso({ path: '/api/x', accept: 'json' }), res, jest.fn());
    expect(res.status).toHaveBeenCalledWith(500);
    const corpoJson = JSON.stringify(res.json.mock.calls[0][0]);
    expect(corpoJson).not.toContain('SEGREDO-INTERNO');
    expect(corpoJson).not.toMatch(/stack|\s{4}at /);
    expect(res.json.mock.calls[0][0]).toEqual({ erro: 'Erro interno. Tente novamente.' });

    // HTML em production
    res = resFalso();
    tratarErro(err, reqFalso(), res, jest.fn());
    expect(res.status).toHaveBeenCalledWith(500);
    const [view, locais] = res.render.mock.calls[0];
    expect(view).toBe('error');
    expect(JSON.stringify(locais)).not.toContain('SEGREDO-INTERNO');
    expect(locais.stack).toBeFalsy();

    // HTML sem NODE_ENV
    delete process.env.NODE_ENV;
    res = resFalso();
    tratarErro(err, reqFalso(), res, jest.fn());
    expect(res.render.mock.calls[0][1].stack).toBeFalsy();

    // HTML em development
    process.env.NODE_ENV = 'development';
    res = resFalso();
    tratarErro(err, reqFalso(), res, jest.fn());
    expect(res.render.mock.calls[0][1].stack).toBe(err.stack);
    expect(res.render.mock.calls[0][1].message).not.toContain('SEGREDO-INTERNO');

    // JSON em development continua sem stack
    res = resFalso();
    tratarErro(err, reqFalso({ path: '/relato', accept: 'json' }), res, jest.fn());
    expect(JSON.stringify(res.json.mock.calls[0][0])).not.toMatch(/stack|SEGREDO-INTERNO/);
  });

  test('d) 413, entity.parse.failed e headersSent', () => {
    let err = new Error('x');
    err.status = 413;
    let res = resFalso();
    tratarErro(err, reqFalso({ path: '/relato', accept: 'json' }), res, jest.fn());
    expect(res.status).toHaveBeenCalledWith(413);
    expect(res.json).toHaveBeenCalledWith({ erro: 'Texto muito grande.' });

    err = new Error('Unexpected token');
    err.type = 'entity.parse.failed';
    err.status = 400;
    res = resFalso();
    tratarErro(err, reqFalso({ path: '/relato', accept: 'json' }), res, jest.fn());
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ erro: 'Requisição inválida.' });

    // status fora de 400–599 vira 500
    err = new Error('x');
    err.status = 302;
    res = resFalso();
    tratarErro(err, reqFalso({ path: '/api', accept: 'json' }), res, jest.fn());
    expect(res.status).toHaveBeenCalledWith(500);

    err = new Error('x');
    res = resFalso();
    res.headersSent = true;
    const next = jest.fn();
    tratarErro(err, reqFalso(), res, next);
    expect(next).toHaveBeenCalledWith(err);
    expect(res.status).not.toHaveBeenCalled();
    expect(res.json).not.toHaveBeenCalled();
    expect(res.render).not.toHaveBeenCalled();
  });

  test('e) nada sensível aparece no console.error', () => {
    process.env.NODE_ENV = 'production';
    const err = new SyntaxError('Unexpected token MARCADOR-SENSIVEL');
    err.body = '{"conteudo":"MARCADOR-SENSIVEL';
    err.type = 'entity.parse.failed';
    err.status = 400;

    tratarErro(err, reqFalso({ path: '/relato', accept: 'json', method: 'POST' }), resFalso(), jest.fn());
    tratarErro(new Error('MARCADOR-SENSIVEL'), reqFalso(), resFalso(), jest.fn());

    expect(espiaoErro).toHaveBeenCalled();
    for (const chamada of espiaoErro.mock.calls) {
      for (const arg of chamada) {
        const texto = typeof arg === 'string' ? arg : JSON.stringify(arg) + String(arg && arg.stack);
        expect(texto).not.toContain('MARCADOR-SENSIVEL');
        expect(texto).not.toContain('segredo');
      }
    }
  });
});

describe('Tarefa 4 — robustez de erros', () => {
  test('a) rejeição assíncrona em POST /relato → 500 JSON fixo, sem vazar mensagem e sem derrubar o processo', async () => {
    process.env.NODE_ENV = 'production';
    const rejeicoes = [];
    const aoRejeitar = motivo => rejeicoes.push(motivo);
    process.on('unhandledRejection', aoRejeitar);

    enviarRelato.mockRejectedValueOnce(new Error('SEGREDO-INTERNO'));
    const res = await request(app)
      .post('/relato')
      .send({ conteudo: 'um relato qualquer de teste' })
      .timeout(3000);

    await new Promise(r => setImmediate(r));
    process.removeListener('unhandledRejection', aoRejeitar);

    expect(res.status).toBe(500);
    expect(res.headers['content-type']).toMatch(/json/);
    expect(res.body).toEqual({ erro: 'Erro interno. Tente novamente.' });
    expect(res.text).not.toContain('SEGREDO-INTERNO');
    expect(rejeicoes).toHaveLength(0);

    expect(espiaoErro).toHaveBeenCalled();
    for (const chamada of espiaoErro.mock.calls) {
      for (const arg of chamada) {
        const texto = typeof arg === 'string' ? arg : JSON.stringify(arg) + String(arg && arg.stack);
        expect(texto).not.toContain('SEGREDO-INTERNO');
      }
    }

    // o app continua respondendo depois do erro
    const depois = await request(app).get('/');
    expect(depois.status).toBe(200);
  });

  test('b) detecção exata de rotas JSON', async () => {
    const html = await request(app).get('/relatorio').set('Accept', 'text/html');
    expect(html.status).toBe(404);
    expect(html.headers['content-type']).toMatch(/html/);

    const json = await request(app).get('/relato/x').set('Accept', 'application/json');
    expect(json.status).toBe(404);
    expect(json.headers['content-type']).toMatch(/json/);
    expect(json.body).toEqual({ erro: 'Rota não encontrada.' });

    // caminho exato e com subcaminho continuam JSON mesmo pedindo HTML
    const exato = await request(app).get('/api/x').set('Accept', 'text/html');
    expect(exato.headers['content-type']).toMatch(/json/);
    const apiX = await request(app).get('/apix').set('Accept', 'text/html');
    expect(apiX.headers['content-type']).toMatch(/html/);
  });
});
