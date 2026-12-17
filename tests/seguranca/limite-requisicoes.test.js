// Tarefa 7 — rate limit no POST /relato e trust proxy configurável.
// Cada teste carrega um app novo (jest.isolateModules) com as variáveis do caso.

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
// Controller substituído: responde 200 sem banco nem IA
jest.mock('../../controllers/controller.report', () => ({
  enviarRelato: jest.fn((req, res) => res.json({ ok: true })),
  excluirRelato: jest.fn((req, res) => res.json({ excluido: true })),
}));

const { CONSENTIMENTO } = require('../mocks/consentimento');
const request = require('supertest');

const VARIAVEIS = ['NODE_ENV', 'RATE_LIMIT_ATIVO', 'RATE_LIMIT_RELATO_MAX', 'RATE_LIMIT_JANELA_MS', 'TRUST_PROXY'];
let originais;
let espioes;

beforeEach(() => {
  originais = Object.fromEntries(VARIAVEIS.map(v => [v, process.env[v]]));
  for (const v of VARIAVEIS) if (v !== 'NODE_ENV') delete process.env[v];
  process.env.NODE_ENV = 'test';
  espioes = ['log', 'warn', 'error'].map(m => jest.spyOn(console, m).mockImplementation(() => {}));
});

afterEach(() => {
  for (const v of VARIAVEIS) {
    if (originais[v] === undefined) delete process.env[v];
    else process.env[v] = originais[v];
  }
  espioes.forEach(e => e.mockRestore());
});

function carregarApp(env = {}) {
  Object.assign(process.env, env);
  let app;
  jest.isolateModules(() => {
    app = require('../../app');
  });
  return app;
}

function postarRelato(app, xff) {
  const req = request(app).post('/relato').send({ ...CONSENTIMENTO, conteudo: 'relato de teste com tamanho ok' });
  return xff ? req.set('X-Forwarded-For', xff) : req;
}

async function postarN(app, n, xff) {
  const status = [];
  for (let i = 0; i < n; i++) status.push((await postarRelato(app, xff)).status);
  return status;
}

function argumentosRegistrados() {
  return espioes.flatMap(e => e.mock.calls.flat()).map(a =>
    typeof a === 'string' ? a : `${JSON.stringify(a)} ${a && a.message} ${a && a.stack}`
  );
}

