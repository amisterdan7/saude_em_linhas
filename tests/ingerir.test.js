jest.mock('../services/service.db', () => require('./mocks/db'));
jest.mock('openai', () => require('./mocks/ia').OpenAIMock);

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const ffmpeg = require('ffmpeg-static');
const pool = require('../services/service.db');
const ia = require('./mocks/ia');
const {
  tipoDoArquivo,
  dividirPorTamanho,
  dividirEmTrechos,
  ingerirArquivo,
  lerArgumentos,
} = require('../scripts/ingerir');

const DATA_MD = path.join(__dirname, '..', 'static', 'data.md');
const OPCOES = { categoria: 'Protocolos', fonte: 'Equipe Saúde em Linhas', licenca: 'Própria' };

let pastaTemp;

function chamadas(regex) {
  return pool.query.mock.calls.filter(([sql]) => regex.test(sql));
}

function criarArquivo(nome, conteudo) {
  const caminho = path.join(pastaTemp, nome);
  fs.writeFileSync(caminho, conteudo);
  return caminho;
}

beforeEach(() => {
  pool.resetarDbMock();
  ia.resetarIaMock();
  pastaTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'ingerir-'));
});

afterEach(() => {
  fs.rmSync(pastaTemp, { recursive: true, force: true });
});

describe('divisão em trechos', () => {
  test('data.md vira um trecho por caso "##", sem o título "#" do topo', () => {
    const trechos = dividirEmTrechos(fs.readFileSync(DATA_MD, 'utf-8'));

    expect(trechos).toHaveLength(6);
    expect(trechos.map(t => t.titulo)).toEqual(
      ['01', '02', '03', '04', '05', '06'].map(n => expect.stringMatching(new RegExp(`^Caso ${n}:`)))
    );
    for (const t of trechos) expect(t.conteudo.startsWith('## ')).toBe(true);
  });

  test('título "##" sem corpo é descartado', () => {
    const trechos = dividirEmTrechos('## Vazio\n\n## Cheio\nTexto da seção.');
    expect(trechos).toEqual([{ titulo: 'Cheio', conteudo: '## Cheio\nTexto da seção.' }]);
  });

  test('texto sem títulos é dividido por tamanho, com sobreposição e sem cortar palavras', () => {
    const palavras = Array.from({ length: 600 }, (_, i) => `palavra${i}`);
    const trechos = dividirEmTrechos(palavras.join(' '));

    expect(trechos.length).toBeGreaterThan(1);
    for (const t of trechos) {
      expect(t.titulo).toBeNull();
      expect(t.conteudo.length).toBeLessThanOrEqual(800);
      // Cada trecho começa e termina numa palavra inteira.
      for (const p of [t.conteudo.split(' ')[0], t.conteudo.split(' ').at(-1)]) {
        expect(palavras).toContain(p);
      }
    }
    // Trechos vizinhos compartilham o fim de um com o começo do outro.
    for (let i = 1; i < trechos.length; i++) {
      const ultimaDoAnterior = trechos[i - 1].conteudo.split(' ').at(-1);
      expect(trechos[i].conteudo.split(' ')).toContain(ultimaDoAnterior);
    }
    // Nenhuma palavra se perde.
    const juntas = new Set(trechos.flatMap(t => t.conteudo.split(' ')));
    for (const p of palavras) expect(juntas.has(p)).toBe(true);
  });

  test('texto curto vira um único trecho e texto vazio não vira nenhum', () => {
    expect(dividirPorTamanho('pouco texto')).toEqual(['pouco texto']);
    expect(dividirEmTrechos('   \n  ')).toEqual([]);
  });

  test('seção "##" muito longa é dividida em partes numeradas', () => {
    const corpo = Array.from({ length: 900 }, (_, i) => `termo${i}`).join(' ');
    const trechos = dividirEmTrechos(`## Seção longa\n${corpo}`);

    expect(trechos.length).toBeGreaterThan(1);
    expect(trechos[0].titulo).toBe(`Seção longa (parte 1/${trechos.length})`);
  });
});

describe('tipos de arquivo', () => {
  test.each([
    ['a.md', 'texto'], ['a.TXT', 'texto'],
    ['a.mp3', 'audio'], ['a.m4a', 'audio'], ['a.wav', 'audio'], ['a.webm', 'audio'], ['a.ogg', 'audio'],
    ['a.mp4', 'video'], ['a.mov', 'video'],
  ])('%s → %s', (arquivo, tipo) => {
    expect(tipoDoArquivo(arquivo)).toBe(tipo);
  });

  test('tipo não suportado → erro claro, sem chamar a OpenAI nem o banco', async () => {
    const pdf = criarArquivo('manual.pdf', 'x');

    await expect(ingerirArquivo(pdf, OPCOES)).rejects.toThrow(/Tipo de arquivo não suportado: "\.pdf"\. Use um destes: \.md/);
    expect(() => tipoDoArquivo('sem-extensao')).toThrow(/"\(sem extensão\)"/);
    expect(ia.openai.embeddings.create).not.toHaveBeenCalled();
    expect(pool.query).not.toHaveBeenCalled();
  });
});

