// Gravação por voz: a pessoa fala, o áudio vira texto na caixa da carta,
// ela revisa e envia pelo fluxo normal (main.js → POST /relato).
//
// Dois modos:
//  - Ao vivo (padrão): o navegador pede um token temporário ao nosso servidor
//    (POST /transcrever/sessao) e manda o áudio direto para a OpenAI por WebSocket.
//    O texto em construção aparece direto na caixa da carta em tempo real, ordenado por item_id.
//  - Plano B: sem suporte, se a sessão não abrir ou se a conexão cair, volta o fluxo antigo
//    (MediaRecorder → OUVIR/REGRAVAR/TRANSCREVER → POST /transcrever).
//
// O áudio nunca é salvo: só existe na memória do navegador até virar texto.
// Regra deste arquivo (igual ao main.js): nada vindo da API passa por innerHTML.

(() => {
	const MAX_MS = 3 * 60 * 1000; // para sozinho em 3 minutos
	const MAX_BYTES = 4 * 1024 * 1024; // 4 MB (Vercel limita o corpo em 4,5 MB)
	const AUDIO_BITS_PER_SECOND = 32000; // ~0,7 MB para 3 minutos
	const MAX_CHARS = 2000; // mesmo limite da carta
	const TIMEOUT_MS = 60000;
	const SESSAO_TIMEOUT_MS = 15000; // pedir o token ao nosso servidor
	const CONEXAO_TIMEOUT_MS = 8000; // abrir o WebSocket (o token vale poucos segundos)
	const FINALIZAR_MS = 4000; // espera pelos últimos trechos depois de PARAR
	const SILENCIO_AVISO_MS = 5000; // aviso se nenhum som for detectado nos primeiros ~5 s
	const MEDIDOR_INTERVALO_MS = 100;
	const LIMIAR_SOM = 0.015;
	const AVISO_VOZ_KEY = "saude-em-linhas:aviso-voz";
	const MENSAGEM_SILENCIO = "Nenhum som detectado — verifique se o microfone está ativo.";
	const HOST_AO_VIVO = "wss://api.openai.com/";
	const CONSTRAINTS_AUDIO = {
		audio: {
			channelCount: { ideal: 1 },
			sampleRate: { ideal: 24000 },
			echoCancellation: { ideal: true },
			noiseSuppression: { ideal: true },
			autoGainControl: { ideal: true },
		},
	};
	// Ordem de preferência: Chrome/Android gravam webm, Safari/iPhone gravam mp4
	const FORMATOS = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus", "audio/ogg"];
	const EXTENSOES = { "audio/webm": "webm", "audio/mp4": "mp4", "audio/ogg": "ogg" };

	// ── DSP puro: conversão Float32 → PCM16 com anti-aliasing (box-filter / média ponderada) ──
	function floatParaInt16(v) {
		if (!Number.isFinite(v)) return 0;
		const limitado = Math.max(-1, Math.min(1, v));
		return limitado < 0 ? Math.round(limitado * 0x8000) : Math.round(limitado * 0x7fff);
	}

	function reamostrarParaPcm16(amostras, origem, destino) {
		if (!amostras || !amostras.length || !(origem > 0) || !(destino > 0)) return new Int16Array(0);
		if (origem === destino) {
			const pcm = new Int16Array(amostras.length);
			for (let i = 0; i < amostras.length; i++) pcm[i] = floatParaInt16(amostras[i]);
			return pcm;
		}
		const tamanho = Math.floor((amostras.length * destino) / origem);
		const pcm = new Int16Array(tamanho);
		if (origem > destino) {
			// Downsampling com filtro anti-aliasing (média ponderada exata na janela de origem)
			const razao = origem / destino;
			for (let i = 0; i < tamanho; i++) {
				const ini = i * razao;
				const fim = Math.min((i + 1) * razao, amostras.length);
				const kIni = Math.floor(ini);
				const kFim = Math.min(Math.ceil(fim) - 1, amostras.length - 1);
				let soma = 0;
				let pesoTotal = 0;
				for (let k = kIni; k <= kFim; k++) {
					const peso = Math.min(k + 1, fim) - Math.max(k, ini);
					const val = Number.isFinite(amostras[k]) ? amostras[k] : 0;
					soma += val * peso;
					pesoTotal += peso;
				}
				pcm[i] = floatParaInt16(pesoTotal > 0 ? soma / pesoTotal : 0);
			}
			return pcm;
		}
		// Upsampling: interpolação linear simples
		for (let i = 0; i < tamanho; i++) {
			const pos = (i * origem) / destino;
			const a = Math.floor(pos);
			const b = Math.min(a + 1, amostras.length - 1);
			const va = Number.isFinite(amostras[a]) ? amostras[a] : 0;
			const vb = Number.isFinite(amostras[b]) ? amostras[b] : 0;
			pcm[i] = floatParaInt16(va + (vb - va) * (pos - a));
		}
		return pcm;
	}

	window.saudeAudioDsp = { reamostrarParaPcm16 };

	const $ = (id) => document.getElementById(id);
	const slot = $("micSlot");
	const input = $("letterInput");
	if (!slot || !input) return;

	const ui = {
		start: $("micStart"),
		recording: $("micRecording"),
		meter: $("micMeter"),
		bars: [$("micBar1"), $("micBar2"), $("micBar3"), $("micBar4"), $("micBar5")].filter(Boolean),
		timer: $("micTimer"),
		stop: $("micStop"),
		discard: $("micDiscard"),
		review: $("micReview"),
		play: $("micPlay"),
		redo: $("micRedo"),
		send: $("micSend"),
		sendLabel: $("micSendLabel"),
		undo: $("micUndo"),
		live: $("micLive"),
		jitNotice: $("micJitNotice"),
		jitConfirm: $("micJitConfirm"),
		jitCancel: $("micJitCancel"),
		note: $("micNote"),
		message: $("micMessage"),
		errorActions: $("micErrorActions"),
		retryBtn: $("micRetryBtn"),
		typeBtn: $("micTypeBtn"),
		status: $("micStatus"),
	};

	let formato = null;
	let stream = null;
	let recorder = null;
	let partes = [];
	let gravacao = null; // Blob da última gravação (plano B)
	let urlGravacao = null;
	let player = null;
	let inicio = 0;
	let relogio = null;
	let enviando = false;
	let pedindoPermissao = false;
	let geracao = 0;
	let controleTranscricao = null;

	// Telemetria local de áudio (medidor visual + detecção de silêncio)
	let medidor = null;
	let timerSilencio = null;
	let teveSom = false;
	let proximaAcaoTentar = null;

	// Modo ao vivo
	let modoAoVivo = false; // decidido no início; vira false de vez ao cair para o plano B
	let aoVivo = null; // sessão atual (ver iniciarAoVivo)
	let trechosDaGravacao = []; // textos que esta gravação pôs na caixa (para DESFAZER / DESCARTAR)

	// ── Suporte ──
	function escolherFormato() {
		if (typeof MediaRecorder.isTypeSupported !== "function") return "";
		return FORMATOS.find((f) => MediaRecorder.isTypeSupported(f)) ?? null;
	}

	function temSuporte() {
		if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return false;
		formato = escolherFormato();
		return formato !== null;
	}

	const classeAudioContext = () => window.AudioContext || window.webkitAudioContext;

	function temSuporteAoVivo() {
		return (
			typeof window.WebSocket === "function" &&
			typeof classeAudioContext() === "function" &&
			typeof window.AudioWorkletNode === "function"
		);
	}

	// ── Sessão / Aviso Just-in-Time ──
	function avisoVozAceito() {
		try {
			return sessionStorage.getItem(AVISO_VOZ_KEY) === "1";
		} catch {
			return false;
		}
	}

	function salvarAvisoVozAceito() {
		try {
			sessionStorage.setItem(AVISO_VOZ_KEY, "1");
		} catch {}
	}

	function fecharAvisoJit() {
		ui.jitNotice?.classList.add("hidden");
	}

	// ── Mensagens e recuperação ──
	const anunciar = (texto) => {
		// limpa antes para o leitor de tela repetir avisos iguais
		ui.status.textContent = "";
		setTimeout(() => (ui.status.textContent = texto), 50);
	};

	function limparAcoesErro() {
		proximaAcaoTentar = null;
		ui.errorActions?.classList.add("hidden");
		ui.retryBtn?.classList.remove("hidden");
	}

	function mostrarMensagem(texto, tipo = false) {
		const eErro = tipo === true || tipo === "erro";
		const eInfo = tipo === "info";
		ui.message.textContent = texto;
		ui.message.classList.toggle("mic-message-error", eErro);
		ui.message.classList.toggle("mic-message-info", eInfo);
		ui.message.classList.toggle("hidden", !texto);
		if (!texto) limparAcoesErro();
	}

	function mostrarErroRecuperavel(texto, { acaoTentar = "gravar", mostrarTentar = true } = {}) {
		mostrarMensagem(texto, true);
		anunciar(texto);
		if (!ui.errorActions) return;
		proximaAcaoTentar = mostrarTentar ? acaoTentar : null;
		ui.retryBtn?.classList.toggle("hidden", !mostrarTentar);
		ui.errorActions.classList.remove("hidden");
	}

	// Sem suporte de hardware/navegador: oculta o botão e deixa o modo texto
	function desativar(motivo) {
		descartar();
		pararMedidorAudio();
		slot.classList.add("hidden");
		ui.note.classList.add("hidden");
		mostrarMensagem(motivo);
		anunciar(motivo);
		input.focus();
	}

	// ── Telemetria visual local (medidor de volume + silêncio inicial) ──
	function atualizarMedidorVisual(volume) {
		if (!ui.meter) return;
		const nivel = volume < LIMIAR_SOM ? 0 : Math.min(5, Math.max(1, Math.ceil(volume * 30)));
		ui.meter.dataset.nivel = String(nivel);
		ui.bars.forEach((barra, idx) => barra.classList.toggle("active", idx < nivel));
	}

	function registrarVolume(volume) {
		if (ui.meter) ui.meter.classList.remove("hidden");
		atualizarMedidorVisual(volume);
		if (volume >= LIMIAR_SOM) {
			teveSom = true;
			if (timerSilencio) {
				clearTimeout(timerSilencio);
				timerSilencio = null;
			}
			if (ui.message.textContent === MENSAGEM_SILENCIO) {
				mostrarMensagem("");
			}
		}
	}

	function iniciarMonitorSilencio() {
		clearTimeout(timerSilencio);
		teveSom = false;
		timerSilencio = setTimeout(() => {
			timerSilencio = null;
			if (teveSom || (!recorder && !aoVivo)) return;
			mostrarMensagem(MENSAGEM_SILENCIO, false);
			anunciar(MENSAGEM_SILENCIO);
		}, SILENCIO_AVISO_MS);
	}

	function iniciarMedidorAudio(mediaStream, contextoExistente = null) {
		pararMedidorAudio();
		if (!mediaStream) return;

		let ctx = contextoExistente;
		let proprio = false;
		try {
			if (!ctx) {
				const Classe = classeAudioContext();
				if (typeof Classe === "function") {
					ctx = new Classe();
					proprio = true;
				}
			}
			if (!ctx || typeof ctx.createAnalyser !== "function" || typeof ctx.createMediaStreamSource !== "function") {
				if (proprio) ctx?.close?.().catch(() => {});
				return;
			}

			const fonte = ctx.createMediaStreamSource(mediaStream);
			const analisador = ctx.createAnalyser();
			analisador.fftSize = 256;
			fonte.connect(analisador);

			const tamanho = analisador.fftSize || 256;
			const usaFloat = typeof analisador.getFloatTimeDomainData === "function";
			const bufferFloat = usaFloat ? new Float32Array(tamanho) : null;
			const bufferBytes = usaFloat ? null : new Uint8Array(tamanho);

			if (ui.meter) ui.meter.classList.remove("hidden");
			atualizarMedidorVisual(0);
			iniciarMonitorSilencio();

			const intervalo = setInterval(() => {
				try {
					let soma = 0;
					if (usaFloat) {
						analisador.getFloatTimeDomainData(bufferFloat);
						for (let i = 0; i < bufferFloat.length; i++) soma += bufferFloat[i] * bufferFloat[i];
						registrarVolume(Math.sqrt(soma / Math.max(bufferFloat.length, 1)));
					} else if (typeof analisador.getByteTimeDomainData === "function") {
						analisador.getByteTimeDomainData(bufferBytes);
						for (let i = 0; i < bufferBytes.length; i++) {
							const norm = (bufferBytes[i] - 128) / 128;
							soma += norm * norm;
						}
						registrarVolume(Math.sqrt(soma / Math.max(bufferBytes.length, 1)));
					}
				} catch {
					pararMedidorAudio();
				}
			}, MEDIDOR_INTERVALO_MS);

			medidor = { ctx, proprio, fonte, analisador, intervalo };
		} catch {
			if (proprio) ctx?.close?.().catch(() => {});
			pararMedidorAudio();
		}
	}

	function pararMedidorAudio() {
		clearTimeout(timerSilencio);
		timerSilencio = null;
		teveSom = false;
		if (medidor) {
			clearInterval(medidor.intervalo);
			try {
				medidor.fonte?.disconnect?.();
			} catch {}
			try {
				medidor.analisador?.disconnect?.();
			} catch {}
			if (medidor.proprio) medidor.ctx?.close?.().catch(() => {});
			medidor = null;
		}
		if (ui.meter) {
			atualizarMedidorVisual(0);
			ui.meter.classList.add("hidden");
		}
	}

	// ── Estados: parado | gravando | revisando ──
	function mostrarEstado(estado) {
		ui.start.classList.toggle("hidden", estado !== "parado");
		ui.recording.classList.toggle("hidden", estado !== "gravando");
		ui.review.classList.toggle("hidden", estado !== "revisando");
		ui.undo.classList.toggle("hidden", estado !== "parado" || trechosDaGravacao.length === 0);
		slot.dispatchEvent(new CustomEvent("saude:audio-estado", { detail: { estado } }));
	}

	const mmss = (ms) => {
		const s = Math.floor(ms / 1000);
		return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
	};

	function atualizarRelogio() {
		const decorrido = Date.now() - inicio;
		ui.timer.textContent = `${mmss(Math.min(decorrido, MAX_MS))} / ${mmss(MAX_MS)}`;
		if (decorrido >= MAX_MS) parar(true);
	}

	function iniciarRelogio() {
		if (relogio) return;
		inicio = Date.now();
		atualizarRelogio();
		relogio = setInterval(atualizarRelogio, 250);
	}

	function soltarMicrofone() {
		stream?.getTracks().forEach((t) => t.stop());
		stream = null;
	}

	function pararPlayer() {
		if (!player) return;
		player.pause();
		player = null;
		ui.play.textContent = "OUVIR";
		ui.play.setAttribute("aria-label", "Ouvir gravação");
	}

	// Apaga a gravação da memória
	function descartar() {
		pararPlayer();
		if (urlGravacao) URL.revokeObjectURL(urlGravacao);
		urlGravacao = null;
		gravacao = null;
		partes = [];
	}

	const marcado = (id) => $(id)?.checked === true;
	const consentimentoAceito = () => {
		if (typeof window.saudeConsentimento?.aceito === "function") return window.saudeConsentimento.aceito();
		return marcado("consentIa") && marcado("consentTransfer") && marcado("consentPolicy");
	};
	const podeEscrever = () => !input.readOnly && !slot.inert && consentimentoAceito();

	function removerTrechosDaCaixa() {
		if (!trechosDaGravacao.length || input.readOnly) {
			trechosDaGravacao = [];
			return;
		}
		let valor = input.value;
		for (const trecho of [...trechosDaGravacao].reverse()) {
			const i = valor.lastIndexOf(trecho);
			if (i >= 0) valor = valor.slice(0, i) + valor.slice(i + trecho.length);
		}
		input.value = valor;
		trechosDaGravacao = [];
		input.dispatchEvent(new Event("input", { bubbles: true }));
	}

	// Para tudo (gravação, sessão ao vivo, microfone, player, texto pendente e envio) e volta ao estado parado
	function cancelarTudo() {
		geracao += 1;
		clearInterval(relogio);
		relogio = null;
		pararMedidorAudio();
		fecharAvisoJit();
		if (controleTranscricao) {
			controleTranscricao.abort();
			controleTranscricao = null;
		}
		fecharAoVivo();
		if (recorder) {
			recorder.cancelada = true;
			if (recorder.state !== "inactive") {
				try {
					recorder.stop();
				} catch {}
			}
			recorder = null;
		}
		soltarMicrofone();
		descartar();
		trechosDaGravacao = [];
		enviando = false;
		ui.send.removeAttribute("aria-disabled");
		ui.sendLabel.textContent = "TRANSCREVER";
		ui.timer.textContent = `00:00 / ${mmss(MAX_MS)}`;
		mostrarEstado("parado");
		mostrarMensagem("");
	}

	// Botão DESCARTAR durante a gravação: cancela sem acionar transcrição e remove trechos desta gravação
	function descartarGravacaoAtual() {
		if (!recorder && !aoVivo) return;
		geracao += 1;
		clearInterval(relogio);
		relogio = null;
		pararMedidorAudio();
		if (aoVivo) {
			if (aoVivo.ultimoSufixoInserido) trechosDaGravacao.push(aoVivo.ultimoSufixoInserido);
		}
		fecharAoVivo();
		if (recorder) {
			recorder.cancelada = true;
			if (recorder.state !== "inactive") {
				try {
					recorder.stop();
				} catch {}
			}
			recorder = null;
		}
		soltarMicrofone();
		descartar();
		removerTrechosDaCaixa();
		ui.timer.textContent = `00:00 / ${mmss(MAX_MS)}`;
		mostrarEstado("parado");
		const aviso = "Gravação descartada. Nenhum áudio foi transcrito.";
		mostrarMensagem(aviso);
		anunciar(aviso);
		ui.start.focus();
	}

	// ── Entrada de fluxo: garante consentimento e aviso Just-in-Time antes de gravar ──
	function solicitarInicioGravacao() {
		if (pedindoPermissao || recorder || aoVivo || enviando || slot.inert || input.readOnly) return;
		limparAcoesErro();

		if (!consentimentoAceito()) {
			slot.dispatchEvent(
				new CustomEvent("saude:solicitar-consentimento", {
					detail: { origem: ui.start, aoAceitar: () => solicitarInicioGravacao() },
				}),
			);
			return;
		}

		if (modoAoVivo && !avisoVozAceito() && ui.jitNotice) {
			ui.jitNotice.classList.remove("hidden");
			ui.jitConfirm?.focus();
			anunciar(
				"Aviso antes de gravar: no modo ao vivo, seu navegador envia o áudio e seu endereço IP diretamente à OpenAI, sem armazenar o áudio.",
			);
			return;
		}

		gravar();
	}

	async function obterMicrofone() {
		try {
			return await navigator.mediaDevices.getUserMedia(CONSTRAINTS_AUDIO);
		} catch (err) {
			if (err?.name === "OverconstrainedError") {
				return navigator.mediaDevices.getUserMedia({ audio: true });
			}
			throw err;
		}
	}

	// ── Gravar ──
	async function gravar() {
		if (pedindoPermissao || recorder || aoVivo || enviando || slot.inert || input.readOnly) return;
		if (!consentimentoAceito()) return solicitarInicioGravacao();

		pedindoPermissao = true;
		fecharAvisoJit();
		limparAcoesErro();
		ui.start.setAttribute("aria-disabled", "true");
		ui.redo.setAttribute("aria-disabled", "true");
		descartar();
		mostrarMensagem("");

		// O AudioContext nasce aqui, ainda dentro do clique: o Safari só libera o som assim.
		// Preferimos 24 kHz nativo para evitar reamostragem quando o navegador suporta.
		let contexto = null;
		if (modoAoVivo) {
			try {
				const Classe = classeAudioContext();
				try {
					contexto = new Classe({ sampleRate: 24000 });
				} catch {
					contexto = new Classe();
				}
			} catch {
				contexto = null;
			}
		}

		const pedido = geracao;
		let novoStream;
		try {
			novoStream = await obterMicrofone();
		} catch (err) {
			contexto?.close().catch(() => {});
			if (pedido !== geracao) return;
			if (err.name === "NotAllowedError" || err.name === "SecurityError") {
				return mostrarErroRecuperavel(
					"Permissão do microfone negada. Libere o microfone nas configurações do navegador para tentar novamente, ou continue digitando sua carta.",
					{ acaoTentar: "gravar", mostrarTentar: true },
				);
			}
			if (err.name === "NotFoundError" || err.name === "OverconstrainedError") {
				return mostrarErroRecuperavel(
					"Nenhum microfone foi encontrado neste aparelho. Continue digitando sua carta normalmente.",
					{ acaoTentar: "gravar", mostrarTentar: false },
				);
			}
			return mostrarErroRecuperavel(
				"Não foi possível acessar o microfone agora. Tente novamente ou continue digitando.",
				{ acaoTentar: "gravar", mostrarTentar: true },
			);
		} finally {
			pedindoPermissao = false;
			ui.start.removeAttribute("aria-disabled");
			ui.redo.removeAttribute("aria-disabled");
		}

		// Se o consentimento foi revogado ou a carta foi reiniciada enquanto o navegador pedia permissão
		if (pedido !== geracao || !podeEscrever()) {
			novoStream.getTracks().forEach((t) => t.stop());
			contexto?.close().catch(() => {});
			return;
		}
		stream = novoStream;
		trechosDaGravacao = [];
		slot.dispatchEvent(new CustomEvent("saude:audio-iniciado"));

		if (modoAoVivo && contexto) return iniciarAoVivo(pedido, contexto);
		contexto?.close().catch(() => {});
		iniciarGravador();
	}

	// Plano B: grava o arquivo inteiro com MediaRecorder (também usado quando o ao vivo cai no meio)
	function iniciarGravador(continuacao = false) {
		const opcoes = formato
			? { mimeType: formato, audioBitsPerSecond: AUDIO_BITS_PER_SECOND }
			: { audioBitsPerSecond: AUDIO_BITS_PER_SECOND };
		try {
			recorder = new MediaRecorder(stream, opcoes);
		} catch {
			clearInterval(relogio);
			relogio = null;
			pararMedidorAudio();
			soltarMicrofone();
			return desativar("Seu navegador não consegue gravar áudio aqui. Você pode escrever sua carta normalmente.");
		}

		partes = [];
		recorder.addEventListener("dataavailable", (e) => {
			if (e.data && e.data.size > 0) partes.push(e.data);
		});
		recorder.addEventListener("stop", aoTerminar);
		recorder.start(1000);

		iniciarMedidorAudio(stream);
		iniciarRelogio();
		mostrarEstado("gravando");
		if (!continuacao) {
			ui.stop.focus();
			anunciar("Gravação iniciada. Pode falar. O limite é de 3 minutos.");
		}
	}

	function parar(limite = false) {
		clearInterval(relogio);
		relogio = null;
		pararMedidorAudio();
		if (aoVivo) return pararAoVivo(limite);
		if (recorder && recorder.state !== "inactive") {
			recorder.limite = limite;
			recorder.stop();
		}
	}

	function aoTerminar() {
		const rec = recorder;
		pararMedidorAudio();
		if (!rec || rec.cancelada) {
			soltarMicrofone();
			return;
		}
		const tipo = rec.mimeType || formato || "audio/webm";
		const limite = rec.limite;
		const duracao = mmss(Math.min(Date.now() - inicio, MAX_MS));
		recorder = null;
		soltarMicrofone();

		gravacao = new Blob(partes, { type: tipo });
		partes = [];
		if (!gravacao.size) {
			descartar();
			mostrarEstado("parado");
			return mostrarErroRecuperavel(
				"A gravação ficou vazia ou silenciosa. Verifique o microfone e tente novamente, ou continue digitando.",
				{ acaoTentar: "gravar", mostrarTentar: true },
			);
		}

		mostrarEstado("revisando");
		ui.send.focus();
		anunciar(
			`${limite ? "Tempo máximo de 3 minutos atingido. " : ""}Gravação encerrada, ${duracao}. Você pode ouvir, regravar ou transcrever.`,
		);
	}

	// ── Transcrição ao vivo ──
	class ErroSessao extends Error {
		// planoB: vale a pena cair para o fluxo antigo (não vale para 400 e 429)
		constructor(mensagem, planoB = true) {
			super(mensagem);
			this.planoB = planoB;
		}
	}

	async function pedirSessao(controle) {
		const timer = setTimeout(() => controle.abort(), SESSAO_TIMEOUT_MS);
		try {
			const resp = await fetch("/transcrever/sessao", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					consentimento_ia: true,
					consentimento_internacional: true,
					aceite_politica: true,
					versao_politica: $("consentBlock")?.dataset.versao || "",
				}),
				signal: controle.signal,
			});
			const data = await resp.json().catch(() => null);
			if (resp.status === 400) throw new ErroSessao(data?.erro || "A gravação foi recusada.", false);
			if (resp.status === 429)
				throw new ErroSessao("Muitas gravações em pouco tempo. Aguarde um minuto e tente de novo.", false);
			if (!resp.ok) throw new ErroSessao("sessão indisponível");
			const valida =
				typeof data?.token === "string" &&
				data.token &&
				typeof data.url === "string" &&
				data.url.startsWith(HOST_AO_VIVO) &&
				Number.isInteger(data.amostragem);
			if (!valida) throw new ErroSessao("sessão inválida");
			return data;
		} catch (err) {
			if (err instanceof ErroSessao) throw err;
			throw new ErroSessao("sem conexão com o servidor");
		} finally {
			clearTimeout(timer);
		}
	}

	function abrirConexao(sessao) {
		return new Promise((resolve, reject) => {
			let ws;
			try {
				// O navegador não manda cabeçalhos no WebSocket: o token vai no subprotocolo, como a OpenAI indica
				ws = new WebSocket(sessao.url, ["realtime", `openai-insecure-api-key.${sessao.token}`]);
			} catch {
				return reject(new ErroSessao("não abriu"));
			}
			const timer = setTimeout(() => {
				try {
					ws.close();
				} catch {}
				reject(new ErroSessao("demorou para abrir"));
			}, CONEXAO_TIMEOUT_MS);
			ws.onopen = () => {
				clearTimeout(timer);
				resolve(ws);
			};
			ws.onerror = () => {
				clearTimeout(timer);
				reject(new ErroSessao("não abriu"));
			};
			ws.onclose = () => {
				clearTimeout(timer);
				reject(new ErroSessao("fechou"));
			};
		});
	}

	function normalizarVad(vad = {}) {
		const limiarInicio =
			typeof vad.limiar_inicio === "number"
				? vad.limiar_inicio
				: typeof vad.limiar === "number"
					? vad.limiar
					: 0.015;
		const limiarFim =
			typeof vad.limiar_fim === "number"
				? vad.limiar_fim
				: typeof vad.limiar === "number"
					? vad.limiar * 0.6
					: 0.009;
		return {
			limiar: limiarInicio,
			limiar_inicio: limiarInicio,
			limiar_fim: Math.min(limiarFim, limiarInicio),
			silencio_ms: typeof vad.silencio_ms === "number" ? vad.silencio_ms : 1300,
			pre_roll_ms: typeof vad.pre_roll_ms === "number" ? vad.pre_roll_ms : 350,
			duracao_minima_fala_ms: typeof vad.duracao_minima_fala_ms === "number" ? vad.duracao_minima_fala_ms : 250,
			duracao_maxima_trecho_ms:
				typeof vad.duracao_maxima_trecho_ms === "number" ? vad.duracao_maxima_trecho_ms : 22000,
		};
	}

	const FILA_CONEXAO_MAX_MS = 3000; // captura fala já durante o handshake da sessão/WebSocket

	async function conectarWorklet(sessao, contexto) {
		await contexto.audioWorklet.addModule("/javascripts/audio-pcm.js");
		if (aoVivo !== sessao) return;
		if (contexto.state === "suspended") await contexto.resume().catch(() => {});
		const fonte = contexto.createMediaStreamSource(stream);
		sessao.no = new AudioWorkletNode(contexto, "coletor-pcm");
		sessao.no.port.onmessage = (e) => processarAudio(sessao, e.data);
		// Ligado a um volume zero: alguns navegadores só processam o que chega à saída
		const mudo = contexto.createGain();
		mudo.gain.value = 0;
		fonte.connect(sessao.no);
		sessao.no.connect(mudo);
		mudo.connect(contexto.destination);

		if (ui.meter) ui.meter.classList.remove("hidden");
		atualizarMedidorVisual(0);
	}

	async function iniciarAoVivo(pedido, contexto) {
		const sessao = {
			ws: null,
			contexto,
			no: null,
			controle: new AbortController(),
			turnos: new Map(), // item_id → { status: 'parcial' | 'concluido', texto: string } em ordem estrita
			turnosCongelados: new Set(),
			prefixoBase: input.value,
			ultimoValorRenderizado: input.value,
			ultimoSufixoInserido: "",
			ultimoSufixoParcial: "",
			teveTexto: false,
			pendentes: 0, // trechos enviados (commit) que ainda não voltaram
			falando: false,
			duracaoFalaMs: 0,
			duracaoTrechoMs: 0,
			silencioAcumuladoMs: 0,
			preRoll: [], // ring buffer de pré-fala ({ pcm, duracaoMs })
			preRollMs: 0,
			filaConexao: [], // áudio capturado enquanto a sessão/WebSocket ainda está conectando
			filaConexaoMs: 0,
			audioDesdeCommit: false,
			finalizando: false,
			limite: false,
			cortado: false,
			vad: normalizarVad(),
			taxa: 24000,
		};
		aoVivo = sessao;
		iniciarRelogio();
		mostrarEstado("gravando");
		ui.stop.focus();
		anunciar("Conectando a transcrição ao vivo.");

		// Inicia a captura no AudioWorklet imediatamente em paralelo com o handshake da sessão/WebSocket,
		// garantindo que a primeira palavra nunca se perca se a pessoa começar a falar logo ao clicar.
		const promessaWorklet = conectarWorklet(sessao, contexto).catch((err) => {
			throw err;
		});

		try {
			const dados = await pedirSessao(sessao.controle);
			if (aoVivo !== sessao) return;
			sessao.taxa = dados.amostragem;
			if (dados.vad && typeof dados.vad === "object") sessao.vad = normalizarVad(dados.vad);

			sessao.ws = await abrirConexao(dados);
			if (aoVivo !== sessao) {
				sessao.ws.close();
				return;
			}
			sessao.ws.onmessage = (e) => aoReceberEvento(sessao, e);
			sessao.ws.onerror = null;
			sessao.ws.onclose = () => {
				if (aoVivo !== sessao) return;
				if (sessao.finalizando) return encerrarAoVivo(sessao);
				cairParaPlanoB(sessao, "A transcrição ao vivo caiu.");
			};

			await promessaWorklet;
			if (aoVivo !== sessao) return;

			// Drena qualquer áudio já capturado durante o handshake antes do fluxo normal
			if (sessao.filaConexao.length) {
				const fila = sessao.filaConexao;
				sessao.filaConexao = [];
				sessao.filaConexaoMs = 0;
				for (const item of fila) {
					processarBlocoConectado(sessao, item.amostras, item.origem);
				}
			}

			// Modo ao vivo usa o RMS calculado em processarAudio() como fonte única do medidor e do silêncio
			if (!teveSom) iniciarMonitorSilencio();
		} catch (err) {
			// Evita rejeição não tratada se o worklet também falhar depois do erro principal
			promessaWorklet.catch(() => {});
			if (aoVivo !== sessao || pedido !== geracao) return;
			if (err instanceof ErroSessao && !err.planoB) {
				fecharAoVivo();
				clearInterval(relogio);
				relogio = null;
				pararMedidorAudio();
				soltarMicrofone();
				mostrarEstado("parado");
				mostrarMensagem(err.message, true);
				anunciar(err.message);
				return;
			}
			return cairParaPlanoB(sessao, "A transcrição ao vivo não está disponível agora.");
		}

		anunciar("Transcrição ao vivo iniciada. Pode falar: o texto aparece na carta enquanto você fala. O limite é de 3 minutos.");
	}

	function enviarPcm(sessao, pcm) {
		if (!pcm || !pcm.length || !sessao.ws || sessao.ws.readyState !== 1) return;
		const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
		let binario = "";
		for (let i = 0; i < bytes.length; i += 0x8000) binario += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
		sessao.ws.send(JSON.stringify({ type: "input_audio_buffer.append", audio: btoa(binario) }));
		sessao.audioDesdeCommit = true;
	}

	function armazenarPreRoll(sessao, pcm, duracaoMs) {
		if (sessao.vad.pre_roll_ms <= 0) return;
		sessao.preRoll.push({ pcm, duracaoMs });
		sessao.preRollMs += duracaoMs;
		while (sessao.preRoll.length > 1 && sessao.preRollMs - sessao.preRoll[0].duracaoMs >= sessao.vad.pre_roll_ms) {
			const removido = sessao.preRoll.shift();
			sessao.preRollMs -= removido.duracaoMs;
		}
	}

	// Recebe blocos curtos do worklet: enquanto o WebSocket conecta, guarda em filaConexao; depois envia em tempo real
	function processarAudio(sessao, amostras) {
		if (aoVivo !== sessao || sessao.finalizando) return;
		const origem = sessao.contexto?.sampleRate || 48000;

		if (!sessao.ws || sessao.ws.readyState !== 1) {
			let soma = 0;
			for (let i = 0; i < amostras.length; i++) soma += amostras[i] * amostras[i];
			registrarVolume(Math.sqrt(soma / Math.max(amostras.length, 1)));
			const duracaoMs = (amostras.length / origem) * 1000;
			sessao.filaConexao.push({ amostras, origem, duracaoMs });
			sessao.filaConexaoMs += duracaoMs;
			while (sessao.filaConexao.length > 1 && sessao.filaConexaoMs > FILA_CONEXAO_MAX_MS) {
				const antigo = sessao.filaConexao.shift();
				sessao.filaConexaoMs -= antigo.duracaoMs;
			}
			return;
		}

		processarBlocoConectado(sessao, amostras, origem);
	}

	function processarBlocoConectado(sessao, amostras, origem) {
		if (aoVivo !== sessao || sessao.finalizando || !sessao.ws || sessao.ws.readyState !== 1) return;
		const destino = sessao.taxa;

		let soma = 0;
		for (let i = 0; i < amostras.length; i++) soma += amostras[i] * amostras[i];
		const volume = Math.sqrt(soma / Math.max(amostras.length, 1));
		registrarVolume(volume);

		const pcm = reamostrarParaPcm16(amostras, origem, destino);
		const duracaoBlocoMs = (amostras.length / origem) * 1000;

		if (!sessao.falando) {
			if (volume >= sessao.vad.limiar_inicio) {
				sessao.falando = true;
				sessao.duracaoFalaMs = duracaoBlocoMs;
				sessao.duracaoTrechoMs = duracaoBlocoMs;
				sessao.silencioAcumuladoMs = 0;
				// Envia o pre-roll primeiro para nunca cortar a primeira sílaba
				for (const item of sessao.preRoll) enviarPcm(sessao, item.pcm);
				sessao.preRoll = [];
				sessao.preRollMs = 0;
				enviarPcm(sessao, pcm);
			} else {
				armazenarPreRoll(sessao, pcm, duracaoBlocoMs);
			}
			return;
		}

		// Em fala ativa: envia continuamente e aplica histerese (limiar_fim) + limite de trecho contínuo
		enviarPcm(sessao, pcm);
		sessao.duracaoTrechoMs += duracaoBlocoMs;

		if (volume >= sessao.vad.limiar_fim) {
			sessao.duracaoFalaMs += duracaoBlocoMs;
			sessao.silencioAcumuladoMs = 0;
			if (
				sessao.vad.duracao_maxima_trecho_ms > 0 &&
				sessao.duracaoTrechoMs >= sessao.vad.duracao_maxima_trecho_ms
			) {
				fecharTrecho(sessao);
			}
			return;
		}

		sessao.silencioAcumuladoMs += duracaoBlocoMs;
		if (sessao.silencioAcumuladoMs >= sessao.vad.silencio_ms) {
			if (sessao.duracaoFalaMs >= sessao.vad.duracao_minima_fala_ms) {
				fecharTrecho(sessao);
			} else {
				// Ruído/clique muito curto: limpa o buffer sem disparar commit (evita alucinações)
				sessao.ws.send(JSON.stringify({ type: "input_audio_buffer.clear" }));
				sessao.falando = false;
				sessao.audioDesdeCommit = false;
				sessao.duracaoFalaMs = 0;
				sessao.duracaoTrechoMs = 0;
				sessao.silencioAcumuladoMs = 0;
			}
		}
	}

	function fecharTrecho(sessao, { forcar = false } = {}) {
		if (!sessao.audioDesdeCommit || !sessao.ws || sessao.ws.readyState !== 1) return;
		if (!forcar && (!sessao.falando || sessao.duracaoFalaMs < sessao.vad.duracao_minima_fala_ms)) return;
		sessao.ws.send(JSON.stringify({ type: "input_audio_buffer.commit" }));
		sessao.falando = false;
		sessao.audioDesdeCommit = false;
		sessao.duracaoFalaMs = 0;
		sessao.duracaoTrechoMs = 0;
		sessao.silencioAcumuladoMs = 0;
		sessao.pendentes += 1;
	}

	function aoReceberEvento(sessao, e) {
		if (aoVivo !== sessao) return;
		let evento;
		try {
			evento = JSON.parse(e.data);
		} catch {
			return;
		}
		switch (evento?.type) {
			case "input_audio_buffer.committed": {
				const id = String(evento.item_id || "");
				if (id && !sessao.turnosCongelados.has(id) && !sessao.turnos.has(id)) {
					sessao.turnos.set(id, { status: "parcial", texto: "" });
				}
				return;
			}
			case "conversation.item.input_audio_transcription.delta": {
				if (typeof evento.delta !== "string" || sessao.cortado) return;
				const id = String(evento.item_id || "_padrao");
				sincronizarEdicaoManual(sessao);
				if (sessao.turnosCongelados.has(id)) return;
				const atual = sessao.turnos.get(id) || { status: "parcial", texto: "" };
				if (atual.status === "concluido") return;
				sessao.turnos.set(id, { status: "parcial", texto: atual.texto + evento.delta });
				renderizarAoVivo(sessao);
				return;
			}
			case "conversation.item.input_audio_transcription.completed": {
				const id = String(evento.item_id || "_padrao");
				sessao.pendentes = Math.max(0, sessao.pendentes - 1);
				sincronizarEdicaoManual(sessao);
				if (!sessao.turnosCongelados.has(id) && !sessao.cortado) {
					const limpo = typeof evento.transcript === "string" ? evento.transcript.trim() : "";
					if (limpo) {
						sessao.turnos.set(id, { status: "concluido", texto: limpo });
					} else {
						sessao.turnos.delete(id);
					}
					renderizarAoVivo(sessao);
				}
				if (sessao.finalizando && sessao.pendentes === 0) encerrarAoVivo(sessao);
				return;
			}
			case "conversation.item.input_audio_transcription.failed": {
				const id = String(evento.item_id || "_padrao");
				sincronizarEdicaoManual(sessao);
				sessao.turnos.delete(id);
				sessao.pendentes = Math.max(0, sessao.pendentes - 1);
				renderizarAoVivo(sessao);
				mostrarMensagem("Um trecho não pôde ser transcrito. Se faltar algo, complete digitando.", true);
				if (sessao.finalizando && sessao.pendentes === 0) encerrarAoVivo(sessao);
				return;
			}
			case "error": {
				// Trecho vazio não é problema; o resto indica sessão com defeito
				const codigo = String(evento.error?.code || "");
				if (codigo.includes("buffer_commit_empty") || codigo.includes("buffer_too_small")) {
					sessao.pendentes = Math.max(0, sessao.pendentes - 1);
					if (sessao.finalizando && sessao.pendentes === 0) encerrarAoVivo(sessao);
					return;
				}
				if (sessao.finalizando) return encerrarAoVivo(sessao);
				return cairParaPlanoB(sessao, "A transcrição ao vivo teve um problema.");
			}
			default:
		}
	}

	function atualizarIndicadorAoVivo(sessao) {
		let texto = "";
		if (sessao.finalizando) {
			texto = "Finalizando transcrição…";
		} else {
			for (const turno of sessao.turnos.values()) {
				if (turno.status === "parcial" && turno.texto.trim()) {
					texto = "Transcrevendo ao vivo…";
					break;
				}
			}
		}
		if (ui.live.textContent !== texto) ui.live.textContent = texto;
		ui.live.classList.toggle("hidden", !texto);
	}

	// Se a pessoa editou a carta manualmente durante a gravação, ancora o texto dela como novo prefixoBase
	// e guarda os trechos já concluídos em trechosDaGravacao (preservando DESFAZER / DESCARTAR).
	function sincronizarEdicaoManual(sessao) {
		if (input.value === sessao.ultimoValorRenderizado) return;
		const partesConcluidas = [];
		const idsConcluidos = [];
		for (const [id, turno] of sessao.turnos.entries()) {
			if (turno.status === "concluido") {
				idsConcluidos.push(id);
				const limpo = turno.texto.trim();
				if (limpo) partesConcluidas.push(limpo);
			}
		}
		if (partesConcluidas.length) {
			const sep = sessao.prefixoBase && !/\s$/.test(sessao.prefixoBase) ? " " : "";
			trechosDaGravacao.push(`${sep}${partesConcluidas.join(" ")}`);
		}
		for (const id of idsConcluidos) {
			sessao.turnosCongelados.add(id);
			sessao.turnos.delete(id);
		}
		const valorAtual = input.value;
		if (sessao.turnos.size > 0 && sessao.ultimoSufixoParcial && valorAtual.endsWith(sessao.ultimoSufixoParcial)) {
			sessao.prefixoBase = valorAtual.slice(0, valorAtual.length - sessao.ultimoSufixoParcial.length);
		} else {
			for (const id of sessao.turnos.keys()) sessao.turnosCongelados.add(id);
			sessao.turnos.clear();
			sessao.prefixoBase = valorAtual;
		}
		sessao.ultimoValorRenderizado = valorAtual;
		sessao.ultimoSufixoInserido = "";
		sessao.ultimoSufixoParcial = "";
	}

	// Renderiza turnos ordenados (parciais + concluídos) direto dentro de #letterInput
	function renderizarAoVivo(sessao) {
		if (!podeEscrever()) return;
		sincronizarEdicaoManual(sessao);

		const lista = [];
		let somenteParciaisNoFim = [];
		let viuParcial = false;
		for (const turno of sessao.turnos.values()) {
			const limpo = turno.texto.trim();
			if (!limpo) continue;
			lista.push(limpo);
			if (turno.status === "parcial") {
				viuParcial = true;
				somenteParciaisNoFim.push(limpo);
			} else if (viuParcial) {
				// Há um concluído após parcial (fora de ordem): não arrisca fatiar parcial isolado
				somenteParciaisNoFim = [];
			}
		}

		const textoTurnos = lista.join(" ");
		const base = sessao.prefixoBase;
		const separador = base && textoTurnos && !/\s$/.test(base) ? " " : "";
		const sufixoCompleto = textoTurnos ? `${separador}${textoTurnos}` : "";
		const espaco = Math.max(MAX_CHARS - base.length, 0);
		const sufixoCoberto = sufixoCompleto.slice(0, espaco);
		const novoValor = base + sufixoCoberto;

		if (somenteParciaisNoFim.length && sufixoCoberto.length === sufixoCompleto.length) {
			const textoParcialFim = somenteParciaisNoFim.join(" ");
			const temAntes = lista.length > somenteParciaisNoFim.length || Boolean(base && !/\s$/.test(base));
			sessao.ultimoSufixoParcial = `${temAntes ? " " : ""}${textoParcialFim}`;
		} else {
			sessao.ultimoSufixoParcial = "";
		}

		if (input.value !== novoValor) {
			const ini = input.selectionStart;
			const fim = input.selectionEnd;
			const estavaNoFim = typeof ini === "number" && ini === input.value.length && fim === input.value.length;
			input.value = novoValor;
			sessao.ultimoValorRenderizado = novoValor;
			sessao.ultimoSufixoInserido = sufixoCoberto;
			if (sufixoCoberto.trim()) sessao.teveTexto = true;
			input.dispatchEvent(new Event("input", { bubbles: true }));
			if (typeof ini === "number" && typeof fim === "number" && typeof input.setSelectionRange === "function") {
				if (estavaNoFim) input.setSelectionRange(novoValor.length, novoValor.length);
				else input.setSelectionRange(Math.min(ini, novoValor.length), Math.min(fim, novoValor.length));
			}
		} else {
			sessao.ultimoValorRenderizado = novoValor;
			sessao.ultimoSufixoInserido = sufixoCoberto;
		}

		atualizarIndicadorAoVivo(sessao);

		if (sufixoCoberto.length < sufixoCompleto.length && !sessao.cortado) {
			sessao.cortado = true;
			const aviso = "A carta chegou a 2000 caracteres e o final da fala foi cortado. A gravação foi encerrada.";
			mostrarMensagem(aviso, true);
			anunciar(aviso);
			if (!sessao.finalizando) parar(false);
		}
	}

	function descartarParciaisAtivos(sessao) {
		let removeu = false;
		for (const [id, turno] of [...sessao.turnos.entries()]) {
			if (turno.status === "parcial") {
				sessao.turnos.delete(id);
				removeu = true;
			}
		}
		if (removeu) renderizarAoVivo(sessao);
	}

	function consolidarTrechosSessao(sessao) {
		if (sessao.ultimoSufixoInserido) {
			trechosDaGravacao.push(sessao.ultimoSufixoInserido);
			sessao.ultimoSufixoInserido = "";
		}
	}

	// PARAR: solta o microfone na hora, fecha o último trecho e espera as respostas que faltam
	function pararAoVivo(limite) {
		const sessao = aoVivo;
		if (!sessao || sessao.finalizando) return;
		sessao.limite = limite;
		fecharTrecho(sessao, { forcar: true });
		sessao.finalizando = true;
		desligarAudio(sessao);
		soltarMicrofone();
		mostrarEstado("parado");
		if (sessao.pendentes === 0 || !sessao.ws) return encerrarAoVivo(sessao);
		atualizarIndicadorAoVivo(sessao);
		sessao.espera = setTimeout(() => encerrarAoVivo(sessao), FINALIZAR_MS);
	}

	function encerrarAoVivo(sessao) {
		if (aoVivo !== sessao) return;
		descartarParciaisAtivos(sessao);
		consolidarTrechosSessao(sessao);
		fecharAoVivo();
		mostrarEstado("parado");
		if (sessao.cortado) return;
		const algo = trechosDaGravacao.length > 0;
		const prefixo = sessao.limite ? "Tempo máximo de 3 minutos atingido. " : "";
		if (algo) {
			const aviso = `${prefixo}Gravação encerrada. O texto está na caixa da carta: revise antes de enviar. Se não ficou bom, use DESFAZER.`;
			mostrarMensagem(aviso, false);
			anunciar(aviso);
			ui.undo.focus();
			return;
		}
		const avisoVazio = `${prefixo}Não detectamos fala no áudio. Fale perto do microfone e tente novamente, ou continue digitando.`;
		mostrarErroRecuperavel(avisoVazio, { acaoTentar: "gravar", mostrarTentar: true });
	}

	function desligarAudio(sessao) {
		pararMedidorAudio();
		if (sessao.no) {
			sessao.no.port.onmessage = null;
			try {
				sessao.no.disconnect();
			} catch {}
			sessao.no = null;
		}
		if (sessao.contexto) {
			sessao.contexto.close().catch(() => {});
			sessao.contexto = null;
		}
	}

	// Fecha a sessão ao vivo sem mensagens (cancelamento, fim ou troca para o plano B)
	function fecharAoVivo() {
		const sessao = aoVivo;
		if (!sessao) return;
		aoVivo = null;
		clearTimeout(sessao.espera);
		sessao.controle.abort();
		desligarAudio(sessao);
		if (sessao.ws) {
			sessao.ws.onmessage = null;
			sessao.ws.onclose = null;
			sessao.ws.onerror = null;
			try {
				sessao.ws.close();
			} catch {}
		}
		sessao.turnos.clear();
		sessao.preRoll = [];
		sessao.preRollMs = 0;
		sessao.filaConexao = [];
		sessao.filaConexaoMs = 0;
		ui.live.textContent = "";
		ui.live.classList.add("hidden");
	}

	// Plano B: daqui em diante a página usa o fluxo antigo (gravar → TRANSCREVER)
	function cairParaPlanoB(sessao, motivo) {
		if (aoVivo !== sessao) return;
		const estavaParando = sessao.finalizando;
		descartarParciaisAtivos(sessao);
		consolidarTrechosSessao(sessao);
		fecharAoVivo();
		modoAoVivo = false;

		if (estavaParando || !stream) {
			mostrarEstado("parado");
			const aviso = `${motivo} O texto que já estava na caixa foi mantido. Para gravar de novo, use o microfone: a página vai gravar e você clica em TRANSCREVER.`;
			mostrarMensagem(aviso, true);
			anunciar(aviso);
			return;
		}

		// Continua gravando no mesmo microfone, agora com o arquivo inteiro
		iniciarGravador(true);
		const aviso = `${motivo} Continuamos gravando do jeito antigo: quando terminar, clique em parar e depois em TRANSCREVER.`;
		mostrarMensagem(aviso, "info");
		anunciar(aviso);
	}

	// ── DESFAZER: tira da caixa só o que esta gravação colocou ──
	function desfazer() {
		if (!trechosDaGravacao.length || input.readOnly) return;
		removerTrechosDaCaixa();
		mostrarEstado("parado");
		const aviso = "O texto desta gravação foi tirado da caixa.";
		mostrarMensagem(aviso);
		anunciar(aviso);
		input.focus();
	}

	// ── Ouvir (plano B) ──
	function ouvir() {
		if (!gravacao) return;
		if (player) return pararPlayer();
		urlGravacao ??= URL.createObjectURL(gravacao);
		player = new Audio(urlGravacao);
		player.addEventListener("ended", pararPlayer);
		player.play().catch(() => {
			pararPlayer();
			mostrarMensagem("Não foi possível tocar a gravação neste navegador, mas ela ainda pode ser transcrita.", true);
		});
		ui.play.textContent = "PAUSAR";
		ui.play.setAttribute("aria-label", "Pausar gravação");
	}

	// ── Transcrever (plano B) ──
	function erroDaResposta(status, data) {
		if (status === 422) {
			return {
				mensagem: data?.erro || "Nenhum som ou fala foi reconhecido no áudio. Tente gravar novamente ou continue digitando.",
				acaoTentar: "gravar",
			};
		}
		if (status === 400 || status === 413 || status === 415) {
			return { mensagem: data?.erro || "O áudio foi recusado.", acaoTentar: "gravar" };
		}
		if (status === 429) {
			return {
				mensagem: "Muitas gravações em pouco tempo. Aguarde um minuto e tente novamente.",
				acaoTentar: "transcrever",
			};
		}
		if (status === 502) {
			return {
				mensagem: "O serviço de transcrição não respondeu (erro de API). Tente novamente ou continue digitando.",
				acaoTentar: "transcrever",
			};
		}
		return {
			mensagem: `Falha no servidor de transcrição (erro ${status}). Tente novamente ou continue digitando.`,
			acaoTentar: "transcrever",
		};
	}

	function colocarNaCaixa(texto) {
		if (input.readOnly) return false;
		const atual = input.value.trim();
		const junto = atual ? `${atual} ${texto}` : texto;
		input.value = junto.slice(0, MAX_CHARS);
		// atualiza contador e limpa erros (main.js escuta este evento)
		input.dispatchEvent(new Event("input", { bubbles: true }));
		input.focus();
		input.setSelectionRange(input.value.length, input.value.length);
		return junto.length > MAX_CHARS;
	}

	async function transcrever() {
		if (!gravacao || enviando || slot.inert || input.readOnly) return;
		if (!consentimentoAceito()) {
			slot.dispatchEvent(
				new CustomEvent("saude:solicitar-consentimento", {
					detail: { origem: ui.send, aoAceitar: () => transcrever() },
				}),
			);
			return;
		}
		if (gravacao.size > MAX_BYTES) {
			const erroTamanho = "O áudio ficou maior que 4 MB. Grave um trecho menor ou escreva sua carta.";
			mostrarMensagem(erroTamanho, true);
			anunciar(erroTamanho);
			return;
		}

		pararPlayer();
		limparAcoesErro();
		enviando = true;
		ui.send.setAttribute("aria-disabled", "true");
		ui.sendLabel.textContent = "TRANSCREVENDO…";
		mostrarMensagem("");
		anunciar("Transformando a gravação em texto.");

		// Campos de texto antes do arquivo, como o servidor espera
		const dados = new FormData();
		dados.append("consentimento_ia", "true");
		dados.append("consentimento_internacional", "true");
		dados.append("aceite_politica", "true");
		dados.append("versao_politica", $("consentBlock")?.dataset.versao || "");
		const tipo = gravacao.type.split(";")[0];
		dados.append("audio", gravacao, `gravacao.${EXTENSOES[tipo] || "webm"}`);

		const pedido = geracao;
		const controle = new AbortController();
		controleTranscricao = controle;
		const timer = setTimeout(() => controle.abort(), TIMEOUT_MS);
		try {
			const resp = await fetch("/transcrever", { method: "POST", body: dados, signal: controle.signal });
			if (pedido !== geracao) return;
			const data = await resp.json().catch(() => null);
			if (pedido !== geracao) return;
			if (!resp.ok) {
				const falha = erroDaResposta(resp.status, data);
				const erro = new Error(falha.mensagem);
				erro.acaoTentar = falha.acaoTentar;
				throw erro;
			}

			const texto = typeof data?.texto === "string" ? data.texto.trim() : "";
			if (!texto) {
				const erroVazio = new Error(
					"Nenhum som ou fala foi reconhecido no áudio. Tente gravar novamente ou continue digitando.",
				);
				erroVazio.acaoTentar = "gravar";
				throw erroVazio;
			}

			if (input.readOnly) {
				const aviso = "Sua carta está sendo enviada no momento, então a transcrição não foi colocada na caixa.";
				mostrarMensagem(aviso, true);
				anunciar(aviso);
				return;
			}

			const cortadoFront = colocarNaCaixa(texto);
			const cortado = Boolean(data?.cortado) || cortadoFront;
			descartar();
			mostrarEstado("parado");
			const aviso = `Pronto! O texto da gravação está na caixa da carta. Revise antes de enviar.${
				cortado ? " Ele passou de 2000 caracteres e o final foi cortado." : ""
			}`;
			mostrarMensagem(aviso);
			anunciar(aviso);
		} catch (err) {
			if (pedido !== geracao) return;
			const texto =
				err.name === "AbortError"
					? "A transcrição demorou demais. Tente novamente ou continue digitando."
					: err instanceof TypeError
						? "Falha de rede ao falar com o servidor de transcrição. Verifique sua conexão e tente novamente ou continue digitando."
						: err.message;
			mostrarErroRecuperavel(texto, { acaoTentar: err.acaoTentar || "transcrever", mostrarTentar: true });
		} finally {
			clearTimeout(timer);
			if (controleTranscricao === controle) controleTranscricao = null;
			if (pedido === geracao) {
				enviando = false;
				ui.send.removeAttribute("aria-disabled");
				ui.sendLabel.textContent = "TRANSCREVER";
			}
		}
	}

	// ── Início ──
	if (!temSuporte()) {
		mostrarMensagem("Seu navegador não permite gravar áudio nesta página. Você pode escrever sua carta normalmente.");
		return;
	}
	modoAoVivo = temSuporteAoVivo();

	slot.classList.remove("hidden");
	ui.note.classList.remove("hidden");
	mostrarEstado("parado");

	ui.start.addEventListener("click", solicitarInicioGravacao);
	ui.stop.addEventListener("click", () => parar(false));
	ui.discard?.addEventListener("click", descartarGravacaoAtual);
	ui.play.addEventListener("click", ouvir);
	ui.redo.addEventListener("click", solicitarInicioGravacao);
	ui.send.addEventListener("click", transcrever);
	ui.undo.addEventListener("click", desfazer);

	ui.jitConfirm?.addEventListener("click", () => {
		salvarAvisoVozAceito();
		fecharAvisoJit();
		gravar();
	});
	ui.jitCancel?.addEventListener("click", () => {
		fecharAvisoJit();
		ui.start.focus();
	});

	ui.retryBtn?.addEventListener("click", () => {
		const acao = proximaAcaoTentar;
		limparAcoesErro();
		if (acao === "transcrever" && gravacao) {
			transcrever();
			return;
		}
		gravar();
	});
	ui.typeBtn?.addEventListener("click", () => {
		limparAcoesErro();
		mostrarMensagem("");
		descartar();
		mostrarEstado("parado");
		input.focus();
	});

	slot.addEventListener("saude:audio-cancelar", cancelarTudo);
	// não deixa o microfone ligado se a pessoa sair da página gravando
	window.addEventListener("pagehide", cancelarTudo);
})();
