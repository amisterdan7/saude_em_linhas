// POST /transcrever/sessao — token efêmero para a transcrição ao vivo, com a OpenAI mockada.
jest.mock('../services/service.db', () => require('./mocks/db'));
jest.mock('openai', () => require('./mocks/ia').OpenAIMock);

const request = require('supertest');
const { CONSENTIMENTO } = require('./mocks/consentimento');
const ia = require('./mocks/ia');
const app = require('../app');
const { MENSAGENS } = require('../controllers/controller.audio');

const TOKEN = 'ek_token_sigiloso_123';
const criarSegredo = () => ia.openai.realtime.clientSecrets.create;
const pedir = (corpo = CONSENTIMENTO) => request(app).post('/transcrever/sessao').send(corpo);

let espioesConsole;

beforeEach(() => {
  ia.resetarIaMock();
  criarSegredo().mockResolvedValue({ value: TOKEN, expires_at: 1900000000, session: { type: 'transcription' } });
  espioesConsole = ['log', 'warn', 'error', 'info'].map(m => jest.spyOn(console, m).mockImplementation(() => {}));
});

afterEach(() => {
  jest.restoreAllMocks();
});

const logs = () => espioesConsole.flatMap(e => e.mock.calls).map(args => args.map(String).join(' ')).join('\n');

describe('POST /transcrever/sessao — sucesso', () => {
  test('200 com o token e os dados da sessão, sem a chave da API e sem cache', async () => {
    const res = await pedir();

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      token: TOKEN,
      expira_em: 1900000000,
      url: 'wss://api.openai.com/v1/realtime?intent=transcription',
      amostragem: 24000,
      limite_segundos: 180,
      vad: {
        limiar: 0.015,
        limiar_inicio: 0.015,
        limiar_fim: 0.009,
        silencio_ms: 1300,
        pre_roll_ms: 350,
        duracao_minima_fala_ms: 250,
        duracao_maxima_trecho_ms: 22000,
      },
    });
    expect(res.headers['cache-control']).toBe('no-store');
    expect(JSON.stringify(res.body)).not.toContain(process.env.IA_API_KEY);
    expect(res.text).not.toMatch(/api_?key|session/i);
  });

  test('a sessão é definida no servidor: só transcrição, pt, prompt, keywords, sem VAD do servidor, token de 10 s', async () => {
    // o navegador tenta escolher outras coisas: tudo é ignorado
    await pedir({ ...CONSENTIMENTO, model: 'gpt-realtime', type: 'realtime', idioma: 'en', segundos: 7200 });

    expect(criarSegredo()).toHaveBeenCalledTimes(1);
    const [corpo, opcoes] = criarSegredo().mock.calls[0];
    expect(corpo).toEqual({
      expires_after: { anchor: 'created_at', seconds: 10 },
      session: {
        type: 'transcription',
        audio: {
          input: {
            format: { type: 'audio/pcm', rate: 24000 },
            noise_reduction: { type: 'near_field' },
            transcription: {
              model: 'gpt-live-transcribe',
              languages: ['pt'],
              prompt: expect.stringMatching(/português brasileiro.*saúde mental/i),
              keywords: expect.arrayContaining(['burnout', 'ansiedade', 'esgotamento', 'CVV']),
            },
            turn_detection: null,
          },
        },
      },
    });
    expect(corpo.session.audio.input.transcription.language).toBeUndefined();
    // com prazo e sem repetições automáticas do SDK
    expect(opcoes.maxRetries).toBe(0);
    expect(opcoes.signal).toBeDefined();
  });

  test('nada de token, chave nem corpo nos logs', async () => {
    await pedir();
    criarSegredo().mockRejectedValueOnce(Object.assign(new Error(`falhou com ${TOKEN}`), { status: 500 }));
    await pedir();

    expect(logs()).not.toContain(TOKEN);
    expect(logs()).not.toContain(process.env.IA_API_KEY);
  });
});