describe('ingestão', () => {
  test('--simular conta os trechos sem chamar a OpenAI nem o banco', async () => {
    const r = await ingerirArquivo(DATA_MD, { simular: true });

    expect(r).toEqual({ origem: 'data.md', tipo: 'texto', trechos: 6, simulado: true });
    expect(ia.openai.embeddings.create).not.toHaveBeenCalled();
    expect(pool.query).not.toHaveBeenCalled();
    expect(pool.connect).not.toHaveBeenCalled();
  });

  test('grava os trechos com origem, fonte e licença, apagando antes os do mesmo arquivo', async () => {
    pool.query.mockImplementation(async sql =>
      /^DELETE/.test(sql) ? { rows: [], rowCount: 4 } : { rows: [{ count: '1' }], rowCount: 0 }
    );

    const r = await ingerirArquivo(DATA_MD, OPCOES);

    expect(r).toEqual({ origem: 'data.md', tipo: 'texto', trechos: 6, removidos: 4, simulado: false });

    const sqls = pool.query.mock.calls.map(([sql]) => sql.trim().split(/\s+/)[0]);
    const transacao = sqls.slice(sqls.indexOf('BEGIN'));
    expect(transacao).toEqual(['BEGIN', 'DELETE', ...Array(6).fill('INSERT'), 'COMMIT']);

    expect(chamadas(/^DELETE/)[0][1]).toEqual(['data.md']);
    const [titulo, categoria, , conteudo, origem, fonte, licenca, vetor] = chamadas(/^\s*INSERT INTO recursos_apoio/)[0][1];
    expect(titulo).toMatch(/^Caso 01:/);
    expect(categoria).toBe('Protocolos');
    expect(conteudo).toMatch(/^## Caso 01:/);
    expect([origem, fonte, licenca]).toEqual(['data.md', 'Equipe Saúde em Linhas', 'Própria']);
    expect(vetor).toMatch(/^\[0\.01,/);

    // A tabela ganha as colunas novas antes da gravação.
    expect(chamadas(/ADD COLUMN IF NOT EXISTS origem/)).toHaveLength(1);
  });

  test('texto sem títulos recebe título com o nome do arquivo e a parte', async () => {
    const txt = criarArquivo('transcricao.txt', Array.from({ length: 300 }, (_, i) => `fala${i}`).join(' '));

    await ingerirArquivo(txt, OPCOES);

    const titulos = chamadas(/^\s*INSERT INTO recursos_apoio/).map(([, p]) => p[0]);
    expect(titulos[0]).toBe(`transcricao.txt — parte 1/${titulos.length}`);
  });

  test('OpenAI falhando → nada é apagado nem gravado', async () => {
    ia.openai.embeddings.create.mockRejectedValueOnce(new Error('sem cota'));

    await expect(ingerirArquivo(DATA_MD, OPCOES)).rejects.toThrow('sem cota');
    expect(pool.connect).not.toHaveBeenCalled();
    expect(chamadas(/^DELETE/)).toHaveLength(0);
  });

  test('erro no meio da gravação → ROLLBACK', async () => {
    pool.query.mockImplementation(async sql => {
      if (/^\s*INSERT INTO recursos_apoio/.test(sql)) throw new Error('disco cheio');
      return { rows: [{ count: '1' }], rowCount: 0 };
    });

    await expect(ingerirArquivo(DATA_MD, OPCOES)).rejects.toThrow('disco cheio');
    expect(chamadas(/^ROLLBACK/)).toHaveLength(1);
    expect(chamadas(/^COMMIT/)).toHaveLength(0);
  });

  test('sem --fonte ou --licenca → erro antes de qualquer chamada', async () => {
    await expect(ingerirArquivo(DATA_MD, { fonte: 'x' })).rejects.toThrow(/--fonte e --licenca/);
    expect(ia.openai.embeddings.create).not.toHaveBeenCalled();
  });

  test('arquivo inexistente → erro claro', async () => {
    await expect(ingerirArquivo('static/nao-existe.md', OPCOES)).rejects.toThrow('Arquivo não encontrado: static/nao-existe.md');
  });
});

// O ffmpeg é o de verdade, com arquivos gerados na hora; só a OpenAI e o banco são mockados.
describe('áudio e vídeo', () => {
  const transcrever = ia.openai.audio.transcriptions.create;
  const som = segundos => ['-f', 'lavfi', '-i', `sine=frequency=440:sample_rate=16000:duration=${segundos}`];
  const imagem = ['-f', 'lavfi', '-i', 'color=c=blue:s=64x64:r=5:d=2'];
  const sobras = () => fs.readdirSync(os.tmpdir()).filter(nome => nome.startsWith('ingerir-partes-'));

  function gerar(nome, ...args) {
    const caminho = path.join(pastaTemp, nome);
    execFileSync(ffmpeg, ['-nostdin', '-v', 'error', ...args, caminho]);
    return caminho;
  }

  beforeEach(() => jest.spyOn(console, 'log').mockImplementation(() => {}));
  afterEach(() => {
    console.log.mockRestore();
    expect(sobras()).toEqual([]); // nenhum temporário fica para trás, nem com erro
  });

  test.each([
    ['aula.mp3', 'audio', som(2)],
    ['aula.m4a', 'audio', som(2)],
    ['aula.wav', 'audio', som(2)],
    ['aula.webm', 'audio', [...som(2), '-c:a', 'libopus']],
    ['aula.ogg', 'audio', [...som(2), '-c:a', 'libopus']],
    ['aula.mp4', 'video', [...imagem, ...som(2)]],
    ['aula.mov', 'video', [...imagem, ...som(2)]],
  ])('%s → transcreve o som em mp3 e grava o texto com a origem', async (nome, tipo, args) => {
    const r = await ingerirArquivo(gerar(nome, ...args), OPCOES);

    expect(r).toEqual({ origem: nome, tipo, trechos: 1, removidos: 0, simulado: false });
    expect(transcrever).toHaveBeenCalledTimes(1);
    expect(transcrever.mock.calls[0][0].file.type).toBe('audio/mpeg');

    const [titulo, , , conteudo, origem] = chamadas(/^\s*INSERT INTO recursos_apoio/)[0][1];
    expect(titulo).toBe(`${nome} — parte 1/1`);
    expect(conteudo).toBe('Texto transcrito de teste');
    expect(origem).toBe(nome);
  });

  test('arquivo acima de 25 MB vai em partes menores, e o texto sai na ordem', async () => {
    const wav = gerar('longa.wav', ...som(601), '-ar', '44100'); // 10 min
    expect(fs.statSync(wav).size).toBeGreaterThan(25 * 1024 * 1024);
    for (const text of ['primeira', 'segunda', 'terceira']) transcrever.mockResolvedValueOnce({ text });

    await ingerirArquivo(wav, OPCOES);

    expect(transcrever).toHaveBeenCalledTimes(3);
    for (const [{ file }] of transcrever.mock.calls) expect(file.size).toBeLessThan(3 * 1024 * 1024);
    expect(chamadas(/^\s*INSERT INTO recursos_apoio/)[0][1][3]).toBe('primeira\nsegunda\nterceira');
  }, 30000);

  test('sobra mínima no fim do corte não é enviada', async () => {
    await ingerirArquivo(gerar('quase.mp3', ...som(300.1)), OPCOES);
    expect(transcrever).toHaveBeenCalledTimes(1);
  }, 30000);

  test('--simular conta as partes sem chamar a OpenAI nem o banco', async () => {
    const r = await ingerirArquivo(gerar('aula.mp4', ...imagem, ...som(2)), { simular: true });

    expect(r).toEqual({ origem: 'aula.mp4', tipo: 'video', partes: 1, simulado: true });
    expect(transcrever).not.toHaveBeenCalled();
    expect(ia.openai.embeddings.create).not.toHaveBeenCalled();
    expect(pool.query).not.toHaveBeenCalled();
  });

  test.each([
    ['vídeo sem som', () => gerar('mudo.mp4', ...imagem), 'mudo.mp4 não tem som.'],
    ['arquivo corrompido', () => criarArquivo('ruim.mp3', 'x'), 'Não foi possível ler ruim.mp3'],
    ['som curto demais', () => gerar('curto.mp3', ...som(0.1)), 'O som de curto.mp3 é curto demais.'],
  ])('%s → erro claro, sem chamar a OpenAI', async (_caso, criar, mensagem) => {
    await expect(ingerirArquivo(criar(), OPCOES)).rejects.toThrow(mensagem);
    expect(transcrever).not.toHaveBeenCalled();
  });

  test('falha na transcrição → nada é apagado nem gravado', async () => {
    transcrever.mockRejectedValueOnce(new Error('fora do ar'));

    await expect(ingerirArquivo(gerar('aula.mp3', ...som(2)), OPCOES)).rejects.toThrow('Falha ao transcrever o áudio');
    expect(pool.connect).not.toHaveBeenCalled();
  });

  test('áudio sem fala → erro, sem gravar', async () => {
    transcrever.mockResolvedValueOnce({ text: ' ' });

    await expect(ingerirArquivo(gerar('silencio.mp3', ...som(2)), OPCOES)).rejects.toThrow('Nenhum texto aproveitável');
    expect(pool.connect).not.toHaveBeenCalled();
  });
});

describe('argumentos do terminal', () => {
  test('lê arquivo e opções', () => {
    expect(lerArgumentos(['static/data.md', '--categoria', 'Protocolos', '--simular'])).toEqual({
      caminho: 'static/data.md',
      categoria: 'Protocolos',
      simular: true,
    });
  });

  test('mais de um arquivo ou opção desconhecida → erro', () => {
    expect(() => lerArgumentos(['a.md', 'b.md'])).toThrow('Informe um arquivo por vez.');
    expect(() => lerArgumentos(['a.md', '--xyz'])).toThrow();
  });
});
