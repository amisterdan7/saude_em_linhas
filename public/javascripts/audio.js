// Gravação por voz: a pessoa fala, o áudio vira texto na caixa da carta,
// ela revisa e envia pelo fluxo normal (main.js → POST /relato).
// O áudio só existe na memória do navegador até virar texto; depois é descartado.
// Regra deste arquivo (igual ao main.js): nada vindo da API passa por innerHTML.

(() => {
	const MAX_MS = 3 * 60 * 1000; // para sozinho em 3 minutos
	const MAX_BYTES = 4 * 1024 * 1024; // 4 MB (Vercel limita o corpo em 4,5 MB)
	const AUDIO_BITS_PER_SECOND = 32000; // ~0,7 MB para 3 minutos
	const MAX_CHARS = 2000; // mesmo limite da carta
	const TIMEOUT_MS = 60000;
	// Ordem de preferência: Chrome/Android gravam webm, Safari/iPhone gravam mp4
	const FORMATOS = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus", "audio/ogg"];
	const EXTENSOES = { "audio/webm": "webm", "audio/mp4": "mp4", "audio/ogg": "ogg" };

	const $ = (id) => document.getElementById(id);
	const slot = $("micSlot");
	const input = $("letterInput");
	if (!slot || !input) return;

	const ui = {
		start: $("micStart"),
		recording: $("micRecording"),
		timer: $("micTimer"),
		stop: $("micStop"),
		review: $("micReview"),
		play: $("micPlay"),
		redo: $("micRedo"),
		send: $("micSend"),
		sendLabel: $("micSendLabel"),
		note: $("micNote"),
		message: $("micMessage"),
		status: $("micStatus"),
	};

	let formato = null;
	let stream = null;
	let recorder = null;
	let partes = [];
	let gravacao = null; // Blob da última gravação
	let urlGravacao = null;
	let player = null;
	let inicio = 0;
	let relogio = null;
	let enviando = false;
	let pedindoPermissao = false;
	let geracao = 0;
	let controleTranscricao = null;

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

	// ── Mensagens ──
	const anunciar = (texto) => {
		// limpa antes para o leitor de tela repetir avisos iguais
		ui.status.textContent = "";
		setTimeout(() => (ui.status.textContent = texto), 50);
	};

	function mostrarMensagem(texto, erro = false) {
		ui.message.textContent = texto;
		ui.message.classList.toggle("mic-message-error", erro);
		ui.message.classList.toggle("hidden", !texto);
	}

	// Sem suporte ou sem permissão: o botão some e fica só o modo texto
	function desativar(motivo) {
		descartar();
		slot.classList.add("hidden");
		ui.note.classList.add("hidden");
		mostrarMensagem(motivo);
		anunciar(motivo);
		input.focus();
	}

	// ── Estados: parado | gravando | revisando ──
	function mostrarEstado(estado) {
		ui.start.classList.toggle("hidden", estado !== "parado");
		ui.recording.classList.toggle("hidden", estado !== "gravando");
		ui.review.classList.toggle("hidden", estado !== "revisando");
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
	const consentimentoAceito = () => marcado("consentData") && marcado("consentTransfer") && marcado("consentPolicy");

	// Para tudo (gravação, microfone, player e envio pendente) e volta para o estado parado
	function cancelarTudo() {
		geracao += 1;
		clearInterval(relogio);
		relogio = null;
		if (controleTranscricao) {
			controleTranscricao.abort();
			controleTranscricao = null;
		}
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
		enviando = false;
		ui.send.removeAttribute("aria-disabled");
		ui.sendLabel.textContent = "TRANSCREVER";
		ui.timer.textContent = `00:00 / ${mmss(MAX_MS)}`;
		mostrarEstado("parado");
		mostrarMensagem("");
	}

	// ── Gravar ──
	async function gravar() {
		if (pedindoPermissao || recorder || enviando || slot.inert || input.readOnly) return;
		pedindoPermissao = true;
		ui.start.setAttribute("aria-disabled", "true");
		ui.redo.setAttribute("aria-disabled", "true");
		descartar();
		mostrarMensagem("");

		const pedido = geracao;
		let novoStream;
		try {
			novoStream = await navigator.mediaDevices.getUserMedia({ audio: true });
		} catch (err) {
			if (pedido !== geracao) return;
			if (err.name === "NotAllowedError" || err.name === "SecurityError")
				return desativar(
					"O microfone não foi liberado, então a gravação ficou desligada. Você pode escrever sua carta normalmente. Para gravar, libere o microfone nas configurações do navegador e recarregue a página.",
				);
			if (err.name === "NotFoundError" || err.name === "OverconstrainedError")
				return desativar("Nenhum microfone foi encontrado neste aparelho. Você pode escrever sua carta normalmente.");
			return mostrarMensagem("Não foi possível usar o microfone agora. Tente de novo ou escreva sua carta.", true);
		} finally {
			pedindoPermissao = false;
			ui.start.removeAttribute("aria-disabled");
			ui.redo.removeAttribute("aria-disabled");
		}

		// Se o consentimento foi revogado ou a carta foi reiniciada enquanto o navegador pedia permissão
		if (pedido !== geracao || slot.inert || input.readOnly || !consentimentoAceito()) {
			novoStream.getTracks().forEach((t) => t.stop());
			return;
		}
		stream = novoStream;

		const opcoes = formato
			? { mimeType: formato, audioBitsPerSecond: AUDIO_BITS_PER_SECOND }
			: { audioBitsPerSecond: AUDIO_BITS_PER_SECOND };
		try {
			recorder = new MediaRecorder(stream, opcoes);
		} catch {
			soltarMicrofone();
			return desativar("Seu navegador não consegue gravar áudio aqui. Você pode escrever sua carta normalmente.");
		}

		partes = [];
		recorder.addEventListener("dataavailable", (e) => {
			if (e.data && e.data.size > 0) partes.push(e.data);
		});
		recorder.addEventListener("stop", aoTerminar);
		recorder.start(1000);

		inicio = Date.now();
		atualizarRelogio();
		relogio = setInterval(atualizarRelogio, 250);
		mostrarEstado("gravando");
		ui.stop.focus();
		anunciar("Gravação iniciada. Pode falar. O limite é de 3 minutos.");
	}

	function parar(limite = false) {
		clearInterval(relogio);
		relogio = null;
		if (recorder && recorder.state !== "inactive") {
			recorder.limite = limite;
			recorder.stop();
		}
	}

	function aoTerminar() {
		const rec = recorder;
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
			return mostrarMensagem("A gravação ficou vazia. Tente gravar de novo.", true);
		}

		mostrarEstado("revisando");
		ui.send.focus();
		anunciar(
			`${limite ? "Tempo máximo de 3 minutos atingido. " : ""}Gravação encerrada, ${duracao}. Você pode ouvir, regravar ou transcrever.`,
		);
	}

	// ── Ouvir ──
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

	// ── Transcrever ──
	function mensagemDeErro(status, data) {
		if (status === 422) return data?.erro || "Não consegui entender o áudio. Tente gravar de novo.";
		if (status === 400 || status === 413 || status === 415) return data?.erro || "O áudio foi recusado.";
		if (status === 429) return "Muitas gravações em pouco tempo. Aguarde um minuto e tente de novo.";
		if (status === 502) return "O serviço de transcrição não respondeu. Tente de novo em alguns minutos ou escreva sua carta.";
		return `O servidor teve um problema (erro ${status}). Tente de novo ou escreva sua carta.`;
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
		if (!consentimentoAceito())
			return mostrarMensagem("Para transcrever, marque antes as três caixas de consentimento.", true);
		if (gravacao.size > MAX_BYTES) {
			const erroTamanho = "O áudio ficou maior que 4 MB. Grave um trecho menor ou escreva sua carta.";
			mostrarMensagem(erroTamanho, true);
			anunciar(erroTamanho);
			return;
		}

		pararPlayer();
		enviando = true;
		ui.send.setAttribute("aria-disabled", "true");
		ui.sendLabel.textContent = "TRANSCREVENDO…";
		mostrarMensagem("");
		anunciar("Transformando a gravação em texto.");

		// Campos de texto antes do arquivo, como o servidor espera
		const dados = new FormData();
		dados.append("consentimento", "true");
		dados.append("consentimento_internacional", "true");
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
			if (!resp.ok) throw new Error(mensagemDeErro(resp.status, data));

			const texto = typeof data?.texto === "string" ? data.texto.trim() : "";
			if (!texto) throw new Error("Não consegui entender o áudio. Tente gravar de novo.");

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
					? "A transcrição demorou demais. Tente de novo ou escreva sua carta."
					: err instanceof TypeError
						? "Não conseguimos falar com o servidor. Verifique sua conexão e tente de novo."
						: err.message;
			mostrarMensagem(texto, true);
			anunciar(texto);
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

	slot.classList.remove("hidden");
	ui.note.classList.remove("hidden");
	mostrarEstado("parado");

	ui.start.addEventListener("click", gravar);
	ui.stop.addEventListener("click", () => parar(false));
	ui.play.addEventListener("click", ouvir);
	ui.redo.addEventListener("click", gravar);
	ui.send.addEventListener("click", transcrever);
	slot.addEventListener("saude:audio-cancelar", cancelarTudo);
	// não deixa o microfone ligado se a pessoa sair da página gravando
	window.addEventListener("pagehide", cancelarTudo);
})();
