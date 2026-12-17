// AudioWorklet da transcrição ao vivo (carregado por audio.js).
// Junta as amostras do microfone em blocos de ~40 ms e entrega para a página,
// que reamostra para 24 kHz, converte em PCM16 e manda para a OpenAI.
// Nada é guardado: cada bloco é repassado e esquecido.

const TAMANHO_BLOCO = 2048;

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
