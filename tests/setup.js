// Executado antes de cada arquivo de teste (ver "jest.setupFiles" no package.json).
// Carrega variáveis fictícias de .env.test (override: true) para garantir que nenhum
// teste use credenciais reais do ambiente ou do .env local: o dotenv do app.js não
// sobrescreve variáveis já definidas em process.env.
const path = require('path');

require('dotenv').config({
  path: path.join(__dirname, '..', '.env.test'),
  override: true,
  quiet: true,
});
