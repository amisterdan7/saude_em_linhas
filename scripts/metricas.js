require('dotenv').config({ path: ['.env.local', '.env'], quiet: true });

const { Pool } = require('pg');

const EMOCOES = ['crise', 'burnout', 'ansiedade', 'estresse', 'tristeza', 'geral', 'outra'];
const EVENTOS = [
  'acesso',
  'visitante_unico',
  'relato_enviado',
  'audio_usado',
  'falha_ia',
  'urgencia_1',
  'urgencia_2',
  'urgencia_3',
  ...EMOCOES.map(emocao => `emocao_${emocao}`),
];
const EVENTOS_SUPRIMIDOS = new Set([
  'urgencia_1',
  'urgencia_2',
  'urgencia_3',
  ...EMOCOES.map(emocao => `emocao_${emocao}`),
]);
const COLUNAS = [
  ['dia', 'dia'],
  ['acesso', 'acessos'],
  ['visitante_unico', 'visitantes_unicos_aproximados'],
  ['relato_enviado', 'relatos_enviados'],
  ['audio_usado', 'audio_usado'],
  ['taxa_envio', 'taxa_envio'],
  ['falha_ia', 'falhas_ia'],
  ['urgencia_1', 'urgencia_1'],
  ['urgencia_2', 'urgencia_2'],
  ['urgencia_3', 'urgencia_3'],
  ...EMOCOES.map(emocao => [`emocao_${emocao}`, `emocao_${emocao}`]),
];
const CONSULTA = `
WITH intervalo AS (
  SELECT (NOW() AT TIME ZONE $1)::date AS hoje
),
dias AS (
  SELECT generate_series(
    (hoje - ($2::integer - 1))::timestamp,
    hoje::timestamp,
    INTERVAL '1 day'
  )::date AS dia
  FROM intervalo
)
SELECT TO_CHAR(dias.dia, 'YYYY-MM-DD') AS dia, metricas_diarias.evento, metricas_diarias.total
FROM dias
LEFT JOIN metricas_diarias ON metricas_diarias.dia = dias.dia
ORDER BY dias.dia, metricas_diarias.evento`;

class ArgumentoInvalido extends Error {}

function parseArgs(args) {
  const opcoes = { dias: 30, csv: false, exato: false };
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--csv') {
      opcoes.csv = true;
    } else if (args[i] === '--exato') {
      opcoes.exato = true;
    } else if (args[i] === '--dias') {
      const valor = args[i + 1];
      if (!/^[1-9]\d*$/.test(valor || '') || !Number.isSafeInteger(Number(valor))) {
        throw new ArgumentoInvalido('Uso: npm run metricas -- [--dias N] [--csv] [--exato]');
      }
      opcoes.dias = Number(valor);
      i += 1;
    } else {
      throw new ArgumentoInvalido('Uso: npm run metricas -- [--dias N] [--csv] [--exato]');
    }
  }
  return opcoes;
}

function diaComoTexto(dia) {
  if (dia instanceof Date) {
    return `${dia.getFullYear()}-${String(dia.getMonth() + 1).padStart(2, '0')}-${String(dia.getDate()).padStart(2, '0')}`;
  }
  return String(dia).slice(0, 10);
}

function criarContagens() {
  return Object.fromEntries(EVENTOS.map(evento => [evento, 0]));
}

function agregar(rows) {
  const porDia = new Map();
  for (const row of rows) {
    const dia = diaComoTexto(row.dia);
    if (!porDia.has(dia)) porDia.set(dia, { dia, contagens: criarContagens() });
    if (EVENTOS.includes(row.evento)) {
      porDia.get(dia).contagens[row.evento] += Number(row.total) || 0;
    }
  }

  const dias = [...porDia.values()].sort((a, b) => a.dia.localeCompare(b.dia));
  const totais = { dia: 'TOTAL', contagens: criarContagens() };
  for (const linha of dias) {
    for (const evento of EVENTOS) {
      totais.contagens[evento] += linha.contagens[evento];
    }
  }
  return { dias, totais };
}

function valoresDaLinha(linha, exato) {
  const valores = [];
  for (const [chave] of COLUNAS) {
    if (chave === 'dia') {
      valores.push(linha.dia);
    } else if (chave === 'taxa_envio') {
      const visitantes = linha.contagens.visitante_unico;
      valores.push(visitantes === 0
        ? 'n/d'
        : `${((linha.contagens.relato_enviado / visitantes) * 100).toFixed(1)}%`);
    } else {
      const total = linha.contagens[chave];
      valores.push(!exato && EVENTOS_SUPRIMIDOS.has(chave) && total < 5 ? '<5' : String(total));
    }
  }
  return valores;
}

function escaparCsv(valor) {
  const texto = String(valor);
  return /[",\r\n]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
}

function formatarCsv(resumo, exato) {
  const linhas = [COLUNAS.map(([, rotulo]) => escaparCsv(rotulo)).join(',')];
  for (const linha of [...resumo.dias, resumo.totais]) {
    linhas.push(valoresDaLinha(linha, exato).map(escaparCsv).join(','));
  }
  return linhas.join('\n');
}

function formatarTabela(resumo, exato) {
  const linhas = [COLUNAS.map(([, rotulo]) => rotulo).join(' | ')];
  for (const linha of [...resumo.dias, resumo.totais]) {
    linhas.push(valoresDaLinha(linha, exato).join(' | '));
  }
  return linhas.join('\n');
}

async function main(args = process.argv.slice(2), io = {}) {
  const stdout = io.stdout || process.stdout;
  const stderr = io.stderr || process.stderr;
  let pool;
  let status = 0;

  try {
    const opcoes = parseArgs(args);
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: { rejectUnauthorized: false },
    });
    const fuso = process.env.METRICAS_FUSO || 'America/Sao_Paulo';
    const resultado = await pool.query(CONSULTA, [fuso, opcoes.dias]);
    const resumo = agregar(resultado.rows);
    const saida = opcoes.csv
      ? formatarCsv(resumo, opcoes.exato)
      : formatarTabela(resumo, opcoes.exato);
    stdout.write(`${saida}\n`);
  } catch (erro) {
    status = 1;
    if (erro instanceof ArgumentoInvalido) {
      stderr.write(`${erro.message}\n`);
    } else if (erro?.code === '42P01') {
      stderr.write('Tabelas de métricas ausentes. Execute npm run db:migrate no banco antes de usar este comando.\n');
    } else {
      stderr.write('Falha ao consultar métricas. Verifique a conexão e se as tabelas foram migradas.\n');
    }
  } finally {
    if (pool) {
      try {
        await pool.end();
      } catch {
        stderr.write('Falha ao encerrar a conexão do banco após a consulta.\n');
        status = 1;
      }
    }
  }
  return status;
}

if (require.main === module) {
  main().then(status => {
    process.exitCode = status;
  }).catch(() => {
    process.stderr.write('Falha ao consultar métricas.\n');
    process.exitCode = 1;
  });
}

module.exports = {
  main,
  parseArgs,
  agregar,
  formatarCsv,
  formatarTabela,
};
