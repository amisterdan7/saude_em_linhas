jest.mock('../services/service.db', () => require('./mocks/db'));
jest.mock('openai', () => require('./mocks/ia').OpenAIMock);

const crypto = require('crypto');
const { CONSENTIMENTO, CONSENTIMENTO_SEM_SALVAR } = require('./mocks/consentimento');
const request = require('supertest');
const app = require('../app');
const pool = require('../services/service.db');
const ia = require('./mocks/ia');

const TEXTO_VALIDO = 'Estou muito cansado e preocupado com o trabalho.';

function chamadasInsertRelato() {
  return pool.query.mock.calls.filter(([sql]) => /INSERT INTO REGISTROS/i.test(sql));
}

function chamadasDeleteRelato() {
  return pool.query.mock.calls.filter(([sql]) => /DELETE FROM REGISTROS/i.test(sql));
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

  test('salvar_relato com tipo inválido (string) → 400', async () => {
    const res = await request(app)
      .post('/relato')
      .send({ ...CONSENTIMENTO, salvar_relato: 'true', conteudo: TEXTO_VALIDO });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ erro: 'Preferência de armazenamento inválida.' });
    expect(ia.chat).not.toHaveBeenCalled();
    expect(chamadasInsertRelato()).toHaveLength(0);
  });
});

