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
    expect(res.body).toEqual({
      ...ia.analisePadrao,
      codigo_exclusao: expect.stringMatching(/^SEL-[A-Z0-9]{4}-[A-Z0-9]{4}$/),
    });
    expect(ia.chat).toHaveBeenCalledTimes(2);
  });

  test('inválida na 1ª e erro HTTP na 2ª → carta padrão', async () => {
    ia.mockIAFalha(500);
    ia.chat.mockResolvedValueOnce({ choices: [{ message: { content: '{quebrado' } }] });

    esperarCartaPadrao(await enviar());
  });

  test('a carta padrão não é gravada como análise, mas o relato é salvo quando autorizado', async () => {
    ia.mockIAConteudo('{quebrado');

    await enviar();

    const inserts = chamadasSql(/INSERT INTO REGISTROS/);
    expect(inserts).toHaveLength(1);
    expect(inserts[0][1][1]).toBeNull(); // ANALISE = null
    expect(inserts[0][1][2]).toBeNull(); // NIVEL_URGENCIA = null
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
    pool.mockRag([{ titulo: 'Base', categoria: 'geral', conteudo: `Recurso (${boa})`, similaridade: 0.9 }]);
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
    pool.mockRag([{ titulo: 'Base', categoria: 'geral', conteudo: `Recurso (${url})`, similaridade: 0.9 }]);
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

describe('recomendações com base no RAG', () => {
  const TRECHO_SEED = {
    id: 1,
    titulo: 'Pausa e Desaceleração',
    categoria: 'burnout',
    conteudo: 'Faça uma pausa de 10 minutos longe das telas.',
    musica_url: 'https://open.spotify.com/track/6kkwzB6hXLIONkEk9JciA6',
    video_url: 'https://www.youtube.com/watch?v=inpok4MKVLM',
    openai_file_id: null,
    similaridade: 0.88,
  };

  test('o prompt enviado à IA contém título, categoria, musica_url e video_url do RAG e sem URLs de exemplo', async () => {
    pool.mockRag([TRECHO_SEED]);

    await enviar();

    const [corpoIA] = ia.chat.mock.calls[0];
    const msgSistema = corpoIA.messages.find(m => m.role === 'system').content;
    const msgUsuario = corpoIA.messages.find(m => m.role === 'user').content;

    expect(msgUsuario).toContain(TRECHO_SEED.titulo);
    expect(msgUsuario).toContain(TRECHO_SEED.categoria);
    expect(msgUsuario).toContain(TRECHO_SEED.musica_url);
    expect(msgUsuario).toContain(TRECHO_SEED.video_url);
    expect(msgSistema).not.toMatch(/https:\/\/[^"\s]*\.\.\./);
  });

  test('URL que a IA inventou (fora do contexto) é descartada de musicas e de links', async () => {
    pool.mockRag([{
      id: 2,
      titulo: 'Caso 01: Exaustão Mental',
      categoria: 'Protocolos',
      conteudo: 'Link: Cartilha (https://www.gov.br/saude)',
      musica_url: null,
      video_url: null,
      similaridade: 0.91,
    }]);
    ia.mockIA({
      musicas: [
        { titulo: 'Inventada', artista: 'Desconhecido', url: 'https://open.spotify.com/track/inventada123' },
      ],
      links: [
        { titulo: 'Link inventado', descricao: 'Não está no RAG', url: 'https://site-inventado.exemplo.com/guia' },
      ],
    });

    const { status, body } = await enviar();

    expect(status).toBe(200);
    expect(body.musicas).toEqual([]);
    expect(body.links).toEqual([]);
  });

  test('URL presente no contexto (colunas e texto do trecho) é mantida e a inventada ao lado é descartada', async () => {
    const musicaTexto = 'https://open.spotify.com/track/2agBDIr9MYDUducQPC1sFU';
    const linkContexto = 'https://www.gov.br/saude';
    pool.mockRag([{
      ...TRECHO_SEED,
      conteudo: `Músicas: River Flows in You - Yiruma (${musicaTexto})\nLink: Cartilha de Saúde Mental no Trabalho (${linkContexto})`,
    }]);
    ia.mockIA({
      musicas: [
        { titulo: 'Weightless', artista: 'Marconi Union', url: TRECHO_SEED.musica_url },
        { titulo: 'River Flows in You', artista: 'Yiruma', url: musicaTexto },
        { titulo: 'Inventada', artista: 'Alguém', url: 'https://open.spotify.com/track/falsa' },
      ],
      links: [
        { titulo: 'Cartilha de Saúde Mental', descricao: 'Ministério da Saúde', url: linkContexto },
        { titulo: 'Falso', descricao: 'Fora do RAG', url: 'https://falso.exemplo.com' },
      ],
    });

    const { status, body } = await enviar();

    expect(status).toBe(200);
    expect(body.musicas).toEqual([
      { titulo: TRECHO_SEED.titulo, artista: 'Sugestão da base', url: TRECHO_SEED.musica_url },
      { titulo: 'River Flows in You', artista: 'Yiruma', url: musicaTexto },
    ]);
    expect(body.links).toEqual([
      { titulo: 'Cartilha de Saúde Mental', descricao: 'Ministério da Saúde', url: linkContexto },
    ]);
  });

  test('URL da coluna musica_url/video_url ignora título de molde ou inventado pela IA e usa o título do trecho', async () => {
    pool.mockRag([TRECHO_SEED]);
    ia.mockIA({
      musicas: [
        { titulo: 'Nome da música ou vídeo', artista: 'Nome do artista ou fonte', url: TRECHO_SEED.musica_url },
        { titulo: 'Track 3', artista: 'Artista desconhecido', url: TRECHO_SEED.video_url },
      ],
    });

    const { status, body } = await enviar();

    expect(status).toBe(200);
    expect(body.musicas).toEqual([
      { titulo: 'Pausa e Desaceleração', artista: 'Sugestão da base', url: TRECHO_SEED.musica_url },
      { titulo: 'Pausa e Desaceleração', artista: 'Sugestão da base', url: TRECHO_SEED.video_url },
    ]);
  });

  test('IA devolve musicas vazio e contexto tem musica_url/video_url → preenche a partir do banco', async () => {
    pool.mockRag([
      TRECHO_SEED,
      {
        id: 2,
        titulo: 'Aterramento 5-4-3-2-1',
        categoria: 'ansiedade',
        conteudo: 'Observe 5 objetos ao seu redor.',
        musica_url: 'https://open.spotify.com/track/0qGkaEK2BDIi49Bl69ZKqf',
        video_url: 'https://www.youtube.com/watch?v=O-6f5wQXSu8',
        similaridade: 0.72,
      },
    ]);
    ia.mockIA({ musicas: [] });

    const { status, body } = await enviar();

    expect(status).toBe(200);
    expect(body.musicas).toEqual([
      { titulo: 'Pausa e Desaceleração', artista: 'Sugestão da base', url: TRECHO_SEED.musica_url },
      { titulo: 'Pausa e Desaceleração', artista: 'Sugestão da base', url: TRECHO_SEED.video_url },
      { titulo: 'Aterramento 5-4-3-2-1', artista: 'Sugestão da base', url: 'https://open.spotify.com/track/0qGkaEK2BDIi49Bl69ZKqf' },
    ]);
  });

  test.each([
    ['RAG sem trechos', () => pool.mockRag([])],
    ['RAG indisponível (erro nos embeddings)', () => ia.openai.embeddings.create.mockRejectedValueOnce(new Error('sem rede'))],
  ])('sem contexto (%s) → musicas e links vazios, livros mantidos, sem erro', async (_caso, preparar) => {
    preparar();
    const livros = [{ titulo: 'A Sociedade do Cansaço', autor: 'Byung-Chul Han', descricao: 'Sobre o esgotamento.' }];
    ia.mockIA({
      musicas: [{ titulo: 'Qualquer', artista: 'A', url: 'https://open.spotify.com/track/x' }],
      livros,
      links: [{ titulo: 'CVV', descricao: 'Apoio', url: 'https://cvv.org.br' }],
    });

    const { status, body } = await enviar();

    expect(status).toBe(200);
    expect(body.musicas).toEqual([]);
    expect(body.links).toEqual([]);
    expect(body.livros).toEqual(livros);
  });
});