describe('POST /transcrever/sessao — consentimento LGPD (igual ao /relato)', () => {
  test.each([
    ['sem consentimento_ia', { consentimento_internacional: true, aceite_politica: true, versao_politica: CONSENTIMENTO.versao_politica }],
    ['sem consentimento internacional', { consentimento_ia: true, aceite_politica: true, versao_politica: CONSENTIMENTO.versao_politica }],
    ['sem aceite_politica', { consentimento_ia: true, consentimento_internacional: true, versao_politica: CONSENTIMENTO.versao_politica }],
    ['com "true" em texto', { ...CONSENTIMENTO, consentimento_ia: 'true' }],
    ['com consentimento_ia false', { ...CONSENTIMENTO, consentimento_ia: false }],
  ])('%s → 400 e não cria token', async (_, corpo) => {
    const res = await pedir(corpo);

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ erro: MENSAGENS.consentimento });
    expect(criarSegredo()).not.toHaveBeenCalled();
  });

  test.each(['v3', 'v2', 'v1', undefined])('política antiga (%s) → 400', async versao => {
    const res = await pedir({ ...CONSENTIMENTO, versao_politica: versao });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ erro: MENSAGENS.politica });
    expect(criarSegredo()).not.toHaveBeenCalled();
  });
});

describe('POST /transcrever/sessao — erros', () => {
  test('erro da OpenAI → 502 com mensagem clara', async () => {
    criarSegredo().mockRejectedValueOnce(Object.assign(new Error('Service unavailable'), { status: 503 }));
    const res = await pedir();

    expect(res.status).toBe(502);
    expect(res.body).toEqual({ erro: MENSAGENS.sessao });
    expect(res.body.erro).toMatch(/transcrição ao vivo/);
  });

  test('OpenAI responde sem token → 502', async () => {
    criarSegredo().mockResolvedValueOnce({ expires_at: 1 });
    const res = await pedir();
    expect(res.status).toBe(502);
  });
});

describe('POST /transcrever/sessao — rate limit', () => {
  test('3 por minuto por IP; a 4ª → 429, com contagem separada do /transcrever', async () => {
    const original = process.env.RATE_LIMIT_ATIVO;
    process.env.RATE_LIMIT_ATIVO = 'true';
    try {
      for (let i = 0; i < 3; i++) await pedir().expect(200);

      const res = await pedir();
      expect(res.status).toBe(429);
      expect(res.body.erro).toMatch(/muitas gravações/i);
      expect(criarSegredo()).toHaveBeenCalledTimes(3);

      // o plano B (POST /transcrever) continua com a própria contagem
      const planoB = await request(app).post('/transcrever').field('consentimento', 'true');
      expect(planoB.status).not.toBe(429);
    } finally {
      if (original === undefined) delete process.env.RATE_LIMIT_ATIVO;
      else process.env.RATE_LIMIT_ATIVO = original;
    }
  });
});

describe('Página — modo ao vivo', () => {
  test('GET / traz a linha "Ouvindo" com aria-live, o DESFAZER com aria-label e o aviso de que o áudio não é salvo', async () => {
    const res = await request(app).get('/');
    expect(res.text).toMatch(/id="micLive" aria-live="polite"/);
    expect(res.text).toMatch(/id="micUndo" aria-label="Desfazer[^"]*"/);
    expect(res.text).toContain('Sua voz nunca é salva: o arquivo de áudio é descartado assim que vira texto na caixa.');
    expect(res.text).toMatch(/endereço IP/);
    expect(res.text).toContain('data-versao="v4"');
  });

  test('/privacidade explica a conexão direta e o IP', async () => {
    const res = await request(app).get('/privacidade');
    expect(res.text).toMatch(/Conexão direta com a OpenAI/);
    expect(res.text).toMatch(/endereço IP/);
  });

  test('o worklet de áudio é servido', async () => {
    const res = await request(app).get('/javascripts/audio-pcm.js');
    expect(res.status).toBe(200);
    expect(res.text).toContain("registerProcessor(\"coletor-pcm\"");
  });
});
