// Modo claro/escuro: as três páginas e a lógica de public/javascripts/tema.js.
jest.mock('../services/service.db', () => require('./mocks/db'));
jest.mock('openai', () => require('./mocks/ia').OpenAIMock);

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const request = require('supertest');
const app = require('../app');

const CODIGO = fs.readFileSync(path.join(__dirname, '..', 'public', 'javascripts', 'tema.js'), 'utf-8');

describe('páginas', () => {
  const abrir = async rota => (await request(app).get(rota).set('Accept', 'text/html')).text;

  test.each(['/', '/privacidade', '/nao-existe'])('%s carrega o tema.js antes do CSS e sem script inline', async rota => {
    const html = await abrir(rota);

    const script = html.indexOf('<script src="/javascripts/tema.js"></script>'); // sem defer nem async
    expect(script).toBeGreaterThan(-1);
    expect(script).toBeLessThan(html.indexOf('rel="stylesheet"'));
    expect(script).toBeLessThan(html.indexOf('</head>'));

    for (const [tag] of html.matchAll(/<script[^>]*>/g)) expect(tag).toContain(' src="/javascripts/');
    expect(html).not.toMatch(/<[^>]+\son[a-z]+=/i);
  });

  test.each(['/', '/privacidade'])('%s tem o botão de tema com aria-label', async rota => {
    const html = await abrir(rota);

    const [botao] = html.match(/<button[^>]*id="temaBtn"[\s\S]*?<\/button>/);
    expect(botao).toContain('type="button"');
    expect(botao).toContain('aria-label="Ativar modo claro"');
    expect(botao.match(/<svg[^>]*aria-hidden="true"/g)).toHaveLength(2);
  });

  test('a política explica que o tema fica só no navegador', async () => {
    const html = await abrir('/privacidade');

    expect(html).toContain('Aceite e tema guardados no seu navegador');
    expect(html).toMatch(/Ela não é enviada ao nosso servidor/);
  });
});

// Roda o tema.js com um navegador de mentira, só com o que ele usa.
function carregar({ salvo = null, sistemaClaro = false, bloqueado = false, comBotao = true } = {}) {
  const ouvintes = {};
  const ouvir = (evento, fn) => { ouvintes[evento] = fn; };
  const guardado = new Map(salvo === null ? [] : [['tema', salvo]]);
  const acessar = fn => (...args) => {
    if (bloqueado) throw new Error('SecurityError');
    return fn(...args);
  };
  const botao = {
    setAttribute(nome, valor) { this[nome] = valor; },
    addEventListener(_evento, fn) { this.clicar = fn; },
  };
  const raiz = { dataset: {} };
  let montada = false;

  vm.runInNewContext(CODIGO, {
    document: {
      documentElement: raiz,
      getElementById: id => (montada && comBotao && id === 'temaBtn' ? botao : null),
      addEventListener: ouvir,
    },
    localStorage: {
      getItem: acessar(chave => guardado.get(chave) ?? null),
      setItem: acessar((chave, valor) => guardado.set(chave, valor)),
    },
    window: {
      matchMedia: consulta => ({ matches: sistemaClaro && consulta === '(prefers-color-scheme: light)' }),
      addEventListener: ouvir,
    },
  });
  const antesDeDesenhar = raiz.dataset.tema;
  montada = true;
  ouvintes.DOMContentLoaded();

  return { antesDeDesenhar, botao, guardado, ouvintes, tema: () => raiz.dataset.tema };
}

describe('tema.js', () => {
  test.each([
    ['sem escolha e sistema escuro ou sem preferência', {}, 'escuro'],
    ['sem escolha e sistema claro', { sistemaClaro: true }, 'claro'],
    ['"claro" salvo vale mais que o sistema escuro', { salvo: 'claro' }, 'claro'],
    ['"escuro" salvo vale mais que o sistema claro', { salvo: 'escuro', sistemaClaro: true }, 'escuro'],
    ['valor inválido segue o sistema', { salvo: 'roxo', sistemaClaro: true }, 'claro'],
    ['localStorage bloqueado segue o sistema', { bloqueado: true, sistemaClaro: true }, 'claro'],
  ])('%s', (_caso, opcoes, esperado) => {
    const pagina = carregar(opcoes);

    // Já decidido antes de a página existir: é o que evita a piscada
    expect(pagina.antesDeDesenhar).toBe(esperado);
    expect(pagina.tema()).toBe(esperado);
  });

  test('abrir a página não salva nada', () => {
    expect(carregar({ sistemaClaro: true }).guardado.size).toBe(0);
  });

  test('cada clique troca o tema, salva a escolha e atualiza o aria-label', () => {
    const { botao, guardado, tema } = carregar();
    expect(botao['aria-label']).toBe('Ativar modo claro');

    botao.clicar();
    expect([tema(), guardado.get('tema'), botao['aria-label']]).toEqual(['claro', 'claro', 'Ativar modo escuro']);

    botao.clicar();
    expect([tema(), guardado.get('tema'), botao['aria-label']]).toEqual(['escuro', 'escuro', 'Ativar modo claro']);
  });

  test('com localStorage bloqueado o botão ainda troca o tema', () => {
    const { botao, tema, ouvintes } = carregar({ bloqueado: true });

    botao.clicar();
    ouvintes.pageshow();
    expect(tema()).toBe('claro');
  });

  test('página sem o botão (erro) aplica o tema sem quebrar', () => {
    expect(carregar({ salvo: 'claro', comBotao: false }).tema()).toBe('claro');
  });

  test.each(['storage', 'pageshow'])('evento %s aplica a escolha feita em outra aba ou página', evento => {
    const { guardado, ouvintes, tema, botao } = carregar();

    guardado.set('tema', 'claro');
    ouvintes[evento]();
    expect(tema()).toBe('claro');
    expect(botao['aria-label']).toBe('Ativar modo escuro');
  });
});
