// A análise do relato fica estável mesmo quando a IA responde errado. IA e banco mockados.
// O timeout é testado com o SDK de verdade em ia-timeout.test.js.
jest.mock('../services/service.db', () => require('./mocks/db'));
jest.mock('openai', () => require('./mocks/ia').OpenAIMock);

const { CONSENTIMENTO } = require('./mocks/consentimento');
const request = require('supertest');
const app = require('../app');
const pool = require('../services/service.db');
const ia = require('./mocks/ia');

const RELATO = 'Estou muito cansado e preocupado com o trabalho.';
const enviar = () => request(app).post('/relato').send({ ...CONSENTIMENTO, conteudo: RELATO });
const chamadasSql = regex => pool.query.mock.calls.filter(([sql]) => regex.test(sql));

function esperarCartaPadrao(res) {
  expect(res.status).toBe(200);
  expect(res.body.conselho).toMatch(/^Olá,[\s\S]*CVV no 188[\s\S]*Sistema de Apoio Emocional$/);
  // 2 faz a tela mostrar o telefone do CVV
  expect(res.body.nivel_urgencia).toBe(2);
  expect(res.body.links).toEqual([expect.objectContaining({ url: 'https://cvv.org.br' })]);
  expect(res.body).not.toHaveProperty('padrao');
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

describe('resposta inválida da IA', () => {
  test.each([
    ['JSON quebrado', '{"conselho": "Olá, voc'],
    ['texto solto', 'isso não é json'],
    ['vazia', null],
    ['JSON null', 'null'],
    ['sem conselho', '{"nivel_urgencia": 1}'],
    ['conselho que não é texto', '{"conselho": {"a": 1}}'],
  ])('%s nas duas tentativas → carta padrão, sem erro 500', async (_caso, conteudo) => {
    ia.mockIAConteudo(conteudo);

    esperarCartaPadrao(await enviar());
    expect(ia.chat).toHaveBeenCalledTimes(2);
  });

  test('inválida na 1ª e válida na 2ª → usa a análise da IA', async () => {
    ia.mockIAConteudo('{quebrado', JSON.stringify(ia.analisePadrao));

    const res = await enviar();

    expect(res.status).toBe(200);
    expect(res.body).toEqual(ia.analisePadrao);
    expect(ia.chat).toHaveBeenCalledTimes(2);
  });

  test('inválida na 1ª e erro HTTP na 2ª → carta padrão', async () => {
    ia.mockIAFalha(500);
    ia.chat.mockResolvedValueOnce({ choices: [{ message: { content: '{quebrado' } }] });

    esperarCartaPadrao(await enviar());
  });

  test('a carta padrão não é gravada como análise, mas o relato é salvo', async () => {
    ia.mockIAConteudo('{quebrado');

    await enviar();

    expect(chamadasSql(/INSERT INTO REGISTROS/)).toHaveLength(1);
    expect(chamadasSql(/UPDATE REGISTROS|EMOCAO/)).toHaveLength(0);
  });

  test('o conteúdo da resposta e o erro do provedor não vão para o log', async () => {
    ia.mockIAConteudo('MARCADOR-SENSIVEL');
    await enviar();
    ia.mockIAFalha(400, 'MARCADOR-SENSIVEL');
    await enviar();

    const log = [console.log, console.warn, console.error].flatMap(f => f.mock.calls).flat().join(' ');
    expect(log).toContain('status 400');
    expect(log).not.toContain('MARCADOR');
  });
});

describe('limpeza da análise', () => {
  test.each([
    [7, 1], [0, 1], [2.5, 1], ['alta', 1], [null, 1], [undefined, 1],
    [1, 1], [2, 2], [3, 3], ['3', 3],
  ])('nivel_urgencia %p → %i', async (recebido, esperado) => {
    ia.mockIA({ nivel_urgencia: recebido });
    expect((await enviar()).body.nivel_urgencia).toBe(esperado);
  });

  test('categoria e risco fora da lista recebem o padrão; acento e maiúscula são aceitos', async () => {
    ia.mockIA({ emocao: { nome_emocao: 'x'.repeat(300), categoria: 'inventada', nivel_risco: 'Médio' } });

    expect((await enviar()).body.emocao).toEqual({
      nome_emocao: 'x'.repeat(100), categoria: 'geral', nivel_risco: 'medio',
    });
  });

  test.each([
    'javascript:alert(1)', 'JavaScript:alert(1)', ' javascript:alert(1)', 'http://exemplo.com',
    'data:text/html,x', '//exemplo.com', 'exemplo.com', '', null, undefined, 42,
  ])('recomendação com url %p → descartada', async url => {
    const boa = 'https://exemplo.com/ok';
    ia.mockIA({
      musicas: [{ titulo: 'Ruim', artista: 'A', url }, { titulo: 'Boa', artista: 'A', url: boa }],
      links: [{ titulo: 'Ruim', descricao: 'D', url }, { titulo: 'Bom', descricao: 'D', url: boa }],
    });

    const { body } = await enviar();

    expect(body.musicas).toEqual([{ titulo: 'Boa', artista: 'A', url: boa }]);
    expect(body.links).toEqual([{ titulo: 'Bom', descricao: 'D', url: boa }]);
  });

  test('limita quantidade e tamanho, e ignora itens malformados e campos extras', async () => {
    const longo = 'x'.repeat(5000);
    const url = 'https://exemplo.com';
    ia.mockIA({
      musicas: [null, 'texto', { url }, ...Array(10).fill({ titulo: longo, artista: longo, url, extra: 1 })],
      livros: Array(10).fill({ titulo: longo, autor: longo, descricao: longo }),
      links: Array(10).fill({ titulo: longo, descricao: longo, url }),
    });

    const { body } = await enviar();

    const t150 = 'x'.repeat(150);
    const t300 = 'x'.repeat(300);
    expect(body.musicas).toEqual(Array(3).fill({ titulo: t150, artista: t150, url }));
    expect(body.livros).toEqual(Array(2).fill({ titulo: t150, autor: t150, descricao: t300 }));
    expect(body.links).toEqual(Array(2).fill({ titulo: t150, descricao: t300, url }));
  });
});
