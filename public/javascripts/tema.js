// Tema claro/escuro. Carregado no <head> ANTES do CSS e sem defer/async: assim o
// atributo data-tema já está no <html> quando a página é desenhada e ela não pisca.
// Sem JavaScript, o CSS usa o escuro e o botão não aparece.
(() => {
	const KEY = "tema";
	const root = document.documentElement;

	// O armazenamento pode estar bloqueado ou ter um valor inválido: aí vale o sistema
	function savedTheme() {
		try {
			const value = localStorage.getItem(KEY);
			return value === "claro" || value === "escuro" ? value : null;
		} catch {
			return null;
		}
	}

	function systemTheme() {
		return window.matchMedia("(prefers-color-scheme: light)").matches ? "claro" : "escuro";
	}

	function apply(theme) {
		root.dataset.tema = theme;
		const button = document.getElementById("temaBtn");
		if (button)
			button.setAttribute("aria-label", theme === "claro" ? "Ativar modo escuro" : "Ativar modo claro");
	}

	function toggle() {
		const theme = root.dataset.tema === "claro" ? "escuro" : "claro";
		apply(theme);
		try {
			localStorage.setItem(KEY, theme);
		} catch {}
	}

	// Troca feita em outra aba ou antes de usar o "voltar" do navegador
	function syncSaved() {
		const theme = savedTheme();
		if (theme) apply(theme);
	}

	apply(savedTheme() || systemTheme());

	document.addEventListener("DOMContentLoaded", () => {
		apply(root.dataset.tema); // o botão só existe agora: acerta o aria-label
		document.getElementById("temaBtn")?.addEventListener("click", toggle);
	});
	window.addEventListener("storage", syncSaved);
	window.addEventListener("pageshow", syncSaved);
})();
