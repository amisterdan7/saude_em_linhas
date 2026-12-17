// Testes unitários de memoização da sincronização RAG (service.openai.js)
// e endurecimento de TLS no PostgreSQL (service.db.js).
jest.mock('../services/service.db', () => require('./mocks/db'));
jest.mock('openai', () => require('./mocks/ia').OpenAIMock);
jest.mock('../db/database', () => ({
  initAndSeed: jest.fn(),
  initVectorDatabase: jest.fn(),
}));

const pool = require('../services/service.db');
const ia = require('./mocks/ia');
const { initAndSeed } = require('../db/database');
const openaiService = require('../services/service.openai');

beforeEach(() => {
  pool.resetarDbMock();
  ia.resetarIaMock();
  initAndSeed.mockReset();
  initAndSeed.mockResolvedValue(undefined);
  openaiService.resetarSincronizacaoVetores();
});

describe('services/service.openai — memoização de sincronizarVetoresBanco', () => {
  test('chamadas consecutivas de buscarContextoSimilar executam initAndSeed e scan NULL apenas uma vez', async () => {
    await openaiService.buscarContextoSimilar('Estou cansado do trabalho', 3);
    await openaiService.buscarContextoSimilar('Estou ansioso hoje', 3);
    await openaiService.buscarContextoSimilar('Sinto esgotamento', 3);

    expect(initAndSeed).toHaveBeenCalledTimes(1);
    const scansNull = pool.query.mock.calls.filter(([sql]) => /WHERE\s+embedding\s+IS\s+NULL/i.test(sql));
    expect(scansNull).toHaveLength(1);
    // Cada busca ainda gera seu embedding e faz a consulta vetorial
    expect(ia.openai.embeddings.create).toHaveBeenCalledTimes(3);
  });

  test('se a primeira sincronização falhar, limpa a promise e tenta novamente na próxima chamada', async () => {
    initAndSeed.mockRejectedValueOnce(new Error('banco temporariamente indisponível'));

    await expect(openaiService.buscarContextoSimilar('Primeiro relato', 3)).rejects.toThrow(
      'banco temporariamente indisponível',
    );
    expect(initAndSeed).toHaveBeenCalledTimes(1);

    // Na segunda chamada, volta a tentar sincronizar e conclui com sucesso
    await openaiService.buscarContextoSimilar('Segundo relato', 3);
    expect(initAndSeed).toHaveBeenCalledTimes(2);
    const scansNull = pool.query.mock.calls.filter(([sql]) => /WHERE\s+embedding\s+IS\s+NULL/i.test(sql));
    expect(scansNull).toHaveLength(1);

    // Na terceira chamada, já está memoizado e não re-executa
    await openaiService.buscarContextoSimilar('Terceiro relato', 3);
    expect(initAndSeed).toHaveBeenCalledTimes(2);
  });
});

describe('services/service.db — endurecimento TLS (configurarSsl)', () => {
  const VARIAVEIS = ['NODE_ENV', 'DATABASE_URL', 'DB_SSL_REJECT_UNAUTHORIZED'];
  let originais;

  beforeEach(() => {
    originais = Object.fromEntries(VARIAVEIS.map(v => [v, process.env[v]]));
    for (const v of VARIAVEIS) delete process.env[v];
  });

  afterEach(() => {
    for (const v of VARIAVEIS) {
      if (originais[v] === undefined) delete process.env[v];
      else process.env[v] = originais[v];
    }
  });

  function carregarConfigurarSsl(env = {}) {
    Object.assign(process.env, env);
    let mod;
    jest.isolateModules(() => {
      jest.unmock('../services/service.db');
      mod = require('../services/service.db');
    });
    return mod.configurarSsl();
  }

  test('produção exige rejectUnauthorized: true mesmo se DB_SSL_REJECT_UNAUTHORIZED=false', () => {
    expect(
      carregarConfigurarSsl({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://user:pass@ep-cool.neon.tech/db?sslmode=require',
        DB_SSL_REJECT_UNAUTHORIZED: 'false',
      }),
    ).toEqual({ rejectUnauthorized: true });
  });

  test('URL com sslmode=require fora de produção usa rejectUnauthorized: true por padrão', () => {
    expect(
      carregarConfigurarSsl({
        NODE_ENV: 'development',
        DATABASE_URL: 'postgresql://user:pass@ep-cool.neon.tech/db?sslmode=require',
      }),
    ).toEqual({ rejectUnauthorized: true });
  });

  test('permite opt-in DB_SSL_REJECT_UNAUTHORIZED=false apenas fora de produção quando SSL está ativo', () => {
    expect(
      carregarConfigurarSsl({
        NODE_ENV: 'development',
        DATABASE_URL: 'postgresql://user:pass@localhost:5432/db?sslmode=require',
        DB_SSL_REJECT_UNAUTHORIZED: 'false',
      }),
    ).toEqual({ rejectUnauthorized: false });
  });

  test('URL local sem SSL fora de produção desabilita SSL (false)', () => {
    expect(
      carregarConfigurarSsl({
        NODE_ENV: 'development',
        DATABASE_URL: 'postgresql://postgres:postgres@127.0.0.1:5432/saude',
      }),
    ).toBe(false);
  });
});
