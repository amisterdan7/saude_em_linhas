// Testes de comportamento do front-end (main.js + audio.js) sem navegador real e sem rede.
// Sem WebSocket/AudioContext na página falsa: aqui roda só o fluxo antigo (gravar → TRANSCREVER),
// que também é o plano B do modo ao vivo (ver tests/audio-ao-vivo.test.js).
const { criarAmbiente, flush } = require('./mocks/front');

const envs = [];
afterEach(() => {
  while (envs.length) envs.pop().limpar();
});

test('MediaRecorder usa audioBitsPerSecond: 32000', async () => {
  const env = criarAmbiente();
  envs.push(env);
  env.aceitarConsentimentos();

  env.elements.get('micStart').click();
  await flush();

  expect(env.recorders).toHaveLength(1);
  expect(env.recorders[0].options).toEqual({
    mimeType: 'audio/webm;codecs=opus',
    audioBitsPerSecond: 32000,
  });
});

test('clique duplo durante pedido de permissão não abre segundo stream', async () => {
  const env = criarAmbiente();
  envs.push(env);
  env.aceitarConsentimentos();

  let resolver;
  const spy = jest.fn(() => new Promise(r => { resolver = r; }));
  env.setGetUserMedia(spy);

  env.elements.get('micStart').click();
  env.elements.get('micStart').click();
  expect(spy).toHaveBeenCalledTimes(1);

  const track = { stop: jest.fn() };
  resolver({ getTracks: () => [track] });
  await flush();

  expect(env.recorders).toHaveLength(1);
});

test('revogar consentimento ou desmarcar caixa durante gravação para, solta microfone e descarta áudio', async () => {
  const env = criarAmbiente();
  envs.push(env);
  env.aceitarConsentimentos();

  env.elements.get('micStart').click();
  await flush();

  const rec = env.recorders[0];
  const track = env.streams[0].getTracks()[0];
  expect(rec.state).toBe('recording');

  // Desmarca uma das caixas de consentimento durante a gravação
  const caixa = env.elements.get('consentTransfer');
  caixa.checked = false;
  caixa.dispatchEvent({ type: 'change' });

  expect(rec.state).toBe('inactive');
  expect(track.stop).toHaveBeenCalled();
  // O botão do microfone continua clicável (para reabrir o modal de consentimento), sem estar gravando
  expect(env.elements.get('consentStatus').classList.contains('hidden')).toBe(true);
  expect(env.elements.get('micStart').classList.contains('hidden')).toBe(false);
  expect(env.elements.get('micRecording').classList.contains('hidden')).toBe(true);
  expect(env.elements.get('micReview').classList.contains('hidden')).toBe(true);

  // Também funciona ao clicar em Revogar consentimento durante uma nova gravação
  env.aceitarConsentimentos();
  env.elements.get('micStart').click();
  await flush();
  const rec2 = env.recorders[1];
  const track2 = env.streams[1].getTracks()[0];

  env.elements.get('revokeBtn').click();
  expect(rec2.state).toBe('inactive');
  expect(track2.stop).toHaveBeenCalled();
  expect(env.elements.get('micReview').classList.contains('hidden')).toBe(true);
});

test('áudio maior que 4 MB é bloqueado antes do fetch e mostra aviso claro', async () => {
  const env = criarAmbiente({ tamanhoBlob: 4 * 1024 * 1024 + 1 });
  envs.push(env);
  env.aceitarConsentimentos();

  env.elements.get('micStart').click();
  await flush();
  env.elements.get('micStop').click();
  env.elements.get('micSend').click();
  await flush();

  expect(env.fetchMock).not.toHaveBeenCalled();
  expect(env.elements.get('micMessage').textContent).toMatch(/4 MB/i);
  expect(env.elements.get('micMessage').classList.contains('mic-message-error')).toBe(true);
});

test('avisa corte quando o servidor devolve cortado: true mesmo com caixa vazia', async () => {
  const env = criarAmbiente();
  envs.push(env);
  env.aceitarConsentimentos();
  env.fetchMock.mockResolvedValueOnce({
    ok: true,
    json: async () => ({ texto: 'a'.repeat(2000), cortado: true }),
  });

  env.elements.get('micStart').click();
  await flush();
  env.elements.get('micStop').click();
  env.elements.get('micSend').click();
  await flush();

  expect(env.elements.get('letterInput').value).toHaveLength(2000);
  expect(env.elements.get('micMessage').textContent).toMatch(/2000 caracteres.*cortado/i);
});

