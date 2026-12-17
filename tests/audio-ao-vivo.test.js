// Transcrição ao vivo no front (audio.js), com WebSocket, AudioContext e AudioWorklet falsos.
// Nada de rede: o "servidor da OpenAI" é o FakeWebSocket de tests/mocks/front.js.
const { criarAmbiente, flush, AUDIO_JS } = require('./mocks/front');

const SESSAO = {
  token: 'ek_token_falso',
  expira_em: 1900000000,
  url: 'wss://api.openai.com/v1/realtime?intent=transcription',
  amostragem: 24000,
  limite_segundos: 180,
  vad: {
    limiar: 0.015,
    limiar_inicio: 0.015,
    limiar_fim: 0.009,
    silencio_ms: 0,
    pre_roll_ms: 350,
    duracao_minima_fala_ms: 0,
    duracao_maxima_trecho_ms: 22000,
  },
};

const resposta = (status, corpo) => ({ ok: status >= 200 && status < 300, status, json: async () => corpo });
const esperar = async (n = 5) => { for (let i = 0; i < n; i++) await flush(); };

const envs = [];
afterEach(() => {
  while (envs.length) envs.pop().limpar();
});

// Página pronta, com /transcrever/sessao respondendo e o /relato e /transcrever configuráveis
function montar({ sessao = resposta(200, SESSAO), rotas = {} } = {}) {
  const env = criarAmbiente({ aoVivo: true });
  envs.push(env);
  env.aceitarConsentimentos();
  env.fetchMock.mockImplementation(async (url, opcoes) => {
    if (url === '/transcrever/sessao') return typeof sessao === 'function' ? sessao(opcoes) : sessao;
    if (rotas[url]) return rotas[url](opcoes);
    throw new Error(`URL inesperada: ${url}`);
  });
  return env;
}

// Clica no microfone e abre a conexão ao vivo
async function comecar(env) {
  env.elements.get('micStart').click();
  await esperar();
  const ws = env.sockets.at(-1);
  ws.abrir();
  await esperar();
  return ws;
}

const el = (env, id) => env.elements.get(id);
const oculto = (env, id) => el(env, id).classList.contains('hidden');
const fala = () => new Float32Array(2048).fill(0.2);
const silencio = () => new Float32Array(2048);

