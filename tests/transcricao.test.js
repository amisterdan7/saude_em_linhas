// Testes do services/service.transcricao.js — sem Express e sem chamar a OpenAI de verdade.
jest.mock('openai', () => require('./mocks/ia').OpenAIMock);

const ia = require('./mocks/ia');
const { transcrever, ErroTranscricao, TAMANHO_MAXIMO } = require('../services/service.transcricao');

const audio = Buffer.from('conteudo-de-audio-falso');

beforeEach(() => ia.resetarIaMock());

describe('transcrever(buffer, nomeArquivo, mimeType)', () => {
  test('devolve o texto transcrito, sem espaços nas pontas', async () => {
    ia.openai.audio.transcriptions.create.mockResolvedValueOnce({ text: '  Hoje foi um dia difícil.  ' });

    await expect(transcrever(audio, 'gravacao.webm', 'audio/webm')).resolves.toBe('Hoje foi um dia difícil.');
  });

  test('envia o áudio como arquivo, com modelo, idioma, signal e maxRetries 0', async () => {
    await transcrever(audio, 'gravacao.webm', 'audio/webm;codecs=opus');

    const [params, opcoes] = ia.openai.audio.transcriptions.create.mock.calls[0];
    expect(params.model).toBe('gpt-4o-mini-transcribe');
    expect(params.language).toBe('pt');
    expect(params.file).toBeInstanceOf(File);
    expect(params.file.name).toBe('gravacao.webm');
    expect(params.file.type).toBe('audio/webm');
    expect(Buffer.from(await params.file.arrayBuffer())).toEqual(audio);
    expect(opcoes).toEqual({ signal: expect.any(AbortSignal), maxRetries: 0 });
  });

  test('corrige a extensão do nome pelo mimeType (gravação do iPhone)', async () => {
    await transcrever(audio, 'blob', 'audio/mp4');
    expect(ia.openai.audio.transcriptions.create.mock.calls[0][0].file.name).toBe('blob.mp4');
  });

  test('descarta caminhos e caracteres estranhos do nome', async () => {
    await transcrever(audio, '../../etc/meu áudio.ogg', 'audio/ogg');
    expect(ia.openai.audio.transcriptions.create.mock.calls[0][0].file.name).toBe('meu__udio.ogg');
  });

  test('usa "audio" quando não há nome', async () => {
    await transcrever(audio, undefined, 'audio/wav');
    expect(ia.openai.audio.transcriptions.create.mock.calls[0][0].file.name).toBe('audio.wav');
  });

  test('devolve string vazia quando não há fala reconhecida', async () => {
    ia.openai.audio.transcriptions.create.mockResolvedValueOnce({ text: '' });
    await expect(transcrever(audio, 'a.webm', 'audio/webm')).resolves.toBe('');
  });

  test.each([
    ['buffer vazio', Buffer.alloc(0), 'audio/webm'],
    ['não é buffer', 'texto', 'audio/webm'],
    ['formato não suportado', audio, 'application/pdf'],
    ['sem mimeType', audio, undefined],
  ])('rejeita com status 400: %s', async (_, buffer, mime) => {
    const erro = await transcrever(buffer, 'a', mime).catch(e => e);
    expect(erro).toBeInstanceOf(ErroTranscricao);
    expect(erro.status).toBe(400);
    expect(ia.openai.audio.transcriptions.create).not.toHaveBeenCalled();
  });

  test('rejeita áudio acima de 25 MB sem chamar o provedor', async () => {
    const grande = Buffer.alloc(TAMANHO_MAXIMO + 1);
    const erro = await transcrever(grande, 'a.webm', 'audio/webm').catch(e => e);
    expect(erro.status).toBe(400);
    expect(ia.openai.audio.transcriptions.create).not.toHaveBeenCalled();
  });

  test('falha do provedor vira ErroTranscricao 502 só com status/código, sem vazar err.message', async () => {
    const falha = Object.assign(new Error('DETALHE-SENSIVEL-DO-PROVEDOR'), {
      status: 503,
      code: 'ECONNRESET',
    });
    ia.openai.audio.transcriptions.create.mockRejectedValueOnce(falha);

    const erro = await transcrever(audio, 'a.webm', 'audio/webm').catch(e => e);
    expect(erro).toBeInstanceOf(ErroTranscricao);
    expect(erro.status).toBe(502);
    expect(erro.message).toContain('status 503');
    expect(erro.message).toContain('código ECONNRESET');
    expect(erro.message).not.toContain('DETALHE-SENSIVEL');
  });
});
