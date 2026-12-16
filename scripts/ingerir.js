#!/usr/bin/env node
// scripts/ingerir.js
// Carrega material de referência da IA na tabela recursos_apoio pelo terminal.
//
//   npm run ingerir -- static/data.md --categoria "Protocolos" --fonte "Equipe Saúde em Linhas" --licenca "Própria"
//   npm run ingerir -- static/data.md --simular
//
// Áudio e vídeo são convertidos em partes pelo ffmpeg e transcritos antes de virar trechos.
// Cada arquivo vira trechos (por título "##" ou, sem títulos, por tamanho), cada trecho
// ganha um embedding e é gravado com o nome do arquivo na coluna origem. Reprocessar o
// mesmo arquivo substitui os trechos antigos dele.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { parseArgs, promisify } = require('util');

const TAMANHO_TRECHO = 800;
const SOBREPOSICAO = 150;
// Seções com mais que isso são divididas por tamanho, para não estourar o limite do embedding.
const TAMANHO_MAXIMO_SECAO = 4000;
const LOTE_EMBEDDINGS = 100;
const CATEGORIA_PADRAO = 'Base de referência';
// O modelo de transcrição devolve no máximo 2.000 tokens por chamada: um áudio longo voltaria
// com o texto cortado, sem erro. Cada parte de 5 minutos fica com ~2 MB (o limite é 25 MB).
const SEGUNDOS_POR_PARTE = 300;
// Sobra do corte com menos de ~0,5 s: não tem fala, e a API recusa áudio curto demais.
const TAMANHO_MINIMO_PARTE = 3000;

const EXTENSOES = {
  texto: ['.md', '.txt'],
  audio: ['.mp3', '.m4a', '.wav', '.webm', '.ogg'],
  video: ['.mp4', '.mov'],
};

function tipoDoArquivo(caminho) {
  const ext = path.extname(caminho).toLowerCase();
  for (const [tipo, lista] of Object.entries(EXTENSOES)) {
    if (lista.includes(ext)) return tipo;
  }
  const aceitas = Object.values(EXTENSOES).flat().join(', ');
  throw new Error(`Tipo de arquivo não suportado: "${ext || '(sem extensão)'}". Use um destes: ${aceitas}.`);
}

// Divide um texto em pedaços de ~tamanho caracteres que se sobrepõem, sem cortar palavras.
function dividirPorTamanho(texto, tamanho = TAMANHO_TRECHO, sobreposicao = SOBREPOSICAO) {
  const trechos = [];
  let inicio = 0;

  while (inicio < texto.length) {
    let fim = Math.min(inicio + tamanho, texto.length);

    if (fim < texto.length) {
      // Recua até o último espaço, desde que não encolha o trecho para menos da metade.
      const espaco = texto.lastIndexOf(' ', fim);
      const quebra = Math.max(espaco, texto.lastIndexOf('\n', fim));
      if (quebra > inicio + tamanho / 2) fim = quebra;
    }

    const trecho = texto.slice(inicio, fim).trim();
    if (trecho) trechos.push(trecho);
    if (fim >= texto.length) break;

    // O próximo trecho começa "sobreposicao" caracteres antes, no início de uma palavra.
    let proximo = Math.max(fim - sobreposicao, inicio + 1);
    const inicioPalavra = texto.slice(proximo).search(/\s\S/);
    if (inicioPalavra !== -1 && proximo + inicioPalavra + 1 < fim) proximo += inicioPalavra + 1;
    inicio = proximo;
  }

  return trechos;
}

