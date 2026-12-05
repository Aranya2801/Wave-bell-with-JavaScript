// Analyzer tab: windowed FFT, stereo goniometer and the YIN tuner.

import { fit, palette, freqToX, drawFreqGrid } from './canvas.js';
import { magnitudeSpectrum } from '../dsp/fft.js';
import { makeWindow } from '../dsp/windows.js';
import { yin } from '../dsp/pitch.js';
import { freqToNote, freqToMidi, NOTE_NAMES } from '../dsp/notes.js';

export class FftView {
  constructor(canvas, analyser) {
    this.canvas = canvas;
    this.analyser = analyser;
    this.window = 'hann';
    this.scale = 'dBFS';
    this.hold = null;
    this.buf = new Float32Array(analyser.fftSize);
  }

  setSize(n) {
    this.analyser.fftSize = n;
    this.buf = new Float32Array(n);
    this.hold = null;
  }

  draw() {
    const { g, w, h } = fit(this.canvas);
    g.fillStyle = palette.surface;
    g.fillRect(0, 0, w, h);

    this.analyser.getFloatTimeDomainData(this.buf);
    const n = this.buf.length;
    const mag = magnitudeSpectrum(this.buf, makeWindow(this.window, n));
    const binHz = this.analyser.context.sampleRate / n;

    const isDb = this.scale === 'dBFS';
    const dbMin = -120, dbMax = 0;
    drawFreqGrid(g, w, h, isDb ? { dbMin, dbMax } : {});

    // peak hold, decays ~10 dB/s
    if (!this.hold || this.hold.length !== mag.length) this.hold = new Float32Array(mag.length);
    let peakK = 1;
    for (let k = 1; k < mag.length; k++) {
      this.hold[k] = Math.max(mag[k], this.hold[k] * 0.98);
      if (mag[k] > mag[peakK]) peakK = k;
    }
    let linMax = 0;
    if (!isDb) for (let k = 1; k < mag.length; k++) linMax = Math.max(linMax, this.hold[k]);
    linMax = linMax || 1;

    const yOf = v => {
      if (isDb) {
        const db = 20 * Math.log10(v + 1e-12);
        return ((dbMax - Math.max(dbMin, db)) / (dbMax - dbMin)) * h;
      }
      return h - (v / linMax) * (h - 10);
    };

    // one point per pixel column, taking the max of the bins under it
    const plot = (arr, stroke, fill) => {
      g.beginPath();
      let first = true;
      for (let x = 0; x < w; x++) {
        const fA = 20 * Math.pow(1000, x / w), fB = 20 * Math.pow(1000, (x + 1) / w);
        let v = 0;
        for (let k = Math.max(1, Math.floor(fA / binHz)); k <= Math.ceil(fB / binHz) && k < arr.length; k++) v = Math.max(v, arr[k]);
        const y = yOf(v);
        first ? g.moveTo(x, y) : g.lineTo(x, y);
        first = false;
      }
      if (fill) {
        g.lineTo(w, h); g.lineTo(0, h); g.closePath();
        g.fillStyle = fill; g.fill();
      } else {
        g.strokeStyle = stroke; g.lineWidth = 1; g.stroke();
      }
    };
    g.globalAlpha = 0.25;
    plot(mag, null, palette.accent);
    g.globalAlpha = 1;
    plot(mag, palette.accent);
    plot(this.hold, palette.muted);

    // label the peak
    const pdb = 20 * Math.log10(mag[peakK] + 1e-12);
    if (pdb > -90) {
      const pf = peakK * binHz;
      const x = freqToX(pf, w);
      g.fillStyle = palette.text;
      g.font = '11px ui-monospace, Menlo, Consolas, monospace';
      const note = freqToNote(pf);
      g.fillText(`${pf.toFixed(1)} Hz ${note ? note.name : ''}  ${pdb.toFixed(1)} dB`, Math.min(x + 6, w - 190), 14);
    }
    g.fillStyle = palette.muted;
    g.fillText(`bin ${binHz.toFixed(2)} Hz · ${this.window}`, w - 150, h - 18);
  }
}

export class Goniometer {
  constructor(canvas, graph) {
    this.canvas = canvas;
    this.graph = graph;
    this.l = new Float32Array(graph.analyserL.fftSize);
    this.r = new Float32Array(graph.analyserR.fftSize);
    this.corr = 0;
  }

