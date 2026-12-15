// Regra deste arquivo: nada vindo da API passa por innerHTML.
// Texto entra com textContent e links só são criados para https (e tel:188, fixo).

const MAX_CHARS = 2000; // mesmo limite do controller
const MIN_CHARS = 10;
const TIMEOUT_MS = 90000;

// ── SVG icons (inline) ──
const ICONS = {
	phone: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.69 10.5a19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 3.56 0h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L7.91 7.91a16 16 0 0 0 6.12 6.12l.88-.88a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 21.73 15.5"/></svg>`,
	heart: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 1.5C10.5 3.5 9.26 3 7.5 3a5.5 5.5 0 0 0-5.5 5.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/></svg>`,
	users: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
	shield: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/></svg>`,
	coffee: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 8h1a4 4 0 1 1 0 8h-1"/><path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z"/><line x1="6" x2="6" y1="2" y2="4"/><line x1="10" x2="10" y1="2" y2="4"/><line x1="14" x2="14" y1="2" y2="4"/></svg>`,
	wind: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.7 7.7a2.5 2.5 0 1 1 1.8 4.3H2"/><path d="M9.6 4.6A2 2 0 1 1 11 8H2"/><path d="M12.6 19.4A2 2 0 1 0 14 16H2"/></svg>`,
	clipboard: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="8" height="4" x="8" y="2" rx="1" ry="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M12 11h4"/><path d="M12 16h4"/><path d="M8 11h.01"/><path d="M8 16h.01"/></svg>`,
	headphones: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3"/></svg>`,
	brain: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 2A2.5 2.5 0 0 1 12 4.5v15a2.5 2.5 0 0 1-4.96.44 2.5 2.5 0 0 1-2.96-3.08 3 3 0 0 1-.34-5.58 2.5 2.5 0 0 1 1.32-4.24 2.5 2.5 0 0 1 4.44-1.04z"/><path d="M14.5 2A2.5 2.5 0 0 0 12 4.5v15a2.5 2.5 0 0 0 4.96.44 2.5 2.5 0 0 0 2.96-3.08 3 3 0 0 0 .34-5.58 2.5 2.5 0 0 0-1.32-4.24 2.5 2.5 0 0 0-4.44-1.04z"/></svg>`,
	bookopen: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>`,
	activity: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2"/></svg>`,
	smile: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M8 13s1.5 2 4 2 4-2 4-2"/><line x1="9" x2="9.01" y1="9" y2="9"/><line x1="15" x2="15.01" y1="9" y2="9"/></svg>`,
	sun: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>`,
	gamepad: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="6" x2="10" y1="12" y2="12"/><line x1="8" x2="8" y1="10" y2="14"/><line x1="15" x2="15.01" y1="13" y2="13"/><line x1="18" x2="18.01" y1="11" y2="11"/><rect width="20" height="12" x="2" y="6" rx="2"/></svg>`,
	filetxt: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/></svg>`,
	sparkles: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"/></svg>`,
	check: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><path d="m9 11 3 3L22 4"/></svg>`,
	arrowright: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>`,
	chevron: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>`,
};

// ── Steps ──
const STEPS = [
	{ icon: "filetxt", label: "Recebida", desc: "Sua carta é salva sem pedir seu nome." },
	{ icon: "brain", label: "Analisada", desc: "Uma IA lê o texto e identifica emoções." },
	{ icon: "heart", label: "Classificada", desc: "A IA estima o nível de urgência." },
	{ icon: "sparkles", label: "Recomendada", desc: "Sugestões de músicas, livros e links." },
	{ icon: "check", label: "Respondida", desc: "Você recebe uma carta de apoio." },
];

const $ = (id) => document.getElementById(id);

function el(tag, className, text) {
	const node = document.createElement(tag);
	if (className) node.className = className;
	if (text !== undefined) node.textContent = text;
	return node;
}

// Único uso de innerHTML: SVGs fixos definidos neste arquivo
function icon(name) {
	const span = el("span", "icon");
	span.setAttribute("aria-hidden", "true");
	span.innerHTML = ICONS[name];
	return span;
}

function safeUrl(value) {
	if (typeof value !== "string") return null;
	try {
		const url = new URL(value);
		return url.protocol === "https:" ? url.href : null;
	} catch {
		return null;
	}
}

const asText = (value) => (typeof value === "string" ? value : "");

// ── Render steps ──
STEPS.forEach((step, i) => {
	const item = el("li", "step-wrap");
	const content = el("div", "step-content");
	const box = el("div", "step-icon");
	box.append(icon(step.icon));
	content.append(box, el("span", "step-label", step.label), el("span", "step-desc", step.desc));
	item.append(content);
	if (i < STEPS.length - 1) {
		const arrow = el("div", "step-arrow");
		arrow.append(icon("arrowright"));
		item.append(arrow);
	}
	$("stepsRow").append(item);
});

// ── Resposta offline (só quando a IA ou a conexão falham) ──
// Palavras sem acento. Esta lista NÃO avalia risco: por isso toda resposta
// offline mostra o CVV.
const OFFLINE = [
	{
		words: ["suicid", "me matar", "tirar minha vida", "tirar a minha vida", "quero morrer", "me machucar", "me cortar", "desistir", "nao vale a pena"],
		text: "O que você escreveu parece muito sério. Por favor, não fique só com isso: ligue 188 agora ou procure alguém de confiança. Em risco imediato, ligue 192.",
	},
	{
		words: ["burnout", "esgotad", "esgotamento", "exaust", "nao aguento"],
		text: "Seu texto fala de esgotamento. Se puder, faça uma pausa hoje e converse com alguém de confiança ou um profissional de saúde.",
	},
	{
		words: ["ansiedade", "ansios", "preocupad", "medo", "nervos", "angustia"],
		text: "Seu texto fala de ansiedade ou preocupação. Respirar devagar, soltando o ar por mais tempo do que puxa, pode ajudar agora.",
	},
	{
		words: ["estress", "pressao", "sobrecarg", "cansad"],
		text: "Seu texto fala de estresse ou sobrecarga. Vale separar o que é urgente do que pode esperar e pedir ajuda com o que for possível.",
	},
	{
		words: ["trist", "deprimid", "sem vontade", "vazio", "sozinh"],
		text: "Seu texto fala de tristeza. Você não precisa atravessar isso sem companhia: considere conversar com alguém de confiança.",
	},
];

function offlineLetter(text) {
	const plain = text.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
	const match = OFFLINE.find((o) => o.words.some((w) => plain.includes(w)));
	const body = match
		? match.text
		: "Escrever sobre o que se sente já é um passo. Se algo estiver pesando, procure alguém de confiança.";
	return `Olá,\n\nEsta é uma mensagem automática e simples, feita no seu aparelho. A inteligência artificial não analisou sua carta e ninguém a leu para escrever isto.\n\n${body}\n\nO CVV atende de graça, 24 horas, no telefone 188 e em cvv.org.br.`;
}

// ── State ──
const input = $("letterInput");
const sendBtn = $("sendBtn");
const consents = [$("consentData"), $("consentTransfer"), $("consentPolicy")];
const policyVersion = $("consentBlock").dataset.versao;
const CONSENT_KEY = "saude-em-linhas:consentimento";
let warnedText = null;
let sending = false;
let currentLetter = "";
let typingTimer = null;

// ── Aceite guardado só no navegador, com a versão da política ──
// O armazenamento pode estar bloqueado; a página funciona sem ele.
const allAccepted = () => consents.every((box) => box.checked);

function loadConsent() {
	let accepted = false;
	try {
		accepted = localStorage.getItem(CONSENT_KEY) === policyVersion;
	} catch {}
	consents.forEach((box) => (box.checked = accepted));
	updateSendState();
}

function saveConsent() {
	try {
		if (allAccepted()) localStorage.setItem(CONSENT_KEY, policyVersion);
		else localStorage.removeItem(CONSENT_KEY);
	} catch {}
}

function revokeConsent() {
	try {
		localStorage.removeItem(CONSENT_KEY);
	} catch {}
	consents.forEach((box) => (box.checked = false));
	updateSendState();
	$("revokeStatus").textContent =
		"Consentimento revogado neste navegador. Cartas já enviadas continuam salvas; veja na Política de Privacidade como pedir a exclusão.";
}

function updateSendState() {
	const ok = allAccepted();
	if (!sending) sendBtn.disabled = !ok;
	$("sendHint").classList.toggle("hidden", ok);
	// o botão do microfone (card do Pablo) segue a mesma regra e bloqueia durante o envio
	$("micSlot").inert = !ok || sending;
	if (!ok) $("micSlot").dispatchEvent(new CustomEvent("saude:audio-cancelar"));
}

// ── Dados que identificam alguém ──
// Confere os dois dígitos verificadores, para não tratar qualquer número de 11 dígitos como CPF
function isCpf(digits) {
	if (/^(\d)\1{10}$/.test(digits)) return false;
	return [9, 10].every((size) => {
		let sum = 0;
		for (let i = 0; i < size; i++) sum += Number(digits[i]) * (size + 1 - i);
		return ((sum * 10) % 11) % 10 === Number(digits[size]);
	});
}

function findPersonalData(text) {
	const found = [];
	if (/[^\s@]+@[^\s@]+\.[a-z]{2,}/i.test(text)) found.push("e-mail");
	const bareCpfs = (text.match(/(?<!\d)\d{11}(?!\d)/g) || []).filter(isCpf);
	if (
		/(?<!\d)\d{3}\.\d{3}\.\d{3}-?\d{2}(?!\d)/.test(text) ||
		/(?<!\d)\d{9}-\d{2}(?!\d)/.test(text) ||
		bareCpfs.length
	)
		found.push("CPF");
	// Celular: DDD + 9 + 8 dígitos. Fixo (10 dígitos): só com DDD entre parênteses ou hífen no
	// meio, para não confundir com protocolos, matrículas e outros números comuns.
	const mobile = /(?<!\d)(\+?55[\s-]?)?(\([1-9]{2}\)|[1-9]{2})[\s-]?9\s?\d{4}[\s-]?\d{4}(?!\d)/;
	const landline = /(?<!\d)(\([1-9]{2}\)\s?[2-5]\d{3}[\s-]?\d{4}|[1-9]{2}[\s-]?[2-5]\d{3}-\d{4})(?!\d)/;
	// Um CPF sem pontuação também pode ter cara de celular: não avisa duas vezes
	const rest = bareCpfs.reduce((t, cpf) => t.replaceAll(cpf, ""), text);
	if (mobile.test(rest) || landline.test(rest)) found.push("telefone");
	return found;
}

function updateCounter() {
	const length = input.value.length;
	$("charCount").textContent = `${length}/${MAX_CHARS} caracteres`;
	const dots = [];
	if (length > 0) {
		const active = Math.ceil(length / (MAX_CHARS / 5));
		for (let i = 0; i < 5; i++) dots.push(el("div", i < active ? "dot active" : "dot"));
	}
	$("dots").replaceChildren(...dots);
}

function showFormError(message, field) {
	$("formError").textContent = message;
	$("formError").classList.remove("hidden");
	field.setAttribute("aria-invalid", "true");
	field.focus();
}

function clearFormError() {
	$("formError").textContent = "";
	$("formError").classList.add("hidden");
	[input, ...consents].forEach((f) => f.removeAttribute("aria-invalid"));
}

function setSending(value) {
	sending = value;
	// aria-disabled em vez de disabled: o foco do teclado não se perde
	sendBtn.setAttribute("aria-disabled", String(value));
	input.readOnly = value;
	$("sendLabel").textContent = value ? "ANALISANDO…" : "ENVIAR CARTA";
	if (value) $("micSlot").dispatchEvent(new CustomEvent("saude:audio-cancelar"));
	updateSendState();
}

class UserError extends Error {
	// offline: a falha permite mostrar a resposta local (não vale para 400 e 429)
	constructor(message, offline = true) {
		super(message);
		this.offline = offline;
	}
}

async function requestAnalysis(conteudo) {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
	try {
		const resp = await fetch("/relato", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				conteudo,
				consentimento: consents[0].checked,
				consentimento_internacional: consents[1].checked,
				versao_politica: policyVersion,
			}),
			signal: controller.signal,
		});
		const data = await resp.json().catch(() => null);

		if (!resp.ok) {
			if (resp.status === 400) throw new UserError(data?.erro || "O envio foi recusado.", false);
			if (resp.status === 429)
				throw new UserError("Muitos envios em pouco tempo. Aguarde um pouco e tente de novo.", false);
			if (resp.status === 502)
				throw new UserError("O serviço de inteligência artificial não respondeu. Tente de novo em alguns minutos.");
			throw new UserError(`O servidor teve um problema (erro ${resp.status}). Tente de novo mais tarde.`);
		}
		if (!data || !asText(data.conselho).trim())
			throw new UserError("A resposta veio vazia ou incompleta. Tente de novo.");
		return data;
	} catch (err) {
		if (err instanceof UserError) throw err;
		if (err.name === "AbortError")
			throw new UserError("A resposta demorou demais. Sua carta pode ter sido recebida, mas a resposta não chegou.");
		throw new UserError("Não conseguimos falar com o servidor. Verifique sua conexão e tente de novo.");
	} finally {
		clearTimeout(timer);
	}
}

async function handleSend() {
	if (sending) return;
	clearFormError();

	const text = input.value.trim();
	if (text.length < MIN_CHARS)
		return showFormError(`Escreva pelo menos ${MIN_CHARS} caracteres antes de enviar.`, input);
	const missing = consents.find((box) => !box.checked);
	if (missing) return showFormError("Para enviar, marque as três caixas.", missing);
	const personal = findPersonalData(text);
	if (personal.length && warnedText !== text) {
		warnedText = text;
		return showFormError(
			`Seu texto parece ter ${personal.join(" e ")}. Remova antes de enviar. Se for engano, clique em Enviar de novo.`,
			input,
		);
	}

	setSending(true);
	stopTyping();
	showCvvBar(false);
	$("errorBox").classList.add("hidden");
	$("resultGrid").classList.add("hidden");
	$("status").textContent = "Analisando sua carta. Isso pode levar alguns segundos.";

	try {
		showResult(await requestAnalysis(text));
	} catch (err) {
		console.error(err);
		const known = err instanceof UserError;
		showError(known ? err.message : "Algo deu errado ao mostrar a resposta.");
		if (!known || err.offline) showOffline(text);
	} finally {
		setSending(false);
		updateSendState();
	}
}

function reveal(target, focusTarget) {
	const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
	focusTarget.focus({ preventScroll: true });
	target.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
}

function showError(message) {
	$("status").textContent = "";
	$("errorMessage").textContent = `${message} Seu texto continua na caixa.`;
	$("errorBox").classList.remove("hidden");
	reveal($("errorBox"), $("errorBox"));
}

function showCvvBar(visible) {
	$("cvvBar").classList.toggle("hidden", !visible);
}

function finishTyping() {
	clearInterval(typingTimer);
	if (!typingTimer) return;
	typingTimer = null;
	$("responseText").textContent = currentLetter;
	$("responseText").removeAttribute("aria-hidden");
	$("responseFull").textContent = "";
	// não deixa o foco sumir junto com o botão
	if (document.activeElement === $("skipBtn")) $("respTitle").focus({ preventScroll: true });
	$("skipBtn").classList.add("hidden");
}

function stopTyping() {
	clearInterval(typingTimer);
	typingTimer = null;
	$("responseText").removeAttribute("aria-hidden");
	$("responseFull").textContent = "";
	$("skipBtn").classList.add("hidden");
}

// O leitor de tela recebe a carta inteira de uma vez (#responseFull);
// o efeito de máquina de escrever é só visual.
function typeLetter(text) {
	stopTyping();
	currentLetter = text;
	const target = $("responseText");
	if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
		target.textContent = "";
		setTimeout(() => (target.textContent = currentLetter), 100);
		return;
	}
	target.textContent = "";
	target.setAttribute("aria-hidden", "true");
	setTimeout(() => {
		if (typingTimer) $("responseFull").textContent = currentLetter;
	}, 100);
	$("skipBtn").classList.remove("hidden");
	let i = 0;
	typingTimer = setInterval(() => {
		i += 2;
		target.textContent = text.slice(0, i);
		if (i >= text.length) finishTyping();
	}, 25);
}

function showLetter(text, offline) {
	$("offlineBadge").classList.toggle("hidden", !offline);
	$("emotionChip").classList.toggle("hidden", offline);
	$("recsCard").classList.toggle("hidden", offline);
	$("resultGrid").classList.toggle("single", offline);
	$("respTitle").textContent = offline ? "Resposta offline" : "Sua resposta chegou";
	$("respSub").textContent = offline
		? "Mensagem automática, sem inteligência artificial."
		: "Gerada por inteligência artificial. Não é atendimento profissional.";
	$("actionStatus").textContent = "";
	$("resultGrid").classList.remove("hidden");
	typeLetter(text);
}

function showOffline(text) {
	showCvvBar(true);
	showLetter(offlineLetter(text), true);
}

function showResult(data) {
	const urgency = Number(data.nivel_urgencia);
	const urgent = urgency === 2 || urgency === 3;
	// A faixa aparece antes de tudo, para não depender do resto da tela
	showCvvBar(urgent);

	$("emotionLabel").textContent = (
		asText(data.emocao?.nome_emocao) || "Emoção não identificada"
	).toUpperCase();
	renderRecs(data, urgency);
	showLetter(data.conselho, false);

	$("status").textContent = urgent ? "O CVV atende no telefone 188." : "";
	reveal($("resultAnchor"), $("respTitle"));
}

function recCard(rec) {
	const item = el("li", `rec-item rec-${rec.tone}`);
	const box = el("div", "rec-icon");
	box.append(icon(rec.icon));
	item.append(box, el("span", "rec-name", rec.label), el("span", "rec-desc", rec.desc));

	const url = rec.url === "tel:188" ? rec.url : safeUrl(rec.url);
	if (url) {
		const link = el("a", "rec-btn", rec.btn);
		link.href = url;
		if (!url.startsWith("tel:")) {
			link.target = "_blank";
			link.rel = "noopener noreferrer";
		}
		link.setAttribute("aria-label", `${rec.btn}: ${rec.label}`);
		link.append(icon("chevron"));
		item.append(link);
	}
	return item;
}

function renderRecs(data, urgency) {
	const list = (value, max) =>
		(Array.isArray(value) ? value : []).filter((v) => v && typeof v === "object").slice(0, max);
	const items = [];

	if (urgency === 3)
		items.push({ icon: "phone", tone: "a", label: "CVV — Ligue 188", desc: "Apoio gratuito e sigiloso 24 horas.", btn: "LIGAR", url: "tel:188" });

	list(data.musicas, 2).forEach((m) =>
		items.push({ icon: "headphones", tone: "a", label: asText(m.titulo), desc: asText(m.artista), btn: "OUVIR", url: m.url }),
	);
	list(data.livros, 1).forEach((l) =>
		items.push({
			icon: "bookopen",
			tone: "b",
			label: asText(l.titulo),
			desc: [asText(l.autor), asText(l.descricao)].filter(Boolean).join(" — "),
			btn: "BUSCAR",
			url: `https://www.google.com/search?q=${encodeURIComponent(`${asText(l.titulo)} ${asText(l.autor)}`)}`,
		}),
	);
	list(data.links, 1).forEach((k) =>
		items.push({ icon: "heart", tone: "c", label: asText(k.titulo), desc: asText(k.descricao), btn: "ACESSAR", url: k.url }),
	);

	const cards = items.filter((rec) => rec.label).map(recCard);
	$("recsGrid").replaceChildren(
		...(cards.length ? cards : [el("li", "recs-empty", "Não houve recomendações desta vez.")]),
	);
}

