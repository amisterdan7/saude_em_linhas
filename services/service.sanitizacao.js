// services/service.sanitizacao.js
// Sanitização determinística server-side de dados pessoais (defesa em profundidade — LGPD).
// Mascara e-mails, CPFs válidos (com verificação dos dígitos verificadores) e telefones brasileiros
// antes do envio à IA e antes de qualquer gravação no banco.

const MARCADOR_REMOVIDO = '[DADO REMOVIDO]';

const REGEX_EMAIL = /[^\s@<>"'()[\],;:]+@(?:[a-z0-9-]+\.)+[a-z]{2,}/gi;
const REGEX_CPF = /(?<!\d)(?:\d{3}\.\d{3}\.\d{3}-?\d{2}|\d{9}-\d{2}|\d{11})(?!\d)/g;
const REGEX_CELULAR_DDD = /(?<!\d)(?:\+?55[\s-]?)?(?:\([1-9]{2}\)|[1-9]{2})[\s-]?9[\s-]?\d{4}[\s-]?\d{4}(?!\d)/g;
const REGEX_CELULAR_LOCAL = /(?<!\d)9\d{4}-\d{4}(?!\d)/g;
const REGEX_FIXO = /(?<!\d)(?:\+?55[\s-]?)?(?:\([1-9]{2}\)\s?[2-5]\d{3}[\s-]?\d{4}|[1-9]{2}[\s-]?[2-5]\d{3}-\d{4})(?!\d)/g;

/**
 * Valida os dois dígitos verificadores de um CPF (11 dígitos numéricos).
 * Evita falsos positivos em protocolos, matrículas e outros números de 11 dígitos.
 */
function isCpf(digitos) {
  if (typeof digitos !== 'string' || !/^\d{11}$/.test(digitos)) return false;
  if (/^(\d)\1{10}$/.test(digitos)) return false;
  return [9, 10].every(tamanho => {
    let soma = 0;
    for (let i = 0; i < tamanho; i++) soma += Number(digitos[i]) * (tamanho + 1 - i);
    return ((soma * 10) % 11) % 10 === Number(digitos[tamanho]);
  });
}

/**
 * Substitui e-mails, CPFs válidos e telefones brasileiros por [DADO REMOVIDO].
 * Determinístico e sem efeitos colaterais.
 */
function sanitizarPii(texto) {
  if (typeof texto !== 'string' || !texto) return '';

  return texto
    .replace(REGEX_EMAIL, MARCADOR_REMOVIDO)
    .replace(REGEX_CPF, trecho => (isCpf(trecho.replace(/\D/g, '')) ? MARCADOR_REMOVIDO : trecho))
    .replace(REGEX_CELULAR_DDD, MARCADOR_REMOVIDO)
    .replace(REGEX_FIXO, MARCADOR_REMOVIDO)
    .replace(REGEX_CELULAR_LOCAL, MARCADOR_REMOVIDO);
}

module.exports = {
  MARCADOR_REMOVIDO,
  isCpf,
  sanitizarPii,
};
