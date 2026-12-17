// Testes de UX (Nielsen) e Privacidade (LGPD) no front-end (main.js + privacidade.js + views + CSP).
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { criarAmbiente, flush, FakeElement, MAIN_JS, AUDIO_JS } = require('./mocks/front');

const INDEX_EJS = fs.readFileSync(path.join(__dirname, '..', 'views', 'index.ejs'), 'utf8');
const PRIVACIDADE_EJS = fs.readFileSync(path.join(__dirname, '..', 'views', 'privacidade.ejs'), 'utf8');
const PRIVACIDADE_JS = fs.readFileSync(path.join(__dirname, '..', 'public', 'javascripts', 'privacidade.js'), 'utf8');
const STYLE_CSS = fs.readFileSync(path.join(__dirname, '..', 'public', 'stylesheets', 'style.css'), 'utf8');

const envs = [];
afterEach(() => {
  while (envs.length) envs.pop().limpar();
});

const respostaCarta = (extras = {}) => ({
  ok: true,
  status: 200,
  json: async () => ({
    conselho: 'Olá,\nEstamos com você.\nAtenciosamente,\nSistema de Apoio Emocional',
    nivel_urgencia: 1,
    emocao: { nome_emocao: 'cansaço', categoria: 'burnout', nivel_risco: 'medio' },
    musicas: [],
    livros: [],
    links: [],
    ...extras,
  }),
});

describe('Modal de consentimento LGPD e sessionStorage', () => {
  test('clicar em ENVIAR CARTA sem consentimento abre o modal, persiste em sessionStorage (nunca localStorage) e continua o envio', async () => {
    const env = criarAmbiente();
    envs.push(env);
    env.fetchMock.mockResolvedValueOnce(respostaCarta());

    env.elements.get('letterInput').value = 'Hoje o expediente foi muito desgastante e pesado.';
    env.elements.get('sendBtn').click();

    // Modal abriu; fetch ainda não foi chamado
    const modal = env.elements.get('consentModal');
    expect(modal.open).toBe(true);
    expect(modal.classList.contains('hidden')).toBe(false);
    expect(env.fetchMock).not.toHaveBeenCalled();

    // Tentar confirmar sem marcar as 3 obrigatórias bloqueia e exibe erro no modal
    env.elements.get('consentConfirmBtn').click();
    expect(env.elements.get('consentError').classList.contains('hidden')).toBe(false);
    expect(modal.open).toBe(true);

    // Marca as 3 obrigatórias (deixa salvar_relato desmarcado por padrão) e confirma
    env.elements.get('consentIa').checked = true;
    env.elements.get('consentTransfer').checked = true;
    env.elements.get('consentPolicy').checked = true;
    env.elements.get('consentConfirmBtn').click();
    await flush();

    // Modal fechou, indicador de sessão apareceu, salvou em sessionStorage e NUNCA em localStorage
    expect(modal.open).toBe(false);
    expect(env.elements.get('consentStatus').classList.contains('hidden')).toBe(false);
    expect(env.sessionStorageMock.setItem).toHaveBeenCalledWith(
      'saude-em-linhas:consentimento',
      expect.stringContaining('"versao":"v4"'),
    );
    expect(env.localStorageMock.setItem).not.toHaveBeenCalled();

    // POST /relato foi disparado com o novo contrato granular
    expect(env.fetchMock).toHaveBeenCalledTimes(1);
    const [url, opcoes] = env.fetchMock.mock.calls[0];
    expect(url).toBe('/relato');
    expect(JSON.parse(opcoes.body)).toEqual({
      conteudo: 'Hoje o expediente foi muito desgastante e pesado.',
      consentimento_ia: true,
      consentimento_internacional: true,
      aceite_politica: true,
      versao_politica: 'v4',
      salvar_relato: false,
    });
    // Sem salvar_relato → painel de autoexclusão permanece oculto
    expect(env.elements.get('deletionPanel').classList.contains('hidden')).toBe(true);
  });

  test('Esc fecha o modal de consentimento e retorna foco ao elemento acionador', () => {
    const env = criarAmbiente();
    envs.push(env);

    const micBtn = env.elements.get('micStart');
    micBtn.click();

    const modal = env.elements.get('consentModal');
    expect(modal.open).toBe(true);

    modal.dispatchEvent({ type: 'keydown', key: 'Escape', preventDefault: jest.fn() });
    expect(modal.open).toBe(false);
    expect(modal.classList.contains('hidden')).toBe(true);
    expect(env.document.activeElement).toBe(micBtn);
  });

  test('clicar no microfone sem consentimento abre o modal sem exigir rolagem', () => {
    const env = criarAmbiente();
    envs.push(env);

    expect(env.elements.get('micSlot').inert).toBe(false);
    env.elements.get('micStart').click();

    expect(env.elements.get('consentModal').open).toBe(true);
    expect(env.recorders).toHaveLength(0);
  });
});

