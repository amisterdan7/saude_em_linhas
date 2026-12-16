jest.mock('../../services/service.metricas', () => ({
  registrarEvento: jest.fn().mockResolvedValue(undefined),
  registrarVisitante: jest.fn().mockResolvedValue(undefined),
  hashVisitante: jest.fn(),
  consultarResumo: jest.fn(),
  EVENTOS_VALIDOS: [],
  EMOCOES_VALIDAS: ['crise', 'burnout', 'ansiedade', 'estresse', 'tristeza', 'geral'],
}));

const express = require('express');
const request = require('supertest');
const metricas = require('../../services/service.metricas');
const middlewareMetricas = require('../../middleware/middleware.metricas');

const TEXTO_RELATO = 'texto confidencial de relato';
const TEXTO_CARTA = 'carta confidencial da IA';

function criarApp(statusRelato, respostaRelato) {
  const app = express();
  app.use(express.json());
  app.use(middlewareMetricas);
  app.post('/relato', (req, res) => res.status(statusRelato).json(respostaRelato));
  app.post('/transcrever', (req, res) => res.status(200).json({ texto: 'transcrito' }));
  app.post('/transcrever/sessao', (req, res) => {
    if (req.body?.consentimento !== true) return res.status(400).json({ erro: 'consentimento' });
    return res.status(200).json({ token: 'token-secreto', expira_em: 0 });
  });
  return app;
}

async function aguardarMetricas() {
  await new Promise(resolve => setImmediate(() => setImmediate(resolve)));
}

beforeEach(() => {
  metricas.registrarEvento.mockClear();
  metricas.registrarVisitante.mockClear();
});

describe('métricas de eventos', () => {
  test('200 em /relato conta envio, urgência e categoria sem repassar conteúdo', async () => {
    const resposta = {
      conselho: TEXTO_CARTA,
      nivel_urgencia: 2,
      emocao: { categoria: 'ansiedade' },
    };
    const app = criarApp(200, resposta);

    const resultado = await request(app).post('/relato').send({ conteudo: TEXTO_RELATO });
    await aguardarMetricas();

    expect(resultado.status).toBe(200);
    expect(metricas.registrarEvento.mock.calls).toEqual([
      ['relato_enviado'],
      ['urgencia_2'],
      ['emocao_ansiedade'],
    ]);
    expect(metricas.registrarVisitante).not.toHaveBeenCalled();
    const argumentos = JSON.stringify(metricas.registrarEvento.mock.calls);
    expect(argumentos).not.toContain(TEXTO_RELATO);
    expect(argumentos).not.toContain(TEXTO_CARTA);
  });

  test('emoção desconhecida vira emocao_outra e urgência inválida não conta', async () => {
    const app = criarApp(200, {
      nivel_urgencia: 7,
      emocao: { categoria: 'fora da lista' },
    });

    const resultado = await request(app).post('/relato').send({ conteudo: TEXTO_RELATO });
    await aguardarMetricas();

    expect(resultado.status).toBe(200);
    expect(metricas.registrarEvento.mock.calls).toEqual([
      ['relato_enviado'],
      ['emocao_outra'],
    ]);
  });

  test.each([400, 403, 413, 429, 500])('%s em /relato não registra eventos', async status => {
    const app = criarApp(status, { nivel_urgencia: 1, emocao: { categoria: 'geral' } });

    const resultado = await request(app).post('/relato').send({ conteudo: TEXTO_RELATO });
    await aguardarMetricas();

    expect(resultado.status).toBe(status);
    expect(metricas.registrarEvento).not.toHaveBeenCalled();
  });

  test('502 em /relato registra falha_ia', async () => {
    const app = criarApp(502, { erro: 'Erro ao consultar a IA.' });

    const resultado = await request(app).post('/relato').send({ conteudo: TEXTO_RELATO });
    await aguardarMetricas();

    expect(resultado.status).toBe(502);
    expect(metricas.registrarEvento.mock.calls).toEqual([['falha_ia']]);
  });

  test('200 em /transcrever registra audio_usado', async () => {
    const app = criarApp(200, {});

    const resultado = await request(app).post('/transcrever').send({ audio: 'conteúdo privado' });
    await aguardarMetricas();

    expect(resultado.status).toBe(200);
    expect(metricas.registrarEvento.mock.calls).toEqual([['audio_usado']]);
    expect(JSON.stringify(metricas.registrarEvento.mock.calls)).not.toContain('conteúdo privado');
  });

  test('200 em /transcrever/sessao (modo ao vivo) registra audio_usado', async () => {
    const app = criarApp(200, {});

    const resultado = await request(app).post('/transcrever/sessao').send({ consentimento: true });
    await aguardarMetricas();

    expect(resultado.status).toBe(200);
    expect(metricas.registrarEvento.mock.calls).toEqual([['audio_usado']]);
    expect(JSON.stringify(metricas.registrarEvento.mock.calls)).not.toContain('token-secreto');
  });

  test('400 em /transcrever/sessao não conta uso do áudio', async () => {
    const app = criarApp(200, {});

    const resultado = await request(app).post('/transcrever/sessao').send({});
    await aguardarMetricas();

    expect(resultado.status).toBe(400);
    expect(metricas.registrarEvento).not.toHaveBeenCalled();
  });
});
