const crypto = require('crypto');
const pool = require('./service.db');

const EMOCOES_VALIDAS = Object.freeze([
  'crise',
  'burnout',
  'ansiedade',
  'estresse',
  'tristeza',
  'geral',
]);

const EVENTOS_BASE = Object.freeze([
  'acesso',
  'visitante_unico',
  'relato_enviado',
  'audio_usado',
  'falha_ia',
  'urgencia_1',
  'urgencia_2',
  'urgencia_3',
]);

const EVENTOS_VALIDOS = Object.freeze([
  ...EVENTOS_BASE,
  ...EMOCOES_VALIDAS.map(emocao => `emocao_${emocao}`),
  'emocao_outra',
]);

const FUSO = process.env.METRICAS_FUSO || 'America/Sao_Paulo';
const MENSAGEM_FALHA = '[METRICAS] falha ao registrar';
let falhaAvisada = false;
let estadoSal = null;

function avisarFalha() {
  if (falhaAvisada) return;
  falhaAvisada = true;
  try {
    console.error(MENSAGEM_FALHA);
  } catch {
    return;
  }
}

function normalizarEvento(evento) {
  if (typeof evento !== 'string' || evento.length > 40) return null;
  if (EVENTOS_VALIDOS.includes(evento)) return evento;
  if (evento.startsWith('emocao_')) return 'emocao_outra';
  return null;
}

async function registrarEvento(evento) {
  try {
    const eventoValido = normalizarEvento(evento);
    if (!eventoValido) return;

    await pool.query(
      `INSERT INTO metricas_diarias (dia, evento, total)
       VALUES ((NOW() AT TIME ZONE $1)::date, $2, 1)
       ON CONFLICT (dia, evento)
       DO UPDATE SET total = metricas_diarias.total + 1`,
      [FUSO, eventoValido]
    );
  } catch {
    avisarFalha();
  }
}

function normalizarIp(ip) {
  if (typeof ip !== 'string') return '';
  return ip.trim().replace(/^::ffff:/i, '');
}

function hashVisitante(ip, sal) {
  try {
    const ipNormalizado = normalizarIp(ip);
    if (!ipNormalizado || typeof sal !== 'string') {
      avisarFalha();
      return null;
    }
    return crypto.createHmac('sha256', sal)
      .update(ipNormalizado)
      .digest('hex');
  } catch {
    avisarFalha();
    return null;
  }
}

async function carregarSalDoDia() {
  const resultadoDia = await pool.query(
    "SELECT TO_CHAR((NOW() AT TIME ZONE $1)::date, 'YYYY-MM-DD') AS dia",
    [FUSO]
  );
  const bruto = resultadoDia.rows?.[0]?.dia;
  const dia = bruto instanceof Date
    ? `${bruto.getFullYear()}-${String(bruto.getMonth() + 1).padStart(2, '0')}-${String(bruto.getDate()).padStart(2, '0')}`
    : (typeof bruto === 'string' ? bruto.slice(0, 10) : '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) throw new Error('dia indisponível');

  if (estadoSal?.dia === dia) {
    return estadoSal.promessa || estadoSal;
  }

  const novoEstado = { dia, promessa: null };
  novoEstado.promessa = (async () => {
    await pool.query('DELETE FROM metricas_sal WHERE dia < $1', [dia]);
    await pool.query('DELETE FROM visitantes_dia WHERE dia < $1', [dia]);

    const salGerado = crypto.randomBytes(32).toString('hex');
    await pool.query(
      `INSERT INTO metricas_sal (dia, sal)
       VALUES ($1, $2)
       ON CONFLICT (dia) DO NOTHING`,
      [dia, salGerado]
    );
    const resultadoSal = await pool.query(
      'SELECT RTRIM(sal) AS sal FROM metricas_sal WHERE dia = $1',
      [dia]
    );
    const sal = resultadoSal.rows?.[0]?.sal;
    if (typeof sal !== 'string' || !/^[a-f0-9]{64}$/i.test(sal)) {
      throw new Error('sal indisponível');
    }

    const resultado = { dia, sal };
    if (estadoSal === novoEstado) estadoSal = resultado;
    return resultado;
  })().catch(erro => {
    if (estadoSal === novoEstado) estadoSal = null;
    throw erro;
  });
  estadoSal = novoEstado;
  return novoEstado.promessa;
}

async function registrarVisitante(ip) {
  try {
    if (String(process.env.METRICAS_VISITANTES_UNICOS || '').toLowerCase() === 'false') return;
    const ipNormalizado = normalizarIp(ip);
    if (!ipNormalizado) return;

    const { dia, sal } = await carregarSalDoDia();
    const hash = hashVisitante(ipNormalizado, sal);
    if (!hash) return;

    await pool.query(
      `WITH inserido AS (
         INSERT INTO visitantes_dia (dia, hash)
         VALUES ($1, $2)
         ON CONFLICT (dia, hash) DO NOTHING
         RETURNING dia
       )
       INSERT INTO metricas_diarias (dia, evento, total)
       SELECT dia, 'visitante_unico', 1 FROM inserido
       ON CONFLICT (dia, evento)
       DO UPDATE SET total = metricas_diarias.total + 1`,
      [dia, hash]
    );
  } catch {
    avisarFalha();
  }
}

async function consultarResumo(diasAtras) {
  try {
    if (!Number.isInteger(diasAtras) || diasAtras < 1) {
      avisarFalha();
      return null;
    }

    const resultado = await pool.query(
      `SELECT dia, evento, total
       FROM metricas_diarias
       WHERE dia >= ((NOW() AT TIME ZONE $1)::date - ($2::integer - 1))
         AND dia <= (NOW() AT TIME ZONE $1)::date
       ORDER BY dia, evento`,
      [FUSO, diasAtras]
    );
    return resultado.rows;
  } catch {
    avisarFalha();
    return null;
  }
}

module.exports = {
  registrarEvento,
  registrarVisitante,
  hashVisitante,
  consultarResumo,
  EVENTOS_VALIDOS,
  EMOCOES_VALIDAS,
};