// Devolve [{ titulo, conteudo }]. titulo é null quando o texto não tem títulos "##".
function dividirEmTrechos(texto) {
  const normalizado = String(texto).replace(/\r\n?/g, '\n').trim();
  if (!normalizado) return [];

  if (!/^##\s/m.test(normalizado)) {
    return dividirPorTamanho(normalizado).map(conteudo => ({ titulo: null, conteudo }));
  }

  const trechos = [];
  for (const secao of normalizado.split(/(?=^##\s)/m).map(s => s.trim()).filter(Boolean)) {
    const [primeiraLinha, ...resto] = secao.split('\n');
    const temTitulo = /^#+\s/.test(primeiraLinha);
    // Seção que é só um título (como o "# Nome do documento" do topo) não tem o que buscar.
    if (temTitulo && !resto.join('\n').trim()) continue;

    const titulo = temTitulo ? primeiraLinha.replace(/^#+\s*/, '').trim() : null;

    if (secao.length <= TAMANHO_MAXIMO_SECAO) {
      trechos.push({ titulo, conteudo: secao });
    } else {
      const partes = dividirPorTamanho(secao);
      partes.forEach((conteudo, i) => {
        trechos.push({ titulo: titulo && `${titulo} (parte ${i + 1}/${partes.length})`, conteudo });
      });
    }
  }
  return trechos;
}

// Extrai o som de um áudio ou vídeo e grava na pasta em partes .mp3. Devolve os caminhos, em ordem.
async function dividirEmPartes(caminho, pasta) {
  const ffmpeg = require('ffmpeg-static');
  try {
    await promisify(execFile)(ffmpeg, [
      '-nostdin', '-v', 'error', '-i', caminho,
      '-map', '0:a:0', '-ac', '1', '-ar', '16000', '-b:a', '48k',
      '-f', 'segment', '-segment_time', String(SEGUNDOS_POR_PARTE),
      path.join(pasta, 'parte%04d.mp3'),
    ]);
  } catch (err) {
    if (!ffmpeg || err.code === 'ENOENT') {
      throw new Error('ffmpeg não encontrado. Rode "npm install" de novo ou "npm rebuild ffmpeg-static".');
    }
    if (/matches no streams/.test(err.stderr)) throw new Error(`${path.basename(caminho)} não tem som.`);
    throw new Error(`Não foi possível ler ${path.basename(caminho)}: o arquivo parece corrompido.`);
  }

  const partes = fs.readdirSync(pasta).sort()
    .map(nome => path.join(pasta, nome))
    .filter(parte => fs.statSync(parte).size >= TAMANHO_MINIMO_PARTE);
  if (partes.length === 0) throw new Error(`O som de ${path.basename(caminho)} é curto demais.`);
  return partes;
}

// Chama usar(partes) e apaga os arquivos temporários no fim, mesmo com erro
async function comPartes(caminho, usar) {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'ingerir-partes-'));
  try {
    return await usar(await dividirEmPartes(caminho, pasta));
  } finally {
    fs.rmSync(pasta, { recursive: true, force: true });
  }
}

async function transcreverPartes(partes) {
  const { transcrever } = require('../services/service.transcricao');
  const textos = [];
  for (const [i, parte] of partes.entries()) {
    console.log(`Transcrevendo parte ${i + 1} de ${partes.length}...`);
    textos.push(await transcrever(fs.readFileSync(parte), path.basename(parte), 'audio/mpeg'));
  }
  return textos.join('\n');
}

async function gerarEmbeddingsEmLotes(textos) {
  const { gerarEmbeddings } = require('../services/service.openai');
  const vetores = [];
  for (let i = 0; i < textos.length; i += LOTE_EMBEDDINGS) {
    vetores.push(...await gerarEmbeddings(textos.slice(i, i + LOTE_EMBEDDINGS)));
  }
  return vetores;
}

// Grava os trechos numa transação: apaga os antigos do mesmo arquivo e insere os novos.
async function gravarTrechos(registros, origem) {
  const db = require('../services/service.db');
  const cliente = await db.connect();
  try {
    await cliente.query('BEGIN');
    const { rowCount: removidos } = await cliente.query(
      'DELETE FROM recursos_apoio WHERE origem = $1',
      [origem]
    );
    for (const r of registros) {
      await cliente.query(
        `INSERT INTO recursos_apoio (titulo, categoria, gatilho, conteudo, origem, fonte, licenca, embedding)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::vector)`,
        [r.titulo, r.categoria, r.gatilho, r.conteudo, origem, r.fonte, r.licenca, `[${r.embedding.join(',')}]`]
      );
    }
    await cliente.query('COMMIT');
    return { removidos: removidos || 0 };
  } catch (err) {
    await cliente.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    cliente.release();
  }
}

async function ingerirArquivo(caminho, opcoes = {}) {
  const { categoria = CATEGORIA_PADRAO, fonte, licenca, simular = false } = opcoes;

  if (!caminho) throw new Error('Informe o arquivo. Ex.: npm run ingerir -- static/data.md --simular');
  const tipo = tipoDoArquivo(caminho);
  const absoluto = path.resolve(caminho);
  if (!fs.existsSync(absoluto)) throw new Error(`Arquivo não encontrado: ${caminho}`);
  if (!simular && (!fonte || !licenca)) {
    throw new Error('Informe --fonte e --licenca. Só entra material próprio, de domínio público ou com licença aberta.');
  }

  const origem = path.basename(absoluto);

  // Sem chamar a OpenAI não há texto para contar: a simulação confere o arquivo e conta as partes.
  if (simular && tipo !== 'texto') {
    return { origem, tipo, partes: await comPartes(absoluto, partes => partes.length), simulado: true };
  }

  const texto = tipo === 'texto'
    ? fs.readFileSync(absoluto, 'utf-8')
    : await comPartes(absoluto, transcreverPartes);
  const trechos = dividirEmTrechos(texto);
  if (trechos.length === 0) throw new Error(`Nenhum texto aproveitável em ${origem}.`);

  const resumo = { origem, tipo, trechos: trechos.length };
  if (simular) return { ...resumo, simulado: true };

  // Embeddings antes de tocar no banco: se a OpenAI falhar, os trechos antigos continuam lá.
  const vetores = await gerarEmbeddingsEmLotes(trechos.map(t => t.conteudo));

  const { initAndSeed } = require('../db/database');
  await initAndSeed();

  const registros = trechos.map((t, i) => ({
    titulo: (t.titulo || `${origem} — parte ${i + 1}/${trechos.length}`).slice(0, 150),
    categoria: String(categoria).slice(0, 100),
    gatilho: t.conteudo.slice(0, 100),
    conteudo: t.conteudo,
    fonte,
    licenca,
    embedding: vetores[i],
  }));

  const { removidos } = await gravarTrechos(registros, origem);
  return { ...resumo, removidos, simulado: false };
}

function lerArgumentos(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      categoria: { type: 'string' },
      fonte: { type: 'string' },
      licenca: { type: 'string' },
      simular: { type: 'boolean', default: false },
    },
  });
  if (positionals.length > 1) throw new Error('Informe um arquivo por vez.');
  return { caminho: positionals[0], ...values };
}

