#!/usr/bin/env node
// scripts/limpar-relatos.js
// Apaga da tabela REGISTROS os relatos guardados há mais de 6 meses (prazo da
// Política de Privacidade). Roda sozinho 1x por dia pelo GitHub Actions
// (.github/workflows/limpar-relatos.yml) e pode ser rodado à mão:
//
//   npm run limpar-relatos               # apaga
//   npm run limpar-relatos -- --simular  # só conta, não apaga nada
//
// O script nunca lê a coluna CONTEUDO: a saída mostra só a quantidade de relatos.
const { parseArgs } = require('util');

const PRAZO_MESES = 6;
// Data calculada pelo próprio banco, no mesmo relógio que preenche CRIADO_EM.
const CONDICAO_VENCIDOS = `CRIADO_EM < CURRENT_DATE - INTERVAL '${PRAZO_MESES} months'`;
// Sem isso, um banco que não responde deixaria o script (e o job agendado) parado.
const TEMPO_LIMITE_CONEXAO_MS = 15000;

async function limparRelatos(pool, { simular = false } = {}) {
  if (simular) {
    const { rows } = await pool.query(
      `SELECT COUNT(*)::int AS total FROM REGISTROS WHERE ${CONDICAO_VENCIDOS}`
    );
    return { quantidade: Number(rows[0].total) || 0, simulado: true };
  }

  const { rowCount } = await pool.query(`DELETE FROM REGISTROS WHERE ${CONDICAO_VENCIDOS}`);
  return { quantidade: rowCount || 0, simulado: false };
}

function lerArgumentos(argv) {
  const { values } = parseArgs({
    args: argv,
    options: { simular: { type: 'boolean', default: false } },
  });
  return values;
}

function criarPool() {
  const { Pool } = require('pg');
  const connectionString = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL não definida. Configure o .env (ou o secret no GitHub).');
  }
  return new Pool({
    connectionString,
    ssl: { rejectUnauthorized: false },
    max: 1,
    connectionTimeoutMillis: TEMPO_LIMITE_CONEXAO_MS,
  });
}

// Devolve o código de saída: 0 se deu certo, 1 se falhou.
async function main(argv = process.argv.slice(2), { pool } = {}) {
  require('dotenv').config({ path: ['.env.local', '.env'], quiet: true });

  let poolProprio = null;
  try {
    const opcoes = lerArgumentos(argv);
    if (!pool) pool = poolProprio = criarPool();

    const r = await limparRelatos(pool, opcoes);
    if (r.simulado) {
      console.log(`[simulação] ${r.quantidade} relato(s) com mais de ${PRAZO_MESES} meses seriam apagados. Nada foi apagado.`);
    } else {
      console.log(`✓ ${r.quantidade} relato(s) com mais de ${PRAZO_MESES} meses apagados.`);
    }
    return 0;
  } catch (err) {
    // Só a mensagem do erro: nunca o objeto inteiro, que pode carregar a query ou parâmetros.
    // (AggregateError de conexão vem com message vazia; aí o code diz o motivo.)
    console.error(`✗ Falha ao limpar relatos: ${err.message || err.code || 'erro desconhecido'}`);
    return 1;
  } finally {
    if (poolProprio) await poolProprio.end().catch(() => {});
  }
}

if (require.main === module) {
  main().then(codigo => {
    process.exitCode = codigo;
  });
}

module.exports = {
  PRAZO_MESES,
  CONDICAO_VENCIDOS,
  limparRelatos,
  lerArgumentos,
  criarPool,
  main,
};