describe('Atalhos, progresso perceptível, cancelamento e proteção contra perda', () => {
  test('Ctrl+Enter e Cmd+Enter na textarea disparam envio da carta', async () => {
    const env = criarAmbiente();
    envs.push(env);
    env.aceitarConsentimentos();
    env.fetchMock.mockResolvedValue(respostaCarta());

    const textarea = env.elements.get('letterInput');
    textarea.value = 'Estou me sentindo sobrecarregado com muitas tarefas.';

    const preventDefault = jest.fn();
    textarea.dispatchEvent({ type: 'keydown', key: 'Enter', ctrlKey: true, preventDefault });
    await flush();

    expect(preventDefault).toHaveBeenCalled();
    expect(env.fetchMock).toHaveBeenCalledTimes(1);
  });

  test('botão Cancelar durante ANALISANDO aborta requisição via AbortController sem mostrar erro nem resposta offline', async () => {
    const env = criarAmbiente();
    envs.push(env);
    env.aceitarConsentimentos();

    let sinalRecebido;
    env.fetchMock.mockImplementationOnce((_url, opcoes) => {
      sinalRecebido = opcoes.signal;
      return new Promise((_resolve, reject) => {
        opcoes.signal.addEventListener('abort', () => {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });
    });

    const textarea = env.elements.get('letterInput');
    textarea.value = 'Preciso organizar meus pensamentos depois de hoje.';
    env.elements.get('sendBtn').click();

    expect(env.elements.get('sendProgress').classList.contains('hidden')).toBe(false);
    expect(env.elements.get('sendStep1').classList.contains('active')).toBe(true);

    env.elements.get('cancelSendBtn').click();
    await flush();

    expect(sinalRecebido.aborted).toBe(true);
    expect(env.elements.get('sendProgress').classList.contains('hidden')).toBe(true);
    expect(env.elements.get('errorBox').classList.contains('hidden')).toBe(true);
    expect(env.elements.get('resultGrid').classList.contains('hidden')).toBe(true);
    expect(textarea.value).toBe('Preciso organizar meus pensamentos depois de hoje.');
    expect(env.elements.get('status').textContent).toMatch(/cancelado/i);
  });

  test('chips de ponto de partida preenchem campo vazio e pedem confirmação antes de sobrescrever texto existente', () => {
    const env = criarAmbiente();
    envs.push(env);
    const textarea = env.elements.get('letterInput');

    // Campo vazio → preenche imediatamente
    env.elements.get('starterChip1').click();
    expect(textarea.value).toContain('Semana'.toLowerCase().slice(0, 6));
    expect(env.elements.get('starterConfirm').classList.contains('hidden')).toBe(true);

    // Campo preenchido → não sobrescreve sem confirmação
    textarea.value = 'Meu texto próprio já escrito.';
    env.elements.get('starterChip2').click();
    expect(textarea.value).toBe('Meu texto próprio já escrito.');
    expect(env.elements.get('starterConfirm').classList.contains('hidden')).toBe(false);

    // Recusar mantém o texto
    env.elements.get('starterConfirmNo').click();
    expect(textarea.value).toBe('Meu texto próprio já escrito.');
    expect(env.elements.get('starterConfirm').classList.contains('hidden')).toBe(true);

    // Confirmar substitui pelo modelo escolhido
    env.elements.get('starterChip3').click();
    env.elements.get('starterConfirmYes').click();
    expect(textarea.value).toContain('esgotamento');
    expect(env.elements.get('starterConfirm').classList.contains('hidden')).toBe(true);
  });

  test('NOVA CARTA exige confirmação em 2 etapas quando há carta gerada exibida', async () => {
    const env = criarAmbiente();
    envs.push(env);
    env.aceitarConsentimentos();
    env.fetchMock.mockResolvedValueOnce(respostaCarta());

    env.elements.get('letterInput').value = 'Dia difícil de lidar com tantas demandas.';
    env.elements.get('sendBtn').click();
    await flush();

    // 1º clique pede confirmação sem apagar a resposta
    env.elements.get('resetBtn').click();
    expect(env.elements.get('resetBtn').textContent).toBe('CONFIRMAR NOVA CARTA');
    expect(env.elements.get('resultGrid').classList.contains('hidden')).toBe(false);

    // 2º clique limpa e volta ao início
    env.elements.get('resetBtn').click();
    expect(env.elements.get('resetBtn').textContent).toBe('NOVA CARTA');
    expect(env.elements.get('resultGrid').classList.contains('hidden')).toBe(true);
    expect(env.elements.get('letterInput').value).toBe('');
  });

  test('timeline recolhe por padrão no mobile (<= 680px) e fica aberta no desktop', () => {
    const desktop = criarAmbiente({ mobile: false });
    envs.push(desktop);
    expect(desktop.elements.get('timelineDetails').open).toBe(true);

    const mobile = criarAmbiente({ mobile: true });
    envs.push(mobile);
    expect(mobile.elements.get('timelineDetails').open).toBe(false);
  });
});

describe('UI de protocolo e autoexclusão anônima', () => {
  test('exibe protocolo quando codigo_exclusao é retornado, copia e executa DELETE /relato após confirmação', async () => {
    const env = criarAmbiente();
    envs.push(env);
    env.aceitarConsentimentos({ salvar: true });

    env.fetchMock
      .mockResolvedValueOnce(respostaCarta({ codigo_exclusao: 'SEL-AB23-CD45' }))
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ excluido: true, mensagem: 'Seu relato foi excluído permanentemente do banco de dados.' }),
      });

    env.elements.get('letterInput').value = 'Autorizei salvar minha carta para teste de exclusão.';
    env.elements.get('sendBtn').click();
    await flush();

    expect(env.elements.get('deletionPanel').classList.contains('hidden')).toBe(false);
    expect(env.elements.get('deletionCode').textContent).toBe('SEL-AB23-CD45');

    // Copiar código
    env.elements.get('copyCodeBtn').click();
    await flush();
    expect(env.clipboardWriteMock).toHaveBeenCalledWith('SEL-AB23-CD45');
    expect(env.elements.get('deletionStatus').textContent).toMatch(/copiado/i);

    // Clicar em apagar pede confirmação explícita
    env.elements.get('deleteLetterBtn').click();
    expect(env.elements.get('deleteConfirmBox').classList.contains('hidden')).toBe(false);
    expect(env.fetchMock).toHaveBeenCalledTimes(1);

    // Confirmar chama DELETE /relato com o código
    env.elements.get('deleteConfirmBtn').click();
    await flush();

    expect(env.fetchMock).toHaveBeenCalledTimes(2);
    const [url, opcoes] = env.fetchMock.mock.calls[1];
    expect(url).toBe('/relato');
    expect(opcoes.method).toBe('DELETE');
    expect(JSON.parse(opcoes.body)).toEqual({ codigo_exclusao: 'SEL-AB23-CD45' });
    expect(env.elements.get('deletionStatus').textContent).toMatch(/excluído permanentemente/i);
    expect(env.elements.get('deleteLetterBtn').classList.contains('hidden')).toBe(true);
  });
});

