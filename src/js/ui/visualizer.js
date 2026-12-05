// The big canvas at the top. Six modes, all reading the master analysers.

import { fit, palette, drawFreqGrid, heat } from './canvas.js';

export class Spectrogram {
  // scrolling waterfall. log=true uses a log frequency axis (bottom = fMin)
  constructor(canvas, analyser, { fMin = 30, fMax = 16000, log = true, dbMin = -100, dbMax = -20 } = {}) {
    Object.assign(this, { canvas, analyser, fMin, fMax, log, dbMin, dbMax });
    this.off = document.createElement('canvas');
    this.data = new Float32Array(analyser.frequencyBinCount);
  }

  draw() {
    const { g, w, h } = fit(this.canvas);
    const off = this.off;
    const W = Math.round(w), H = Math.round(h);
    if (off.width !== W || off.height !== H) {
      off.width = W; off.height = H;
      const og = off.getContext('2d');
      og.fillStyle = 'rgb(5,10,30)';
      og.fillRect(0, 0, W, H);
    }
    const og = off.getContext('2d');
    og.drawImage(off, -1, 0);

    if (this.data.length !== this.analyser.frequencyBinCount) {
      this.data = new Float32Array(this.analyser.frequencyBinCount);
    }
    this.analyser.getFloatFrequencyData(this.data);
    const binHz = this.analyser.context.sampleRate / this.analyser.fftSize;
    const col = og.createImageData(1, H);
    for (let y = 0; y < H; y++) {
      const frac = 1 - y / H;
      const f = this.log
        ? this.fMin * Math.pow(this.fMax / this.fMin, frac)
        : this.fMin + (this.fMax - this.fMin) * frac;
      const db = this.data[Math.min(this.data.length - 1, Math.round(f / binHz))];
      const v = (db - this.dbMin) / (this.dbMax - this.dbMin);
      const [r, gg, b] = heat(v);
      const i = y * 4;
      col.data[i] = r; col.data[i + 1] = gg; col.data[i + 2] = b; col.data[i + 3] = 255;
    }
    og.putImageData(col, W - 1, 0);
    g.drawImage(off, 0, 0, w, h);
    return { g, w, h };
  }
}

export class Visualizer {
  constructor(canvas, graph) {
    this.canvas = canvas;
    this.graph = graph;
    this.mode = 'waveform';
    const a = graph.analyser;
    this.time = new Float32Array(a.fftSize);
    this.freq = new Float32Array(a.frequencyBinCount);
    this.left = new Float32Array(graph.analyserL.fftSize);
    this.right = new Float32Array(graph.analyserR.fftSize);
    this.history = []; // for the 3D view
    this.spectro = new Spectrogram(canvas, a, { fMin: 30, fMax: 16000 });
  }

  setMode(m) {
    this.mode = m;
    this.history = [];
  }

  // returns a few numbers for the stats overlay
  frame() {
    const a = this.graph.analyser;
    a.getFloatTimeDomainData(this.time);
    a.getFloatFrequencyData(this.freq);

    switch (this.mode) {
      case 'spectrum': this.drawSpectrum(); break;
      case 'spectrogram': this.spectro.draw(); break;
      case 'circular': this.drawCircular(); break;
      case '3d': this.draw3d(); break;
      case 'lissajous': this.drawLissajous(); break;
      default: this.drawWaveform();
    }
    return this.stats();
  }

  stats() {
    let peak = 0, sum = 0;
    for (const s of this.time) { peak = Math.max(peak, Math.abs(s)); sum += s * s; }
    const rms = Math.sqrt(sum / this.time.length);

    // strongest bin above 30 Hz, parabolic interpolation in dB
    const binHz = this.graph.ctx.sampleRate / this.graph.analyser.fftSize;
    let k = Math.ceil(30 / binHz);
    for (let i = k + 1; i < this.freq.length - 1; i++) if (this.freq[i] > this.freq[k]) k = i;
    let domHz = 0;
    if (this.freq[k] > -80) {
      const a = this.freq[k - 1], b = this.freq[k], c = this.freq[k + 1];
      const d = a - 2 * b + c;
      domHz = (k + (d ? 0.5 * (a - c) / d : 0)) * binHz;
    }
    return { peak, rms, domHz };
  }

  clear() {
    const { g, w, h } = fit(this.canvas);
    g.fillStyle = palette.surface;
    g.fillRect(0, 0, w, h);
    return { g, w, h };
  }

  drawWaveform() {
    const { g, w, h } = this.clear();
    const t = this.time;
    // trigger on a rising zero crossing so periodic signals stand still
    let start = 0;
    const span = Math.floor(t.length / 2);
    for (let i = 1; i < span; i++) if (t[i - 1] < 0 && t[i] >= 0) { start = i; break; }
    const mid = h / 2;

    g.strokeStyle = palette.grid;
    g.beginPath(); g.moveTo(0, mid + 0.5); g.lineTo(w, mid + 0.5); g.stroke();

    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, palette.accent2);
    grad.addColorStop(0.5, palette.accent);
    grad.addColorStop(1, palette.accent2);

    g.beginPath();
    for (let x = 0; x <= w; x++) {
      const v = t[start + Math.floor((x / w) * span)] || 0;
      const y = mid - v * mid * 0.9;
      x ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.lineWidth = 2;
    g.strokeStyle = grad;
    g.stroke();
    // faint fill back to the centre line
    g.lineTo(w, mid); g.lineTo(0, mid); g.closePath();
    g.globalAlpha = 0.12;
    g.fillStyle = palette.accent;
    g.fill();
    g.globalAlpha = 1;
  }

