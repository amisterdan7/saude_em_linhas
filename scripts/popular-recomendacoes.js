#!/usr/bin/env node
// scripts/popular-recomendacoes.js
// Carrega o catálogo de db/catalogo-youtube.js na tabela recursos_apoio (base da IA).
//
//   npm run popular-recomendacoes              grava no banco do .env e gera os embeddings
//   npm run popular-recomendacoes -- --simular mostra o que seria gravado, sem tocar no banco
//
// Pode rodar de novo: apaga só as linhas com origem 'catalogo-youtube' e grava a lista atual.
// Os embeddings são gerados por sincronizarVetoresBanco() (linhas com embedding NULL).

require('dotenv').config({ path: ['.env.local', '.env'], quiet: true });

const { catalogo, paraLinha } = require('../db/catalogo-youtube');

const ORIGEM = 'catalogo-youtube';
const FONTE = 'Equipe Saúde em Linhas (links do YouTube)';
const LICENCA = 'Links para conteúdo público do YouTube';

async function main() {
  const linhas = catalogo.map(paraLinha);

  if (process.argv.includes('--simular')) {
    for (const l of linhas) console.log(`- [${l.categoria}] ${l.titulo}\n    ${l.musica_url}\n    ${l.video_url}`);
    console.log(`\n${linhas.length} itens (simulação: nada foi gravado)`);
    return;
  }

  const pool = require('../services/service.db');
  const { initAndSeed } = require('../db/database');
  const { sincronizarVetoresBanco } = require('../services/service.openai');

  await initAndSeed(); // garante a tabela e as colunas origem/fonte/licenca

  const cliente = await pool.connect();
  try {
    await cliente.query('BEGIN');
    const { rowCount: removidos } = await cliente.query('DELETE FROM recursos_apoio WHERE origem = $1', [ORIGEM]);
    for (const l of linhas) {
      await cliente.query(
        `INSERT INTO recursos_apoio (titulo, categoria, gatilho, conteudo, musica_url, video_url, origem, fonte, licenca)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [l.titulo, l.categoria, l.gatilho, l.conteudo, l.musica_url, l.video_url, ORIGEM, FONTE, LICENCA]
      );
    }
    await cliente.query('COMMIT');
    console.log(`${linhas.length} itens gravados (${removidos} antigos da mesma origem substituídos)`);
  } catch (err) {
    await cliente.query('ROLLBACK');
    throw err;
  } finally {
    cliente.release();
  }

  await sincronizarVetoresBanco();
  const { rows } = await pool.query(
    'SELECT COUNT(*)::int AS total, COUNT(embedding)::int AS com_vetor FROM recursos_apoio WHERE origem = $1',
    [ORIGEM]
  );
  console.log(`Embeddings: ${rows[0].com_vetor}/${rows[0].total}`);
  await pool.end();
}

main().catch(err => {
  console.error('Falha ao popular recomendações:', err.code || err.message);
  process.exit(1);
});