describe('Conformidade de CSP, segurança e contraste CSS', () => {
  test('views não contêm scripts inline nem handlers inline (script-src self, script-src-attr none)', () => {
    for (const html of [INDEX_EJS, PRIVACIDADE_EJS]) {
      for (const [tag] of html.matchAll(/<script[^>]*>/gi)) {
        expect(tag).toContain('src="/javascripts/');
      }
      expect(html).not.toMatch(/<[^>]+\son[a-z]+\s*=/i);
    }
  });

  test('main.js usa innerHTML apenas em icon() para SVGs fixos e audio.js nunca usa innerHTML', () => {
    const ocorrenciasMain = MAIN_JS.match(/innerHTML/g) || [];
    // 2 ocorrências no comentário + 1 em span.innerHTML = ICONS[name]
    expect(ocorrenciasMain.length).toBeLessThanOrEqual(3);
    expect(MAIN_JS).not.toMatch(/insertAdjacentHTML|outerHTML\s*=/);
    expect(AUDIO_JS).not.toMatch(/\.innerHTML\s*=|insertAdjacentHTML|outerHTML\s*=/);
    expect(PRIVACIDADE_JS).not.toMatch(/\.innerHTML\s*=|insertAdjacentHTML|outerHTML\s*=/);
  });

  test('formulário de autoexclusão pós-sessão em /privacidade (privacidade.js) valida formato estrito, confirma em 2 etapas e envia DELETE /relato', async () => {
    const doc = { activeElement: null, getElementById: null };
    const ids = [
      'selfDeleteForm', 'deletionCodeInput', 'privacyDeleteBtn',
      'privacyConfirmBox', 'privacyConfirmBtn', 'privacyCancelBtn',
      'privacyDeleteStatus', 'privacyDeleteError',
    ];
    const els = new Map(ids.map(id => [id, new FakeElement(id, doc)]));
    els.get('privacyConfirmBox').classList.add('hidden');
    els.get('privacyDeleteError').classList.add('hidden');
    doc.getElementById = id => els.get(id) || null;

    const fetchMock = jest.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ excluido: true, mensagem: 'Seu relato foi excluído permanentemente do banco de dados.' }),
    });

    vm.runInNewContext(PRIVACIDADE_JS, { document: doc, fetch: fetchMock });

    // Rejeita código com caractere ambíguo (0, 1, I, O)
    els.get('deletionCodeInput').value = 'sel-0abc-2345';
    els.get('privacyDeleteBtn').click();
    expect(els.get('privacyDeleteError').classList.contains('hidden')).toBe(false);
    expect(els.get('privacyConfirmBox').classList.contains('hidden')).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();

    // Código válido abre confirmação em 2 etapas antes de chamar fetch
    els.get('deletionCodeInput').value = '  sel-ab23-cd45  ';
    els.get('privacyDeleteBtn').click();
    expect(els.get('privacyDeleteError').classList.contains('hidden')).toBe(true);
    expect(els.get('privacyConfirmBox').classList.contains('hidden')).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();

    // Confirmar chama DELETE /relato com código normalizado
    els.get('privacyConfirmBtn').click();
    await flush();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith('/relato', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ codigo_exclusao: 'SEL-AB23-CD45' }),
    });
    expect(els.get('deletionCodeInput').value).toBe('');
    expect(els.get('privacyDeleteStatus').textContent).toMatch(/excluído permanentemente/i);
  });

  test('style.css não sobrescreve textarea::placeholder com cor fixa #55657c', () => {
    const blocosPlaceholder = STYLE_CSS.match(/textarea::placeholder\s*\{[^}]*\}/g) || [];
    expect(blocosPlaceholder.length).toBeGreaterThan(0);
    for (const bloco of blocosPlaceholder) {
      expect(bloco).toContain('var(--card-placeholder)');
      expect(bloco).not.toContain('#55657c');
    }
  });

  test('ajustes finos de UX: microcopy de #micNote, destaque de .starter-confirm e variante .mic-message-info no CSS', () => {
    expect(INDEX_EJS).toContain(
      'Sua voz nunca é salva: o arquivo de áudio é descartado assim que vira texto na caixa.',
    );
    expect(STYLE_CSS).toContain('.btn-send.btn-send-muted');
    expect(STYLE_CSS).toContain('.mic-message-info');
    expect(STYLE_CSS).toContain('--info-bg:');
    expect(STYLE_CSS).toContain('--confirm-border:');
    expect(STYLE_CSS).toMatch(/\.starter-confirm-actions\s+\.btn-small\s*\{[^}]*min-height:\s*44px/);
    expect(STYLE_CSS).toMatch(/#resultAnchor,\s*#respTitle\s*\{[^}]*scroll-margin-top:\s*84px/);
  });
});

