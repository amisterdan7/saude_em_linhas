const crypto = require('crypto');
const pool = require('../services/service.db');
const { analisarRelato } = require('./controller.ai');
const { VERSAO_POLITICA } = require('../services/service.policy');
const { sanitizarPii } = require('../services/service.sanitizacao');

// Alfabeto de 32 caracteres sem ambiguidade visual (sem 0/O nem 1/I).
// 32 é potência de 2 (256 % 32 === 0): sem viés de módulo com crypto.randomBytes.
const ALFABETO_CODIGO = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const FORMATO_CODIGO_EXCLUSAO = /^SEL-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/;

function gerarCodigoExclusao() {
  const bytes = crypto.randomBytes(8);
  let bloco1 = '';
  let bloco2 = '';
  for (let i = 0; i < 4; i++) {
    bloco1 += ALFABETO_CODIGO[bytes[i] & 31];
    bloco2 += ALFABETO_CODIGO[bytes[i + 4] & 31];
  }
  return `SEL-${bloco1}-${bloco2}`;
}

function normalizarCodigoExclusao(valor) {
  if (typeof valor !== 'string') return null;
  const limpo = valor.trim().toUpperCase();
  return FORMATO_CODIGO_EXCLUSAO.test(limpo) ? limpo : null;
}

function hashTokenExclusao(codigoNormalizado) {
  return crypto.createHash('sha256').update(codigoNormalizado).digest('hex');
}

async function enviarRelato(req, res) {
  res.set('Cache-Control', 'no-store');

  const {
    conteudo,
    consentimento_ia,
    consentimento_internacional,
    aceite_politica,
    versao_politica,
    salvar_relato,
  } = req.body || {};

  // LGPD (art. 11, I e art. 33, VIII): sem os aceites obrigatórios, nada é analisado nem salvo
  if (consentimento_ia !== true || consentimento_internacional !== true || aceite_politica !== true)
    return res.status(400).json({ erro: 'É preciso aceitar os termos de consentimento antes de enviar.' });

  if (versao_politica !== VERSAO_POLITICA)
    return res.status(400).json({ erro: 'A Política de Privacidade mudou. Recarregue a página e aceite novamente.' });

  if (salvar_relato !== undefined && typeof salvar_relato !== 'boolean')
    return res.status(400).json({ erro: 'Preferência de armazenamento inválida.' });

  if (typeof conteudo !== 'string' || conteudo.trim().length < 10)
    return res.status(400).json({ erro: 'Texto muito curto.' });

  // Defesa em profundidade: mascara CPF válido, e-mail e telefone antes da IA e do banco
  const textoLimpo = conteudo.trim().slice(0, 2000);
  const textoSanitizado = sanitizarPii(textoLimpo).slice(0, 2000);

  // Evita gravação fantasma no banco se o titular cancelar/fechar a conexão antes da resposta
  const abortController = new AbortController();
  const aoFechar = () => {
    if (!res.writableEnded) abortController.abort();
  };
  if (typeof res.on === 'function') res.on('close', aoFechar);

  const cancelado = () => abortController.signal.aborted || res.writableEnded;

  try {
    // Princípio da Finalidade (LGPD, art. 6º, I): consulta a IA antes de persistir.
    // Se a IA falhar (502/timeout) ou o cliente cancelar, o relato sensível NÃO é gravado no banco.
    let ia;
    try {
      ia = await analisarRelato(textoSanitizado, { signal: abortController.signal });
    } catch (err) {
      if (cancelado() || err?.name === 'AbortError') return;
      console.error('[IA]', err?.message);
      return res.status(502).json({ erro: 'Erro ao consultar a IA.' });
    }

    if (cancelado()) return;

    // Persistência opcional em REGISTROS (Privacy-by-Default: só salva se salvar_relato === true)
    let codigoExclusao = null;
    if (salvar_relato === true) {
      const codigo = gerarCodigoExclusao();
      const tokenHash = hashTokenExclusao(codigo);
      const analise = ia.padrao ? null : ia.conselho.slice(0, 100);
      const urgencia = ia.padrao ? null : ia.nivel_urgencia;

      try {
        const dbResult = await pool.query(
          `INSERT INTO REGISTROS (CONTEUDO, ANALISE, NIVEL_URGENCIA, VERSAO_POLITICA, TOKEN_EXCLUSAO_HASH)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING id_relato`,
          [textoSanitizado, analise, urgencia, versao_politica, tokenHash]
        );
        const id = dbResult.rows[0]?.id_relato;
        console.log(`[DB] Relato #${id} salvo`);
        codigoExclusao = codigo;
      } catch (err) {
        console.error('[DB]', err.code || err.name || '-');
      }
    }

    if (cancelado()) return;

    // Upsert emoção (catálogo agregado sem vínculo com o relato)
    if (!ia.padrao) {
      const { nome_emocao, categoria, nivel_risco } = ia.emocao;
      const existe = await pool.query(
        `SELECT id_emocao FROM EMOCAO WHERE LOWER(NOME_EMOCAO) = LOWER($1)`,
        [nome_emocao]
      ).catch(() => ({ rows: [] }));

      if (cancelado()) return;

      if (!existe.rows.length) {
        await pool.query(
          `INSERT INTO EMOCAO (NOME_EMOCAO, CATEGORIA, NIVEL_RISCO) VALUES ($1,$2,$3)`,
          [nome_emocao, categoria, nivel_risco]
        ).catch(e => console.error('[DB EMOCAO]', e.code || e.name || '-'));
      }
    }

    if (cancelado()) return;

    const resposta = {
      conselho:       ia.conselho,
      nivel_urgencia: ia.nivel_urgencia,
      emocao:         ia.emocao,
      musicas:        ia.musicas,
      livros:         ia.livros,
      links:          ia.links,
    };
    if (codigoExclusao) resposta.codigo_exclusao = codigoExclusao;

    return res.json(resposta);
  } finally {
    if (typeof res.off === 'function') res.off('close', aoFechar);
    else if (typeof res.removeListener === 'function') res.removeListener('close', aoFechar);
  }
}

// DELETE /relato — Autoexclusão anônima sem cadastro (LGPD, art. 18, VI).
// Nunca registra IP, código em claro nem hash em log.
async function excluirRelato(req, res) {
  res.set('Cache-Control', 'no-store');

  const codigoNormalizado = normalizarCodigoExclusao(req.body?.codigo_exclusao);
  if (!codigoNormalizado) {
    return res.status(400).json({ erro: 'Código de exclusão inválido. Use o formato SEL-XXXX-XXXX.' });
  }

  const tokenHash = hashTokenExclusao(codigoNormalizado);

  let resultado;
  try {
    resultado = await pool.query(
      `DELETE FROM REGISTROS WHERE TOKEN_EXCLUSAO_HASH = $1`,
      [tokenHash]
    );
  } catch (err) {
    console.error('[DB DELETE]', err.code || err.name || '-');
    return res.status(503).json({ erro: 'Não foi possível excluir o relato agora. Tente novamente mais tarde.' });
  }

  if (!resultado.rowCount) {
    return res.status(404).json({ erro: 'Relato não encontrado ou já excluído.' });
  }

  console.log('[DB] Relato excluído por solicitação do titular');
  return res.json({
    excluido: true,
    mensagem: 'Seu relato foi excluído permanentemente do banco de dados.',
  });
}

module.exports = {
  enviarRelato,
  excluirRelato,
  gerarCodigoExclusao,
  normalizarCodigoExclusao,
  hashTokenExclusao,
};
