require('dotenv').config({ path: ['.env.local', '.env'], quiet: true });

const { Pool } = require('pg');

// Usa a conexão direta (sem pooler) para alterações de schema
const pool = new Pool({
  connectionString: process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL,
});

const schema = `
CREATE TABLE IF NOT EXISTS REGISTROS (
  ID_RELATO           SERIAL PRIMARY KEY,
  CONTEUDO            TEXT NOT NULL,
  ANALISE             VARCHAR(100),
  NIVEL_URGENCIA      INT,
  CRIADO_EM           DATE NOT NULL DEFAULT CURRENT_DATE,
  VERSAO_POLITICA     VARCHAR(20),
  TOKEN_EXCLUSAO_HASH CHAR(64)
);

-- Prazo de guarda (LGPD): o relato fica 6 meses no banco e depois é apagado por
-- npm run limpar-relatos. Só a data, sem horário (minimização). Em bancos que já
-- tinham a tabela, os relatos antigos recebem a data de hoje.
ALTER TABLE REGISTROS ADD COLUMN IF NOT EXISTS CRIADO_EM DATE NOT NULL DEFAULT CURRENT_DATE;
CREATE INDEX IF NOT EXISTS IDX_REGISTROS_CRIADO_EM ON REGISTROS (CRIADO_EM);

-- Prova do consentimento (LGPD, art. 8º, §2º): qual versão da política a pessoa aceitou.
-- O aceite vai junto do envio, então a data dele é CRIADO_EM. NULL = relato anterior à coluna.
ALTER TABLE REGISTROS ADD COLUMN IF NOT EXISTS VERSAO_POLITICA VARCHAR(20);

-- Autoexclusão anônima sem cadastro (LGPD, art. 18, VI): só o hash SHA-256 do código
-- de exclusão fica guardado no banco; o código em claro é retornado uma única vez ao usuário.
ALTER TABLE REGISTROS ADD COLUMN IF NOT EXISTS TOKEN_EXCLUSAO_HASH CHAR(64);
CREATE INDEX IF NOT EXISTS IDX_REGISTROS_TOKEN_EXCLUSAO_HASH ON REGISTROS (TOKEN_EXCLUSAO_HASH);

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
