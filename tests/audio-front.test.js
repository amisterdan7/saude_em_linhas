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
  expect(env.elements.get('micSlot').inert).toBe(true);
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
