// AudioWorklet da transcrição ao vivo (carregado por audio.js).
// Junta as amostras do microfone em blocos curtos (~42 ms em 24 kHz / ~21 ms em 48 kHz)
// e entrega para a página via transferência zero-copy, sem manter histórico em memória.

const TAMANHO_BLOCO = 1024;

class ColetorPcm extends AudioWorkletProcessor {
	constructor() {
		super();
		this.bloco = new Float32Array(TAMANHO_BLOCO);
		this.usado = 0;
	}

	process(entradas) {
		const canal = entradas[0] && entradas[0][0];
		if (canal) {
			for (let i = 0; i < canal.length; i++) {
				this.bloco[this.usado++] = canal[i];
				if (this.usado === TAMANHO_BLOCO) {
					this.port.postMessage(this.bloco, [this.bloco.buffer]);
					this.bloco = new Float32Array(TAMANHO_BLOCO);
					this.usado = 0;
				}
			}
		}
		return true;
	}
}

registerProcessor("coletor-pcm", ColetorPcm);
