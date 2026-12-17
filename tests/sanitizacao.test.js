const { sanitizarPii, isCpf, MARCADOR_REMOVIDO } = require('../services/service.sanitizacao');

describe('services/service.sanitizacao — isCpf', () => {
  test.each(['52998224725', '12345678909', '39053344705'])('aceita CPF válido: %s', cpf => {
    expect(isCpf(cpf)).toBe(true);
  });

  test.each([
    '12345678901', // dígitos verificadores inválidos
    '00000000000', // todos iguais
    '11111111111',
    '52998224724', // último dígito incorreto
    '1234567890',  // 10 dígitos
    '123456789012', // 12 dígitos
    '529.982.247-25', // contém pontuação
    '',
    null,
  ])('rejeita CPF inválido: %p', invalido => {
    expect(isCpf(invalido)).toBe(false);
  });
});

describe('services/service.sanitizacao — sanitizarPii', () => {
  test('mascara CPFs válidos (formatados e sem pontuação) e preserva números comuns de 11 dígitos', () => {
    expect(sanitizarPii('Meu CPF é 529.982.247-25 e o reserva 529982247-25.')).toBe(
      `Meu CPF é ${MARCADOR_REMOVIDO} e o reserva ${MARCADOR_REMOVIDO}.`,
    );
    expect(sanitizarPii('CPF sem pontos: 52998224725')).toBe(`CPF sem pontos: ${MARCADOR_REMOVIDO}`);
    // Número comum de 11 dígitos que NÃO é CPF válido nem celular
    expect(sanitizarPii('Chamado 12345678901 aberto há meses.')).toBe('Chamado 12345678901 aberto há meses.');
    // Formato de CPF porém dígitos verificadores inválidos
    expect(sanitizarPii('Código interno 123.456.789-00.')).toBe('Código interno 123.456.789-00.');
  });

  test('mascara endereços de e-mail preservando pontuação ao redor', () => {
    expect(sanitizarPii('Fale comigo em maria.silva+rh@empresa.com.br, por favor.')).toBe(
      `Fale comigo em ${MARCADOR_REMOVIDO}, por favor.`,
    );
    expect(sanitizarPii('(contato@exemplo.org).')).toBe(`(${MARCADOR_REMOVIDO}).`);
  });

  test.each([
    ['me liga (11) 98765-4321', `me liga ${MARCADOR_REMOVIDO}`],
    ['me liga 11 98765 4321', `me liga ${MARCADOR_REMOVIDO}`],
    ['me liga 11987654321', `me liga ${MARCADOR_REMOVIDO}`],
    ['+55 11 98765-4321', MARCADOR_REMOVIDO],
    ['+55 (21) 99876-5432', MARCADOR_REMOVIDO],
    ['whatsapp 98765-4321', `whatsapp ${MARCADOR_REMOVIDO}`],
    ['fixo (11) 3456-7890', `fixo ${MARCADOR_REMOVIDO}`],
    ['fixo 11 3456-7890', `fixo ${MARCADOR_REMOVIDO}`],
    ['fixo (11) 34567890', `fixo ${MARCADOR_REMOVIDO}`],
  ])('mascara telefone brasileiro: %s', (entrada, esperado) => {
    expect(sanitizarPii(entrada)).toBe(esperado);
  });

  test.each([
    'Estou cansado, trabalho 12 horas por dia desde 2019.',
    'O protocolo 2026121400 nunca foi respondido.',
    'Pedido 1034567890 e valor R$ 15000,00.',
    'Entre 01/02/2025 e 10/12/2026, período 2020-2025.',
    'O CVV atende no 188 e o SAMU no 192.',
  ])('não mascara texto sem PII: %s', texto => {
    expect(sanitizarPii(texto)).toBe(texto);
  });

  test('é determinístico e sanitiza múltiplos tipos na mesma frase', () => {
    const entrada = 'Sou eu: joao@teste.com, CPF 52998224725, fone (31) 98888-7777 e fixo 31 3222-1111.';
    const esperado = `Sou eu: ${MARCADOR_REMOVIDO}, CPF ${MARCADOR_REMOVIDO}, fone ${MARCADOR_REMOVIDO} e fixo ${MARCADOR_REMOVIDO}.`;
    expect(sanitizarPii(entrada)).toBe(esperado);
    expect(sanitizarPii(entrada)).toBe(esperado);
  });

  test('lida com entradas vazias ou não string', () => {
    expect(sanitizarPii('')).toBe('');
    expect(sanitizarPii(null)).toBe('');
    expect(sanitizarPii(undefined)).toBe('');
  });
});
