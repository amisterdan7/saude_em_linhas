// controllers/controller.ai.js
const openaiService = require('../services/service.openai');

const CATEGORIAS = ['crise', 'burnout', 'ansiedade', 'estresse', 'tristeza', 'geral'];
const RISCOS = ['baixo', 'medio', 'alto'];
// Mesmas quantidades pedidas no prompt
const MAX_MUSICAS = 3;
const MAX_LIVROS = 2;
const MAX_LINKS = 2;

const SYSTEM_PROMPT = `Você é um assistente de apoio emocional empático e acolhedor.
Analise o relato e responda SOMENTE com JSON válido, sem markdown, sem texto fora do JSON.
Quando houver CONTEXTO RAG, aproveite as condutas e os recursos presentes nele.
Use exatamente esta estrutura:

{
  "conselho": "Carta de apoio personalizada com 4-6 parágrafos curtos, empática, no estilo de uma carta. Comece com 'Olá,' e termine com 'Atenciosamente,\\nSistema de Apoio Emocional'. Use \\n para quebras de linha.",
  "nivel_urgencia": 1,
  "emocao": {
    "nome_emocao": "nome da emoção predominante em português",
    "categoria": "uma dessas: crise | burnout | ansiedade | estresse | tristeza | geral",
    "nivel_risco": "baixo"
  },
  "musicas": [
    { "titulo": "título da música como aparece no CONTEXTO RAG", "artista": "artista como aparece no CONTEXTO RAG", "url": "URL exata copiada do CONTEXTO RAG" }
  ],
  "livros": [
    { "titulo": "título real de um livro sobre o tema do relato", "autor": "autor real do livro", "descricao": "uma frase explicando por que o livro ajuda neste relato" }
  ],
  "links": [
    { "titulo": "título do recurso como aparece no CONTEXTO RAG", "descricao": "breve descrição do recurso", "url": "URL exata copiada do CONTEXTO RAG" }
  ]
}

Regras para recomendações:
- musicas e links: use só URLs que aparecem no CONTEXTO RAG (nos campos Música (URL), Vídeo (URL) ou no texto dos trechos), copiadas exatamente. Nunca invente nem modifique URLs. Sem URL adequada no contexto, deixe a lista vazia ([]).
- livros: sempre sugira 1 ou 2 livros reais (título, autor e uma breve descrição), de preferência os do CONTEXTO RAG. Livro não tem URL.

Regras para nivel_urgencia:
- 1 (normal): relato cotidiano, sem sinais de crise
- 2 (medio): sofrimento moderado, estresse elevado, choro frequente, isolamento
- 3 (urgente): menciona automutilação, pensamentos suicidas, crise aguda

Regras para nivel_risco:
- "baixo" → emoções leves ou passageiras
- "medio" → emoções intensas mas sem risco imediato
- "alto"  → emoções associadas a sofrimento grave

Nunca use nomes pessoais. Nunca faça diagnósticos clínicos.`;

function erroCancelamento() {
  return Object.assign(new Error('Requisição cancelada.'), { name: 'AbortError', code: 'ABORT_ERR' });
}

async function analisarRelato(conteudo, { signal } = {}) {
  if (signal?.aborted) throw erroCancelamento();

  // Busca os chunks do data.md mais similares no PostgreSQL via service.openai.js
  let similares = [];
  let contextoRAG = '';
  try {
    const encontrados = await openaiService.buscarContextoSimilar(conteudo, 3, { signal });
    similares = Array.isArray(encontrados) ? encontrados : [];
    if (similares.length > 0) {
      contextoRAG = similares.map(formatarTrechoRAG).join('\n\n');
    }
  } catch (err) {
    if (signal?.aborted || err?.name === 'AbortError') throw err;
    console.warn('Aviso: Busca RAG indisponível no momento, seguindo com análise padrão:', err.message);
  }

  if (signal?.aborted) throw erroCancelamento();

  const urlsPermitidas = extrairUrlsPermitidas(similares);

  const promptUsuario = contextoRAG
    ? `CONTEXTO RAG RECUPERADO DO BANCO:\n${contextoRAG}\n\nRELATO DO USUÁRIO:\n${conteudo}`
    : `Relato:\n${conteudo}`;

  const mensagens = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user',   content: promptUsuario },
  ];

  // Resposta inválida: tenta de novo uma vez e, se falhar, devolve a carta padrão.
  // Se a IA nem responder na 1ª tentativa (timeout, rede, erro HTTP) ou for cancelada, o erro sobe.
  const analise = interpretarResposta(
    await openaiService.conversarEmJson(mensagens, { signal }),
    urlsPermitidas,
    similares,
  );
  if (analise) return analise;

  if (signal?.aborted) throw erroCancelamento();
  console.warn('[IA] resposta inválida, tentando de novo');
  try {
    const segunda = interpretarResposta(
      await openaiService.conversarEmJson(mensagens, { signal }),
      urlsPermitidas,
      similares,
    );
    if (segunda) return segunda;
    console.warn('[IA] resposta inválida de novo, usando a carta padrão');
  } catch (err) {
    if (signal?.aborted || err?.name === 'AbortError') throw err;
    console.warn('[IA] segunda tentativa falhou, usando a carta padrão:', err.message);
  }
  return cartaPadrao();
}

