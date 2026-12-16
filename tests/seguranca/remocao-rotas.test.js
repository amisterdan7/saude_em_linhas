// Tarefa 1 — GET /generate e POST /upload-arquivo foram removidos.
// Nenhuma conexão real com banco ou OpenAI: módulos mockados com factory.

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

describe('Tarefa 1 — remoção de /generate e /upload-arquivo', () => {
  test('a) GET /generate?msg=teste → 404', async () => {
    const res = await request(app).get('/generate?msg=teste');
    expect(res.status).toBe(404);
  });

  test('b) POST /upload-arquivo com {"caminho": ".env"} → 404, sem conteúdo de arquivo', async () => {
    const res = await request(app)
      .post('/upload-arquivo')
      .set('Content-Type', 'application/json')
      .send({ caminho: '.env' });
    expect(res.status).toBe(404);
    expect(res.text).not.toMatch(/DATABASE_URL|OPENAI_API_KEY|IA_API_KEY/);
    expect(res.text).not.toMatch(/openai_file_id|chunks_salvos/);
  });

  test('c) GET / → 200', async () => {
    const res = await request(app).get('/');
    expect(res.status).toBe(200);
  });

  test('d) POST /relato com {} → rota ainda montada (400)', async () => {
    const res = await request(app).post('/relato').send({});
    expect(res.status).not.toBe(404);
    expect(res.status).toBe(400);
  });

  test('e) exports de controller.ai e service.openai', () => {
    const aiController = require('../../controllers/controller.ai');
    const openaiService = require('../../services/service.openai');
    expect(aiController.gerarPorUrl).toBeUndefined();
    expect(aiController.uploadArquivo).toBeUndefined();
    expect(openaiService.responderComRAG).toBeUndefined();
    expect(typeof openaiService.uploadArquivoEExtrairChunks).toBe('function');
  });
});
