// Página falsa para testar main.js + audio.js sem navegador real e sem rede.
//
// Uso num teste:
//   const { criarAmbiente, flush } = require('./mocks/front');
//   const env = criarAmbiente();                 // sem WebSocket/AudioContext → só o fluxo antigo (plano B)
//   const env = criarAmbiente({ aoVivo: true }); // com WebSocket, AudioContext e AudioWorklet falsos
//   env.aceitarConsentimentos();
//   env.elements.get('micStart').click();
//   env.sockets[0].abrir(); env.sockets[0].receber({ type: '...' });
//   env.limpar();                                // dispara pagehide (no afterEach)
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const MAIN_JS = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'javascripts', 'main.js'), 'utf8');
const AUDIO_JS = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'javascripts', 'audio.js'), 'utf8');

const flush = () => new Promise(r => setTimeout(r, 0));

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

function criarAmbiente({ tamanhoBlob = 128, aoVivo = false } = {}) {
  const ids = [
    'letterInput', 'sendBtn', 'consentData', 'consentTransfer', 'consentPolicy',
    'consentBlock', 'revokeBtn', 'revokeStatus', 'copyBtn', 'downloadBtn',
    'resetBtn', 'skipBtn', 'stepsRow', 'sendHint', 'micSlot', 'charCount',
    'dots', 'formError', 'sendLabel', 'errorBox', 'errorMessage', 'resultGrid',
    'cvvBar', 'status', 'responseText', 'responseFull', 'respTitle', 'respSub',
    'offlineBadge', 'emotionChip', 'emotionLabel', 'recsCard', 'recsGrid',
    'actionStatus', 'resultAnchor', 'micStart', 'micRecording', 'micTimer',
    'micStop', 'micReview', 'micPlay', 'micRedo', 'micSend', 'micSendLabel',
    'micUndo', 'micLive', 'micNote', 'micMessage', 'micStatus',
  ];
  const elements = new Map(ids.map(id => [id, new FakeElement(id)]));
  elements.get('consentBlock').dataset.versao = 'v3';
  for (const id of ['micSlot', 'micRecording', 'micReview', 'micUndo', 'micLive', 'micNote', 'micMessage', 'formError'])
    elements.get(id).classList.add('hidden');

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

  // ── Modo ao vivo: WebSocket, AudioContext e AudioWorkletNode falsos ──
  const sockets = [];
  const contextos = [];
  const nos = [];

  class FakeWebSocket {
    constructor(url, protocolos) {
      this.url = url;
      this.protocolos = protocolos;
      this.readyState = 0;
      this.enviados = [];
      this.onopen = null;
      this.onmessage = null;
      this.onerror = null;
      this.onclose = null;
      sockets.push(this);
    }
    send(dados) { this.enviados.push(JSON.parse(dados)); }
    close() {
      if (this.readyState === 3) return;
      this.readyState = 3;
      this.fechadoPeloCliente = true;
      this.onclose?.({});
    }
    // Ações do "servidor" da OpenAI
    abrir() { this.readyState = 1; this.onopen?.({}); }
    receber(evento) { this.onmessage?.({ data: JSON.stringify(evento) }); }
    falhar() { this.onerror?.({}); this.readyState = 3; this.onclose?.({}); }
    cair() { this.readyState = 3; this.onclose?.({}); }
    tipos() { return this.enviados.map(e => e.type); }
  }

  class FakeAudioContext {
    constructor() {
      this.sampleRate = 48000;
      this.state = 'running';
      this.destination = {};
      this.audioWorklet = { addModule: jest.fn(async () => {}) };
      this.close = jest.fn(async () => { this.state = 'closed'; });
      contextos.push(this);
    }
    resume() { this.state = 'running'; return Promise.resolve(); }
    createMediaStreamSource() { return { connect() {} }; }
    createGain() { return { gain: { value: 1 }, connect() {} }; }
  }

  class FakeAudioWorkletNode {
    constructor(contexto, nome) {
      this.contexto = contexto;
      this.nome = nome;
      this.port = { onmessage: null };
      this.disconnect = jest.fn();
      nos.push(this);
    }
    connect() {}
    // Simula o worklet entregando um bloco de áudio (Float32Array)
    entregar(amostras) { this.port.onmessage?.({ data: amostras }); }
  }

  const fetchMock = jest.fn();
  const windowListeners = new Map();
  const store = new Map();

  const window = {
    isSecureContext: true,
    MediaRecorder: FakeMediaRecorder,
    matchMedia: () => ({ matches: false }),
    scrollTo: () => {},
    getSelection: () => ({ selectAllChildren: () => {} }),
    addEventListener: (t, fn) => {
      if (!windowListeners.has(t)) windowListeners.set(t, []);
      windowListeners.get(t).push(fn);
    },
  };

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
    btoa,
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
    window,
    fetch: fetchMock,
  };

  if (aoVivo) {
    for (const alvo of [ctx, window]) {
      alvo.WebSocket = FakeWebSocket;
      alvo.AudioContext = FakeAudioContext;
      alvo.AudioWorkletNode = FakeAudioWorkletNode;
    }
  }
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
    sockets,
    contextos,
    nos,
    fetchMock,
    aceitarConsentimentos,
    setGetUserMedia: fn => { getUserMediaImpl = fn; },
    limpar: () => {
      for (const fn of windowListeners.get('pagehide') || []) fn();
    },
  };
}

module.exports = { criarAmbiente, flush, FakeElement, AUDIO_JS };
