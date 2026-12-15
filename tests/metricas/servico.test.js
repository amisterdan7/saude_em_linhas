const fs = require('fs');
const path = require('path');

const poolCompartilhado = require('../mocks/db');
let pool;
let metricas;
let diaAtual;
let sais;
let hashesVisitantes;
let totalVisitantesUnicos;

function instalarMockDoBanco() {
  pool.query.mockImplementation(async (sql, parametros = []) => {
    const textoSql = String(sql);
    if (/SELECT .*NOW\(\) AT TIME ZONE \$1.*AS dia/i.test(textoSql)) {
      return { rows: [{ dia: diaAtual }], rowCount: 1 };
    }
    if (/DELETE FROM metricas_sal/i.test(textoSql)) {
      for (const dia of sais.keys()) {
        if (dia < parametros[0]) sais.delete(dia);
      }
      return { rows: [], rowCount: 1 };
    }
    if (/DELETE FROM visitantes_dia/i.test(textoSql)) {
      for (const chave of hashesVisitantes) {
        if (chave.slice(0, 10) < parametros[0]) hashesVisitantes.delete(chave);
      }
      return { rows: [], rowCount: 1 };
    }
    if (/INSERT INTO metricas_sal/i.test(textoSql)) {
      if (!sais.has(parametros[0])) sais.set(parametros[0], parametros[1]);
      return { rows: [], rowCount: 1 };
    }
    if (/SELECT RTRIM\(sal\) AS sal FROM metricas_sal/i.test(textoSql)) {
      const sal = sais.get(parametros[0]);
      return { rows: sal ? [{ sal }] : [], rowCount: sal ? 1 : 0 };
    }
    if (/WITH inserido AS/i.test(textoSql)) {
      const chave = `${parametros[0]}:${parametros[1]}`;
      if (!hashesVisitantes.has(chave)) {
        hashesVisitantes.add(chave);
        totalVisitantesUnicos += 1;
      }
      return { rows: [], rowCount: 1 };
    }
    if (/INSERT INTO metricas_diarias/i.test(textoSql)) {
      return { rows: [], rowCount: 1 };
    }
    return { rows: [], rowCount: 0 };
  });
}

function carregarSegundaInstancia() {
  let instancia;
  jest.isolateModules(() => {
    jest.doMock('../../services/service.db', () => poolCompartilhado);
    instancia = require('../../services/service.metricas');
  });
  return instancia;
}

beforeEach(() => {
  delete process.env.METRICAS_VISITANTES_UNICOS;
  process.env.METRICAS_FUSO = 'America/Sao_Paulo';
  jest.resetModules();
  pool = poolCompartilhado;
  pool.resetarDbMock();
  jest.doMock('../../services/service.db', () => poolCompartilhado);
  metricas = require('../../services/service.metricas');
  diaAtual = '2026-12-10';
  sais = new Map();
  hashesVisitantes = new Set();
  totalVisitantesUnicos = 0;
  instalarMockDoBanco();
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
  delete process.env.METRICAS_VISITANTES_UNICOS;
  delete process.env.METRICAS_FUSO;
});