function formatarTrechoRAG(s) {
  const sim = s.similaridade != null && Number.isFinite(Number(s.similaridade))
    ? Number(s.similaridade).toFixed(2)
    : '-';
  const linhas = [`[Fonte: ${s.openai_file_id || 'DB'} | Sim: ${sim}]`];
  const titulo = texto(s.titulo, 150);
  const categoria = texto(s.categoria, 100);
  const conteudo = typeof s.conteudo === 'string' ? s.conteudo.trim() : '';
  const musicaUrl = urlSegura(s.musica_url);
  const videoUrl = urlSegura(s.video_url);

  if (titulo) linhas.push(`Título: ${titulo}`);
  if (categoria) linhas.push(`Categoria: ${categoria}`);
  if (conteudo) linhas.push(conteudo);
  if (musicaUrl) linhas.push(`Música (URL): ${musicaUrl}`);
  if (videoUrl) linhas.push(`Vídeo (URL): ${videoUrl}`);
  return linhas.join('\n');
}

// Converte o texto da IA na análise já limpa. Devolve null se não der para aproveitar.
function interpretarResposta(bruto, urlsPermitidas = new Set(), similares = []) {
  let dados;
  try {
    dados = JSON.parse(bruto.replace(/```json|```/g, '').trim());
  } catch {
    return null; // sem logar o erro: a mensagem do JSON.parse traz um pedaço da carta
  }

  const conselho = texto(dados?.conselho, 6000);
  if (!conselho) return null;

  const colunasMusica = mapaMusicasDasColunas(similares);
  const musicasIA = recomendacoes(dados.musicas, MAX_MUSICAS, m => {
    const url = urlPermitida(m.url, urlsPermitidas);
    const daColuna = url ? colunasMusica.get(chaveUrl(url)) : null;
    if (daColuna) return { titulo: daColuna.titulo, artista: daColuna.artista, url };
    return {
      titulo: texto(m.titulo, 150),
      artista: texto(m.artista, 150),
      url,
    };
  });
  const musicas = musicasIA.length > 0 ? musicasIA : musicasDoContexto(similares);

  const urgencia = Number(dados.nivel_urgencia); // a IA às vezes manda "3" em vez de 3
  return {
    conselho,
    nivel_urgencia: [1, 2, 3].includes(urgencia) ? urgencia : 1,
    emocao: {
      nome_emocao: texto(dados.emocao?.nome_emocao, 100) || 'Indefinida',
      categoria:   umDe(CATEGORIAS, dados.emocao?.categoria, 'geral'),
      nivel_risco: umDe(RISCOS, dados.emocao?.nivel_risco, 'baixo'),
    },
    musicas,
    livros: recomendacoes(dados.livros, MAX_LIVROS, l => ({
      titulo: texto(l.titulo, 150), autor: texto(l.autor, 150), descricao: texto(l.descricao, 300),
    })),
    links: recomendacoes(dados.links, MAX_LINKS, k => ({
      titulo: texto(k.titulo, 150), descricao: texto(k.descricao, 300), url: urlPermitida(k.url, urlsPermitidas),
    })),
  };
}

function texto(valor, max) {
  return typeof valor === 'string' ? valor.trim().slice(0, max) : '';
}

// Compara sem maiúsculas nem acentos: "Médio" vale como "medio"
function umDe(opcoes, valor, padrao) {
  const limpo = texto(valor, 50).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return opcoes.includes(limpo) ? limpo : padrao;
}

