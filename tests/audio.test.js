// POST /transcrever — áudio → texto, com a OpenAI mockada (sem rede e sem chave).
jest.mock('../services/service.db', () => require('./mocks/db'));
jest.mock('openai', () => require('./mocks/ia').OpenAIMock);

const fs = require('fs');
const path = require('path');
const request = require('supertest');
const { CONSENTIMENTO } = require('./mocks/consentimento');
const ia = require('./mocks/ia');
const app = require('../app');
const { MENSAGENS, TAMANHO_MAXIMO } = require('../controllers/controller.audio');

// Voz sintética (Windows SAPI, pt-BR) gravada pelo MediaRecorder do Edge em webm/opus:
// "Hoje foi um dia muito cansativo no trabalho e eu estou preocupado."
const EXEMPLO = fs.readFileSync(path.join(__dirname, 'fixtures', 'exemplo.webm'));
const TRANSCRICAO = 'Hoje foi um dia muito cansativo no trabalho e eu estou preocupado.';

const transcricoes = () => ia.openai.audio.transcriptions.create;

// Monta a requisição multipart como o navegador envia (campos de texto antes do arquivo)
function enviar(arquivo, { nome = 'gravacao.webm', tipo = 'audio/webm', consentimento = CONSENTIMENTO } = {}) {
  const req = request(app).post('/transcrever');
  for (const [campo, valor] of Object.entries(consentimento)) req.field(campo, String(valor));
  if (arquivo) req.attach('audio', arquivo, { filename: nome, contentType: tipo });
  return req;
}

let espioesConsole;

beforeEach(() => {
  ia.resetarIaMock();
  transcricoes().mockResolvedValue({ text: TRANSCRICAO });
  espioesConsole = ['log', 'warn', 'error', 'info'].map(m => jest.spyOn(console, m).mockImplementation(() => {}));
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('POST /transcrever — sucesso', () => {
  test('áudio válido de exemplo (voz sintética) → 200 com { texto, cortado: false } e Cache-Control: no-store', async () => {
    const res = await enviar(EXEMPLO);

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toEqual({ texto: TRANSCRICAO, cortado: false });

    // o provedor recebeu exatamente o áudio enviado
    const { file } = transcricoes().mock.calls[0][0];
    expect(file.type).toBe('audio/webm');
    expect(file.name).toBe('gravacao.webm');
    expect(EXEMPLO.subarray(0, 4).toString('hex')).toBe('1a45dfa3'); // assinatura WebM
    expect(Buffer.from(await file.arrayBuffer())).toEqual(EXEMPLO);
  });

  test.each([
    ['audio/wav', 'gravacao.wav'],
    ['audio/webm;codecs=opus', 'gravacao.webm'], // Chrome / Android
    ['audio/mp4', 'gravacao.mp4'],               // Safari / iPhone
    ['audio/mpeg', 'gravacao.mp3'],
    ['audio/ogg', 'gravacao.ogg'],
  ])('aceita %s', async (tipo, nome) => {
    const res = await enviar(EXEMPLO, { tipo, nome });
    expect(res.status).toBe(200);
  });

  test('corta o texto em 2000 caracteres e devolve cortado: true', async () => {
    transcricoes().mockResolvedValueOnce({ text: 'a'.repeat(2500) });
    const res = await enviar(EXEMPLO);

    expect(res.status).toBe(200);
    expect(res.body.texto).toHaveLength(2000);
    expect(res.body.cortado).toBe(true);
  });

  test('não salva áudio nem transcrição no banco (só conta métrica anônima audio_usado)', async () => {
    const pool = require('../services/service.db');
    pool.resetarDbMock();
    await enviar(EXEMPLO);
    const foraDasMetricas = pool.query.mock.calls.filter(([sql]) => !/INTO\s+metricas_diarias/i.test(sql));
    expect(foraDasMetricas).toHaveLength(0);
    const parametros = pool.query.mock.calls.flatMap(([, params]) => params || []).join(' ');
    expect(parametros).not.toContain('Texto transcrito');
  });
});

describe('POST /transcrever — erros', () => {
  test('arquivo acima de 4 MB → 413', async () => {
    expect(TAMANHO_MAXIMO).toBe(4 * 1024 * 1024);
    const grande = Buffer.alloc(TAMANHO_MAXIMO + 1);
    const res = await enviar(grande);

    expect(res.status).toBe(413);
    expect(res.body).toEqual({ erro: MENSAGENS.grande });
    expect(transcricoes()).not.toHaveBeenCalled();
  });

  test('tipo errado (.pdf) → 415', async () => {
    const res = await enviar(Buffer.from('%PDF-1.4 falso'), { nome: 'documento.pdf', tipo: 'application/pdf' });

    expect(res.status).toBe(415);
    expect(res.body).toEqual({ erro: MENSAGENS.tipo });
    expect(transcricoes()).not.toHaveBeenCalled();
  });

  test('requisição sem arquivo → 400', async () => {
    const res = await enviar(null);

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ erro: MENSAGENS.semArquivo });
    expect(transcricoes()).not.toHaveBeenCalled();
  });

  test('arquivo em outro campo → 400', async () => {
    const res = await request(app)
      .post('/transcrever')
      .field('consentimento', 'true')
      .attach('outro', EXEMPLO, { filename: 'a.wav', contentType: 'audio/wav' });

    expect(res.status).toBe(400);
    expect(transcricoes()).not.toHaveBeenCalled();
  });

  test('OpenAI fora do ar → 502 com mensagem clara', async () => {
    transcricoes().mockRejectedValueOnce(new Error('Connection error.'));
    const res = await enviar(EXEMPLO);

    expect(res.status).toBe(502);
    expect(res.body).toEqual({ erro: MENSAGENS.provedor });
  });

  test('transcrição vazia → 422 "não consegui entender o áudio"', async () => {
    transcricoes().mockResolvedValueOnce({ text: '   ' });
    const res = await enviar(EXEMPLO);

    expect(res.status).toBe(422);
    expect(res.body.erro).toMatch(/não consegui entender o áudio/i);
  });
});

