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
Priorize recomendar as músicas, livros, links e condutas presentes no CONTEXTO RAG recuperado do banco de dados, caso seja fornecido.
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
    { "titulo": "Nome da música", "artista": "Nome do artista", "url": "https://open.spotify.com/..." },
    { "titulo": "Nome da música", "artista": "Nome do artista", "url": "https://www.youtube.com/..." },
    { "titulo": "Nome da música", "artista": "Nome do artista", "url": "https://open.spotify.com/..." }
  ],
  "livros": [
    { "titulo": "Nome do livro", "autor": "Nome do autor", "descricao": "Uma frase sobre o livro" },
    { "titulo": "Nome do livro", "autor": "Nome do autor", "descricao": "Uma frase sobre o livro" }
  ],
  "links": [
    { "titulo": "Nome do recurso", "descricao": "O que é", "url": "https://..." },
    { "titulo": "Nome do recurso", "descricao": "O que é", "url": "https://..." }
  ]
}

Regras para nivel_urgencia:
- 1 (normal): relato cotidiano, sem sinais de crise
- 2 (medio): sofrimento moderado, estresse elevado, choro frequente, isolamento
- 3 (urgente): menciona automutilação, pensamentos suicidas, crise aguda

Regras para nivel_risco:
- "baixo" → emoções leves ou passageiras
- "medio" → emoções intensas mas sem risco imediato
- "alto"  → emoções associadas a sofrimento grave

Nunca use nomes pessoais. Nunca faça diagnósticos clínicos.`;

async function analisarRelato(conteudo) {
  // Busca os chunks do data.md mais similares no PostgreSQL via service.openai.js
  let contextoRAG = '';
  try {
    const similares = await openaiService.buscarContextoSimilar(conteudo, 3);
    if (similares.length > 0) {
      contextoRAG = similares
        .map(s => `[Fonte: ${s.openai_file_id || 'DB'} | Sim: ${Number(s.similaridade).toFixed(2)}]\n${s.conteudo}`)
        .join('\n\n');
    }
  } catch (err) {
    console.warn('Aviso: Busca RAG indisponível no momento, seguindo com análise padrão:', err.message);
  }

  const promptUsuario = contextoRAG
    ? `CONTEXTO RAG RECUPERADO DO BANCO:\n${contextoRAG}\n\nRELATO DO USUÁRIO:\n${conteudo}`
    : `Relato:\n${conteudo}`;

  const mensagens = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user',   content: promptUsuario },
  ];

  // Resposta inválida: tenta de novo uma vez e, se falhar, devolve a carta padrão.
  // Se a IA nem responder na 1ª tentativa (timeout, rede, erro HTTP), o erro sobe e vira 502.
  const analise = interpretarResposta(await openaiService.conversarEmJson(mensagens));
  if (analise) return analise;

  console.warn('[IA] resposta inválida, tentando de novo');
  try {
    const segunda = interpretarResposta(await openaiService.conversarEmJson(mensagens));
    if (segunda) return segunda;
    console.warn('[IA] resposta inválida de novo, usando a carta padrão');
  } catch (err) {
    console.warn('[IA] segunda tentativa falhou, usando a carta padrão:', err.message);
  }
  return cartaPadrao();
}

// Converte o texto da IA na análise já limpa. Devolve null se não der para aproveitar.
function interpretarResposta(bruto) {
  let dados;
  try {
    dados = JSON.parse(bruto.replace(/```json|```/g, '').trim());
  } catch {
    return null; // sem logar o erro: a mensagem do JSON.parse traz um pedaço da carta
  }

  const conselho = texto(dados?.conselho, 6000);
  if (!conselho) return null;

  const urgencia = Number(dados.nivel_urgencia); // a IA às vezes manda "3" em vez de 3
  return {
    conselho,
    nivel_urgencia: [1, 2, 3].includes(urgencia) ? urgencia : 1,
    emocao: {
      nome_emocao: texto(dados.emocao?.nome_emocao, 100) || 'Indefinida',
      categoria:   umDe(CATEGORIAS, dados.emocao?.categoria, 'geral'),
      nivel_risco: umDe(RISCOS, dados.emocao?.nivel_risco, 'baixo'),
    },
    musicas: recomendacoes(dados.musicas, MAX_MUSICAS, m => ({
      titulo: texto(m.titulo, 150), artista: texto(m.artista, 150), url: urlSegura(m.url),
    })),
    livros: recomendacoes(dados.livros, MAX_LIVROS, l => ({
      titulo: texto(l.titulo, 150), autor: texto(l.autor, 150), descricao: texto(l.descricao, 300),
    })),
    links: recomendacoes(dados.links, MAX_LINKS, k => ({
      titulo: texto(k.titulo, 150), descricao: texto(k.descricao, 300), url: urlSegura(k.url),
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
