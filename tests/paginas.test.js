jest.mock('../services/service.db', () => require('./mocks/db'));
jest.mock('openai', () => require('./mocks/ia').OpenAIMock);

const request = require('supertest');
const app = require('../app');

describe('Páginas e informações da API', () => {
  test('GET / responde 200 e renderiza a página', async () => {
    const res = await request(app).get('/');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/html/);
    expect(res.text).toMatch(/<html/i);
    expect(res.text).toContain('Saúde em Linhas');
  });

  test('GET /privacidade responde 200 com a política', async () => {
    const res = await request(app).get('/privacidade');

    expect(res.status).toBe(200);
    expect(res.text).toContain('Política de Privacidade');
    expect(res.text).toContain('mailto:saudeemlinhas@gmail.com');
    expect(res.text).toContain('pseudonimizado');
    expect(res.text).not.toContain('Hoje não contamos acessos');
    // Nada de rascunho, contato provisório ou aviso interno na página pública
    expect(res.text).not.toMatch(/rascunho|provisório|exemplo@|class="pending"/i);
  });

  test('rota inexistente → página de erro com estilo e link de volta', async () => {
    const res = await request(app).get('/nao-existe').set('Accept', 'text/html');

    expect(res.status).toBe(404);
    expect(res.text).toContain('lang="pt-BR"');
    expect(res.text).toContain('href="/"');
    expect(res.text).toContain('tel:188');
  });

  test('GET /api responde 200 com o JSON de informações', async () => {
    const res = await request(app).get('/api');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/json/);
    expect(res.body).toEqual({
      endpoint: '/api',
      banco: 'PostgreSQL',
      description: 'API para o projeto Saúde em Linhas',
    });
  });
});