describe('POST /relato — análise e persistência LGPD', () => {
  test('salvar_relato: true → 200 com codigo_exclusao e grava apenas hash SHA-256 em TOKEN_EXCLUSAO_HASH', async () => {
    const res = await request(app).post('/relato').send({ ...CONSENTIMENTO, conteudo: TEXTO_VALIDO });

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.codigo_exclusao).toMatch(/^SEL-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
    expect(res.body).toEqual({
      conselho: ia.analisePadrao.conselho,
      nivel_urgencia: 1,
      emocao: ia.analisePadrao.emocao,
      musicas: ia.analisePadrao.musicas,
      livros: ia.analisePadrao.livros,
      links: ia.analisePadrao.links,
      codigo_exclusao: res.body.codigo_exclusao,
    });

    expect(ia.chat).toHaveBeenCalledTimes(1);
    const insert = chamadasInsertRelato();
    expect(insert).toHaveLength(1);
    const [sql, params] = insert[0];
    expect(sql).toMatch(/TOKEN_EXCLUSAO_HASH/i);

    const hashEsperado = crypto.createHash('sha256').update(res.body.codigo_exclusao).digest('hex');
    expect(params).toEqual([
      TEXTO_VALIDO,
      ia.analisePadrao.conselho.slice(0, 100),
      1,
      CONSENTIMENTO.versao_politica,
      hashEsperado,
    ]);
    // Nunca grava o código em claro no banco nem em logs
    expect(JSON.stringify(params)).not.toContain(res.body.codigo_exclusao);
    const todosLogs = [console.log, console.warn, console.error].flatMap(fn => fn.mock.calls).flat().join(' ');
    expect(todosLogs).not.toContain(res.body.codigo_exclusao);
    expect(todosLogs).not.toContain(hashEsperado);
  });

  test('salvar_relato: false → 200 sem INSERT em REGISTROS e sem codigo_exclusao', async () => {
    const res = await request(app).post('/relato').send({ ...CONSENTIMENTO_SEM_SALVAR, conteudo: TEXTO_VALIDO });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      conselho: ia.analisePadrao.conselho,
      nivel_urgencia: 1,
      emocao: ia.analisePadrao.emocao,
      musicas: ia.analisePadrao.musicas,
      livros: ia.analisePadrao.livros,
      links: ia.analisePadrao.links,
    });
    expect(res.body).not.toHaveProperty('codigo_exclusao');
    expect(ia.chat).toHaveBeenCalledTimes(1);
    expect(chamadasInsertRelato()).toHaveLength(0);
  });

  test('salvar_relato omitido (Privacy-by-Default) → 200 sem INSERT em REGISTROS e sem codigo_exclusao', async () => {
    const { salvar_relato: _ignorado, ...semSalvar } = CONSENTIMENTO;
    const res = await request(app).post('/relato').send({ ...semSalvar, conteudo: TEXTO_VALIDO });

    expect(res.status).toBe(200);
    expect(res.body).not.toHaveProperty('codigo_exclusao');
    expect(chamadasInsertRelato()).toHaveLength(0);
  });

  test('sanitiza CPF válido, e-mail e telefone antes de enviar à IA e antes de gravar no banco', async () => {
    const relatoComPii =
      'Estou estressado. Meu e-mail é ana@empresa.com, CPF 529.982.247-25 e celular (11) 98765-4321.';

    const res = await request(app).post('/relato').send({ ...CONSENTIMENTO, conteudo: relatoComPii });

    expect(res.status).toBe(200);

    const [corpoIA] = ia.chat.mock.calls[0];
    const msgUsuario = corpoIA.messages.find(m => m.role === 'user').content;
    expect(msgUsuario).not.toContain('ana@empresa.com');
    expect(msgUsuario).not.toContain('529.982.247-25');
    expect(msgUsuario).not.toContain('98765-4321');
    expect(msgUsuario).toContain('[DADO REMOVIDO]');

    const insert = chamadasInsertRelato();
    expect(insert).toHaveLength(1);
    const textoSalvo = insert[0][1][0];
    expect(textoSalvo).toBe(
      'Estou estressado. Meu e-mail é [DADO REMOVIDO], CPF [DADO REMOVIDO] e celular [DADO REMOVIDO].',
    );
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

describe('POST /relato — IA falhando (Princípio da Finalidade: não salva no banco)', () => {
  test('IA responde com erro HTTP → 502 e NÃO insere em REGISTROS', async () => {
    ia.mockIAFalha(500);

    const res = await request(app).post('/relato').send({ ...CONSENTIMENTO, conteudo: TEXTO_VALIDO });

    expect(res.status).toBe(502);
    expect(res.body).toEqual({ erro: 'Erro ao consultar a IA.' });
    expect(chamadasInsertRelato()).toHaveLength(0);
  });

  test('IA inacessível (falha de rede) → 502 e NÃO insere em REGISTROS', async () => {
    ia.mockIAFalhaRede();

    const res = await request(app).post('/relato').send({ ...CONSENTIMENTO, conteudo: TEXTO_VALIDO });

    expect(res.status).toBe(502);
    expect(res.body).toEqual({ erro: 'Erro ao consultar a IA.' });
    expect(chamadasInsertRelato()).toHaveLength(0);
  });
});

describe('POST /relato — consentimento granular (LGPD)', () => {
  test.each([
    ['sem consentimento_ia', { consentimento_ia: undefined }],
    ['consentimento_ia como texto', { consentimento_ia: 'true' }],
    ['consentimento_ia false', { consentimento_ia: false }],
    ['sem autorização internacional', { consentimento_internacional: false }],
    ['sem aceite_politica', { aceite_politica: false }],
    ['aceite_politica como texto', { aceite_politica: 'true' }],
    ['sem versão da política', { versao_politica: undefined }],
    ['versão antiga da política (v3)', { versao_politica: 'v3' }],
    ['versão antiga da política (v0)', { versao_politica: 'v0' }],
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

describe('DELETE /relato — autoexclusão anônima (LGPD, art. 18, VI)', () => {
  test('código válido existente → 200 e apaga usando hash SHA-256 sem logar o código', async () => {
    pool.query.mockResolvedValueOnce({ rows: [], rowCount: 1 });
    const codigo = 'SEL-AB23-CD45';
    const hashEsperado = crypto.createHash('sha256').update(codigo).digest('hex');

    const res = await request(app).delete('/relato').send({ codigo_exclusao: '  sel-ab23-cd45  ' });

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toEqual({
      excluido: true,
      mensagem: 'Seu relato foi excluído permanentemente do banco de dados.',
    });

    const deletes = chamadasDeleteRelato();
    expect(deletes).toHaveLength(1);
    expect(deletes[0][0]).toMatch(/DELETE FROM REGISTROS WHERE TOKEN_EXCLUSAO_HASH = \$1/i);
    expect(deletes[0][1]).toEqual([hashEsperado]);

    const logs = [console.log, console.warn, console.error].flatMap(f => f.mock.calls).flat().join(' ');
    expect(logs).not.toContain(codigo);
    expect(logs).not.toContain('sel-ab23-cd45');
    expect(logs).not.toContain(hashEsperado);
  });

  test.each([
    ['corpo vazio', {}],
    ['código ausente', { codigo_exclusao: '' }],
    ['não string', { codigo_exclusao: 12345678 }],
    ['formato inválido', { codigo_exclusao: 'INVALIDO-123' }],
    ['prefixo errado', { codigo_exclusao: 'ABC-2345-6789' }],
    ['curto demais', { codigo_exclusao: 'SEL-234-5678' }],
    ['caractere ambíguo 0', { codigo_exclusao: 'SEL-0ABC-2345' }],
    ['caractere ambíguo 1', { codigo_exclusao: 'SEL-1ABC-2345' }],
    ['caractere ambíguo I', { codigo_exclusao: 'SEL-IABC-2345' }],
    ['caractere ambíguo O', { codigo_exclusao: 'SEL-OABC-2345' }],
  ])('payload inválido (%s) → 400 sem tocar no banco', async (_caso, corpo) => {
    const res = await request(app).delete('/relato').send(corpo);

    expect(res.status).toBe(400);
    expect(res.body.erro).toMatch(/inválido/i);
    expect(chamadasDeleteRelato()).toHaveLength(0);
  });

  test('código válido inexistente → 404 sem vazar detalhes internos', async () => {
    pool.query.mockResolvedValueOnce({ rows: [], rowCount: 0 });

    const res = await request(app).delete('/relato').send({ codigo_exclusao: 'SEL-ZZZZ-9999' });

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ erro: 'Relato não encontrado ou já excluído.' });
  });

  test('erro no banco durante exclusão → 503 sem vazar detalhes do banco nem código', async () => {
    pool.query.mockRejectedValueOnce(Object.assign(new Error('SEGREDO-DB-CONNECTION'), { code: 'ECONNREFUSED' }));

    const res = await request(app).delete('/relato').send({ codigo_exclusao: 'SEL-AB23-CD45' });

    expect(res.status).toBe(503);
    expect(res.text).not.toContain('SEGREDO-DB');
    expect(res.text).not.toContain('SEL-AB23-CD45');
    const logs = [console.log, console.warn, console.error].flatMap(f => f.mock.calls).flat().join(' ');
    expect(logs).not.toContain('SEGREDO-DB');
    expect(logs).not.toContain('SEL-AB23-CD45');
  });

  test('rate limit próprio (5 req/min por IP) → 6ª recebe 429 sem bloquear POST /relato', async () => {
    const original = process.env.RATE_LIMIT_ATIVO;
    process.env.RATE_LIMIT_ATIVO = 'true';
    try {
      let appComLimite;
      jest.isolateModules(() => {
        appComLimite = require('../app');
      });

      for (let i = 0; i < 5; i++) {
        const ok = await request(appComLimite).delete('/relato').send({ codigo_exclusao: 'SEL-AAAA-BBBB' });
        expect(ok.status).not.toBe(429);
      }

      const sexta = await request(appComLimite).delete('/relato').send({ codigo_exclusao: 'SEL-AAAA-BBBB' });
      expect(sexta.status).toBe(429);
      expect(sexta.body.erro).toMatch(/muitas tentativas de exclusão/i);

      // POST /relato mantém contagem independente
      const post = await request(appComLimite).post('/relato').send({ ...CONSENTIMENTO, conteudo: 'curto' });
      expect(post.status).not.toBe(429);
    } finally {
      if (original === undefined) delete process.env.RATE_LIMIT_ATIVO;
      else process.env.RATE_LIMIT_ATIVO = original;
    }
  });
});

describe('POST /relato — cancelamento de conexão (sem gravação fantasma)', () => {
  test('fechamento prematuro da conexão aborta a chamada à IA e NÃO executa INSERT INTO REGISTROS', async () => {
    const http = require('http');
    let sinalRecebido;
    let iaChamada;
    const iaPronta = new Promise(resolve => { iaChamada = resolve; });

    ia.chat.mockImplementationOnce((_corpo, opcoes) => {
      sinalRecebido = opcoes.signal;
      iaChamada();
      return new Promise((_resolve, reject) => {
        opcoes.signal.addEventListener('abort', () => {
          reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
        });
      });
    });

    const servidor = http.createServer(app);
    await new Promise(ok => servidor.listen(0, '127.0.0.1', ok));
    try {
      const payload = JSON.stringify({ ...CONSENTIMENTO, conteudo: TEXTO_VALIDO });
      const req = http.request({
        hostname: '127.0.0.1',
        port: servidor.address().port,
        path: '/relato',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
        },
      });
      req.on('error', () => {});
      req.write(payload);
      req.end();

      await iaPronta;
      expect(sinalRecebido.aborted).toBe(false);

      // Simula usuário clicando em Cancelar (aborta o fetch no navegador)
      req.destroy();
      await new Promise(r => setTimeout(r, 80));

      expect(sinalRecebido.aborted).toBe(true);
      expect(chamadasInsertRelato()).toHaveLength(0);
      expect(console.error).not.toHaveBeenCalledWith('[IA]', expect.anything());
    } finally {
      servidor.closeAllConnections();
      await new Promise(ok => servidor.close(ok));
    }
  });
});
