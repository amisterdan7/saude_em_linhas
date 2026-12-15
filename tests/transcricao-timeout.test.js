// Aqui o SDK da OpenAI é o REAL, apontado para um servidor local que faz o papel da IA.
// Só assim dá para conferir a baseURL da IA_API_URL, o prazo (TRANSCRICAO_TIMEOUT_MS)
// e a ausência de retentativas (maxRetries: 0). Sem Express, sem rede externa e sem banco.
const http = require('http');

const PRAZO_MS = 300;
const audio = Buffer.from('conteudo-de-audio-falso');

let servidor;
let transcrever;
let ErroTranscricao;
let recebidas;
let responder;

beforeAll(async () => {
  servidor = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      recebidas.push(req.url);
      responder(res);
    });
  });
  await new Promise(ok => servidor.listen(0, '127.0.0.1', ok));

  process.env.IA_API_URL = `http://127.0.0.1:${servidor.address().port}/v1/chat/completions`;
  process.env.TRANSCRICAO_TIMEOUT_MS = String(PRAZO_MS);
  ({ transcrever, ErroTranscricao } = require('../services/service.transcricao'));
});

afterAll(async () => {
  servidor.closeAllConnections();
  await new Promise(ok => servidor.close(ok));
});

beforeEach(() => {
  recebidas = [];
});

test('usa a mesma baseURL da IA_API_URL e chama /v1/audio/transcriptions', async () => {
  responder = res => res
    .writeHead(200, { 'Content-Type': 'application/json' })
    .end(JSON.stringify({ text: '  Relato transcrito via servidor local.  ' }));

  const texto = await transcrever(audio, 'gravacao.webm', 'audio/webm');

  expect(texto).toBe('Relato transcrito via servidor local.');
  expect(recebidas).toEqual(['/v1/audio/transcriptions']);
});

test.each([
  ['não responde nada', () => {}],
  ['começa a responder e trava', res => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.write('{"text":');
  }],
])('provedor %s → ErroTranscricao 502 dentro do prazo, sem repetir a chamada', async (_caso, fn) => {
  responder = fn;

  const inicio = Date.now();
  const erro = await transcrever(audio, 'gravacao.webm', 'audio/webm').catch(e => e);

  expect(erro).toBeInstanceOf(ErroTranscricao);
  expect(erro.status).toBe(502);
  expect(erro.message).toContain('0.3 segundos');
  expect(Date.now() - inicio).toBeLessThan(PRAZO_MS + 2000);
  expect(recebidas).toEqual(['/v1/audio/transcriptions']);
});

test('erro HTTP do provedor → ErroTranscricao 502, sem retry e sem vazar mensagem do provedor', async () => {
  responder = res => res
    .writeHead(500, { 'Content-Type': 'application/json' })
    .end(JSON.stringify({ error: { message: 'SEGREDO-DO-PROVEDOR' } }));

  const erro = await transcrever(audio, 'gravacao.webm', 'audio/webm').catch(e => e);

  expect(erro).toBeInstanceOf(ErroTranscricao);
  expect(erro.status).toBe(502);
  expect(erro.message).toContain('status 500');
  expect(erro.message).not.toContain('SEGREDO-DO-PROVEDOR');
  expect(recebidas).toEqual(['/v1/audio/transcriptions']);
});