async function main(argv = process.argv.slice(2)) {
  require('dotenv').config({ path: ['.env.local', '.env'], quiet: true });

  const { caminho, ...opcoes } = lerArgumentos(argv);
  const r = await ingerirArquivo(caminho, opcoes);

  if (r.partes) {
    console.log(`[simulação] ${r.origem}: ${r.partes} parte(s) de até ${SEGUNDOS_POR_PARTE / 60} minutos seriam transcritas. O número de trechos depende da transcrição. Nada foi enviado à OpenAI nem ao banco.`);
  } else if (r.simulado) {
    console.log(`[simulação] ${r.origem}: ${r.trechos} trecho(s) seriam gravados. Nada foi enviado à OpenAI nem ao banco.`);
  } else {
    console.log(`✓ ${r.origem}: ${r.trechos} trecho(s) gravados, ${r.removidos} antigo(s) substituído(s).`);
  }
}

if (require.main === module) {
  main()
    .catch(err => {
      console.error(`✗ ${err.message}`);
      process.exitCode = 1;
    })
    .finally(async () => {
      // Fecha o pool, se ele chegou a ser aberto, para o processo terminar.
      const chave = require.resolve('../services/service.db');
      if (require.cache[chave]) await require.cache[chave].exports.end().catch(() => {});
    });
}

module.exports = {
  EXTENSOES,
  tipoDoArquivo,
  dividirPorTamanho,
  dividirEmTrechos,
  ingerirArquivo,
  lerArgumentos,
  main,
};