// Só https://. Qualquer outra coisa (http:, javascript:, data:, texto solto) vira null.
function urlSegura(valor) {
  const url = typeof valor === 'string' ? valor.trim() : '';
  if (url.length > 2000) return null;
  try {
    return new URL(url).protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

function chaveUrl(url) {
  return new URL(url).href;
}

function extrairUrlsDoTexto(conteudo) {
  if (typeof conteudo !== 'string') return [];
  const encontradas = conteudo.match(/https:\/\/[^\s<>()[\]"'`]+/gi) || [];
  return encontradas.map(u => u.replace(/[.,;:!?]+$/, ''));
}

// Reúne todas as URLs https:// que vieram no contexto do RAG (colunas musica_url e video_url
// mais URLs presentes no texto dos trechos).
function extrairUrlsPermitidas(similares) {
  const permitidas = new Set();
  const adicionar = valor => {
    const segura = urlSegura(valor);
    if (segura) permitidas.add(chaveUrl(segura));
  };

  for (const s of Array.isArray(similares) ? similares : []) {
    if (!s || typeof s !== 'object') continue;
    adicionar(s.musica_url);
    adicionar(s.video_url);
    for (const url of extrairUrlsDoTexto(s.conteudo)) adicionar(url);
  }
  return permitidas;
}

function urlPermitida(valor, urlsPermitidas) {
  const segura = urlSegura(valor);
  if (!segura) return null;
  return urlsPermitidas.has(chaveUrl(segura)) ? segura : null;
}

// Mapeia as URLs das colunas musica_url/video_url para o título do trecho no banco.
// Como essas colunas não guardam o nome da música nem do artista, evitamos texto inventado pela IA.
function mapaMusicasDasColunas(similares) {
  const mapa = new Map();
  for (const s of Array.isArray(similares) ? similares : []) {
    if (!s || typeof s !== 'object') continue;
    const titulo = texto(s.titulo, 150) || 'Sugestão de apoio';
    for (const campo of [s.musica_url, s.video_url]) {
      const url = urlSegura(campo);
      if (!url) continue;
      const chave = chaveUrl(url);
      if (!mapa.has(chave)) mapa.set(chave, { titulo, artista: 'Sugestão da base' });
    }
  }
  return mapa;
}

// Complemento: se a IA não trouxer músicas válidas mas o banco tiver musica_url ou video_url
// nos trechos recuperados, usa apenas essas URLs do próprio banco.
function musicasDoContexto(similares) {
  const resultado = [];
  const vistas = new Set();

  for (const s of Array.isArray(similares) ? similares : []) {
    if (!s || typeof s !== 'object') continue;
    const titulo = texto(s.titulo, 150) || 'Sugestão de apoio';
    for (const campo of [s.musica_url, s.video_url]) {
      const url = urlSegura(campo);
      if (!url) continue;
      const chave = chaveUrl(url);
      if (vistas.has(chave)) continue;
      vistas.add(chave);
      resultado.push({ titulo, artista: 'Sugestão da base', url });
      if (resultado.length >= MAX_MUSICAS) return resultado;
    }
  }
  return resultado;
}

// Limpa cada item, descarta os sem título ou com URL recusada e limita a quantidade
function recomendacoes(lista, max, limpar) {
  return (Array.isArray(lista) ? lista : [])
    .filter(item => item && typeof item === 'object')
    .map(limpar)
    .filter(item => item.titulo && item.url !== null)
    .slice(0, max);
}

// Usada quando a IA responde, mas nada aproveitável. Como o relato não foi avaliado, a urgência
// é 2: assim a tela mostra o telefone do CVV, por segurança. "padrao" avisa o controller.report
// para não gravar essa urgência como se fosse uma análise de verdade.
function cartaPadrao() {
  return {
    padrao: true,
    conselho: [
      'Olá,',
      'Obrigado por confiar em nós e colocar em palavras o que você está vivendo. Escrever sobre o que sentimos já é um passo importante.',
      'Desta vez não conseguimos preparar uma resposta personalizada, mas o que você escreveu importa. Se puder, faça uma pausa, respire devagar algumas vezes e procure alguém de confiança para conversar.',
      'Se a dor estiver grande demais ou você pensar em se machucar, ligue agora para o CVV no 188. A ligação é gratuita e sigilosa, 24 horas por dia. Em caso de emergência, ligue para o SAMU no 192.',
      'Atenciosamente,\nSistema de Apoio Emocional',
    ].join('\n\n'),
    nivel_urgencia: 2,
    emocao: { nome_emocao: 'Indefinida', categoria: 'geral', nivel_risco: 'baixo' },
    musicas: [],
    livros: [],
    links: [{
      titulo: 'CVV — Centro de Valorização da Vida',
      descricao: 'Apoio emocional gratuito e sigiloso, 24 horas por dia.',
      url: 'https://cvv.org.br',
    }],
  };
}

module.exports = {
  analisarRelato,
};
