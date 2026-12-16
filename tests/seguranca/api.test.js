// Tarefa 5 — GET /api sem detalhes internos.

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
const app = require('../../app');

const NODE_ENV_ORIGINAL = process.env.NODE_ENV;
afterEach(() => {
  if (NODE_ENV_ORIGINAL === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = NODE_ENV_ORIGINAL;
});

function textosDe(obj) {
  const saida = [];
  (function percorrer(v) {
    if (v && typeof v === 'object') {
      for (const [k, filho] of Object.entries(v)) {
        saida.push(k);
        percorrer(filho);
      }
    } else {
      saida.push(String(v));
    }
  })(obj);
  return saida;
}

describe('Tarefa 5 — GET /api sem dados de ambiente', () => {
  test.each(['production', 'ambiente-marcador-xyz', undefined])(
    'NODE_ENV=%s não aparece na resposta',
    async valor => {
      if (valor === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = valor;

      const res = await request(app).get('/api');
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toMatch(/json/);

      const textos = textosDe(res.body).map(t => t.toLowerCase());
      for (const t of textos) {
        expect(t).not.toContain('node_env');
        expect(t).not.toContain('ambiente');
        expect(t).not.toContain('environment');
        if (valor) expect(t).not.toContain(valor.toLowerCase());
      }
      expect(res.text).not.toMatch(/development|production/i);
      expect(res.text).not.toMatch(/chave-de-teste|gpt-|text-embedding/);

      process.stdout.write(`[T5] campos de GET /api: ${Object.keys(res.body).join(', ')}\n`);
    }
  );
});
