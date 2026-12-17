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
const { VERSAO_POLITICA } = require('../../services/service.policy');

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
  constructor(id = '', doc = null) {
    this.id = id;
    this._doc = doc;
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
    this.open = false;
  }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }
  dispatchEvent(ev) {
    const evento = typeof ev === 'string' ? { type: ev } : ev;
    if (!evento.target) evento.target = this;
    for (const fn of this.listeners.get(evento.type) || []) fn(evento);
    return true;
  }
  click() { return this.dispatchEvent({ type: 'click', target: this }); }
  setAttribute(k, v) { this.attributes.set(k, String(v)); }
  getAttribute(k) { return this.attributes.get(k) ?? null; }
  removeAttribute(k) { this.attributes.delete(k); }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = [...nodes]; }
  remove() {}
  showModal() { this.open = true; }
  close() { this.open = false; }
  focus() {
    if (this._doc) this._doc.activeElement = this;
  }
  scrollIntoView() {}
  setSelectionRange() {}
}

function criarAmbiente({ tamanhoBlob = 128, aoVivo = false, comAnalisador = false, mobile = false, respeitarSampleRate = false } = {}) {
  const doc = {
    activeElement: null,
    body: null,
    getElementById: null,
    createElement: null,
  };
  doc.body = new FakeElement('body', doc);

  const ids = [
    'letterInput', 'sendBtn', 'consentModal', 'consentBlock',
    'consentIa', 'consentTransfer', 'consentPolicy', 'consentSave',
    'consentError', 'consentConfirmBtn', 'consentCancelBtn', 'consentCloseBtn',
    'consentStatus', 'reviewConsentBtn',
    'starterChip1', 'starterChip2', 'starterChip3',
    'starterConfirm', 'starterConfirmYes', 'starterConfirmNo',
    'sendProgress', 'sendStep1', 'sendStep2', 'sendStep3', 'cancelSendBtn',
    'revokeBtn', 'revokeStatus', 'copyBtn', 'downloadBtn',
    'resetBtn', 'skipBtn', 'stepsRow', 'timelineDetails', 'micSlot', 'charCount',
    'dots', 'formError', 'sendLabel', 'errorBox', 'errorMessage', 'resultGrid',
    'cvvBar', 'status', 'responseText', 'responseFull', 'respTitle', 'respSub',
    'offlineBadge', 'emotionChip', 'emotionLabel', 'recsCard', 'recsGrid',
    'actionStatus', 'resultAnchor',
    'deletionPanel', 'deletionCode', 'copyCodeBtn', 'deleteLetterBtn',
    'deleteConfirmBox', 'deleteConfirmBtn', 'deleteCancelBtn', 'deletionStatus',
    'micStart', 'micRecording', 'micMeter', 'micBar1', 'micBar2', 'micBar3', 'micBar4', 'micBar5',
    'micTimer', 'micStop', 'micDiscard', 'micReview', 'micPlay', 'micRedo', 'micSend', 'micSendLabel',
    'micUndo', 'micLive', 'micJitNotice', 'micJitConfirm', 'micJitCancel',
    'micNote', 'micMessage', 'micErrorActions', 'micRetryBtn', 'micTypeBtn', 'micStatus',
  ];
  const elements = new Map(ids.map(id => [id, new FakeElement(id, doc)]));
  elements.get('consentBlock').dataset.versao = VERSAO_POLITICA;
  elements.get('timelineDetails').open = true;
  elements.get('starterChip1').dataset.starter = 'Esta semana tem sido muito pesada no trabalho e ';
  elements.get('starterChip2').dataset.starter = 'Estou sentindo muita ansiedade hoje, com o coração acelerado porque ';
  elements.get('starterChip3').dataset.starter = 'Tenho sentido uma sensação de esgotamento constante no trabalho e ';

  for (const id of [
    'consentModal', 'consentError', 'consentStatus', 'starterConfirm', 'sendProgress',
    'deletionPanel', 'deleteConfirmBox', 'resultGrid', 'offlineBadge', 'errorBox', 'cvvBar', 'skipBtn',
    'micSlot', 'micRecording', 'micMeter', 'micReview', 'micUndo', 'micLive',
    'micJitNotice', 'micNote', 'micMessage', 'micErrorActions', 'formError',
  ]) {
    elements.get(id).classList.add('hidden');
  }

  doc.getElementById = id => elements.get(id) || null;
  doc.createElement = tag => new FakeElement(tag, doc);

  const streams = [];
  const recorders = [];
  const getUserMediaCalls = [];
  let getUserMediaImpl = async (constraints) => {
    const tracks = [{ stop: jest.fn(), stopped: false }];
    tracks[0].stop = jest.fn(() => { tracks[0].stopped = true; });
    const s = { getTracks: () => tracks, constraints };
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

  // ── Modo ao vivo e analisador: WebSocket, AudioContext e AudioWorkletNode falsos ──
  const sockets = [];
  const contextos = [];
  const nos = [];
  let amplitudeAnalisador = 0;

  class FakeAudioContext {
    constructor(opcoes) {
      this.opcoes = opcoes;
      this.sampleRate = (respeitarSampleRate && opcoes?.sampleRate) || 48000;
      this.state = 'running';
      this.destination = {};
      this.audioWorklet = { addModule: jest.fn(async () => {}) };
      this.createMediaStreamSource = jest.fn(() => ({ connect() {}, disconnect() {} }));
      this.createGain = jest.fn(() => ({ gain: { value: 1 }, connect() {}, disconnect() {} }));
      this.close = jest.fn(async () => { this.state = 'closed'; });
      if (comAnalisador) {
        this.createAnalyser = jest.fn(() => ({
          fftSize: 256,
          connect() {},
          disconnect() {},
          getFloatTimeDomainData(arr) {
            arr.fill(amplitudeAnalisador);
          },
        }));
      }
      contextos.push(this);
    }
    resume() { this.state = 'running'; return Promise.resolve(); }
  }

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
  const clipboardWriteMock = jest.fn(async () => {});
  const windowListeners = new Map();
  const localStore = new Map();
  const sessionStore = new Map();

  const localStorageMock = {
    getItem: jest.fn(k => localStore.get(k) ?? null),
    setItem: jest.fn((k, v) => localStore.set(k, String(v))),
    removeItem: jest.fn(k => localStore.delete(k)),
  };

  const sessionStorageMock = {
    getItem: jest.fn(k => sessionStore.get(k) ?? null),
    setItem: jest.fn((k, v) => sessionStore.set(k, String(v))),
    removeItem: jest.fn(k => sessionStore.delete(k)),
  };

  const window = {
    isSecureContext: true,
    MediaRecorder: FakeMediaRecorder,
    matchMedia: query => ({ matches: mobile && query.includes('max-width: 680px') }),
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
    Float32Array,
    Uint8Array,
    Int16Array,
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
    CustomEvent: class {
      constructor(type, opts = {}) {
        this.type = type;
        this.detail = opts.detail;
      }
    },
    MediaRecorder: FakeMediaRecorder,
    Audio: class {
      addEventListener() {}
      play() { return Promise.resolve(); }
      pause() {}
    },
    localStorage: localStorageMock,
    sessionStorage: sessionStorageMock,
    navigator: {
      mediaDevices: {
        getUserMedia: (...a) => {
          getUserMediaCalls.push(a[0]);
          return getUserMediaImpl(...a);
        },
      },
      clipboard: { writeText: clipboardWriteMock },
    },
    document: doc,
    window,
    fetch: fetchMock,
  };

  if (aoVivo) {
    for (const alvo of [ctx, window]) {
      alvo.WebSocket = FakeWebSocket;
      alvo.AudioContext = FakeAudioContext;
      alvo.AudioWorkletNode = FakeAudioWorkletNode;
    }
  } else if (comAnalisador) {
    for (const alvo of [ctx, window]) {
      alvo.AudioContext = FakeAudioContext;
    }
  }
  ctx.globalThis = ctx;

  vm.createContext(ctx);
  vm.runInContext(MAIN_JS, ctx);
  vm.runInContext(AUDIO_JS, ctx);

  function aceitarConsentimentos({ salvar = false, avisoVoz = true } = {}) {
    elements.get('reviewConsentBtn').click();
    for (const id of ['consentIa', 'consentTransfer', 'consentPolicy']) {
      elements.get(id).checked = true;
    }
    elements.get('consentSave').checked = Boolean(salvar);
    elements.get('consentConfirmBtn').click();
    if (avisoVoz) {
      sessionStore.set('saude-em-linhas:aviso-voz', '1');
    } else {
      sessionStore.delete('saude-em-linhas:aviso-voz');
    }
  }

  return {
    elements,
    document: doc,
    window,
    streams,
    recorders,
    getUserMediaCalls,
    sockets,
    contextos,
    nos,
    fetchMock,
    clipboardWriteMock,
    localStorageMock,
    sessionStorageMock,
    localStore,
    sessionStore,
    aceitarConsentimentos,
    setAmplitudeAnalisador: val => { amplitudeAnalisador = val; },
    setGetUserMedia: fn => { getUserMediaImpl = fn; },
    limpar: () => {
      for (const fn of windowListeners.get('pagehide') || []) fn();
    },
  };
}

module.exports = { criarAmbiente, flush, FakeElement, MAIN_JS, AUDIO_JS };
