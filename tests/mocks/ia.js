// Mock da IA: o SDK da OpenAI, usado no chat e no RAG (services/service.openai.js).
//
// Uso num teste:
//   jest.mock('openai', () => require('./mocks/ia').OpenAIMock);
//   const ia = require('./mocks/ia');
//   beforeEach(() => ia.resetarIaMock());
//   ia.mockIA();                       // IA responde a análise padrão
//   ia.mockIA({ nivel_urgencia: 3 });  // sobrescreve campos da análise
//   ia.mockIAConteudo('{quebrado', '{"conselho":"Olá"}'); // uma resposta por tentativa
//   ia.mockIAFalha(500);               // IA responde com erro HTTP
//   ia.mockIAFalhaRede();              // sem rede
//   ia.chat                            // jest.fn da chamada do chat
//   ia.openai.responses.create.mockResolvedValueOnce({ output_text: '...' });
//   ia.openai.audio.transcriptions.create.mockResolvedValueOnce({ text: '...' });
//   ia.openai.realtime.clientSecrets.create.mockRejectedValueOnce(new Error('...')); // sessão ao vivo

const analisePadrao = {
  conselho: 'Olá,\nObrigado por compartilhar.\nAtenciosamente,\nSistema de Apoio Emocional',
  nivel_urgencia: 1,
  emocao: { nome_emocao: 'cansaço', categoria: 'burnout', nivel_risco: 'medio' },
  musicas: [{ titulo: 'Música', artista: 'Artista', url: 'https://open.spotify.com/track/x' }],
  livros: [{ titulo: 'Livro', autor: 'Autor', descricao: 'Descrição' }],
  links: [{ titulo: 'CVV', descricao: 'Apoio emocional', url: 'https://cvv.org.br' }],
};

// ── SDK da OpenAI ──────────────────────────────────────────────────────────
const DIMENSOES = 1536;
const vetorFalso = () => new Array(DIMENSOES).fill(0.01);

const openai = {
  chat: { completions: { create: jest.fn() } },
  embeddings: { create: jest.fn() },
  files: { create: jest.fn() },
  responses: { create: jest.fn() },
  audio: { transcriptions: { create: jest.fn() } },
  realtime: { clientSecrets: { create: jest.fn() } },
};

// `new OpenAI(...)` devolve sempre a mesma instância mockada.
function OpenAIMock() {
  return openai;
}
OpenAIMock.default = OpenAIMock;
OpenAIMock.OpenAI = OpenAIMock;

// ── chat completions ───────────────────────────────────────────────────────
const chat = openai.chat.completions.create;

function respostaChat(conteudo) {
  return { choices: [{ message: { content: conteudo }, finish_reason: 'stop' }] };
}

function mockIA(sobrescrever = {}) {
  mockIAConteudo(JSON.stringify({ ...analisePadrao, ...sobrescrever }));
}

// Um conteúdo por tentativa; o último se repete nas chamadas seguintes.
function mockIAConteudo(...conteudos) {
  chat.mockReset();
  for (const c of conteudos.slice(0, -1)) chat.mockResolvedValueOnce(respostaChat(c));
  chat.mockResolvedValue(respostaChat(conteudos.at(-1)));
}

function mockIAFalha(status = 500, corpo = 'erro interno') {
  chat.mockReset();
  chat.mockRejectedValue(Object.assign(new Error(`${status} ${corpo}`), { status }));
}

function mockIAFalhaRede(mensagem = 'Connection error.') {
  chat.mockReset();
  chat.mockRejectedValue(new Error(mensagem));
}

function resetarIaMock() {
  openai.embeddings.create.mockReset();
  openai.embeddings.create.mockImplementation(async ({ input }) => ({
    data: (Array.isArray(input) ? input : [input]).map(() => ({ embedding: vetorFalso() })),
  }));
  openai.files.create.mockReset();
  openai.files.create.mockResolvedValue({ id: 'file-teste' });
  openai.responses.create.mockReset();
  openai.responses.create.mockResolvedValue({ output_text: 'Carta de apoio de teste' });
  openai.audio.transcriptions.create.mockReset();
  openai.audio.transcriptions.create.mockResolvedValue({ text: 'Texto transcrito de teste' });
  openai.realtime.clientSecrets.create.mockReset();
  openai.realtime.clientSecrets.create.mockResolvedValue({ value: 'ek_token_de_teste', expires_at: 1900000000 });
  mockIA();
}

resetarIaMock();

module.exports = {
  analisePadrao,
  openai,
  OpenAIMock,
  chat,
  mockIA,
  mockIAConteudo,
  mockIAFalha,
  mockIAFalhaRede,
  resetarIaMock,
};