test('NOVA CARTA para e descarta gravação e ignora transcrição atrasada', async () => {
  const env = criarAmbiente();
  envs.push(env);
  env.aceitarConsentimentos();

  let resolverFetch;
  env.fetchMock.mockImplementationOnce(() => new Promise(r => { resolverFetch = r; }));

  env.elements.get('micStart').click();
  await flush();
  env.elements.get('micStop').click();
  env.elements.get('micSend').click();
  await flush();

  // Clica em NOVA CARTA antes do /transcrever responder
  env.elements.get('resetBtn').click();

  resolverFetch({
    ok: true,
    json: async () => ({ texto: 'texto antigo atrasado', cortado: false }),
  });
  await flush();

  expect(env.elements.get('letterInput').value).toBe('');
  expect(env.elements.get('micStart').classList.contains('hidden')).toBe(false);
});

test('enquanto a carta está sendo enviada, transcrição atrasada não altera a caixa', async () => {
  const env = criarAmbiente();
  envs.push(env);
  env.aceitarConsentimentos();

  let resolverTranscricao;
  let resolverRelato;
  env.fetchMock.mockImplementation((url) => {
    if (url === '/transcrever') return new Promise(r => { resolverTranscricao = r; });
    if (url === '/relato') return new Promise(r => { resolverRelato = r; });
    throw new Error(`URL inesperada: ${url}`);
  });

  env.elements.get('letterInput').value = 'Texto já digitado pelo usuário';
  env.elements.get('micStart').click();
  await flush();
  env.elements.get('micStop').click();
  env.elements.get('micSend').click();
  await flush();

  // Dispara envio da carta enquanto /transcrever ainda está em andamento
  env.elements.get('sendBtn').click();
  expect(env.elements.get('letterInput').readOnly).toBe(true);
  expect(env.elements.get('micSlot').inert).toBe(true);

  resolverTranscricao({
    ok: true,
    json: async () => ({ texto: 'transcrição que chegou durante o envio', cortado: false }),
  });
  await flush();

  expect(env.elements.get('letterInput').value).toBe('Texto já digitado pelo usuário');

  resolverRelato({
    ok: true,
    json: async () => ({
      conselho: 'Olá, estamos com você.',
      nivel_urgencia: 1,
      emocao: { nome_emocao: 'cansaço', categoria: 'burnout', nivel_risco: 'medio' },
      musicas: [],
      livros: [],
      links: [],
    }),
  });
  await flush();
});

test('enviar a carta durante a gravação para a gravação, solta o microfone e descarta o áudio', async () => {
  const env = criarAmbiente();
  envs.push(env);
  env.aceitarConsentimentos();

  let resolverRelato;
  env.fetchMock.mockImplementation((url) => {
    if (url === '/relato') return new Promise(r => { resolverRelato = r; });
    throw new Error(`URL inesperada: ${url}`);
  });

  env.elements.get('letterInput').value = 'Texto pronto para envio com mais de 10 caracteres.';
  env.elements.get('micStart').click();
  await flush();

  const rec = env.recorders[0];
  const track = env.streams[0].getTracks()[0];
  expect(rec.state).toBe('recording');
  expect(track.stop).not.toHaveBeenCalled();

  env.elements.get('sendBtn').click();

  expect(rec.state).toBe('inactive');
  expect(track.stop).toHaveBeenCalled();
  expect(env.elements.get('micRecording').classList.contains('hidden')).toBe(true);
  expect(env.elements.get('micReview').classList.contains('hidden')).toBe(true);
  expect(env.elements.get('micStart').classList.contains('hidden')).toBe(false);

  resolverRelato({
    ok: true,
    json: async () => ({
      conselho: 'Olá, estamos com você.',
      nivel_urgencia: 1,
      emocao: { nome_emocao: 'cansaço', categoria: 'burnout', nivel_risco: 'medio' },
      musicas: [],
      livros: [],
      links: [],
    }),
  });
  await flush();

  expect(rec.state).toBe('inactive');
  expect(env.elements.get('micSlot').inert).toBe(false);
});

