// Small canvas helpers shared by all the views.

// Match the backing store to the element's CSS size * devicePixelRatio and
// return a context drawing in CSS pixels. Only touches width/height when
// something changed, because assigning them clears the canvas.
export function fit(canvas) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
  const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const g = canvas.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { g, w: w / dpr, h: h / dpr };
}

// colours come from CSS custom properties so the light theme works for
// canvases too. Re-read whenever the theme changes.
export const palette = {};
export function readPalette() {
  const cs = getComputedStyle(document.documentElement);
  for (const k of ['bg', 'surface', 'surface2', 'text', 'muted', 'accent', 'accent2', 'warn', 'grid']) {
    palette[k] = cs.getPropertyValue('--' + k).trim();
  }
}

// log-frequency axis helpers
export function freqToX(f, w, fMin = 20, fMax = 20000) {
  return (Math.log10(f / fMin) / Math.log10(fMax / fMin)) * w;
}
export function xToFreq(x, w, fMin = 20, fMax = 20000) {
  return fMin * Math.pow(fMax / fMin, x / w);
}

export const FREQ_TICKS = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];
export const fmtHz = f => (f >= 1000 ? (f / 1000).toFixed(f % 1000 ? 1 : 0) + 'k' : Math.round(f) + '');

export function drawFreqGrid(g, w, h, opts = {}) {
  const { fMin = 20, fMax = 20000, dbMin, dbMax, labels = true } = opts;
  g.save();
  g.strokeStyle = palette.grid;
  g.fillStyle = palette.muted;
  g.lineWidth = 1;
  g.font = '10px ui-monospace, Menlo, Consolas, monospace';
  for (const f of FREQ_TICKS) {
    if (f < fMin || f > fMax) continue;
    const x = Math.round(freqToX(f, w, fMin, fMax)) + 0.5;
    g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke();
    if (labels) g.fillText(fmtHz(f), x + 3, h - 4);
  }
  if (dbMin != null) {
    for (let db = Math.ceil(dbMax / 20) * 20; db >= dbMin; db -= 20) {
      const y = Math.round(((dbMax - db) / (dbMax - dbMin)) * h) + 0.5;
      g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke();
      if (labels && y > 14 && y < h - 14) g.fillText(db + ' dB', 3, y - 3);
    }
  }
  g.restore();
}

// value 0..1 -> colour for spectrograms (dark blue -> purple -> orange -> yellow)
const STOPS = [
  [0, 5, 10, 30], [0.25, 60, 20, 120], [0.5, 170, 40, 130], [0.75, 245, 120, 50], [1, 255, 240, 160],
];
const lut = [];
for (let i = 0; i < 256; i++) {
  const v = i / 255;
  let a = STOPS[0], b = STOPS[STOPS.length - 1];
  for (let s = 0; s < STOPS.length - 1; s++) {
    if (v >= STOPS[s][0] && v <= STOPS[s + 1][0]) { a = STOPS[s]; b = STOPS[s + 1]; break; }
  }
  const t = (v - a[0]) / (b[0] - a[0] || 1);
  lut.push([0, 1, 2].map(c => Math.round(a[c + 1] + (b[c + 1] - a[c + 1]) * t)));
}
export function heat(v) {
  return lut[Math.max(0, Math.min(255, Math.round(v * 255)))];
}