async function copyLetter() {
	finishTyping();
	try {
		await navigator.clipboard.writeText(currentLetter);
		$("actionStatus").textContent = "Carta copiada.";
	} catch {
		// Sem permissão ou fora de HTTPS: seleciona o texto para a pessoa copiar
		window.getSelection().selectAllChildren($("responseText"));
		$("actionStatus").textContent = "Não foi possível copiar sozinho. O texto está selecionado para você copiar.";
	}
}

function downloadLetter() {
	const blob = new Blob(["﻿", currentLetter], { type: "text/plain;charset=utf-8" });
	const link = el("a");
	link.href = URL.createObjectURL(blob);
	link.download = "carta-de-apoio.txt";
	document.body.append(link);
	link.click();
	link.remove();
	setTimeout(() => URL.revokeObjectURL(link.href), 1000);
	$("actionStatus").textContent = "Download da carta iniciado.";
}

function handleReset() {
	stopTyping();
	currentLetter = "";
	input.value = "";
	warnedText = null;
	$("micSlot").dispatchEvent(new CustomEvent("saude:audio-cancelar"));
	loadConsent();
	updateCounter();
	clearFormError();
	["resultGrid", "errorBox", "cvvBar"].forEach((id) => $(id).classList.add("hidden"));
	["responseText", "status", "actionStatus"].forEach((id) => ($(id).textContent = ""));
	$("recsGrid").replaceChildren();
	input.focus({ preventScroll: true });
	window.scrollTo({ top: 0 });
}

input.addEventListener("input", () => {
	updateCounter();
	clearFormError();
});
consents.forEach((box) =>
	box.addEventListener("change", () => {
		clearFormError();
		saveConsent();
		updateSendState();
		$("revokeStatus").textContent = "";
	}),
);
$("revokeBtn").addEventListener("click", revokeConsent);
sendBtn.addEventListener("click", handleSend);
$("copyBtn").addEventListener("click", copyLetter);
$("downloadBtn").addEventListener("click", downloadLetter);
$("resetBtn").addEventListener("click", handleReset);
$("skipBtn").addEventListener("click", finishTyping);
loadConsent();
updateCounter();
