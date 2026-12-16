// Campos de consentimento que o POST /relato exige (LGPD).
const { VERSAO_POLITICA } = require('../../services/service.policy');

const CONSENTIMENTO = {
  consentimento: true,
  consentimento_internacional: true,
  versao_politica: VERSAO_POLITICA,
};

module.exports = { CONSENTIMENTO };