describe('Ajustes finos de UX — hierarquia de envio e limpeza de erro/offline anterior', () => {
  test('#sendBtn usa .btn-send-muted abaixo de MIN_CHARS e mantém destaque primário a partir de MIN_CHARS (mesmo com #micReview aberto)', () => {
    const env = criarAmbiente();
    envs.push(env);
    env.aceitarConsentimentos();

    const input = env.elements.get('letterInput');
    const sendBtn = env.elements.get('sendBtn');
    const micSlot = env.elements.get('micSlot');
    const micReview = env.elements.get('micReview');

    // Inicialmente vazio (< 10 caracteres) → visual discreto, mas clicável para disparar validação
    expect(sendBtn.classList.contains('btn-send-muted')).toBe(true);
    sendBtn.click();
    expect(env.elements.get('formError').classList.contains('hidden')).toBe(false);

    // Iniciar gravação limpa o aviso de formulário ("Escreva pelo menos 10 caracteres")
    micSlot.dispatchEvent({ type: 'saude:audio-iniciado' });
    expect(env.elements.get('formError').classList.contains('hidden')).toBe(true);

    // Enquanto #micReview está aberto e o texto segue abaixo de MIN_CHARS → #sendBtn continua discreto
    micReview.classList.remove('hidden');
    micSlot.dispatchEvent({ type: 'saude:audio-estado', detail: { estado: 'revisando' } });
    expect(sendBtn.classList.contains('btn-send-muted')).toBe(true);

    // Ao atingir >= 10 caracteres → destaque primário completo mesmo se #micReview ainda estiver visível
    input.value = 'Texto válido com mais de dez caracteres.';
    input.dispatchEvent({ type: 'input' });
    expect(sendBtn.classList.contains('btn-send-muted')).toBe(false);

    micSlot.dispatchEvent({ type: 'saude:audio-estado', detail: { estado: 'revisando' } });
    expect(sendBtn.classList.contains('btn-send-muted')).toBe(false);
  });

  test('zerar o campo de texto ou iniciar nova gravação limpa #errorBox e resposta offline anterior, mas preserva carta gerada com sucesso pela IA', async () => {
    const env = criarAmbiente();
    envs.push(env);
    env.aceitarConsentimentos();

    const input = env.elements.get('letterInput');

    // 1) Falha 502 gera #errorBox + resposta offline (#offlineBadge visível)
    env.fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 502,
      json: async () => ({ erro: 'Serviço indisponível no momento.' }),
    });
    input.value = 'Estou esgotado depois de um dia muito intenso no trabalho.';
    input.dispatchEvent({ type: 'input' });
    env.elements.get('sendBtn').click();
    await flush();

    expect(env.elements.get('errorBox').classList.contains('hidden')).toBe(false);
    expect(env.elements.get('resultGrid').classList.contains('hidden')).toBe(false);
    expect(env.elements.get('offlineBadge').classList.contains('hidden')).toBe(false);
    expect(env.elements.get('cvvBar').classList.contains('hidden')).toBe(false);

    // Zerar o campo limpa erro e resposta offline automaticamente
    input.value = '';
    input.dispatchEvent({ type: 'input' });
    expect(env.elements.get('errorBox').classList.contains('hidden')).toBe(true);
    expect(env.elements.get('resultGrid').classList.contains('hidden')).toBe(true);
    expect(env.elements.get('cvvBar').classList.contains('hidden')).toBe(true);

    // 2) Nova falha 502 → evento saude:audio-iniciado também limpa erro e resposta offline
    env.fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 502,
      json: async () => ({ erro: 'Serviço indisponível.' }),
    });
    input.value = 'Segunda tentativa após erro anterior na IA.';
    input.dispatchEvent({ type: 'input' });
    env.elements.get('sendBtn').click();
    await flush();
    expect(env.elements.get('errorBox').classList.contains('hidden')).toBe(false);
    expect(env.elements.get('resultGrid').classList.contains('hidden')).toBe(false);

    env.elements.get('micSlot').dispatchEvent({ type: 'saude:audio-iniciado' });
    expect(env.elements.get('errorBox').classList.contains('hidden')).toBe(true);
    expect(env.elements.get('resultGrid').classList.contains('hidden')).toBe(true);
    expect(env.elements.get('cvvBar').classList.contains('hidden')).toBe(true);

    // 3) Carta gerada com sucesso pela IA (#offlineBadge oculto) NÃO some ao limpar texto ou iniciar áudio
    env.fetchMock.mockResolvedValueOnce(respostaCarta());
    input.value = 'Terceira tentativa com resposta bem-sucedida da IA.';
    input.dispatchEvent({ type: 'input' });
    env.elements.get('sendBtn').click();
    await flush();

    expect(env.elements.get('resultGrid').classList.contains('hidden')).toBe(false);
    expect(env.elements.get('offlineBadge').classList.contains('hidden')).toBe(true);

    input.value = '';
    input.dispatchEvent({ type: 'input' });
    env.elements.get('micSlot').dispatchEvent({ type: 'saude:audio-iniciado' });
    expect(env.elements.get('resultGrid').classList.contains('hidden')).toBe(false);
  });
});
