require('dotenv').config({ path: ['.env.local', '.env'], quiet: true });

const { Pool } = require('pg');

// Usa a conexão direta (sem pooler) para alterações de schema
const pool = new Pool({
  connectionString: process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL,
});

const schema = `
CREATE TABLE IF NOT EXISTS REGISTROS (
  ID_RELATO      SERIAL PRIMARY KEY,
  CONTEUDO       TEXT NOT NULL,
  ANALISE        VARCHAR(100),
  NIVEL_URGENCIA INT
);

CREATE TABLE IF NOT EXISTS EMOCAO (
  ID_EMOCAO   SERIAL PRIMARY KEY,
  NOME_EMOCAO VARCHAR(100) NOT NULL,
  CATEGORIA   VARCHAR(20),
  NIVEL_RISCO VARCHAR(10)
);

CREATE TABLE IF NOT EXISTS metricas_diarias (
  dia DATE NOT NULL,
  evento VARCHAR(40) NOT NULL,
  total INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (dia, evento)
);

CREATE TABLE IF NOT EXISTS visitantes_dia (
  dia DATE NOT NULL,
  hash CHAR(64) NOT NULL,
  PRIMARY KEY (dia, hash)
);

CREATE TABLE IF NOT EXISTS metricas_sal (
  dia DATE PRIMARY KEY,
  sal CHAR(64) NOT NULL
);
`;

pool.query(schema)
  .then(() => console.log('✓ Schema aplicado'))
  .catch(err => {
    console.error('✗ Falha ao aplicar schema:', err.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
