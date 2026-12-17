// Testes do services/service.transcricao.js — sem Express e sem chamar a OpenAI de verdade.
jest.mock('openai', () => require('./mocks/ia').OpenAIMock);

const ia = require('./mocks/ia');
const {
  transcrever,
  configuracaoTranscricao,
  configuracaoArquivoTranscricao,
  reducaoRuidoAoVivo,
  PROMPT_TRANSCRICAO,
  KEYWORDS_TRANSCRICAO,
  VAD_AO_VIVO,
  ErroTranscricao,
  TAMANHO_MAXIMO,
} = require('../services/service.transcricao');

const audio = Buffer.from('conteudo-de-audio-falso');

beforeEach(() => ia.resetarIaMock());

describe('transcrever(buffer, nomeArquivo, mimeType)', () => {
  test('devolve o texto transcrito, sem espaços nas pontas', async () => {
    ia.openai.audio.transcriptions.create.mockResolvedValueOnce({ text: '  Hoje foi um dia difícil.  ' });

    await expect(transcrever(audio, 'gravacao.webm', 'audio/webm')).resolves.toBe('Hoje foi um dia difícil.');
  });

  test('envia o áudio como arquivo, com modelo, idioma, prompt PT-BR, signal e maxRetries 0', async () => {
    await transcrever(audio, 'gravacao.webm', 'audio/webm;codecs=opus');

    const [params, opcoes] = ia.openai.audio.transcriptions.create.mock.calls[0];
    expect(params.model).toBe('gpt-4o-mini-transcribe');
    expect(params.language).toBe('pt');
    expect(params.languages).toBeUndefined();
    expect(params.prompt).toBe(PROMPT_TRANSCRICAO);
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

describe('configuração model-aware, vocabulário PT-BR, noise_reduction e VAD_AO_VIVO', () => {
  const envOriginal = {
    TRANSCRICAO_DELAY: process.env.TRANSCRICAO_DELAY,
    TRANSCRICAO_REDUCAO_RUIDO: process.env.TRANSCRICAO_REDUCAO_RUIDO,
  };

  afterEach(() => {
    for (const [k, v] of Object.entries(envOriginal)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  test('configuracaoTranscricao para gpt-live-transcribe envia languages, prompt e keywords sem language singular', () => {
    delete process.env.TRANSCRICAO_DELAY;
    const cfg = configuracaoTranscricao('gpt-live-transcribe');

    expect(cfg).toEqual({
      model: 'gpt-live-transcribe',
      languages: ['pt'],
      prompt: PROMPT_TRANSCRICAO,
      keywords: [...KEYWORDS_TRANSCRICAO],
    });
    expect(cfg.language).toBeUndefined();
    expect(cfg.delay).toBeUndefined();
    expect(cfg.keywords).toEqual(expect.arrayContaining(['burnout', 'ansiedade', 'CVV', 'CAPS']));
  });

  test('configuracaoTranscricao inclui delay apenas quando TRANSCRICAO_DELAY é válido', () => {
    process.env.TRANSCRICAO_DELAY = 'low';
    expect(configuracaoTranscricao('gpt-live-transcribe').delay).toBe('low');

    process.env.TRANSCRICAO_DELAY = 'valor-invalido';
    expect(configuracaoTranscricao('gpt-live-transcribe').delay).toBeUndefined();
  });

  test('configuracaoArquivoTranscricao é model-aware: gpt-transcribe usa languages+keywords, whisper/4o usa language+prompt', () => {
    const arq = new File([audio], 'audio.webm', { type: 'audio/webm' });

    const cfgTranscribe = configuracaoArquivoTranscricao(arq, 'gpt-transcribe');
    expect(cfgTranscribe.languages).toEqual(['pt']);
    expect(cfgTranscribe.keywords).toEqual([...KEYWORDS_TRANSCRICAO]);
    expect(cfgTranscribe.prompt).toBe(PROMPT_TRANSCRICAO);
    expect(cfgTranscribe.language).toBeUndefined();

    const cfgMini = configuracaoArquivoTranscricao(arq, 'gpt-4o-mini-transcribe');
    expect(cfgMini.language).toBe('pt');
    expect(cfgMini.prompt).toBe(PROMPT_TRANSCRICAO);
    expect(cfgMini.languages).toBeUndefined();
    expect(cfgMini.keywords).toBeUndefined();

    const cfgWhisper = configuracaoArquivoTranscricao(arq, 'whisper-1');
    expect(cfgWhisper.language).toBe('pt');
    expect(cfgWhisper.prompt).toBe(PROMPT_TRANSCRICAO);
    expect(cfgWhisper.languages).toBeUndefined();
  });

  test('reducaoRuidoAoVivo suporta near_field, far_field e off (null)', () => {
    delete process.env.TRANSCRICAO_REDUCAO_RUIDO;
    expect(reducaoRuidoAoVivo()).toEqual({ type: 'near_field' });

    process.env.TRANSCRICAO_REDUCAO_RUIDO = 'off';
    expect(reducaoRuidoAoVivo()).toBeNull();

    process.env.TRANSCRICAO_REDUCAO_RUIDO = 'far_field';
    expect(reducaoRuidoAoVivo()).toEqual({ type: 'far_field' });
  });

  test('VAD_AO_VIVO expõe pausa natural de 1300 ms, histerese, pre-roll e duração mínima/máxima', () => {
    expect(VAD_AO_VIVO).toEqual({
      limiar: 0.015,
      limiar_inicio: 0.015,
      limiar_fim: 0.009,
      silencio_ms: 1300,
      pre_roll_ms: 350,
      duracao_minima_fala_ms: 250,
      duracao_maxima_trecho_ms: 22000,
    });
  });
});
