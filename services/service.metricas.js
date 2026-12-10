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
let diaEmCache = null;
let salEmCache = null;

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

function hashVisitante(ip, sal) {
  try {
    if (typeof ip !== 'string' || typeof sal !== 'string') {
      avisarFalha();
      return null;
    }
    return crypto.createHmac('sha256', sal).update(ip).digest('hex');
  } catch {
    avisarFalha();
    return null;
  }
}

async function carregarSalDoDia() {
  const resultadoDia = await pool.query(
    'SELECT (NOW() AT TIME ZONE $1)::date AS dia',
    [FUSO]
  );
  const dia = resultadoDia.rows?.[0]?.dia;
  if (typeof dia !== 'string' || !dia) throw new Error('dia indisponível');

  if (dia === diaEmCache && salEmCache) return { dia, sal: salEmCache };

  const salAleatorio = crypto.randomBytes(32).toString('hex');
  await pool.query(
    `INSERT INTO metricas_sal (dia, sal)
     VALUES ($1, $2)
     ON CONFLICT (dia) DO NOTHING`,
    [dia, salAleatorio]
  );

  const resultadoSal = await pool.query(
    'SELECT sal FROM metricas_sal WHERE dia = $1',
    [dia]
  );
  const sal = resultadoSal.rows?.[0]?.sal;
  if (typeof sal !== 'string' || !sal) throw new Error('sal indisponível');

  await pool.query('DELETE FROM visitantes_dia WHERE dia < $1', [dia]);
  await pool.query('DELETE FROM metricas_sal WHERE dia < $1', [dia]);

  diaEmCache = dia;
  salEmCache = sal;
  return { dia, sal };
}

async function registrarVisitante(ip) {
  try {
    if (String(process.env.METRICAS_VISITANTES_UNICOS || '').toLowerCase() === 'false') return;
    if (typeof ip !== 'string' || !ip) return;

    const { sal } = await carregarSalDoDia();
    const hash = hashVisitante(ip, sal);
    if (!hash) return;

    await pool.query(
      `WITH hoje AS (
         SELECT (NOW() AT TIME ZONE $1)::date AS dia
       ),
       inserido AS (
         INSERT INTO visitantes_dia (dia, hash)
         SELECT dia, $2 FROM hoje
         ON CONFLICT (dia, hash) DO NOTHING
         RETURNING dia
       )
       INSERT INTO metricas_diarias (dia, evento, total)
       SELECT dia, 'visitante_unico', 1 FROM inserido
       ON CONFLICT (dia, evento)
       DO UPDATE SET total = metricas_diarias.total + 1`,
      [FUSO, hash]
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
