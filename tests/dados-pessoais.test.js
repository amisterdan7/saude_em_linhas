// Detector de e-mail, CPF e telefone do front (public/javascripts/main.js).
// O main.js roda direto no navegador e não exporta nada: o teste avalia só o trecho do detector.
const fs = require('fs');
const path = require('path');

const fonte = fs
  .readFileSync(path.join(__dirname, '..', 'public', 'javascripts', 'main.js'), 'utf8')
  .replace(/\r\n/g, '\n');
const trecho = fonte.match(/function isCpf[\s\S]*?\n}\n\nfunction findPersonalData[\s\S]*?\n}\n/)[0];
const findPersonalData = new Function(`${trecho}; return findPersonalData;`)();

describe('findPersonalData — avisa', () => {
  test.each([
    ['escreva para maria@exemplo.com', ['e-mail']],
    ['meu cpf é 529.982.247-25', ['CPF']],
    ['cpf 529982247-25', ['CPF']],
    ['cpf 52998224725 sem pontuação', ['CPF']],
    ['me liga (11) 98765-4321', ['telefone']],
    ['me liga 11 98765 4321', ['telefone']],
    ['me liga 11987654321', ['telefone']],
    ['+55 11 98765-4321', ['telefone']],
    ['fixo (11) 3456-7890', ['telefone']],
    ['fixo 11 3456-7890', ['telefone']],
  ])('%s', (texto, esperado) => {
    expect(findPersonalData(texto)).toEqual(esperado);
  });
});

describe('findPersonalData — não avisa', () => {
  test.each([
    'Estou cansado, trabalho 12 horas por dia desde 2019.',
    'o protocolo 2026121400 nunca foi respondido',
    'chamado 12345678901 aberto há meses',
    'pedido 1034567890',
    'devo 15000,00 e ganho 1500 por mês',
    'entre 01/02/2025 e 10/12/2026',
    'o CVV atende no 188',
  ])('%s', texto => {
    expect(findPersonalData(texto)).toEqual([]);
  });
});