  draw() {
    const { g, w, h } = fit(this.canvas);
    g.fillStyle = palette.surface;
    g.fillRect(0, 0, w, h);
    this.graph.analyserL.getFloatTimeDomainData(this.l);
    this.graph.analyserR.getFloatTimeDomainData(this.r);

    const cx = w / 2, cy = (h - 28) / 2, s = Math.min(w, h - 28) * 0.45;
    g.strokeStyle = palette.grid;
    g.beginPath();
    g.moveTo(cx - s, cy); g.lineTo(cx + s, cy);
    g.moveTo(cx, cy - s); g.lineTo(cx, cy + s);
    g.moveTo(cx - s * 0.7, cy - s * 0.7); g.lineTo(cx + s * 0.7, cy + s * 0.7);
    g.moveTo(cx + s * 0.7, cy - s * 0.7); g.lineTo(cx - s * 0.7, cy + s * 0.7);
    g.stroke();
    g.fillStyle = palette.muted;
    g.font = '10px ui-monospace, Menlo, Consolas, monospace';
    g.fillText('M', cx + 4, cy - s + 10);
    g.fillText('L', cx - s * 0.7 - 10, cy - s * 0.7);
    g.fillText('R', cx + s * 0.7 + 4, cy - s * 0.7);

    // mid on the vertical axis, side on the horizontal, the standard
    // goniometer view: mono = vertical line, out of phase = horizontal
    let lr = 0, ll = 0, rr = 0;
    g.fillStyle = palette.accent2;
    for (let i = 0; i < this.l.length; i++) {
      const L = this.l[i], R = this.r[i];
      lr += L * R; ll += L * L; rr += R * R;
      const m = (L + R) * 0.7071, sd = (R - L) * 0.7071;
      g.fillRect(cx + sd * s, cy - m * s, 1.2, 1.2);
    }
    const c = ll > 1e-9 && rr > 1e-9 ? lr / Math.sqrt(ll * rr) : 0;
    this.corr += (c - this.corr) * 0.2;

    // correlation meter, -1 .. +1
    const my = h - 16, mx0 = 24, mx1 = w - 24;
    g.fillStyle = palette.surface2;
    g.fillRect(mx0, my, mx1 - mx0, 6);
    const x = mx0 + ((this.corr + 1) / 2) * (mx1 - mx0);
    g.fillStyle = this.corr < 0 ? palette.warn : palette.accent;
    g.fillRect(x - 2, my - 3, 4, 12);
    g.fillStyle = palette.muted;
    g.fillText('-1', 4, my + 7);
    g.fillText('+1', mx1 + 4, my + 7);
    g.fillText(`corr ${this.corr.toFixed(2)}`, cx - 26, my - 6);
  }
}

// Runs at ~20 Hz regardless of which tab is open, since the header stats
// also show the detected note.
export class Tuner {
  constructor(graph) {
    this.graph = graph;
    this.buf = new Float32Array(graph.analyser.fftSize);
    this.history = [];
    this.current = null;
  }

  update() {
    this.graph.analyser.getFloatTimeDomainData(this.buf);
    // θ = 0.2 rather than the paper's 0.1: at 10 dB SNR the 0.1 setting
    // gave 18-28% gross errors (mostly octaves) on harmonic signals and
    // 0.2 gave none
    // (docs/pitch-evaluation.md, experiment 1)
    const r = yin(this.buf, this.graph.ctx.sampleRate, { threshold: 0.2, minFreq: 40, maxFreq: 2000 });
    const voiced = r.freq > 0 && r.clarity > 0.85;
    this.current = voiced ? { ...freqToNote(r.freq), freq: r.freq, clarity: r.clarity } : null;
    this.history.push(voiced ? freqToMidi(r.freq) : null);
    if (this.history.length > 200) this.history.shift();
    return this.current;
  }

  drawHistory(canvas) {
    const { g, w, h } = fit(canvas);
    g.fillStyle = palette.surface;
    g.fillRect(0, 0, w, h);
    const voiced = this.history.filter(v => v != null);
    const centre = voiced.length ? voiced[voiced.length - 1] : 60;
    const span = 12; // one octave visible
    const lo = Math.round(centre) - span / 2;

    g.font = '9px ui-monospace, Menlo, Consolas, monospace';
    for (let m = lo; m <= lo + span; m++) {
      const y = h - ((m - lo) / span) * h;
      g.strokeStyle = palette.grid;
      g.beginPath(); g.moveTo(22, y + 0.5); g.lineTo(w, y + 0.5); g.stroke();
      g.fillStyle = palette.muted;
      if (m % 12 === 0 || m % 12 === 9 || m % 12 === 4) g.fillText(NOTE_NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1), 0, y + 3);
    }
    g.fillStyle = palette.accent;
    const n = this.history.length;
    for (let i = 0; i < n; i++) {
      const v = this.history[i];
      if (v == null) continue;
      const x = 22 + ((i + 200 - n) / 200) * (w - 22);
      const y = h - ((v - lo) / span) * h;
      if (y >= 0 && y <= h) g.fillRect(x, y - 1, 2, 2);
    }
  }
}
