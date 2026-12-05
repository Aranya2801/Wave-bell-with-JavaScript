// Mic capture. MediaRecorder for the actual recording, plus an analyser on
// the mic so the live waveform and the pitch detector can see it.

const MIME_CANDIDATES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];

export class MicRecorder {
  constructor(graph) {
    this.graph = graph;
    this.stream = null;
    this.source = null;
    this.rec = null;
    this.chunks = [];
    this.startedAt = 0;
    this.analyser = graph.ctx.createAnalyser();
    this.analyser.fftSize = 2048;
  }

  get recording() {
    return this.rec?.state === 'recording';
  }

  async open() {
    if (this.stream) return;
    // processing off: AGC and noise suppression wreck pitch and level
    // measurements, and echo cancellation can eat sustained tones
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    this.source = this.graph.ctx.createMediaStreamSource(this.stream);
    this.source.connect(this.analyser);
    this.source.connect(this.graph.tap); // analysers only, never the speakers
  }

  async start() {
    await this.open();
    const mimeType = MIME_CANDIDATES.find(m => window.MediaRecorder?.isTypeSupported?.(m));
    this.rec = new MediaRecorder(this.stream, mimeType ? { mimeType } : undefined);
    this.chunks = [];
    this.rec.ondataavailable = e => { if (e.data.size) this.chunks.push(e.data); };
    this.rec.start(250);
    this.startedAt = performance.now();
  }

  // resolves with a decoded AudioBuffer
  stop() {
    return new Promise((resolve, reject) => {
      if (!this.rec) return reject(new Error('not recording'));
      this.rec.onstop = async () => {
        try {
          const blob = new Blob(this.chunks, { type: this.rec.mimeType });
          const buf = await this.graph.ctx.decodeAudioData(await blob.arrayBuffer());
          resolve(buf);
        } catch (err) {
          reject(err);
        } finally {
          this.close();
        }
      };
      this.rec.stop();
    });
  }

  elapsedMs() {
    return this.recording ? performance.now() - this.startedAt : 0;
  }

  close() {
    this.stream?.getTracks().forEach(t => t.stop());
    try { this.source?.disconnect(); } catch { /* already gone */ }
    this.stream = null;
    this.source = null;
  }
}