describe('modo ao vivo — conexão', () => {
  test('pede a sessão com os aceites e abre o WebSocket com o token no subprotocolo', async () => {
    const env = montar();
    const ws = await comecar(env);

    const [url, opcoes] = env.fetchMock.mock.calls[0];
    expect(url).toBe('/transcrever/sessao');
    expect(JSON.parse(opcoes.body)).toEqual({
      consentimento_ia: true,
      consentimento_internacional: true,
      aceite_politica: true,
      versao_politica: 'v4',
    });

    expect(ws.url).toBe(SESSAO.url);
    expect(ws.protocolos).toEqual(['realtime', 'openai-insecure-api-key.ek_token_falso']);
    // a sessão vem pronta do servidor: o navegador não manda session.update
    expect(ws.tipos()).not.toContain('session.update');
    expect(env.contextos[0].audioWorklet.addModule).toHaveBeenCalledWith('/javascripts/audio-pcm.js');
    expect(env.nos).toHaveLength(1);
    expect(env.recorders).toHaveLength(0); // no modo ao vivo não há arquivo gravado
    expect(oculto(env, 'micRecording')).toBe(false);
    await new Promise(r => setTimeout(r, 60)); // anúncios saem 50 ms depois
    expect(el(env, 'micStatus').textContent).toMatch(/Transcrição ao vivo iniciada/);
  });

  test('áudio vira PCM16 em 24 kHz (base64) e a pausa fecha o trecho com commit', async () => {
    const env = montar();
    const ws = await comecar(env);

    env.nos[0].entregar(fala());
    env.nos[0].entregar(silencio());

    const appends = ws.enviados.filter(e => e.type === 'input_audio_buffer.append');
    expect(appends.length).toBe(2);
    // 2048 amostras a 48 kHz → 1024 a 24 kHz → 2048 bytes de PCM16
    expect(Buffer.from(appends[0].audio, 'base64')).toHaveLength(2048);
    expect(Buffer.from(appends[0].audio, 'base64').readInt16LE(0)).toBe(6553); // 0,2 × 32767
    expect(ws.tipos()).toContain('input_audio_buffer.commit');
  });

  test('silêncio sem fala não manda commit', async () => {
    const env = montar();
    const ws = await comecar(env);

    env.nos[0].entregar(silencio());
    env.nos[0].entregar(silencio());
    expect(ws.tipos()).not.toContain('input_audio_buffer.commit');
  });

  test('clique duplo durante o pedido de permissão não abre segunda sessão', async () => {
    const env = montar();
    let liberar;
    env.setGetUserMedia(() => new Promise(r => { liberar = r; }));

    el(env, 'micStart').click();
    el(env, 'micStart').click();
    liberar({ getTracks: () => [{ stop: jest.fn() }] });
    await esperar();

    expect(env.fetchMock).toHaveBeenCalledTimes(1);
    expect(env.sockets).toHaveLength(1);
  });

  test('o código não usa innerHTML (só textContent)', () => {
    expect(AUDIO_JS).not.toMatch(/\.innerHTML\s*=|insertAdjacentHTML|outerHTML\s*=/);
  });

  test('modo ao vivo não duplica createMediaStreamSource e alimenta medidor visual via RMS do AudioWorklet', async () => {
    const env = criarAmbiente({ aoVivo: true, comAnalisador: true });
    envs.push(env);
    env.aceitarConsentimentos();
    env.fetchMock.mockResolvedValueOnce(resposta(200, SESSAO));

    const ws = await comecar(env);
    expect(ws.readyState).toBe(1);

    // Apenas uma chamada createMediaStreamSource (para o AudioWorkletNode) e zero createAnalyser
    expect(env.contextos[0].createMediaStreamSource).toHaveBeenCalledTimes(1);
    expect(env.contextos[0].createAnalyser).not.toHaveBeenCalled();
    expect(oculto(env, 'micMeter')).toBe(false);
    expect(el(env, 'micMeter').dataset.nivel).toBe('0');

    // Bloco com fala alimenta o medidor visual via RMS sem AnalyserNode
    env.nos[0].entregar(fala());
    expect(Number(el(env, 'micMeter').dataset.nivel)).toBeGreaterThan(0);
    expect(el(env, 'micBar1').classList.contains('active')).toBe(true);
  });

  test('audio-pcm.js transfere o Float32Array com zero-copy via transferable list', () => {
    const fs = require('fs');
    const path = require('path');
    const pcmJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'javascripts', 'audio-pcm.js'), 'utf8');
    expect(pcmJs).toContain('this.port.postMessage(this.bloco, [this.bloco.buffer])');
  });
});

