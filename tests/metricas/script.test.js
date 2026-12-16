const mockPool = {
  query: jest.fn(),
  end: jest.fn(),
};

jest.mock('dotenv', () => ({ config: jest.fn() }));
jest.mock('pg', () => ({
  Pool: jest.fn(() => mockPool),
}));

const { Pool } = require('pg');
const { main } = require('../../scripts/metricas');

function criarIo() {
  return {
    stdout: { write: jest.fn() },
    stderr: { write: jest.fn() },
  };
}

function linhasDeMetricas() {
  return [
    { dia: '2026-12-09', evento: 'acesso', total: 8 },
    { dia: '2026-12-09', evento: 'relato_enviado', total: 2 },
    { dia: '2026-12-09', evento: 'urgencia_1', total: 4 },
    { dia: '2026-12-09', evento: 'emocao_ansiedade', total: 3 },
    { dia: '2026-12-10', evento: 'visitante_unico', total: 10 },
    { dia: '2026-12-10', evento: 'relato_enviado', total: 5 },
    { dia: '2026-12-10', evento: 'audio_usado', total: 2 },
    { dia: '2026-12-10', evento: 'falha_ia', total: 1 },
    { dia: '2026-12-10', evento: 'urgencia_1', total: 5 },
    { dia: '2026-12-10', evento: 'emocao_ansiedade', total: 5 },
  ];
}

beforeEach(() => {
  jest.clearAllMocks();
  mockPool.query.mockResolvedValue({ rows: linhasDeMetricas() });
  mockPool.end.mockResolvedValue(undefined);
});

describe('script de relatório de métricas', () => {
  test('valida --dias antes de criar a conexão', async () => {
    const io = criarIo();

    const status = await main(['--dias', '0'], io);

    expect(status).toBe(1);
    expect(io.stderr.write).toHaveBeenCalledWith(expect.stringContaining('Uso:'));
    expect(Pool).not.toHaveBeenCalled();
  });

  test('gera tabela diária, total, taxa e supressão de contagens pequenas', async () => {
    const io = criarIo();

    const status = await main(['--dias', '2'], io);

    const saida = io.stdout.write.mock.calls[0][0];
    expect(status).toBe(0);
    expect(mockPool.query).toHaveBeenCalledWith(
      expect.stringContaining('generate_series'),
      [expect.any(String), 2]
    );
    expect(mockPool.query.mock.calls[0][0]).toMatch(/^\s*WITH/i);
    expect(mockPool.query.mock.calls[0][0]).not.toMatch(/\b(?:INSERT|UPDATE|DELETE|DROP)\b/i);
    expect(saida).toContain('2026-12-09');
    expect(saida).toContain('2026-12-10');
    expect(saida).toContain('TOTAL');
    expect(saida).toContain('n/d');
    expect(saida).toContain('50.0%');
    expect(saida).toContain('70.0%');
    expect(saida).toContain('<5');
    expect(mockPool.end).toHaveBeenCalledTimes(1);
  });

  test('gera CSV e mantém a supressão também nesse formato', async () => {
    const io = criarIo();

    const status = await main(['--dias', '2', '--csv'], io);

    expect(status).toBe(0);
    expect(io.stdout.write.mock.calls[0][0]).toContain('dia,acessos,visitantes_unicos_aproximados');
    expect(io.stdout.write.mock.calls[0][0]).toContain('<5');
    expect(mockPool.end).toHaveBeenCalledTimes(1);
  });

  test('--exato mostra contagens pequenas', async () => {
    const io = criarIo();

    const status = await main(['--dias', '2', '--exato'], io);

    const saida = io.stdout.write.mock.calls[0][0];
    expect(status).toBe(0);
    expect(saida).not.toContain('<5');
    expect(saida).toContain('urgencia_1');
    expect(mockPool.end).toHaveBeenCalledTimes(1);
  });

  test('informa tabelas ausentes sem expor o erro e encerra a conexão', async () => {
    const io = criarIo();
    mockPool.query.mockRejectedValue(Object.assign(
      new Error('senha privada na mensagem de erro'),
      { code: '42P01' }
    ));

    const status = await main([], io);

    expect(status).toBe(1);
    expect(io.stderr.write.mock.calls[0][0]).toContain('Tabelas de métricas ausentes');
    expect(io.stderr.write.mock.calls[0][0]).not.toContain('senha privada');
    expect(mockPool.end).toHaveBeenCalledTimes(1);
  });

  test('sinaliza falha ao encerrar o pool', async () => {
    const io = criarIo();
    mockPool.end.mockRejectedValue(new Error('erro privado ao fechar'));

    const status = await main([], io);

    expect(status).toBe(1);
    expect(io.stderr.write.mock.calls[0][0]).toContain('Falha ao encerrar');
    expect(io.stderr.write.mock.calls[0][0]).not.toContain('erro privado');
  });

  test('não expõe mensagem de erro de conexão', async () => {
    const io = criarIo();
    mockPool.query.mockRejectedValue(new Error('postgres://usuario:senha@host/banco'));

    const status = await main([], io);

    expect(status).toBe(1);
    expect(io.stderr.write.mock.calls[0][0]).toContain('Falha ao consultar métricas');
    expect(io.stderr.write.mock.calls[0][0]).not.toContain('postgres://');
    expect(mockPool.end).toHaveBeenCalledTimes(1);
  });

  test('formata corretamente dia vindo como Date ou texto ISO', async () => {
    const io = criarIo();
    mockPool.query.mockResolvedValueOnce({
      rows: [{ dia: new Date(2026, 11, 15), evento: 'acesso', total: 3 }],
    });

    const status = await main(['--dias', '1'], io);
    expect(status).toBe(0);
    expect(io.stdout.write.mock.calls[0][0]).toContain('2026-12-15');
    expect(mockPool.end).toHaveBeenCalledTimes(1);
  });
});