describe('service.metricas', () => {
  test('migration cria as tabelas idempotentes e só permite coluna sal em metricas_sal', () => {
    const migration = fs.readFileSync(path.join(__dirname, '../../db/migrate.js'), 'utf8');
    const tabelas = [...migration.matchAll(
      /CREATE TABLE IF NOT EXISTS (\w+)\s*\(([\s\S]*?)\);/g
    )].filter(([, nome]) =>
      ['metricas_diarias', 'visitantes_dia', 'metricas_sal'].includes(nome)
    );
    const schema = tabelas.map(([, nome, corpo]) => `${nome}\n${corpo}`).join('\n');
    const camposPrivados = /\b(?:ip|user_agent|navegador|conteudo|texto)\b/i;
    const colunasSal = tabelas.flatMap(([, nome, corpo]) =>
      [...corpo.matchAll(/^\s*sal\s+/gim)].map(() => nome)
    );
    const tabelaSal = tabelas.find(([, nome]) => nome === 'metricas_sal');

    expect(tabelas).toHaveLength(3);
    expect(migration).toMatch(/CREATE TABLE IF NOT EXISTS metricas_sal/i);
    expect(camposPrivados.test(schema)).toBe(false);
    expect(colunasSal).toHaveLength(1);
    expect(colunasSal[0]).toBe('metricas_sal');
    expect(tabelaSal?.[2]).toMatch(/^\s*sal CHAR\(64\) NOT NULL/im);
  });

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

  test('HMAC usa somente o IP normalizado (::ffff: → IPv4) e o sal, produzindo hash hexadecimal', () => {
    const ip = '203.0.113.42';
    const salA = 'a'.repeat(64);
    const hashA = metricas.hashVisitante(ip, salA);
    const hashMapeado = metricas.hashVisitante(`::ffff:${ip}`, salA);
    const hashB = metricas.hashVisitante(ip, 'b'.repeat(64));

    expect(hashA).toBe(hashMapeado);
    expect(hashA !== hashB).toBe(true);
    expect(/^[a-f0-9]{64}$/.test(hashA)).toBe(true);
    expect(hashA === ip).toBe(false);
  });

  test('IPv4 e IPv4 mapeado em IPv6 (::ffff:) contam como um único visitante', async () => {
    await metricas.registrarVisitante('203.0.113.49');
    await metricas.registrarVisitante('::ffff:203.0.113.49');

    const hashes = pool.query.mock.calls
      .filter(([sql]) => /INSERT INTO visitantes_dia/i.test(sql))
      .map(([, valores]) => valores[1]);

    expect(hashes).toHaveLength(2);
    expect(new Set(hashes).size).toBe(1);
    expect(totalVisitantesUnicos).toBe(1);
  });

  test('armazena o sal do dia e envia ao banco somente data e hashes', async () => {
    const ip = '203.0.113.43';
    await metricas.registrarVisitante(ip);

    const parametros = pool.query.mock.calls.map(([, valores]) => valores || []).flat();
    const insercaoSal = pool.query.mock.calls.find(([sql]) => /INSERT INTO metricas_sal/i.test(sql));
    const insercaoVisitante = pool.query.mock.calls.find(([sql]) => /INSERT INTO visitantes_dia/i.test(sql));
    const parametrosSemIp = pool.query.mock.calls.every(([, valores]) =>
      !(valores || []).includes(ip)
    );

    expect(parametrosSemIp).toBe(true);
    expect(parametros.includes(ip)).toBe(false);
    expect(/^[a-f0-9]{64}$/.test(insercaoSal[1][1])).toBe(true);
    expect(/^[a-f0-9]{64}$/.test(insercaoVisitante[1][1])).toBe(true);
    expect(pool.query.mock.calls.some(([sql]) => /SELECT RTRIM\(sal\) AS sal/i.test(sql))).toBe(true);
  });

  test('duas instâncias com o mesmo banco compartilham o sal e contam um visitante', async () => {
    const segundaInstancia = carregarSegundaInstancia();
    const ip = '203.0.113.44';

    await Promise.all([
      metricas.registrarVisitante(ip),
      segundaInstancia.registrarVisitante(ip),
    ]);

    const hashes = pool.query.mock.calls
      .filter(([sql]) => /INSERT INTO visitantes_dia/i.test(sql))
      .map(([, valores]) => valores[1]);

    expect(hashes).toHaveLength(2);
    expect(new Set(hashes).size).toBe(1);
    expect(totalVisitantesUnicos).toBe(1);
  });

  test('a virada do dia apaga sais e hashes anteriores e mantém o dia atual', async () => {
    await metricas.registrarVisitante('203.0.113.45');
    diaAtual = '2026-12-11';
    await metricas.registrarVisitante('203.0.113.45');

    const diasComSal = [...sais.keys()];
    const diasComHash = [...hashesVisitantes].map(chave => chave.slice(0, 10));
    const diasRemovidosDosSais = pool.query.mock.calls
      .filter(([sql]) => /DELETE FROM metricas_sal/i.test(sql))
      .map(([, valores]) => valores[0]);
    const diasRemovidosDosHashes = pool.query.mock.calls
      .filter(([sql]) => /DELETE FROM visitantes_dia/i.test(sql))
      .map(([, valores]) => valores[0]);

    expect(diasComSal).toHaveLength(1);
    expect(diasComSal[0]).toBe('2026-12-11');
    expect(diasComHash).toHaveLength(1);
    expect(diasComHash[0]).toBe('2026-12-11');
    expect(diasRemovidosDosSais).toEqual(['2026-12-10', '2026-12-11']);
    expect(diasRemovidosDosHashes).toEqual(['2026-12-10', '2026-12-11']);
  });

  test('usa um único sal para acessos simultâneos no mesmo processo e dia', async () => {
    await Promise.all(
      Array.from({ length: 5 }, () =>
        metricas.registrarVisitante('203.0.113.46')
      )
    );

    const insercoesSal = pool.query.mock.calls.filter(([sql]) => /INSERT INTO metricas_sal/i.test(sql));
    const insercoesVisitante = pool.query.mock.calls.filter(([sql]) => /INSERT INTO visitantes_dia/i.test(sql));
    const exclusoesSal = pool.query.mock.calls.filter(([sql]) => /DELETE FROM metricas_sal/i.test(sql));

    expect(insercoesSal).toHaveLength(1);
    expect(insercoesVisitante).toHaveLength(5);
    expect(exclusoesSal).toHaveLength(1);
    expect(new Set(insercoesVisitante.map(([, valores]) => valores[1])).size).toBe(1);
  });

  test('não lança e registra uma única mensagem fixa quando o banco falha', async () => {
    pool.query.mockRejectedValue(new Error('erro que não deve ser registrado'));

    await expect(metricas.registrarEvento('acesso')).resolves.toBeUndefined();
    await expect(metricas.registrarEvento('acesso')).resolves.toBeUndefined();

    expect(console.error).toHaveBeenCalledTimes(1);
    expect(console.error).toHaveBeenCalledWith('[METRICAS] falha ao registrar');
  });

  test('a flag desativa toda escrita de visitantes e sais', async () => {
    process.env.METRICAS_VISITANTES_UNICOS = 'false';

    await metricas.registrarVisitante('203.0.113.47');

    expect(pool.query).not.toHaveBeenCalled();
  });
});
