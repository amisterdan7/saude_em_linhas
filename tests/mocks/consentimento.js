// Campos de consentimento que o POST /relato exige (LGPD).
const { VERSAO_POLITICA } = require('../../services/service.policy');

const CONSENTIMENTO = {
  consentimento_ia: true,
  consentimento_internacional: true,
  aceite_politica: true,
  versao_politica: VERSAO_POLITICA,
  salvar_relato: true,
};

const CONSENTIMENTO_SEM_SALVAR = {
  consentimento_ia: true,
  consentimento_internacional: true,
  aceite_politica: true,
  versao_politica: VERSAO_POLITICA,
  salvar_relato: false,
};

module.exports = { CONSENTIMENTO, CONSENTIMENTO_SEM_SALVAR };
