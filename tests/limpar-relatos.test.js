const {
  PRAZO_MESES,
  CONDICAO_VENCIDOS,
  limparRelatos,
  lerArgumentos,
  main,
} = require('../scripts/limpar-relatos');

// Data no formato YYYY-MM-DD, "meses" antes de hoje (± dias), em UTC como o Neon.
function dataRelativa({ meses = 0, dias = 0 }) {
  const d = new Date();
  d.setUTCDate(1); // evita o estouro de fim de mês (31/08 - 6 meses)
  const diaOriginal = new Date().getUTCDate();
  d.setUTCMonth(d.getUTCMonth() - meses);
  const ultimoDia = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(diaOriginal, ultimoDia));
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

// Banco falso com a tabela REGISTROS em memória. Entende só as duas queries do script
// e aplica o mesmo corte que o Postgres faz com CURRENT_DATE - INTERVAL '6 months'.
function criarBancoFalso(relatos) {
  const tabela = relatos.map(r => ({ ...r }));
  const limite = dataRelativa({ meses: PRAZO_MESES });
  const vencido = r => r.criado_em < limite;

  const pool = {
    tabela,
    query: jest.fn(async sql => {
      if (!String(sql).includes(CONDICAO_VENCIDOS)) throw new Error(`Query inesperada: ${sql}`);
      if (/^\s*SELECT COUNT\(\*\)/i.test(sql)) {
        return { rows: [{ total: tabela.filter(vencido).length }], rowCount: 1 };
      }
      if (/^\s*DELETE FROM REGISTROS/i.test(sql)) {
        const antes = tabela.length;
        for (let i = tabela.length - 1; i >= 0; i--) if (vencido(tabela[i])) tabela.splice(i, 1);
        return { rows: [], rowCount: antes - tabela.length };
      }
      throw new Error(`Query inesperada: ${sql}`);
    }),
  };
  return pool;
}

const RELATOS = [
  { id_relato: 1, conteudo: 'SEGREDO-ANTIGO estou muito triste', criado_em: dataRelativa({ meses: 7 }) },
  { id_relato: 2, conteudo: 'SEGREDO-LIMITE passou um dia do prazo', criado_em: dataRelativa({ meses: 6, dias: -1 }) },
  { id_relato: 3, conteudo: 'SEGREDO-EXATO completou 6 meses hoje', criado_em: dataRelativa({ meses: 6 }) },
  { id_relato: 4, conteudo: 'SEGREDO-RECENTE escrevi ontem', criado_em: dataRelativa({ dias: -1 }) },
];

let logs;

beforeEach(() => {
  logs = [];
  const capturar = (...args) => logs.push(args.join(' '));
  jest.spyOn(console, 'log').mockImplementation(capturar);
  jest.spyOn(console, 'error').mockImplementation(capturar);
  jest.spyOn(console, 'warn').mockImplementation(capturar);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('limparRelatos', () => {
  test('relato com mais de 6 meses → apagado; com 6 meses ou menos → mantido', async () => {
    const pool = criarBancoFalso(RELATOS);

    const r = await limparRelatos(pool);

    expect(r).toEqual({ quantidade: 2, simulado: false });
    expect(pool.tabela.map(x => x.id_relato)).toEqual([3, 4]);
  });

  test('--simular → só conta, nenhum DELETE executado', async () => {
    const pool = criarBancoFalso(RELATOS);

    const r = await limparRelatos(pool, { simular: true });

    expect(r).toEqual({ quantidade: 2, simulado: true });
    expect(pool.tabela).toHaveLength(4);
    for (const [sql] of pool.query.mock.calls) expect(sql).not.toMatch(/DELETE/i);
  });

  test('nenhuma query lê o conteúdo dos relatos', async () => {
    const pool = criarBancoFalso(RELATOS);

    await limparRelatos(pool, { simular: true });
    await limparRelatos(pool);

    for (const [sql] of pool.query.mock.calls) {
      expect(sql).not.toMatch(/CONTEUDO|RETURNING|SELECT \*/i);
    }
  });

  test('o corte usa a data do banco e o prazo de 6 meses', () => {
    expect(PRAZO_MESES).toBe(6);
    expect(CONDICAO_VENCIDOS).toBe("CRIADO_EM < CURRENT_DATE - INTERVAL '6 months'");
  });
});

describe('main (npm run limpar-relatos)', () => {
  test('apaga e mostra só a quantidade, nunca o conteúdo', async () => {
    const pool = criarBancoFalso(RELATOS);

    const codigo = await main([], { pool });

    expect(codigo).toBe(0);
    expect(logs).toEqual(['✓ 2 relato(s) com mais de 6 meses apagados.']);
    expect(logs.join('\n')).not.toMatch(/SEGREDO/);
  });

  test('--simular mostra quantos seriam apagados e não apaga', async () => {
    const pool = criarBancoFalso(RELATOS);

    const codigo = await main(['--simular'], { pool });

    expect(codigo).toBe(0);
    expect(pool.tabela).toHaveLength(4);
    expect(logs).toEqual(['[simulação] 2 relato(s) com mais de 6 meses seriam apagados. Nada foi apagado.']);
  });

  test('opção desconhecida → erro claro e código 1', async () => {
    const pool = criarBancoFalso(RELATOS);

    const codigo = await main(['--apagar-tudo'], { pool });

    expect(codigo).toBe(1);
    expect(pool.query).not.toHaveBeenCalled();
    expect(logs.join('\n')).toMatch(/^✗ Falha ao limpar relatos: .*--apagar-tudo/);
  });

  test('erro do banco não vaza o conteúdo dos relatos na saída', async () => {
    const pool = { query: jest.fn().mockRejectedValue(new Error('relation "registros" does not exist')) };

    const codigo = await main([], { pool });

    expect(codigo).toBe(1);
    expect(logs).toEqual(['✗ Falha ao limpar relatos: relation "registros" does not exist']);
  });

  test('banco fora do ar (pool real, porta recusada) → erro claro e código 1, sem travar', async () => {
    // Sem pool injetado: usa o pg de verdade com a DATABASE_URL falsa do .env.test (porta 1).
    const codigo = await main([]);

    expect(codigo).toBe(1);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatch(/^✗ Falha ao limpar relatos: .*ECONNREFUSED/);
  }, 20000);
});

describe('lerArgumentos', () => {
  test('sem opções → apaga de verdade', () => {
    expect(lerArgumentos([])).toEqual({ simular: false });
  });

  test('--simular', () => {
    expect(lerArgumentos(['--simular'])).toEqual({ simular: true });
  });
});
