// Testes de comportamento do front-end (main.js + audio.js) sem navegador real e sem rede.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const MAIN_JS = fs.readFileSync(path.join(__dirname, '..', 'public', 'javascripts', 'main.js'), 'utf8');
const AUDIO_JS = fs.readFileSync(path.join(__dirname, '..', 'public', 'javascripts', 'audio.js'), 'utf8');

class FakeClassList {
  constructor() { this.set = new Set(); }
  add(...names) { names.forEach(n => this.set.add(n)); }
  remove(...names) { names.forEach(n => this.set.delete(n)); }
  toggle(name, force) {
    if (force === undefined) return this.set.has(name) ? (this.set.delete(name), false) : (this.set.add(name), true);
    if (force) this.set.add(name);
    else this.set.delete(name);
    return Boolean(force);
  }
  contains(name) { return this.set.has(name); }
}

class FakeElement {
  constructor(id = '') {
    this.id = id;
    this.classList = new FakeClassList();
    this.listeners = new Map();
    this.attributes = new Map();
    this.dataset = {};
    this.children = [];
    this.value = '';
    this.textContent = '';
    this.checked = false;
    this.disabled = false;
    this.readOnly = false;
    this.inert = false;
  }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }
  dispatchEvent(ev) {
    const evento = typeof ev === 'string' ? { type: ev } : ev;
    for (const fn of this.listeners.get(evento.type) || []) fn(evento);
    return true;
  }
  click() { return this.dispatchEvent({ type: 'click', target: this }); }
  setAttribute(k, v) { this.attributes.set(k, String(v)); }
  getAttribute(k) { return this.attributes.get(k) ?? null; }
  removeAttribute(k) { this.attributes.delete(k); }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = [...nodes]; }
  focus() {}
  scrollIntoView() {}
  setSelectionRange() {}
}

function criarAmbiente({ tamanhoBlob = 128 } = {}) {
  const ids = [
    'letterInput', 'sendBtn', 'consentData', 'consentTransfer', 'consentPolicy',
    'consentBlock', 'revokeBtn', 'revokeStatus', 'copyBtn', 'downloadBtn',
    'resetBtn', 'skipBtn', 'stepsRow', 'sendHint', 'micSlot', 'charCount',
    'dots', 'formError', 'sendLabel', 'errorBox', 'errorMessage', 'resultGrid',
    'cvvBar', 'status', 'responseText', 'responseFull', 'respTitle', 'respSub',
    'offlineBadge', 'emotionChip', 'emotionLabel', 'recsCard', 'recsGrid',
    'actionStatus', 'resultAnchor', 'micStart', 'micRecording', 'micTimer',
    'micStop', 'micReview', 'micPlay', 'micRedo', 'micSend', 'micSendLabel',
    'micNote', 'micMessage', 'micStatus',
  ];
  const elements = new Map(ids.map(id => [id, new FakeElement(id)]));
  elements.get('consentBlock').dataset.versao = 'v3';
  elements.get('micSlot').classList.add('hidden');
  elements.get('micRecording').classList.add('hidden');
  elements.get('micReview').classList.add('hidden');
  elements.get('micNote').classList.add('hidden');
  elements.get('micMessage').classList.add('hidden');
  elements.get('formError').classList.add('hidden');

  const streams = [];
  const recorders = [];
  let getUserMediaImpl = async () => {
    const tracks = [{ stop: jest.fn(), stopped: false }];
    tracks[0].stop = jest.fn(() => { tracks[0].stopped = true; });
    const s = { getTracks: () => tracks };
    streams.push(s);
    return s;
  };

  class FakeMediaRecorder {
    static isTypeSupported(mime) { return mime === 'audio/webm;codecs=opus'; }
    constructor(stream, options) {
      this.stream = stream;
      this.options = options;
      this.mimeType = options?.mimeType || 'audio/webm';
      this.state = 'inactive';
      this.listeners = new Map();
      recorders.push(this);
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }
    emit(type, payload = {}) {
      for (const fn of this.listeners.get(type) || []) fn(payload);
    }
    start() { this.state = 'recording'; }
    stop() {
      if (this.state === 'inactive') return;
      this.state = 'inactive';
      this.emit('dataavailable', { data: { size: tamanhoBlob, type: this.mimeType } });
      this.emit('stop', {});
    }
  }

  class FakeBlob {
    constructor(parts, opts = {}) {
      this.size = parts.reduce((acc, p) => acc + (p?.size || 0), 0);
      this.type = opts.type || 'audio/webm';
    }
  }

  const fetchMock = jest.fn();
  const windowListeners = new Map();
  const store = new Map();

  const ctx = {
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    Date,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Promise,
    Error,
    TypeError,
    URL: class extends URL {
      static createObjectURL() { return 'blob:fake'; }
      static revokeObjectURL() {}
    },
    Blob: FakeBlob,
    FormData: class {
      constructor() { this.campos = []; }
      append(k, v) { this.campos.push([k, v]); }
    },
    AbortController,
    Event: class { constructor(type) { this.type = type; } },
    CustomEvent: class { constructor(type) { this.type = type; } },
    MediaRecorder: FakeMediaRecorder,
    Audio: class {
      addEventListener() {}
      play() { return Promise.resolve(); }
      pause() {}
    },
    localStorage: {
      getItem: k => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: k => store.delete(k),
    },
    navigator: {
      mediaDevices: { getUserMedia: (...a) => getUserMediaImpl(...a) },
      clipboard: { writeText: async () => {} },
    },
    document: {
      activeElement: null,
      body: new FakeElement('body'),
      getElementById: id => elements.get(id) || null,
      createElement: tag => new FakeElement(tag),
    },
    window: {
      isSecureContext: true,
      MediaRecorder: FakeMediaRecorder,
      matchMedia: () => ({ matches: false }),
      scrollTo: () => {},
      getSelection: () => ({ selectAllChildren: () => {} }),
      addEventListener: (t, fn) => {
        if (!windowListeners.has(t)) windowListeners.set(t, []);
        windowListeners.get(t).push(fn);
      },
    },
    fetch: fetchMock,
  };
  ctx.globalThis = ctx;

  vm.createContext(ctx);
  vm.runInContext(MAIN_JS, ctx);
  vm.runInContext(AUDIO_JS, ctx);

  function aceitarConsentimentos() {
    for (const id of ['consentData', 'consentTransfer', 'consentPolicy']) {
      const el = elements.get(id);
      el.checked = true;
      el.dispatchEvent({ type: 'change' });
    }
  }

  return {
    elements,
    streams,
    recorders,
    fetchMock,
    aceitarConsentimentos,
    setGetUserMedia: fn => { getUserMediaImpl = fn; },
    limpar: () => {
      for (const fn of windowListeners.get('pagehide') || []) fn();
    },
  };
}

const envs = [];
afterEach(() => {
  while (envs.length) envs.pop().limpar();
});

const flush = () => new Promise(r => setTimeout(r, 0));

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
