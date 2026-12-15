jest.mock('../services/service.db', () => require('./mocks/db'));
jest.mock('openai', () => require('./mocks/ia').OpenAIMock);

const { CONSENTIMENTO } = require('./mocks/consentimento');
const request = require('supertest');
const app = require('../app');
const pool = require('../services/service.db');
const ia = require('./mocks/ia');

const TEXTO_VALIDO = 'Estou muito cansado e preocupado com o trabalho.';

function chamadasInsertRelato() {
  return pool.query.mock.calls.filter(([sql]) => /INSERT INTO REGISTROS/i.test(sql));
}

beforeEach(() => {
  pool.resetarDbMock();
  ia.resetarIaMock();
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('POST /relato — validação', () => {
  test.each([
    ['sem conteudo', { ...CONSENTIMENTO }],
    ['com texto vazio', { ...CONSENTIMENTO, conteudo: '' }],
    ['só com espaços', { ...CONSENTIMENTO, conteudo: '          ' }],
    ['com menos de 10 caracteres', { ...CONSENTIMENTO, conteudo: 'curto' }],
    ['com menos de 10 caracteres após o trim', { ...CONSENTIMENTO, conteudo: '   123456789   ' }],
  ])('%s → 400', async (_caso, corpo) => {
    const res = await request(app).post('/relato').send(corpo);

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ erro: 'Texto muito curto.' });
    expect(ia.chat).not.toHaveBeenCalled();
    expect(chamadasInsertRelato()).toHaveLength(0);
  });
});

describe('POST /relato — análise', () => {
  test('texto válido com IA mockada → 200 com todos os campos', async () => {
    const res = await request(app).post('/relato').send({ ...CONSENTIMENTO, conteudo: TEXTO_VALIDO });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      conselho: ia.analisePadrao.conselho,
      nivel_urgencia: 1,
      emocao: ia.analisePadrao.emocao,
      musicas: ia.analisePadrao.musicas,
      livros: ia.analisePadrao.livros,
      links: ia.analisePadrao.links,
    });

    expect(ia.chat).toHaveBeenCalledTimes(1);
    const insert = chamadasInsertRelato();
    expect(insert).toHaveLength(1);
    expect(insert[0][1]).toEqual([TEXTO_VALIDO, CONSENTIMENTO.versao_politica]);
  });

  test('nivel_urgencia fora de 1–3 vira 1 e campos ausentes recebem padrão', async () => {
    ia.mockIAConteudo(JSON.stringify({ conselho: 'Olá', nivel_urgencia: 7 }));

    const res = await request(app).post('/relato').send({ ...CONSENTIMENTO, conteudo: TEXTO_VALIDO });

    expect(res.status).toBe(200);
    expect(res.body.nivel_urgencia).toBe(1);
    expect(res.body.emocao).toEqual({ nome_emocao: 'Indefinida', categoria: 'geral', nivel_risco: 'baixo' });
    expect(res.body.musicas).toEqual([]);
    expect(res.body.livros).toEqual([]);
    expect(res.body.links).toEqual([]);
  });

  test('mais de 2000 caracteres → o texto salvo é cortado em 2000', async () => {
    const longo = 'a'.repeat(2500);

    const res = await request(app).post('/relato').send({ ...CONSENTIMENTO, conteudo: longo });

    expect(res.status).toBe(200);
    const insert = chamadasInsertRelato();
    expect(insert).toHaveLength(1);
    expect(insert[0][1][0]).toHaveLength(2000);

    // A IA também recebe só os 2000 primeiros caracteres
    const [corpoIA] = ia.chat.mock.calls[0];
    const msgUsuario = corpoIA.messages.find(m => m.role === 'user').content;
    expect(msgUsuario).toContain('a'.repeat(2000));
    expect(msgUsuario).not.toContain('a'.repeat(2001));
  });
});

describe('POST /relato — IA falhando', () => {
  test('IA responde com erro HTTP → 502 com mensagem de erro', async () => {
    ia.mockIAFalha(500);

    const res = await request(app).post('/relato').send({ ...CONSENTIMENTO, conteudo: TEXTO_VALIDO });

    expect(res.status).toBe(502);
    expect(res.body).toEqual({ erro: 'Erro ao consultar a IA.' });
  });

  test('IA inacessível (falha de rede) → 502', async () => {
    ia.mockIAFalhaRede();

    const res = await request(app).post('/relato').send({ ...CONSENTIMENTO, conteudo: TEXTO_VALIDO });

    expect(res.status).toBe(502);
    expect(res.body).toEqual({ erro: 'Erro ao consultar a IA.' });
  });
});

describe('POST /relato — consentimento (LGPD)', () => {
  test.each([
    ['sem consentimento', { consentimento: undefined }],
    ['consentimento como texto', { consentimento: 'true' }],
    ['sem autorização internacional', { consentimento_internacional: false }],
    ['sem versão da política', { versao_politica: undefined }],
    ['versão antiga da política', { versao_politica: 'v0' }],
  ])('%s → 400, sem salvar nem chamar a IA', async (_caso, mudanca) => {
    const res = await request(app)
      .post('/relato')
      .send({ ...CONSENTIMENTO, ...mudanca, conteudo: TEXTO_VALIDO });

    expect(res.status).toBe(400);
    expect(ia.chat).not.toHaveBeenCalled();
    expect(ia.openai.embeddings.create).not.toHaveBeenCalled();
    expect(chamadasInsertRelato()).toHaveLength(0);
  });
});