describe('POST /transcrever — consentimento LGPD (igual ao /relato)', () => {
  test.each([
    ['sem consentimento_ia', { consentimento_internacional: true, aceite_politica: true, versao_politica: CONSENTIMENTO.versao_politica }],
    ['sem consentimento internacional', { consentimento_ia: true, aceite_politica: true, versao_politica: CONSENTIMENTO.versao_politica }],
    ['sem aceite_politica', { consentimento_ia: true, consentimento_internacional: true, versao_politica: CONSENTIMENTO.versao_politica }],
    ['com consentimento_ia "false"', { ...CONSENTIMENTO, consentimento_ia: false }],
  ])('%s → 400 e não chama a IA', async (_, consentimento) => {
    const res = await enviar(EXEMPLO, { consentimento });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ erro: MENSAGENS.consentimento });
    expect(transcricoes()).not.toHaveBeenCalled();
  });

  test('versão antiga da política → 400', async () => {
    const res = await enviar(EXEMPLO, { consentimento: { ...CONSENTIMENTO, versao_politica: 'v0' } });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ erro: MENSAGENS.politica });
    expect(transcricoes()).not.toHaveBeenCalled();
  });
});

describe('POST /transcrever — privacidade', () => {
  test('nenhum arquivo criado em disco durante o teste', async () => {
    const escritas = [
      jest.spyOn(fs, 'createWriteStream'),
      jest.spyOn(fs, 'writeFile'),
      jest.spyOn(fs, 'writeFileSync'),
      jest.spyOn(fs, 'appendFile'),
      jest.spyOn(fs, 'appendFileSync'),
      jest.spyOn(fs, 'mkdtemp'),
      jest.spyOn(fs, 'mkdtempSync'),
      jest.spyOn(fs.promises, 'writeFile'),
      jest.spyOn(fs.promises, 'open'),
    ];
    const pastas = [require('os').tmpdir(), process.cwd()];
    const antes = pastas.map(p => fs.readdirSync(p).sort());

    // sucesso, erro do provedor e arquivo grande demais
    await enviar(EXEMPLO).expect(200);
    transcricoes().mockRejectedValueOnce(new Error('fora do ar'));
    await enviar(EXEMPLO).expect(502);
    await enviar(Buffer.alloc(TAMANHO_MAXIMO + 1)).expect(413);

    for (const espiao of escritas) expect(espiao).not.toHaveBeenCalled();
    expect(pastas.map(p => fs.readdirSync(p).sort())).toEqual(antes);
  });

  test('nunca loga o conteúdo do áudio nem da transcrição', async () => {
    const segredo = 'texto-sigiloso-da-transcricao';
    transcricoes().mockResolvedValueOnce({ text: segredo });
    await enviar(EXEMPLO).expect(200);
    transcricoes().mockRejectedValueOnce(new Error(`falhou com ${segredo}`));
    await enviar(EXEMPLO).expect(502);

    const logs = espioesConsole.flatMap(e => e.mock.calls).map(args => args.map(String).join(' ')).join('\n');
    expect(logs).not.toContain(segredo);
    expect(logs).not.toContain(EXEMPLO.subarray(200, 216).toString('latin1'));
  });
});