describe('modo ao vivo — texto', () => {
  test('texto parcial entra direto em #letterInput em tempo real, atualiza contador/botão e mostra indicador discreto em #micLive', async () => {
    const env = montar();
    const ws = await comecar(env);
    el(env, 'letterInput').value = 'Já escrevi isto.';

    ws.receber({ type: 'conversation.item.input_audio_transcription.delta', item_id: 'i1', delta: 'Hoje foi' });
    ws.receber({ type: 'conversation.item.input_audio_transcription.delta', item_id: 'i1', delta: ' difícil' });

    expect(el(env, 'letterInput').value).toBe('Já escrevi isto. Hoje foi difícil');
    expect(el(env, 'charCount').textContent).toMatch(/^33\//);
    expect(el(env, 'sendBtn').classList.contains('btn-send-muted')).toBe(false);
    expect(el(env, 'micLive').textContent).toBe('Transcrevendo ao vivo…');
    expect(oculto(env, 'micLive')).toBe(false);
  });

  test('trecho concluído substitui suavemente o parcial em #letterInput, dispara input e oculta #micLive', async () => {
    const env = montar();
    const ws = await comecar(env);
    el(env, 'letterInput').value = 'Começo da carta.';

    ws.receber({ type: 'conversation.item.input_audio_transcription.delta', item_id: 'i1', delta: 'Hoje foi' });
    expect(el(env, 'letterInput').value).toBe('Começo da carta. Hoje foi');
    ws.receber({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'i1', transcript: 'Hoje foi difícil.' });

    expect(el(env, 'letterInput').value).toBe('Começo da carta. Hoje foi difícil.');
    expect(el(env, 'charCount').textContent).toMatch(/^34\//); // main.js ouviu o evento input
    expect(el(env, 'micLive').textContent).toBe('');
    expect(oculto(env, 'micLive')).toBe(true);
  });

  test('ordenação estrita por item_id: chegada fora de ordem de completed preserva ordem cronológica na textarea', async () => {
    const env = montar();
    const ws = await comecar(env);

    // Servidor confirma os dois trechos em ordem (i1 depois i2)
    ws.receber({ type: 'input_audio_buffer.committed', item_id: 'i1' });
    ws.receber({ type: 'input_audio_buffer.committed', item_id: 'i2' });
    ws.receber({ type: 'conversation.item.input_audio_transcription.delta', item_id: 'i1', delta: 'Primeira' });
    ws.receber({ type: 'conversation.item.input_audio_transcription.delta', item_id: 'i2', delta: 'Segunda' });
    expect(el(env, 'letterInput').value).toBe('Primeira Segunda');

    // i2 completa ANTES de i1
    ws.receber({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'i2', transcript: 'Segunda frase.' });
    expect(el(env, 'letterInput').value).toBe('Primeira Segunda frase.');

    // i1 completa depois e ocupa exatamente a 1ª posição, sem duplicar nem inverter
    ws.receber({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'i1', transcript: 'Primeira frase.' });
    expect(el(env, 'letterInput').value).toBe('Primeira frase. Segunda frase.');
  });

  test('edição manual durante gravação ao vivo é preservada e novos turnos entram após o texto editado', async () => {
    const env = montar();
    const ws = await comecar(env);
    const caixa = el(env, 'letterInput');

    ws.receber({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'i1', transcript: 'Sinto cansaço.' });
    expect(caixa.value).toBe('Sinto cansaço.');

    // Usuário corrige manualmente o texto no meio da gravação
    caixa.value = 'Sinto muito cansaço no trabalho.';

    ws.receber({ type: 'conversation.item.input_audio_transcription.delta', item_id: 'i2', delta: 'E falta' });
    expect(caixa.value).toBe('Sinto muito cansaço no trabalho. E falta');

    ws.receber({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'i2', transcript: 'E falta de sono.' });
    expect(caixa.value).toBe('Sinto muito cansaço no trabalho. E falta de sono.');
  });

  test('limite de 2000 caracteres: corta, avisa e encerra a gravação', async () => {
    const env = montar();
    const ws = await comecar(env);
    const track = env.streams[0].getTracks()[0];
    el(env, 'letterInput').value = 'a'.repeat(1990);

    ws.receber({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'i1', transcript: 'texto que não cabe inteiro' });

    expect(el(env, 'letterInput').value).toHaveLength(2000);
    expect(el(env, 'letterInput').value.endsWith(' texto que')).toBe(true);
    expect(el(env, 'micMessage').textContent).toMatch(/2000 caracteres.*cortado/);
    expect(track.stop).toHaveBeenCalled();
    expect(ws.readyState).toBe(3);
  });

  test('DESFAZER remove só o texto desta gravação, mesmo com digitação no meio', async () => {
    const env = montar();
    const ws = await comecar(env);
    const caixa = el(env, 'letterInput');
    caixa.value = 'Minha carta.';

    ws.receber({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'i1', transcript: 'Primeiro trecho.' });
    caixa.value += ' Digitei isto.';
    ws.receber({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'i2', transcript: 'Segundo trecho.' });
    expect(caixa.value).toBe('Minha carta. Primeiro trecho. Digitei isto. Segundo trecho.');

    el(env, 'micStop').click();
    await esperar();
    expect(oculto(env, 'micUndo')).toBe(false);

    el(env, 'micUndo').click();
    expect(caixa.value).toBe('Minha carta. Digitei isto.');
    expect(oculto(env, 'micUndo')).toBe(true);
  });

  test('PARAR fecha o último trecho, espera a resposta e solta o microfone', async () => {
    const env = montar();
    const ws = await comecar(env);
    const track = env.streams[0].getTracks()[0];

    env.nos[0].entregar(fala()); // ainda falando quando clica em parar
    el(env, 'micStop').click();

    expect(ws.tipos()).toContain('input_audio_buffer.commit');
    expect(track.stop).toHaveBeenCalled();
    expect(env.contextos[0].close).toHaveBeenCalled();
    expect(ws.readyState).toBe(1); // espera o último trecho
    expect(el(env, 'micLive').textContent).toMatch(/Finalizando/);

    ws.receber({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'i1', transcript: 'Última frase.' });
    expect(el(env, 'letterInput').value).toBe('Última frase.');
    expect(ws.readyState).toBe(3);
    expect(oculto(env, 'micStart')).toBe(false);
    expect(oculto(env, 'micReview')).toBe(true); // OUVIR/TRANSCREVER não aparecem no modo ao vivo
    expect(el(env, 'micMessage').textContent).toMatch(/revise antes de enviar/i);
  });
});

describe('modo ao vivo — cancelamento', () => {
  async function gravandoComParcial() {
    const env = montar({
      rotas: { '/relato': () => new Promise(() => {}) },
    });
    const ws = await comecar(env);
    ws.receber({ type: 'conversation.item.input_audio_transcription.delta', item_id: 'i1', delta: 'pendente' });
    return { env, ws, track: env.streams[0].getTracks()[0] };
  }

  function conferirCancelado(env, ws, track) {
    expect(ws.readyState).toBe(3);
    expect(track.stop).toHaveBeenCalled();
    expect(env.contextos[0].close).toHaveBeenCalled();
    expect(el(env, 'micLive').textContent).toBe('');
    expect(oculto(env, 'micRecording')).toBe(true);
    // resposta atrasada da OpenAI não chega mais à caixa
    const antes = el(env, 'letterInput').value;
    ws.receber({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'i1', transcript: 'atrasado' });
    expect(el(env, 'letterInput').value).toBe(antes);
  }

  test('desmarcar o consentimento cancela sessão, microfone e texto pendente', async () => {
    const { env, ws, track } = await gravandoComParcial();
    const caixa = el(env, 'consentTransfer');
    caixa.checked = false;
    caixa.dispatchEvent({ type: 'change' });
    conferirCancelado(env, ws, track);
  });

  test('revogar o consentimento cancela tudo', async () => {
    const { env, ws, track } = await gravandoComParcial();
    el(env, 'revokeBtn').click();
    conferirCancelado(env, ws, track);
  });

  test('NOVA CARTA cancela tudo', async () => {
    const { env, ws, track } = await gravandoComParcial();
    el(env, 'resetBtn').click();
    conferirCancelado(env, ws, track);
  });

  test('DESCARTAR durante gravação ao vivo encerra sessão e remove trechos desta gravação', async () => {
    const { env, ws, track } = await gravandoComParcial();
    el(env, 'letterInput').value = 'Texto anterior.';
    ws.receber({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'i2', transcript: 'Trecho descartado.' });
    expect(el(env, 'letterInput').value).toBe('Texto anterior. Trecho descartado.');

    el(env, 'micDiscard').click();

    conferirCancelado(env, ws, track);
    expect(el(env, 'letterInput').value).toBe('Texto anterior.');
    expect(el(env, 'micMessage').textContent).toMatch(/descartada/i);
  });

  test('enviar a carta cancela tudo e a caixa não muda durante o envio', async () => {
    const { env, ws, track } = await gravandoComParcial();
    el(env, 'letterInput').value = 'Carta pronta para envio, com mais de dez caracteres.';
    el(env, 'sendBtn').click();
    expect(el(env, 'letterInput').readOnly).toBe(true);
    conferirCancelado(env, ws, track);
  });

  test('sessão que chega depois do cancelamento é ignorada', async () => {
    let responder;
    const env = montar({ sessao: () => new Promise(r => { responder = r; }) });
    el(env, 'micStart').click();
    await esperar();
    el(env, 'resetBtn').click();
    responder(resposta(200, SESSAO));
    await esperar();
    expect(env.sockets).toHaveLength(0);
  });
});

describe('modo ao vivo — plano B', () => {
  test('sessão falha (502) → continua gravando do jeito antigo e TRANSCREVER funciona', async () => {
    const env = montar({
      sessao: resposta(502, { erro: 'falhou' }),
      rotas: { '/transcrever': async () => resposta(200, { texto: 'Texto pelo plano B.', cortado: false }) },
    });
    el(env, 'micStart').click();
    await esperar();

    expect(env.sockets).toHaveLength(0);
    expect(env.recorders).toHaveLength(1);
    expect(env.recorders[0].state).toBe('recording');
    expect(env.recorders[0].stream).toBe(env.streams[0]); // mesmo microfone, sem pedir de novo
    expect(el(env, 'micMessage').textContent).toMatch(/não está disponível.*TRANSCREVER/);
    expect(el(env, 'micMessage').classList.contains('mic-message-info')).toBe(true);
    expect(el(env, 'micMessage').classList.contains('mic-message-error')).toBe(false);
    await new Promise(r => setTimeout(r, 60));
    expect(el(env, 'micStatus').textContent).toMatch(/não está disponível/);

    el(env, 'micStop').click();
    expect(oculto(env, 'micReview')).toBe(false);
    el(env, 'micSend').click();
    await esperar();

    expect(env.fetchMock.mock.calls.map(c => c[0])).toEqual(['/transcrever/sessao', '/transcrever']);
    expect(el(env, 'letterInput').value).toBe('Texto pelo plano B.');

    // a próxima gravação já vai direto para o fluxo antigo
    el(env, 'micStart').click();
    await esperar();
    expect(env.fetchMock.mock.calls.filter(c => c[0] === '/transcrever/sessao')).toHaveLength(1);
    expect(env.recorders).toHaveLength(2);
  });

  test('WebSocket não abre → plano B', async () => {
    const env = montar();
    el(env, 'micStart').click();
    await esperar();
    env.sockets[0].falhar();
    await esperar();

    expect(env.recorders).toHaveLength(1);
    expect(env.recorders[0].state).toBe('recording');
  });

  test('conexão cai no meio → mantém o texto e continua gravando do jeito antigo', async () => {
    const env = montar();
    const ws = await comecar(env);
    ws.receber({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'i1', transcript: 'Antes de cair.' });
    ws.receber({ type: 'conversation.item.input_audio_transcription.delta', item_id: 'i2', delta: 'perdido' });

    ws.cair();
    await esperar();

    expect(el(env, 'letterInput').value).toBe('Antes de cair.');
    expect(el(env, 'micLive').textContent).toBe('');
    expect(env.recorders).toHaveLength(1);
    expect(el(env, 'micMessage').textContent).toMatch(/caiu/);
    expect(el(env, 'micMessage').classList.contains('mic-message-info')).toBe(true);
    expect(el(env, 'micMessage').classList.contains('mic-message-error')).toBe(false);
  });

  test('erro da OpenAI na sessão aberta → plano B', async () => {
    const env = montar();
    const ws = await comecar(env);
    ws.receber({ type: 'error', error: { type: 'server_error', code: 'server_error' } });
    await esperar();
    expect(ws.readyState).toBe(3);
    expect(env.recorders).toHaveLength(1);
    expect(el(env, 'micMessage').classList.contains('mic-message-info')).toBe(true);
    expect(el(env, 'micMessage').classList.contains('mic-message-error')).toBe(false);
  });

  test('consentimento recusado pelo servidor (400) não cai para o plano B', async () => {
    const env = montar({ sessao: resposta(400, { erro: 'A Política de Privacidade mudou.' }) });
    el(env, 'micStart').click();
    await esperar();

    expect(env.recorders).toHaveLength(0);
    expect(env.streams[0].getTracks()[0].stop).toHaveBeenCalled();
    expect(el(env, 'micMessage').textContent).toBe('A Política de Privacidade mudou.');
    expect(el(env, 'micMessage').classList.contains('mic-message-error')).toBe(true);
    expect(el(env, 'micMessage').classList.contains('mic-message-info')).toBe(false);
  });

  test('sem WebSocket no navegador → só o fluxo antigo, sem pedir sessão', async () => {
    const env = criarAmbiente(); // sem aoVivo
    envs.push(env);
    env.aceitarConsentimentos();
    el(env, 'micStart').click();
    await esperar();
    expect(env.fetchMock).not.toHaveBeenCalled();
    expect(env.recorders).toHaveLength(1);
  });
});

describe('DSP anti-aliasing, AudioContext 24 kHz, pre-roll e VAD com histerese', () => {
  test('reamostrarParaPcm16 faz box-filter anti-aliasing (48→24 kHz), passthrough em 24 kHz e protege contra NaN/clipping', () => {
    const env = criarAmbiente({ aoVivo: true });
    envs.push(env);
    const { reamostrarParaPcm16 } = env.window.saudeAudioDsp;

    // 48→24 kHz: sinal alternado em Nyquist (+0.8, -0.8) é atenuado a 0 pelo filtro anti-aliasing (sem aliasing!)
    const nyquist = new Float32Array([0.8, -0.8, 0.8, -0.8, 0.5, 0.5, -0.5, -0.5]);
    const down = reamostrarParaPcm16(nyquist, 48000, 24000);
    expect(down).toBeInstanceOf(Int16Array);
    expect(down).toHaveLength(4);
    expect(down[0]).toBe(0);
    expect(down[1]).toBe(0);
    expect(down[2]).toBe(Math.round(0.5 * 0x7fff));
    expect(down[3]).toBe(Math.round(-0.5 * 0x8000));

    // 24→24 kHz: conversão direta sem reamostrar + clamping seguro e NaN→0
    const direto = reamostrarParaPcm16(new Float32Array([0.25, -1.5, 2.0, Number.NaN, Number.POSITIVE_INFINITY]), 24000, 24000);
    expect(Array.from(direto)).toEqual([Math.round(0.25 * 0x7fff), -32768, 32767, 0, 0]);
  });

  test('tenta criar AudioContext em 24 kHz e reduz bloco do worklet para 1024 amostras com zero-copy', async () => {
    const env = criarAmbiente({ aoVivo: true, respeitarSampleRate: true });
    envs.push(env);
    env.aceitarConsentimentos();
    env.fetchMock.mockResolvedValueOnce(resposta(200, SESSAO));

    const ws = await comecar(env);
    expect(env.contextos[0].opcoes).toEqual({ sampleRate: 24000 });
    expect(env.contextos[0].sampleRate).toBe(24000);

    // Em 24 kHz nativo, 1024 amostras → 1024 amostras PCM16 (2048 bytes) sem reamostragem
    env.nos[0].entregar(new Float32Array(1024).fill(0.2));
    const appends = ws.enviados.filter(e => e.type === 'input_audio_buffer.append');
    expect(appends).toHaveLength(1);
    expect(Buffer.from(appends[0].audio, 'base64')).toHaveLength(2048);

    const fs = require('fs');
    const path = require('path');
    const pcmJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'javascripts', 'audio-pcm.js'), 'utf8');
    expect(pcmJs).toMatch(/const TAMANHO_BLOCO = 1024;/);
  });

  test('pre-roll envia áudio imediatamente anterior à detecção de fala para não cortar a 1ª sílaba', async () => {
    const env = montar({
      sessao: resposta(200, {
        ...SESSAO,
        vad: {
          limiar: 0.015,
          limiar_inicio: 0.015,
          limiar_fim: 0.009,
          silencio_ms: 1300,
          pre_roll_ms: 350,
          duracao_minima_fala_ms: 250,
          duracao_maxima_trecho_ms: 22000,
        },
      }),
    });
    const ws = await comecar(env);

    // 2 blocos de pré-fala suave (abaixo de limiar_inicio = 0.015) ficam no ring buffer sem disparar append
    const pre1 = new Float32Array(2048).fill(0.005);
    const pre2 = new Float32Array(2048).fill(0.01);
    env.nos[0].entregar(pre1);
    env.nos[0].entregar(pre2);
    expect(ws.enviados).toHaveLength(0);

    // Quando a voz cruza limiar_inicio, o pre-roll (pre1, pre2) é enviado ANTES do bloco da fala
    env.nos[0].entregar(fala());
    const appends = ws.enviados.filter(e => e.type === 'input_audio_buffer.append');
    expect(appends).toHaveLength(3);
    expect(Buffer.from(appends[0].audio, 'base64').readInt16LE(0)).toBe(Math.round(0.005 * 0x7fff));
    expect(Buffer.from(appends[1].audio, 'base64').readInt16LE(0)).toBe(Math.round(0.01 * 0x7fff));
    expect(Buffer.from(appends[2].audio, 'base64').readInt16LE(0)).toBe(Math.round(0.2 * 0x7fff));
  });

  test('VAD com histerese: ignora clique curto (< duracao_minima_fala_ms) com clear, mantém fala na faixa de histerese e commita após silencio_ms ou limite máximo', async () => {
    const env = montar({
      sessao: resposta(200, {
        ...SESSAO,
        vad: {
          limiar: 0.015,
          limiar_inicio: 0.015,
          limiar_fim: 0.009,
          silencio_ms: 120,
          pre_roll_ms: 0,
          duracao_minima_fala_ms: 100,
          duracao_maxima_trecho_ms: 200,
        },
      }),
    });
    const ws = await comecar(env);

    // Cada bloco de 2048 amostras @ 48 kHz dura ~42,67 ms
    // 1) Ruído curto (1 bloco = 42,67 ms < 100 ms) seguido de 3 blocos de silêncio (~128 ms >= 120 ms) → clear, sem commit!
    env.nos[0].entregar(fala());
    env.nos[0].entregar(silencio());
    env.nos[0].entregar(silencio());
    env.nos[0].entregar(silencio());
    expect(ws.tipos()).toContain('input_audio_buffer.clear');
    expect(ws.tipos()).not.toContain('input_audio_buffer.commit');

    // 2) Fala real entrando na faixa de histerese (0.011 está entre limiar_fim 0.009 e limiar_inicio 0.015):
    //    continua contando como fala (não dispara silêncio prematuro) e fecha ao atingir duracao_maxima_trecho_ms (~200 ms = 5 blocos)
    const consoanteSuave = () => new Float32Array(2048).fill(0.011);
    env.nos[0].entregar(fala());           // 42,7 ms
    env.nos[0].entregar(consoanteSuave()); // 85,3 ms (histerese mantém ativa)
    env.nos[0].entregar(consoanteSuave()); // 128 ms
    env.nos[0].entregar(consoanteSuave()); // 170,7 ms
    expect(ws.tipos().filter(t => t === 'input_audio_buffer.commit')).toHaveLength(0);

    env.nos[0].entregar(consoanteSuave()); // 213,3 ms >= 200 ms → commit seguro de trecho longo!
    expect(ws.tipos().filter(t => t === 'input_audio_buffer.commit')).toHaveLength(1);
  });

  test('captura fala durante o handshake do WebSocket em filaConexao e envia assim que a conexão abre (sem perder a 1ª palavra)', async () => {
    const env = montar();
    el(env, 'micStart').click();
    await esperar();

    // WebSocket ainda está abrindo (readyState === 0), mas o AudioWorklet já está ativo
    const ws = env.sockets[0];
    expect(ws.readyState).toBe(0);
    expect(env.nos).toHaveLength(1);

    // Pessoa começa a falar ANTES do WebSocket terminar de conectar
    env.nos[0].entregar(fala());
    expect(ws.enviados).toHaveLength(0);

    // Assim que o WebSocket abre, o áudio capturado no handshake é drenado imediatamente
    ws.abrir();
    await esperar();
    expect(ws.enviados.filter(e => e.type === 'input_audio_buffer.append')).toHaveLength(1);
  });
});
