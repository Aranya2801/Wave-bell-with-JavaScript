// In-place iterative radix-2 FFT. AnalyserNode always applies a Blackman
// window and smooths over time, so the analyzer tab does its own transform
// on raw time-domain data to let you pick the window.

export function fft(re, im) {
  const n = re.length;
  if (n & (n - 1)) throw new Error('fft size must be a power of 2, got ' + n);

  // bit reversal
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i]; re[i] = re[j]; re[j] = t;
      t = im[i]; im[i] = im[j]; im[j] = t;
    }
  }

  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < half; k++) {
        const a = i + k, b = a + half;
        const tr = re[b] * cr - im[b] * ci;
        const ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr; im[a] += ti;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = nr;
      }
    }
  }
}

// magnitude spectrum (first n/2 bins) of a real signal, normalised so a
// full-scale sine reads ~0 dBFS whatever the window
export function magnitudeSpectrum(signal, windowArr) {
  const n = signal.length;
  const re = new Float64Array(n), im = new Float64Array(n);
  let wsum = 0;
  for (let i = 0; i < n; i++) {
    const w = windowArr ? windowArr[i] : 1;
    re[i] = signal[i] * w;
    wsum += w;
  }
  fft(re, im);
  const out = new Float32Array(n / 2);
  const scale = 2 / wsum;
  for (let k = 0; k < n / 2; k++) out[k] = Math.hypot(re[k], im[k]) * scale;
  return out;
}
