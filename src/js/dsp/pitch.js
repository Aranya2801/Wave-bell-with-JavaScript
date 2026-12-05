// Pitch estimators.
//
// yin(): de Cheveigne & Kawahara (2002), steps 1-5 of the paper
//   (difference fn, cumulative mean normalised difference, absolute
//   threshold, parabolic interpolation). Step 6 (best local estimate) is
//   skipped, and the "no dip under threshold" fallback is changed (see
//   below). Plain O(N*W) difference function, which is fine for 2048
//   samples at ~20 updates/sec.
//
// acf(): the naive baseline - pick the highest autocorrelation peak after
//   the first zero crossing. Kept around for the comparison in
//   scripts/eval-pitch.mjs.

export function yin(buf, sampleRate, opts = {}) {
  const threshold = opts.threshold ?? 0.1;
  const minFreq = opts.minFreq ?? 40;
  const maxFreq = opts.maxFreq ?? 2000;

  const W = Math.floor(buf.length / 2);
  const tauMax = Math.min(W - 1, Math.floor(sampleRate / minFreq));
  const tauMin = Math.max(2, Math.floor(sampleRate / maxFreq));
  if (tauMax <= tauMin) return { freq: 0, clarity: 0 };

  // quick silence check, otherwise noise floor gives random answers
  let energy = 0;
  for (let i = 0; i < W; i++) energy += buf[i] * buf[i];
  if (energy / W < 1e-7) return { freq: 0, clarity: 0 };

  const d = new Float32Array(tauMax + 1);
  for (let tau = 1; tau <= tauMax; tau++) {
    let sum = 0;
    for (let i = 0; i < W; i++) {
      const diff = buf[i] - buf[i + tau];
      sum += diff * diff;
    }
    d[tau] = sum;
  }

  // cumulative mean normalised difference
  const cmnd = new Float32Array(tauMax + 1);
  cmnd[0] = 1;
  let running = 0;
  for (let tau = 1; tau <= tauMax; tau++) {
    running += d[tau];
    cmnd[tau] = running > 0 ? d[tau] * tau / running : 1;
  }

  let tau = firstDip(cmnd, tauMin, tauMax, threshold);

  // Nothing under the threshold. The paper falls back to the global minimum,
  // but on noisy periodic input the global minimum is often at 2T, 3T, ...
  // (all the period multiples sit at about the same height), so you get
  // sub-octave errors. scripts/eval-pitch.mjs measured ~75% gross errors at
  // 5 dB SNR that way. Instead, retry with the threshold raised to just
  // above the global minimum so the *first* qualifying dip wins.
  if (tau === -1) {
    let best = tauMin;
    for (let t = tauMin + 1; t <= tauMax; t++) if (cmnd[t] < cmnd[best]) best = t;
    tau = opts.paperFallback ? best : firstDip(cmnd, tauMin, tauMax, cmnd[best] + 0.1);
    if (tau === -1) tau = best;
  }

  const refined = parabolic(d, tau);
  return {
    freq: sampleRate / refined,
    clarity: Math.max(0, 1 - cmnd[tau]),
  };
}

// Index of the lowest point of the first region where cmnd < th, or -1.
// Taking the lowest point of the whole region (instead of stopping at the
// first local minimum) matters with noise: the curve wiggles and "walk
// downhill" stops early. Over 7 noise seeds at 10 dB that pulled the mean
// error to about +20 cents; taking the lowest point brought it near 0.
function firstDip(cmnd, tauMin, tauMax, th) {
  for (let t = tauMin; t <= tauMax; t++) {
    if (cmnd[t] < th) {
      let tau = t;
      while (t + 1 <= tauMax && cmnd[t + 1] < th) {
        t++;
        if (cmnd[t] < cmnd[tau]) tau = t;
      }
      return tau;
    }
  }
  return -1;
}

export function acf(buf, sampleRate, opts = {}) {
  const minFreq = opts.minFreq ?? 40;
  const maxFreq = opts.maxFreq ?? 2000;
  const n = buf.length;
  const tauMax = Math.min(n - 1, Math.floor(sampleRate / minFreq));
  const tauMin = Math.max(2, Math.floor(sampleRate / maxFreq));

  const r = new Float32Array(tauMax + 1);
  for (let tau = 0; tau <= tauMax; tau++) {
    let s = 0;
    for (let i = 0; i + tau < n; i++) s += buf[i] * buf[i + tau];
    r[tau] = s;
  }
  if (r[0] <= 0) return { freq: 0, clarity: 0 };

  let start = tauMin;
  while (start < tauMax && r[start] > 0) start++;
  let best = start;
  for (let t = start; t <= tauMax; t++) if (r[t] > r[best]) best = t;

  return {
    freq: sampleRate / parabolic(r, best),
    clarity: r[best] / r[0],
  };
}

// sub-sample refinement around index i (vertex of the parabola through
// the three points, works for a peak or a dip)
function parabolic(arr, i) {
  if (i <= 0 || i >= arr.length - 1) return i;
  const a = arr[i - 1], b = arr[i], c = arr[i + 1];
  const denom = a - 2 * b + c;
  if (denom === 0) return i;
  const shift = 0.5 * (a - c) / denom;
  // guard against weird shapes pushing us outside the bin
  if (Math.abs(shift) > 1) return i;
  return i + shift;
}