describe('Tarefa 7 — limite de requisições', () => {
  test('a) RATE_LIMIT_ATIVO=true: 5 passam, a 6ª recebe 429 JSON sem IP', async () => {
    const app = carregarApp({ RATE_LIMIT_ATIVO: 'true' });
    const status = await postarN(app, 5);
    expect(status).not.toContain(429);

    const sexta = await postarRelato(app);
    expect(sexta.status).toBe(429);
    expect(sexta.headers['content-type']).toMatch(/json/);
    expect(sexta.body).toEqual({ erro: 'Muitas tentativas. Aguarde um pouco e tente de novo.' });
    expect(sexta.text).not.toMatch(/127\.0\.0\.1|::1|::ffff/);
    expect(sexta.headers['x-ratelimit-limit']).toBeUndefined();
    process.stdout.write(
      `[T7-a] retry-after=${sexta.headers['retry-after']} ratelimit=${sexta.headers['ratelimit']} ratelimit-policy=${sexta.headers['ratelimit-policy']}\n`
    );
  });

  test('b) sem RATE_LIMIT_ATIVO (NODE_ENV=test): 15 POST seguidos, nenhum 429', async () => {
    const app = carregarApp();
    const status = await postarN(app, 15);
    expect(status).not.toContain(429);
  });

  test('c) após atingir o limite, GET / continua 200', async () => {
    const app = carregarApp({ RATE_LIMIT_ATIVO: 'true' });
    await postarN(app, 6);
    expect((await postarRelato(app)).status).toBe(429);
    for (let i = 0; i < 8; i++) {
      expect((await request(app).get('/')).status).toBe(200);
    }
  });

  test('d) TRUST_PROXY=1 separa contadores por X-Forwarded-For; sem TRUST_PROXY o cabeçalho é ignorado', async () => {
    let app = carregarApp({ RATE_LIMIT_ATIVO: 'true', TRUST_PROXY: '1' });
    expect(app.get('trust proxy')).toBe(1);
    await postarN(app, 5, '203.0.113.9');
    expect((await postarRelato(app, '203.0.113.9')).status).toBe(429);
    expect((await postarRelato(app, '198.51.100.7')).status).not.toBe(429);

    delete process.env.TRUST_PROXY;
    app = carregarApp({ RATE_LIMIT_ATIVO: 'true' });
    expect(app.get('trust proxy')).toBeFalsy();
    await postarN(app, 5, '203.0.113.9');
    expect((await postarRelato(app, '198.51.100.7')).status).toBe(429);
  });

  test('e) RATE_LIMIT_RELATO_MAX=2 limita na 3ª; valores inválidos voltam ao padrão 5', async () => {
    let app = carregarApp({ RATE_LIMIT_ATIVO: 'true', RATE_LIMIT_RELATO_MAX: '2' });
    expect(await postarN(app, 2)).not.toContain(429);
    expect((await postarRelato(app)).status).toBe(429);

    for (const invalido of ['abc', '0', '-1']) {
      app = carregarApp({ RATE_LIMIT_ATIVO: 'true', RATE_LIMIT_RELATO_MAX: invalido });
      expect(await postarN(app, 5)).not.toContain(429);
      expect((await postarRelato(app)).status).toBe(429);
    }
  });

  test.each(['true', '*', 'abc'])('f) TRUST_PROXY=%s é ignorado com aviso fixo', valor => {
    const app = carregarApp({ TRUST_PROXY: valor });
    expect(app.get('trust proxy')).toBeFalsy();

    const avisos = espioes[1].mock.calls;
    expect(avisos).toContainEqual(['TRUST_PROXY inválido (use um número de proxies)']);
    for (const arg of avisos.flat()) {
      expect(String(arg)).not.toContain(valor);
    }
  });

  test('g) nenhum log contém o IP/X-Forwarded-For usado', async () => {
    const ip = '203.0.113.9';
    for (const env of [{ TRUST_PROXY: '1' }, {}, { TRUST_PROXY: 'abc' }]) {
      delete process.env.TRUST_PROXY;
      const app = carregarApp({ RATE_LIMIT_ATIVO: 'true', ...env });
      await postarN(app, 7, ip);
      await request(app).get('/rota-inexistente').set('X-Forwarded-For', ip);
    }
    // valor inválido em X-Forwarded-For com trust proxy (a validação "ip" da lib o registraria)
    const app = carregarApp({ RATE_LIMIT_ATIVO: 'true', TRUST_PROXY: '1' });
    await postarN(app, 2, 'nao-e-ip-203.0.113.9');

    for (const arg of argumentosRegistrados()) {
      expect(arg).not.toContain(ip);
    }
  }, 15000);

  test('h) cabeçalho Forwarded com TRUST_PROXY=1 não gera ValidationError da biblioteca', async () => {
    const app = carregarApp({ RATE_LIMIT_ATIVO: 'true', TRUST_PROXY: '1' });
    const res = await request(app)
      .post('/relato')
      .set('X-Forwarded-For', '203.0.113.10')
      .set('Forwarded', 'for=203.0.113.10;proto=https')
      .send({ ...CONSENTIMENTO, conteudo: 'relato de teste com tamanho ok' });

    expect(res.status).toBe(200);
    for (const arg of argumentosRegistrados()) {
      expect(arg).not.toContain('ERR_ERL_FORWARDED_HEADER');
      expect(arg).not.toContain('ValidationError');
    }
  });

  test('i) DELETE /relato tem limitador próprio (5/min por IP) sem logar IP nem token', async () => {
    const app = carregarApp({ RATE_LIMIT_ATIVO: 'true', TRUST_PROXY: '1' });
    const ip = '198.51.100.42';
    const token = 'SEL-AB23-CD45';

    for (let i = 0; i < 5; i++) {
      const ok = await request(app)
        .delete('/relato')
        .set('X-Forwarded-For', ip)
        .send({ codigo_exclusao: token });
      expect(ok.status).not.toBe(429);
    }

    const sexta = await request(app)
      .delete('/relato')
      .set('X-Forwarded-For', ip)
      .send({ codigo_exclusao: token });
    expect(sexta.status).toBe(429);
    expect(sexta.body).toEqual({ erro: 'Muitas tentativas de exclusão. Aguarde um minuto e tente de novo.' });
    expect(sexta.text).not.toContain(ip);
    expect(sexta.text).not.toContain(token);

    for (const arg of argumentosRegistrados()) {
      expect(arg).not.toContain(ip);
      expect(arg).not.toContain(token);
    }
  });
});
