// Tarefa 8 — cabeçalhos HTTP de segurança (Helmet, CSP e Permissions-Policy).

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

const request = require('supertest');

const VARIAVEIS = ['NODE_ENV', 'CSP_MODO'];
let originais;
let espiaoErro;

beforeEach(() => {
  originais = Object.fromEntries(VARIAVEIS.map(v => [v, process.env[v]]));
  delete process.env.CSP_MODO;
  process.env.NODE_ENV = 'test';
  espiaoErro = jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  for (const v of VARIAVEIS) {
    if (originais[v] === undefined) delete process.env[v];
    else process.env[v] = originais[v];
  }
  espiaoErro.mockRestore();
});

function carregarApp(env = {}) {
  Object.assign(process.env, env);
  let app;
  jest.isolateModules(() => {
    app = require('../../app');
  });
  return app;
}

describe('Tarefa 8 — cabeçalhos de segurança (Helmet, CSP e Permissions-Policy)', () => {
  test('a) GET / define nosniff, no-referrer, Permissions-Policy e remove X-Powered-By', async () => {
    const app = carregarApp();
    const res = await request(app).get('/');

    expect(res.status).toBe(200);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    expect(res.headers['permissions-policy']).toContain('microphone=(self)');
    expect(res.headers['permissions-policy']).toContain('camera=()');
    expect(res.headers['permissions-policy']).toContain('geolocation=()');
    expect(res.headers['permissions-policy']).toContain('payment=()');
  });

  test('b) padrão (sem CSP_MODO ou valor inválido): CSP bloqueando com diretivas esperadas', async () => {
    for (const modo of [undefined, 'enforce', 'qualquer']) {
      if (modo === undefined) delete process.env.CSP_MODO;
      else process.env.CSP_MODO = modo;

      const app = carregarApp();
      const res = await request(app).get('/');
      const csp = res.headers['content-security-policy'];

      expect(csp).toBeDefined();
      expect(res.headers['content-security-policy-report-only']).toBeUndefined();
      expect(csp).toContain("default-src 'self'");
      expect(csp).toMatch(/script-src 'self'(;|$)/);
      expect(csp).toContain("style-src 'self' 'unsafe-inline' https://fonts.googleapis.com");
      expect(csp).toContain('https://fonts.gstatic.com');
      expect(csp).toContain("img-src 'self' data:");
      // só o próprio site e o WebSocket da OpenAI (transcrição ao vivo)
      expect(csp).toMatch(/connect-src 'self' wss:\/\/api\.openai\.com(;|$)/);
      expect(csp).toContain("media-src 'self' blob:");
      expect(csp).toContain("object-src 'none'");
      expect(csp).toContain("base-uri 'self'");
      expect(csp).toContain("form-action 'self'");
      expect(csp).toContain("frame-ancestors 'none'");
      expect(csp).toContain("script-src-attr 'none'");
    }
  });

  test('c) CSP_MODO=report-only: emite só o Report-Only, sem bloquear', async () => {
    const app = carregarApp({ CSP_MODO: 'report-only' });
    const res = await request(app).get('/');

    expect(res.headers['content-security-policy-report-only']).toBeDefined();
    expect(res.headers['content-security-policy']).toBeUndefined();
    expect(res.headers['content-security-policy-report-only']).toContain("frame-ancestors 'none'");
  });

  test('d) upgrade-insecure-requests e HSTS só aparecem com NODE_ENV=production', async () => {
    const appTeste = carregarApp({ NODE_ENV: 'test' });
    const resTeste = await request(appTeste).get('/');
    expect(resTeste.headers['content-security-policy']).not.toContain(
      'upgrade-insecure-requests'
    );
    expect(resTeste.headers['strict-transport-security']).toBeUndefined();

    const appProd = carregarApp({ NODE_ENV: 'production' });
    const resProd = await request(appProd).get('/');
    expect(resProd.headers['content-security-policy']).toContain(
      'upgrade-insecure-requests'
    );
    expect(resProd.headers['strict-transport-security']).toBe('max-age=15552000');
  });

  test('e) cabeçalhos presentes também em resposta 404 e em arquivo estático (.css)', async () => {
    const app = carregarApp();

    const res404 = await request(app).get('/rota-inexistente-csp').set('Accept', 'text/html');
    expect(res404.status).toBe(404);
    expect(res404.headers['x-content-type-options']).toBe('nosniff');
    expect(res404.headers['x-powered-by']).toBeUndefined();
    expect(res404.headers['referrer-policy']).toBe('no-referrer');
    expect(res404.headers['permissions-policy']).toContain('microphone=(self)');
    expect(res404.headers['content-security-policy']).toBeDefined();

    const resCss = await request(app).get('/stylesheets/style.css');
    expect(resCss.status).toBe(200);
    expect(resCss.headers['content-type']).toMatch(/css/);
    expect(resCss.headers['x-content-type-options']).toBe('nosniff');
    expect(resCss.headers['x-powered-by']).toBeUndefined();
    expect(resCss.headers['referrer-policy']).toBe('no-referrer');
    expect(resCss.headers['permissions-policy']).toContain('microphone=(self)');
    expect(resCss.headers['content-security-policy']).toBeDefined();
  });

  test('f) GET / continua respondendo 200 com content-type HTML', async () => {
    const app = carregarApp();
    const res = await request(app).get('/');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/html/);
    expect(res.text).toMatch(/<!DOCTYPE html>/i);
  });
});
