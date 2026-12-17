// Aqui o SDK da OpenAI é o REAL, apontado para um servidor local que faz o papel da IA.
// Só assim dá para conferir o prazo e o que de fato é enviado. O banco é mockado.
jest.mock('../services/service.db', () => require('./mocks/db'));

const http = require('http');
const request = require('supertest');
const { CONSENTIMENTO } = require('./mocks/consentimento');

const PRAZO_MS = 300;
const RELATO = 'Estou muito cansado e preocupado com o trabalho.';

let servidor;
let app;
let recebidas;
let responderChat;

const enviar = () => request(app).post('/relato').send({ ...CONSENTIMENTO, conteudo: RELATO });
const chamadasChat = () => recebidas.filter(r => r.url === '/v1/chat/completions');

beforeAll(async () => {
  servidor = http.createServer((req, res) => {
    let corpo = '';
    req.on('data', parte => { corpo += parte; });
    req.on('end', () => {
      recebidas.push({ url: req.url, corpo: JSON.parse(corpo) });
      if (req.url === '/v1/chat/completions') return responderChat(res);
      res.writeHead(404).end(); // sem embeddings: a análise segue sem contexto
    });
  });
  await new Promise(ok => servidor.listen(0, '127.0.0.1', ok));

  process.env.IA_API_URL = `http://127.0.0.1:${servidor.address().port}/v1/chat/completions`;
  process.env.IA_TIMEOUT_MS = String(PRAZO_MS);
  app = require('../app');
});

afterAll(async () => {
  servidor.closeAllConnections();
  await new Promise(ok => servidor.close(ok));
});

beforeEach(() => {
  recebidas = [];
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

test('chama o endpoint da IA_API_URL pedindo JSON', async () => {
  responderChat = res => res
    .writeHead(200, { 'Content-Type': 'application/json' })
    .end(JSON.stringify({ choices: [{ message: { content: '{"conselho":"Olá, tudo bem?"}' } }] }));

  const res = await enviar();

  expect(res.status).toBe(200);
  expect(res.body.conselho).toBe('Olá, tudo bem?');
  expect(chamadasChat()).toHaveLength(1);
  expect(chamadasChat()[0].corpo.response_format).toEqual({ type: 'json_object' });
  expect(chamadasChat()[0].corpo.max_completion_tokens).toBeGreaterThan(0);
  expect(chamadasChat()[0].corpo.max_tokens).toBeUndefined();
});

test.each([
  ['não responde nada', () => {}],
  ['começa a responder e trava', res => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.write('{"choices":');
  }],
])('IA %s → 502 no prazo, sem repetir a chamada', async (_caso, responder) => {
  responderChat = responder;

  const inicio = Date.now();
  const res = await enviar();

  expect(res.status).toBe(502);
  expect(res.body).toEqual({ erro: 'Erro ao consultar a IA.' });
  expect(Date.now() - inicio).toBeLessThan(PRAZO_MS + 2000);
  expect(chamadasChat()).toHaveLength(1);
  expect(console.error).toHaveBeenCalledWith('[IA]', 'a IA não respondeu em 0.3 segundos');
});

test('erro HTTP da IA → 502, sem repetir a chamada', async () => {
  responderChat = res => res.writeHead(500).end('{}');

  expect((await enviar()).status).toBe(502);
  expect(chamadasChat()).toHaveLength(1);
});