describe('resiliência de voz, telemetria visual e aviso Just-in-Time', () => {
  test('Plano B (sem modo ao vivo) NÃO exibe aviso Just-in-Time de exposição de IP à OpenAI', async () => {
    const env = criarAmbiente(); // aoVivo = false
    envs.push(env);
    env.aceitarConsentimentos({ avisoVoz: false });

    env.elements.get('micStart').click();
    await flush();

    expect(env.elements.get('micJitNotice').classList.contains('hidden')).toBe(true);
    expect(env.recorders).toHaveLength(1);
    expect(env.recorders[0].state).toBe('recording');
  });

  test('no modo ao vivo, exibe aviso Just-in-Time antes da primeira gravação da sessão e inicia após confirmar', async () => {
    const env = criarAmbiente({ aoVivo: true });
    envs.push(env);
    env.aceitarConsentimentos({ avisoVoz: false });
    env.fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        token: 'ek_teste',
        expira_em: 1900000000,
        url: 'wss://api.openai.com/v1/realtime?intent=transcription',
        amostragem: 24000,
      }),
    });

    env.elements.get('micStart').click();
    await flush();

    // Ainda não pediu microfone nem sessão: abriu aviso JIT
    expect(env.fetchMock).not.toHaveBeenCalled();
    expect(env.sockets).toHaveLength(0);
    expect(env.elements.get('micJitNotice').classList.contains('hidden')).toBe(false);

    // Cancelar fecha o aviso sem gravar
    env.elements.get('micJitCancel').click();
    expect(env.elements.get('micJitNotice').classList.contains('hidden')).toBe(true);
    expect(env.sockets).toHaveLength(0);

    // Clicar de novo e confirmar grava e persiste flag em sessionStorage
    env.elements.get('micStart').click();
    env.elements.get('micJitConfirm').click();
    await flush();

    expect(env.elements.get('micJitNotice').classList.contains('hidden')).toBe(true);
    expect(env.sessionStore.get('saude-em-linhas:aviso-voz')).toBe('1');
    expect(env.localStorageMock.setItem).not.toHaveBeenCalled();
    expect(env.sockets).toHaveLength(1);
  });

  test('botão DESCARTAR durante gravação para, solta microfone e não vai para revisão nem transcrição', async () => {
    const env = criarAmbiente();
    envs.push(env);
    env.aceitarConsentimentos();

    env.elements.get('micStart').click();
    await flush();

    const rec = env.recorders[0];
    const track = env.streams[0].getTracks()[0];
    expect(rec.state).toBe('recording');

    env.elements.get('micDiscard').click();
    await flush();

    expect(rec.state).toBe('inactive');
    expect(track.stop).toHaveBeenCalled();
    expect(env.fetchMock).not.toHaveBeenCalled();
    expect(env.elements.get('micReview').classList.contains('hidden')).toBe(true);
    expect(env.elements.get('micStart').classList.contains('hidden')).toBe(false);
    expect(env.elements.get('micMessage').textContent).toMatch(/descartada/i);
  });

  test('medidor visual de nível via AnalyserNode reage ao som e avisa silêncio contínuo em 5 s', async () => {
    jest.useFakeTimers();
    try {
      const env = criarAmbiente({ comAnalisador: true });
      envs.push(env);
      env.aceitarConsentimentos();

      env.setAmplitudeAnalisador(0);
      env.elements.get('micStart').click();
      await jest.advanceTimersByTimeAsync(10);

      expect(env.elements.get('micMeter').classList.contains('hidden')).toBe(false);
      expect(env.elements.get('micMeter').dataset.nivel).toBe('0');

      // Após 5 segundos sem som → exibe aviso não intrusivo
      await jest.advanceTimersByTimeAsync(5100);
      expect(env.elements.get('micMessage').textContent).toMatch(/Nenhum som detectado/i);

      // Quando o som chega → medidor sobe e limpa o aviso de silêncio
      env.setAmplitudeAnalisador(0.2);
      await jest.advanceTimersByTimeAsync(150);
      expect(Number(env.elements.get('micMeter').dataset.nivel)).toBeGreaterThan(0);
      expect(env.elements.get('micBar1').classList.contains('active')).toBe(true);
      expect(env.elements.get('micMessage').textContent).toBe('');
    } finally {
      jest.useRealTimers();
    }
  });

  test('diferencia erro de permissão negada vs áudio vazio vs falha de rede e oferece recuperação', async () => {
    // 1. Permissão negada
    const env1 = criarAmbiente();
    envs.push(env1);
    env1.aceitarConsentimentos();
    env1.setGetUserMedia(async () => {
      throw Object.assign(new Error('denied'), { name: 'NotAllowedError' });
    });

    env1.elements.get('micStart').click();
    await flush();

    expect(env1.elements.get('micMessage').textContent).toMatch(/permissão do microfone negada/i);
    expect(env1.elements.get('micErrorActions').classList.contains('hidden')).toBe(false);
    expect(env1.elements.get('micRetryBtn').classList.contains('hidden')).toBe(false);

    // "Continuar digitando" foca a textarea e limpa ações de erro
    env1.elements.get('micTypeBtn').click();
    expect(env1.document.activeElement).toBe(env1.elements.get('letterInput'));
    expect(env1.elements.get('micErrorActions').classList.contains('hidden')).toBe(true);

    // 2. Áudio vazio (blob de 0 bytes)
    const env2 = criarAmbiente({ tamanhoBlob: 0 });
    envs.push(env2);
    env2.aceitarConsentimentos();
    env2.elements.get('micStart').click();
    await flush();
    env2.elements.get('micStop').click();

    expect(env2.elements.get('micMessage').textContent).toMatch(/vazia ou silenciosa/i);
    expect(env2.elements.get('micErrorActions').classList.contains('hidden')).toBe(false);

    // 3. Falha de rede na transcrição + "Tentar novamente" reenvia o áudio sem regravar
    const env3 = criarAmbiente();
    envs.push(env3);
    env3.aceitarConsentimentos();
    env3.fetchMock
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce({ ok: true, json: async () => ({ texto: 'Transcrição recuperada.', cortado: false }) });

    env3.elements.get('micStart').click();
    await flush();
    env3.elements.get('micStop').click();
    env3.elements.get('micSend').click();
    await flush();

    expect(env3.elements.get('micMessage').textContent).toMatch(/falha de rede/i);
    expect(env3.elements.get('micErrorActions').classList.contains('hidden')).toBe(false);

    env3.elements.get('micRetryBtn').click();
    await flush();

    expect(env3.fetchMock).toHaveBeenCalledTimes(2);
    expect(env3.elements.get('letterInput').value).toBe('Transcrição recuperada.');
  });

  test('na revisão do áudio com caixa vazia, #sendBtn fica discreto (.btn-send-muted) e ganha destaque após TRANSCREVER', async () => {
    const env = criarAmbiente();
    envs.push(env);
    env.aceitarConsentimentos();
    env.fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ texto: 'Transcrição concluída com mais de dez caracteres.', cortado: false }),
    });

    const sendBtn = env.elements.get('sendBtn');
    expect(sendBtn.classList.contains('btn-send-muted')).toBe(true);

    env.elements.get('micStart').click();
    await flush();
    env.elements.get('micStop').click();

    expect(env.elements.get('micReview').classList.contains('hidden')).toBe(false);
    expect(sendBtn.classList.contains('btn-send-muted')).toBe(true);

    env.elements.get('micSend').click();
    await flush();

    expect(env.elements.get('micReview').classList.contains('hidden')).toBe(true);
    expect(sendBtn.classList.contains('btn-send-muted')).toBe(false);
  });

  test('constraints ideais no getUserMedia com fallback automático para { audio: true } em OverconstrainedError', async () => {
    const env = criarAmbiente();
    envs.push(env);
    env.aceitarConsentimentos();

    const chamadas = [];
    env.setGetUserMedia(async (constraints) => {
      chamadas.push(constraints);
      if (chamadas.length === 1) {
        throw Object.assign(new Error('constraint não suportada'), { name: 'OverconstrainedError' });
      }
      return { getTracks: () => [{ stop: jest.fn() }] };
    });

    env.elements.get('micStart').click();
    await flush();

    expect(chamadas).toEqual([
      {
        audio: {
          channelCount: { ideal: 1 },
          sampleRate: { ideal: 24000 },
          echoCancellation: { ideal: true },
          noiseSuppression: { ideal: true },
          autoGainControl: { ideal: true },
        },
      },
      { audio: true },
    ]);
    expect(env.recorders).toHaveLength(1);
    expect(env.recorders[0].state).toBe('recording');
  });

  test('iniciar nova gravação após erro 502 oculta #errorBox e resposta offline anteriores', async () => {
    const env = criarAmbiente();
    envs.push(env);
    env.aceitarConsentimentos();
    env.fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 502,
      json: async () => ({ erro: 'IA indisponível no momento.' }),
    });

    const input = env.elements.get('letterInput');
    input.value = 'Relato para provocar resposta offline após 502.';
    input.dispatchEvent({ type: 'input' });
    env.elements.get('sendBtn').click();
    await flush();

    expect(env.elements.get('errorBox').classList.contains('hidden')).toBe(false);
    expect(env.elements.get('resultGrid').classList.contains('hidden')).toBe(false);
    expect(env.elements.get('offlineBadge').classList.contains('hidden')).toBe(false);

    env.elements.get('micStart').click();
    await flush();

    expect(env.elements.get('errorBox').classList.contains('hidden')).toBe(true);
    expect(env.elements.get('resultGrid').classList.contains('hidden')).toBe(true);
    expect(env.elements.get('cvvBar').classList.contains('hidden')).toBe(true);
  });
});
