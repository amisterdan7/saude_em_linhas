const { Pool } = require('pg');

// Neon: DATABASE_URL é a URL com pooler; o SSL vem da própria URL (sslmode=require).
// Por padrão, quando SSL está ativo (produção ou URL com sslmode/ssl=true), a verificação
// de certificado (rejectUnauthorized: true) é obrigatória. Em desenvolvimento local,
// pode ser flexibilizada apenas por opt-in explícito via DB_SSL_REJECT_UNAUTHORIZED=false.
function configurarSsl() {
  const url = process.env.DATABASE_URL || '';
  const emProducao = process.env.NODE_ENV === 'production';
  const urlComSsl = /[?&]sslmode=(?!disable\b)/i.test(url) || /[?&]ssl=true\b/i.test(url);

  if (!emProducao && !urlComSsl) return false;

  const flexibilizar = !emProducao && process.env.DB_SSL_REJECT_UNAUTHORIZED === 'false';
  return { rejectUnauthorized: !flexibilizar };
}

// O pool é preguiçoso: nenhuma conexão é aberta na importação, só na primeira query.
// Assim o servidor (e os testes) sobem mesmo sem banco disponível.
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: configurarSsl(),
});

pool.once('connect', () => {
  console.log('✓ PostgreSQL conectado');
});

// Sem este listener, um erro num cliente ocioso derrubaria o processo.
pool.on('error', err => {
  console.error('✗ Erro no pool do PostgreSQL:', err.message);
});

module.exports = pool;
module.exports.configurarSsl = configurarSsl;
