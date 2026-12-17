// Autoexclusão anônima pós-sessão na página /privacidade (LGPD, art. 18, VI).
// Regra: zero innerHTML (apenas textContent e manipulação explícita de atributos/classes).
(() => {
	const FORMATO_CODIGO = /^SEL-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/;

	const $ = (id) => document.getElementById(id);
	const form = $("selfDeleteForm");
	const input = $("deletionCodeInput");
	const deleteBtn = $("privacyDeleteBtn");
	const confirmBox = $("privacyConfirmBox");
	const confirmBtn = $("privacyConfirmBtn");
	const cancelBtn = $("privacyCancelBtn");
	const statusEl = $("privacyDeleteStatus");
	const errorEl = $("privacyDeleteError");

	if (!form || !input || !deleteBtn || !confirmBox || !confirmBtn || !cancelBtn || !statusEl || !errorEl) return;

	let enviando = false;

	function limparFeedback() {
		errorEl.textContent = "";
		errorEl.classList.add("hidden");
		statusEl.textContent = "";
		input.removeAttribute("aria-invalid");
	}

	function mostrarErro(mensagem) {
		statusEl.textContent = "";
		errorEl.textContent = mensagem;
		errorEl.classList.remove("hidden");
		input.setAttribute("aria-invalid", "true");
		input.focus();
	}

	function normalizarCodigo(valor) {
		return typeof valor === "string" ? valor.trim().toUpperCase() : "";
	}

	function abrirConfirmacao() {
		if (enviando) return;
		limparFeedback();

		const codigo = normalizarCodigo(input.value);
		input.value = codigo;
		if (!FORMATO_CODIGO.test(codigo)) {
			mostrarErro("Código inválido. Use o formato SEL-XXXX-XXXX (sem os caracteres 0, 1, I ou O).");
			return;
		}

		confirmBox.classList.remove("hidden");
		deleteBtn.classList.add("hidden");
		confirmBtn.focus();
	}

	function fecharConfirmacao(retornarFoco = true) {
		confirmBox.classList.add("hidden");
		deleteBtn.classList.remove("hidden");
		if (retornarFoco) deleteBtn.focus();
	}

	async function executarExclusao() {
		if (enviando) return;
		limparFeedback();

		const codigo = normalizarCodigo(input.value);
		input.value = codigo;
		if (!FORMATO_CODIGO.test(codigo)) {
			fecharConfirmacao(false);
			mostrarErro("Código inválido. Use o formato SEL-XXXX-XXXX (sem os caracteres 0, 1, I ou O).");
			return;
		}

		enviando = true;
		confirmBtn.setAttribute("aria-disabled", "true");
		cancelBtn.setAttribute("aria-disabled", "true");
		statusEl.textContent = "Excluindo carta do banco de dados…";

		try {
			const resp = await fetch("/relato", {
				method: "DELETE",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ codigo_exclusao: codigo }),
			});
			const data = await resp.json().catch(() => null);

			if (resp.ok) {
				input.value = "";
				fecharConfirmacao(false);
				statusEl.textContent = data?.mensagem || "Seu relato foi excluído permanentemente do banco de dados.";
				deleteBtn.focus();
				return;
			}

			fecharConfirmacao(false);
			if (resp.status === 400 || resp.status === 404 || resp.status === 429) {
				mostrarErro(data?.erro || "Não foi possível excluir com este código.");
				return;
			}
			mostrarErro(data?.erro || "Erro ao tentar excluir a carta. Tente novamente mais tarde.");
		} catch {
			fecharConfirmacao(false);
			mostrarErro("Falha de conexão ao tentar excluir a carta. Tente novamente.");
		} finally {
			enviando = false;
			confirmBtn.removeAttribute("aria-disabled");
			cancelBtn.removeAttribute("aria-disabled");
		}
	}

	form.addEventListener("submit", (e) => {
		e.preventDefault();
		if (confirmBox.classList.contains("hidden")) {
			abrirConfirmacao();
		} else {
			executarExclusao();
		}
	});

	deleteBtn.addEventListener("click", abrirConfirmacao);
	confirmBtn.addEventListener("click", executarExclusao);
	cancelBtn.addEventListener("click", () => fecharConfirmacao(true));
	input.addEventListener("input", () => {
		if (!errorEl.classList.contains("hidden")) limparFeedback();
		if (!confirmBox.classList.contains("hidden")) fecharConfirmacao(false);
	});
})();
