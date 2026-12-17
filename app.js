// .env.local é gerado pelo `neon deploy` / `neon env pull`
require('dotenv').config({ path: ['.env.local', '.env'], quiet: true });

const express  = require('express');
const path     = require('path');

// Inicializa o pool ao subir o app
require('./services/service.db');

const { enviarRelato, excluirRelato } = require('./controllers/controller.report');
const { receberAudio, transcreverAudio, criarSessao } = require('./controllers/controller.audio');
const { naoEncontrado, tratarErro, capturarErros } = require('./middleware/middleware.erros');
const {
  limitadorRelato,
  limitadorExclusao,
  limitadorTranscricao,
  limitadorSessao,
  configurarProxy,
} = require('./middleware/middleware.limites');
const { cabecalhosSeguranca } = require('./middleware/middleware.seguranca');
const middlewareMetricas = require('./middleware/middleware.metricas');

const app = express();
configurarProxy(app);
app.use(cabecalhosSeguranca());

// ── View engine ────────────────────────────────────────────────────────────
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// ── Middlewares ────────────────────────────────────────────────────────────
app.use(express.json({ limit: '10kb' }));
app.use(express.urlencoded({ extended: true, limit: '10kb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.use(middlewareMetricas);

// ── Rotas ──────────────────────────────────────────────────────────────────
const indexRouter = require('./routes/index');
app.use('/', indexRouter);

// Endpoints de escrita e autoexclusão — anônimos por design
app.post('/relato', limitadorRelato, capturarErros(enviarRelato));
app.delete('/relato', limitadorExclusao, capturarErros(excluirRelato));

// Áudio → texto (o áudio fica só em memória; o texto volta para a caixa do relato)
app.post('/transcrever', limitadorTranscricao, receberAudio, capturarErros(transcreverAudio));

// Transcrição ao vivo: só cria o token efêmero; o áudio vai do navegador direto para a OpenAI
app.post('/transcrever/sessao', limitadorSessao, capturarErros(criarSessao));

// ── 404 e handler de erros ──────────────────────────────────────────────────
app.use(naoEncontrado);
app.use(tratarErro);

module.exports = app;