describe('POST /transcrever — rate limit', () => {
  test('3 por minuto por IP; a 4ª → 429, sem afetar o /relato', async () => {
    const original = process.env.RATE_LIMIT_ATIVO;
    process.env.RATE_LIMIT_ATIVO = 'true';
    try {
      for (let i = 0; i < 3; i++) await enviar(EXEMPLO).expect(200);

      const res = await enviar(EXEMPLO);
      expect(res.status).toBe(429);
      expect(res.body.erro).toMatch(/muitas gravações/i);
      expect(transcricoes()).toHaveBeenCalledTimes(3);

      // contagem separada: o /relato ainda aceita
      const relato = await request(app).post('/relato').send({ ...CONSENTIMENTO, conteudo: 'curto' });
      expect(relato.status).not.toBe(429);
    } finally {
      if (original === undefined) delete process.env.RATE_LIMIT_ATIVO;
      else process.env.RATE_LIMIT_ATIVO = original;
    }
  });
});

describe('Página — botão de gravação', () => {
  test('GET / traz o microfone, o aviso e o script, com aria-label nos botões', async () => {
    const res = await request(app).get('/');
    expect(res.status).toBe(200);

    expect(res.text).toContain('id="micSlot"');
    expect(res.text).toContain('Sua voz nunca é salva: o arquivo de áudio é descartado assim que vira texto na caixa.');
    expect(res.text).toContain('<script src="/javascripts/audio.js"></script>');
    expect(res.text).toMatch(/id="micStatus" role="status"/);
    for (const id of ['micStart', 'micStop', 'micPlay', 'micRedo', 'micSend'])
      expect(res.text).toMatch(new RegExp(`id="${id}" aria-label="[^"]+"`));
  });

  test('GET /javascripts/audio.js é servido', async () => {
    const res = await request(app).get('/javascripts/audio.js');
    expect(res.status).toBe(200);
    expect(res.text).toContain('MediaRecorder.isTypeSupported');
  });

  test('Permissions-Policy libera o microfone só para o próprio site', async () => {
    const res = await request(app).get('/');
    expect(res.headers['permissions-policy']).toMatch(/microphone=\(self\)/);
  });

  test('GET /privacidade descreve a gravação por voz no presente', async () => {
    const res = await request(app).get('/privacidade');
    expect(res.status).toBe(200);
    expect(res.text).toContain('Se você usar a gravação por voz, o áudio serve só');
    expect(res.text).not.toContain('Quando a gravação por voz estiver disponível');
  });
});
