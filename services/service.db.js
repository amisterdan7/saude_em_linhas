const { Pool } = require('pg');

// Neon: DATABASE_URL é a URL com pooler; o SSL vem da própria URL (sslmode=require).
// O pool é preguiçoso: nenhuma conexão é aberta na importação, só na primeira query.
// Assim o servidor (e os testes) sobem mesmo sem banco disponível.
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

pool.once('connect', () => {
  console.log('✓ PostgreSQL conectado');
});

// Sem este listener, um erro num cliente ocioso derrubaria o processo.
pool.on('error', err => {
  console.error('✗ Erro no pool do PostgreSQL:', err.message);
});

module.exports = pool;
