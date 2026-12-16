// Aqui o pool é o REAL (sem mock do banco), apontando para um endereço
// que recusa conexão (ver tests/setup.js). Só a IA é mockada.
jest.mock('openai', () => require('./mocks/ia').OpenAIMock);

const { CONSENTIMENTO } = require('./mocks/consentimento');
const request = require('supertest');
const ia = require('./mocks/ia');

let app;
let pool;
let exitSpy;

beforeAll(() => {
  exitSpy = jest.spyOn(process, 'exit').mockImplementation(code => {
    throw new Error(`process.exit(${code}) foi chamado`);
  });
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});

  app = require('../app');
  pool = require('../services/service.db');
});

beforeEach(() => {
  ia.resetarIaMock();
});

afterAll(async () => {
  await pool.end();
  jest.restoreAllMocks();
});

describe('Banco fora do ar', () => {
  test('importar o app não encerra o processo', () => {
    expect(exitSpy).not.toHaveBeenCalled();
  });

  test('GET / continua respondendo 200', async () => {
    const res = await request(app).get('/');
    expect(res.status).toBe(200);
  });

  test('GET /api continua respondendo 200', async () => {
    const res = await request(app).get('/api');
    expect(res.status).toBe(200);
  });

  test('POST /relato ainda devolve a análise da IA', async () => {
    const res = await request(app)
      .post('/relato')
      .send({ ...CONSENTIMENTO, conteudo: 'Estou muito cansado e preocupado com o trabalho.' });

    expect(res.status).toBe(200);
    expect(res.body.conselho).toBe(ia.analisePadrao.conselho);
    expect(exitSpy).not.toHaveBeenCalled();
  });
});
