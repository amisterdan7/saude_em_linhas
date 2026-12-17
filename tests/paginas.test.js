jest.mock('../services/service.db', () => require('./mocks/db'));
jest.mock('openai', () => require('./mocks/ia').OpenAIMock);

const request = require('supertest');
const app = require('../app');

describe('Páginas e informações da API', () => {
  test('GET / responde 200 com melhorias de UX (Nielsen) e modal de consentimento LGPD', async () => {
    const res = await request(app).get('/');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/html/);
    expect(res.text).toMatch(/<html/i);
    expect(res.text).toContain('Saúde em Linhas');
    // Apoio de crise imediato na navbar
    expect(res.text).toMatch(/class="nav-crisis"[^>]*href="tel:188"/);
    expect(res.text).toContain('Crise?');
    // Micro-aviso sereno e indicador mobile "Sem cadastro"
    expect(res.text).toContain('Apoio por IA · Não substitui atendimento psicológico.');
    expect(res.text).toContain('Sem cadastro');
    // Pontos de partida e modal acessível de consentimento + timeline <details>
    expect(res.text).toContain('id="starterChip1"');
    expect(res.text).toContain('<dialog class="consent-modal hidden" id="consentModal"');
    expect(res.text).toContain('data-versao="v4"');
    expect(res.text).toContain('<details class="timeline-details" id="timelineDetails"');
    expect(res.text).toContain('id="deletionPanel"');
    // Sem scripts inline nem handlers inline (CSP estrita)
    expect(res.text).not.toMatch(/<[^>]+\son[a-z]+=/i);
  });

  test('GET /privacidade responde 200 com a política v4 atualizada', async () => {
    const res = await request(app).get('/privacidade');

    expect(res.status).toBe(200);
    expect(res.text).toContain('Política de Privacidade');
    expect(res.text).toContain('Versão v4.');
    expect(res.text).toContain('mailto:saudeemlinhas@gmail.com');
    expect(res.text).toContain('pseudonimizado');
    expect(res.text).toContain('sessionStorage');
    expect(res.text).toContain('[DADO REMOVIDO]');
    expect(res.text).toContain('SEL-XXXX-XXXX');
    expect(res.text).toContain('15 dias');
    expect(res.text).toMatch(/se a IA falhar/i);
    // Seção de autoexclusão pós-sessão com script externo e sem handlers inline (CSP estrita)
    expect(res.text).toContain('Apagar uma carta já enviada');
    expect(res.text).toContain('id="selfDeleteForm"');
    expect(res.text).toContain('id="deletionCodeInput"');
    expect(res.text).toContain('<script src="/javascripts/privacidade.js"></script>');
    expect(res.text).not.toMatch(/<[^>]+\son[a-z]+=/i);
    expect(res.text).not.toContain('A carta é salva mesmo quando a resposta da inteligência');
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
