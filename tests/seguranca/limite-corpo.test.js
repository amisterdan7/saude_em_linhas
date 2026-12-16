// Tarefa 3 — limite de 10 KB no corpo JSON.

jest.mock('dotenv', () => ({ config: jest.fn() }));
jest.mock('../../services/service.db', () => ({
  query: jest.fn().mockResolvedValue({ rows: [{ id_relato: 1 }] }),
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
jest.mock('../../controllers/controller.ai', () => ({
  analisarRelato: jest.fn().mockResolvedValue({
    conselho: 'Olá, estamos com você.',
    nivel_urgencia: 1,
    emocao: { nome_emocao: 'Cansaço', categoria: 'burnout', nivel_risco: 'baixo' },
    musicas: [],
    livros: [],
    links: [],
  }),
}));

const { CONSENTIMENTO } = require('../mocks/consentimento');
const request = require('supertest');
const app = require('../../app');

let espiaoErro;
let espiaoLog;
beforeEach(() => {
  espiaoErro = jest.spyOn(console, 'error').mockImplementation(() => {});
  espiaoLog = jest.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  espiaoErro.mockRestore();
  espiaoLog.mockRestore();
});

describe('Tarefa 3 — limite do corpo JSON', () => {
  test('a) corpo de ~11 KB → 413 JSON sem stack', async () => {
    const res = await request(app)
      .post('/relato')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ ...CONSENTIMENTO, conteudo: 'a'.repeat(11000) }));
    expect(res.status).toBe(413);
    expect(res.headers['content-type']).toMatch(/json/);
    expect(res.body).toEqual({ erro: 'Texto muito grande.' });
    expect(res.text).not.toMatch(/stack|node_modules|\s{4}at /);
  });

  test('b) relato legítimo de 2000 caracteres com acentos → não 413', async () => {
    const base = 'Estou exausto, não consigo dormir e sinto ansiedade à noite. ';
    const texto = base.repeat(Math.ceil(2000 / base.length)).slice(0, 2000);
    expect(texto.length).toBe(2000);
    const res = await request(app)
      .post('/relato')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ ...CONSENTIMENTO, conteudo: texto }));
    expect(res.status).not.toBe(413);
    expect(res.status).toBe(200);
  });

  test('c) JSON malformado → 400 JSON, sem o trecho do corpo no log', async () => {
    const corpo = '{"conteudo":"TRECHO-DO-RELATO';
    const res = await request(app)
      .post('/relato')
      .set('Content-Type', 'application/json')
      .send(corpo);
    expect(res.status).toBe(400);
    expect(res.headers['content-type']).toMatch(/json/);
    expect(res.body).toEqual({ erro: 'Requisição inválida.' });
    expect(res.text).not.toContain('TRECHO-DO-RELATO');

    expect(espiaoErro).toHaveBeenCalled();
    for (const chamada of espiaoErro.mock.calls) {
      for (const arg of chamada) {
        const texto = typeof arg === 'string' ? arg : JSON.stringify(arg) + String(arg && arg.message);
        expect(texto).not.toContain('TRECHO-DO-RELATO');
        expect(texto).not.toContain('conteudo');
      }
    }
  });
});

describe('Tarefa 4 — urlencoded e tipos inesperados em /relato', () => {
  test('c) urlencoded com corpo > 10 KB → 413', async () => {
    const res = await request(app)
      .post('/relato')
      .set('Content-Type', 'application/x-www-form-urlencoded')
      .send('conteudo=' + 'a'.repeat(11000));
    expect(res.status).toBe(413);
    expect(res.body).toEqual({ erro: 'Texto muito grande.' });
  });

  test.each([
    ['número', { ...CONSENTIMENTO, conteudo: 123 }],
    ['array', { ...CONSENTIMENTO, conteudo: ['a'] }],
    ['objeto', { ...CONSENTIMENTO, conteudo: { a: 1 } }],
  ])('d) conteudo do tipo %s não derruba o processo', async (_nome, corpo) => {
    const rejeicoes = [];
    const aoRejeitar = motivo => rejeicoes.push(motivo);
    process.on('unhandledRejection', aoRejeitar);

    const res = await request(app).post('/relato').send(corpo).timeout(3000);

    await new Promise(r => setImmediate(r));
    process.removeListener('unhandledRejection', aoRejeitar);

    // Registro para a auditoria (status real de cada caso)
    process.stdout.write(`[T4-d] ${JSON.stringify(corpo)} → ${res.status} ${res.text}\n`);
    expect(rejeicoes).toHaveLength(0);
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.text).not.toMatch(/TypeError|trim|\s{4}at /);

    const depois = await request(app).get('/');
    expect(depois.status).toBe(200);
  });
});
