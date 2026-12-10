jest.mock('../../services/service.db', () => require('../mocks/db'));

let pool;
let metricas;

function carregarServico() {
  jest.resetModules();
  pool = require('../mocks/db');
  pool.resetarDbMock();
  metricas = require('../../services/service.metricas');
}

beforeEach(() => {
  delete process.env.METRICAS_VISITANTES_UNICOS;
  process.env.METRICAS_FUSO = 'America/Sao_Paulo';
  carregarServico();
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
  delete process.env.METRICAS_VISITANTES_UNICOS;
  delete process.env.METRICAS_FUSO;
});

describe('service.metricas', () => {
  test('ignora nomes de evento fora da lista fechada', async () => {
    await metricas.registrarEvento('evento_nao_permitido');

    expect(pool.query).not.toHaveBeenCalled();
  });

  test('converte emoção desconhecida em emocao_outra', async () => {
    await metricas.registrarEvento('emocao_nao_classificada');

    expect(pool.query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO metricas_diarias'),
      ['America/Sao_Paulo', 'emocao_outra']
    );
  });

  test('HMAC varia com o sal e não expõe o IP', () => {
    const ip = '203.0.113.42';
    const hashA = metricas.hashVisitante(ip, 'a'.repeat(64));
    const hashB = metricas.hashVisitante(ip, 'b'.repeat(64));

    expect(hashA).not.toBe(hashB);
    expect(hashA).not.toBe(ip);
    expect(hashA).toMatch(/^[a-f0-9]{64}$/);
  });

  test('envia ao banco somente o hash, nunca o IP', async () => {
    const ip = '203.0.113.43';
    const sal = 'c'.repeat(64);
    pool.query.mockImplementation(async sql => {
      if (/AT TIME ZONE/.test(sql)) return { rows: [{ dia: '2026-12-10' }] };
      if (/SELECT sal/.test(sql)) return { rows: [{ sal }] };
      return { rows: [], rowCount: 1 };
    });

    await metricas.registrarVisitante(ip);

    const parametros = pool.query.mock.calls.flatMap(([, valores]) => valores || []);
    expect(parametros).not.toContain(ip);
    expect(parametros).toContain(metricas.hashVisitante(ip, sal));
  });

  test('apaga sais e hashes de dias anteriores ao carregar um novo sal', async () => {
    let dia = '2026-12-09';
    pool.query.mockImplementation(async sql => {
      if (/AT TIME ZONE/.test(sql)) return { rows: [{ dia }] };
      if (/SELECT sal/.test(sql)) return { rows: [{ sal: dia.endsWith('09') ? 'd'.repeat(64) : 'e'.repeat(64) }] };
      return { rows: [], rowCount: 1 };
    });

    await metricas.registrarVisitante('203.0.113.44');
    dia = '2026-12-10';
    await metricas.registrarVisitante('203.0.113.44');

    const exclusoes = pool.query.mock.calls.filter(([sql]) => /DELETE FROM (visitantes_dia|metricas_sal)/.test(sql));
    expect(exclusoes).toHaveLength(4);
    expect(exclusoes.map(([, parametros]) => parametros[0])).toEqual([
      '2026-12-09',
      '2026-12-09',
      '2026-12-10',
      '2026-12-10',
    ]);
  });

  test('não lança e registra uma única mensagem fixa quando o banco falha', async () => {
    pool.query.mockRejectedValue(new Error('erro que não deve ser registrado'));

    await expect(metricas.registrarEvento('acesso')).resolves.toBeUndefined();
    await expect(metricas.registrarEvento('acesso')).resolves.toBeUndefined();

    expect(console.error).toHaveBeenCalledTimes(1);
    expect(console.error).toHaveBeenCalledWith('[METRICAS] falha ao registrar');
  });

  test('a flag desativa toda escrita de visitantes', async () => {
    process.env.METRICAS_VISITANTES_UNICOS = 'false';

    await metricas.registrarVisitante('203.0.113.45');

    expect(pool.query).not.toHaveBeenCalled();
  });
});