  drawSpectrum() {
    const { g, w, h } = this.clear();
    const dbMin = -100, dbMax = -10;
    drawFreqGrid(g, w, h, { dbMin, dbMax });
    const binHz = this.graph.ctx.sampleRate / this.graph.analyser.fftSize;
    const bars = Math.max(32, Math.floor(w / 9));
    const bw = w / bars;
    for (let i = 0; i < bars; i++) {
      const f0 = 20 * Math.pow(1000, i / bars), f1 = 20 * Math.pow(1000, (i + 1) / bars);
      let db = -Infinity;
      for (let k = Math.floor(f0 / binHz); k <= Math.ceil(f1 / binHz) && k < this.freq.length; k++) {
        db = Math.max(db, this.freq[k]);
      }
      const v = Math.max(0, Math.min(1, (db - dbMin) / (dbMax - dbMin)));
      const bh = v * (h - 16);
      g.fillStyle = `hsl(${250 - 230 * (i / bars)}, 80%, ${45 + 15 * v}%)`;
      g.fillRect(i * bw + 1, h - 16 - bh, bw - 2, bh);
    }
  }

  drawCircular() {
    const { g, w, h } = this.clear();
    const cx = w / 2, cy = h / 2;
    const R = Math.min(w, h) * 0.28;
    const t = this.time;
    const n = 1024;

    // spectrum ring
    const binHz = this.graph.ctx.sampleRate / this.graph.analyser.fftSize;
    const spokes = 180;
    for (let i = 0; i < spokes; i++) {
      const f = 40 * Math.pow(400, i / spokes);
      const db = this.freq[Math.round(f / binHz)] ?? -120;
      const v = Math.max(0, (db + 100) / 90);
      const ang = (i / spokes) * Math.PI * 2 - Math.PI / 2;
      const r0 = R * 1.25, r1 = r0 + v * R * 0.6;
      g.strokeStyle = `hsla(${250 - 200 * (i / spokes)}, 80%, 60%, ${0.25 + 0.75 * v})`;
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0);
      g.lineTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1);
      g.stroke();
    }

    // waveform wrapped around a circle
    g.beginPath();
    for (let i = 0; i <= n; i++) {
      const v = t[i % n] || 0;
      const ang = (i / n) * Math.PI * 2 - Math.PI / 2;
      const r = R * (1 + v * 0.45);
      const x = cx + Math.cos(ang) * r, y = cy + Math.sin(ang) * r;
      i ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.strokeStyle = palette.accent;
    g.lineWidth = 2;
    g.stroke();
  }

  draw3d() {
    const { g, w, h } = this.clear();
    const binHz = this.graph.ctx.sampleRate / this.graph.analyser.fftSize;
    const cols = 72;
    const row = new Float32Array(cols);
    for (let i = 0; i < cols; i++) {
      const f = 30 * Math.pow(500, i / cols);
      const db = this.freq[Math.round(f / binHz)] ?? -120;
      row[i] = Math.max(0, Math.min(1, (db + 100) / 90));
    }
    this.history.unshift(row);
    const depth = 48;
    if (this.history.length > depth) this.history.length = depth;

    // slow sway so it reads as 3D without a mouse
    const sway = Math.sin(performance.now() / 4000) * 0.15;
    for (let d = this.history.length - 1; d >= 0; d--) {
      const z = d / depth;                    // 0 front, 1 back
      const scale = 1 - z * 0.55;
      const rowW = w * 0.85 * scale;
      const x0 = (w - rowW) / 2 + sway * z * w * 0.5;
      const yBase = h * 0.92 - z * h * 0.6;
      const amp = h * 0.35 * scale;
      const r = this.history[d];
      g.beginPath();
      g.moveTo(x0, yBase);
      for (let i = 0; i < cols; i++) g.lineTo(x0 + (i / (cols - 1)) * rowW, yBase - r[i] * amp);
      g.lineTo(x0 + rowW, yBase);
      g.closePath();
      g.fillStyle = palette.surface;
      g.fill();
      g.strokeStyle = `hsla(${200 + 80 * z}, 80%, 62%, ${1 - z * 0.8})`;
      g.lineWidth = 1.2;
      g.stroke();
    }
  }

  drawLissajous() {
    const { g, w, h } = this.clear();
    this.graph.analyserL.getFloatTimeDomainData(this.left);
    this.graph.analyserR.getFloatTimeDomainData(this.right);
    const cx = w / 2, cy = h / 2, s = Math.min(w, h) * 0.42;
    g.strokeStyle = palette.grid;
    g.beginPath();
    g.moveTo(cx - s, cy); g.lineTo(cx + s, cy);
    g.moveTo(cx, cy - s); g.lineTo(cx, cy + s);
    g.stroke();
    g.fillStyle = palette.muted;
    g.font = '11px ui-monospace, Menlo, Consolas, monospace';
    g.fillText('L →', cx + s - 24, cy - 6);
    g.fillText('R ↑', cx + 6, cy - s + 12);

    g.beginPath();
    for (let i = 0; i < this.left.length; i++) {
      const x = cx + this.left[i] * s, y = cy - this.right[i] * s;
      i ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.strokeStyle = palette.accent2;
    g.globalAlpha = 0.8;
    g.lineWidth = 1;
    g.stroke();
    g.globalAlpha = 1;
  }
}

