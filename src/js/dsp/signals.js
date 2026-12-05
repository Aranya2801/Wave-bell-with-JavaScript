// Offline test signal generators, used by the unit tests and the pitch
// evaluation script. Nothing here touches the Web Audio API.

import { computeModes } from './bell.js';

// mulberry32, so noisy runs are repeatable
export function rng(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function sine(freq, sr, n, phase = 0) {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = Math.sin(2 * Math.PI * freq * i / sr + phase);
  return out;
}

// band-limited sawtooth (additive, harmonics up to nyquist)
export function saw(freq, sr, n) {
  const out = new Float32Array(n);
  const H = Math.floor(sr / 2 / freq);
  for (let h = 1; h <= H; h++) {
    const amp = 1 / h;
    const w = 2 * Math.PI * freq * h / sr;
    for (let i = 0; i < n; i++) out[i] += amp * Math.sin(w * i);
  }
  return normalize(out);
}

// band-limited square (odd harmonics)
export function square(freq, sr, n) {
  const out = new Float32Array(n);
  const H = Math.floor(sr / 2 / freq);
  for (let h = 1; h <= H; h += 2) {
    const w = 2 * Math.PI * freq * h / sr;
    for (let i = 0; i < n; i++) out[i] += Math.sin(w * i) / h;
  }
  return normalize(out);
}

// "vowel-ish" harmonic tone with a missing fundamental. Good stress test:
// the period is still 1/f0 but there's no energy at f0.
export function missingFundamental(freq, sr, n) {
  const out = new Float32Array(n);
  for (let h = 2; h <= 6; h++) {
    if (freq * h > sr / 2) break;
    const w = 2 * Math.PI * freq * h / sr;
    for (let i = 0; i < n; i++) out[i] += Math.sin(w * i) / h;
  }
  return normalize(out);
}

// modal part of a bell preset, starting `offset` seconds after the strike
export function bell(preset, f0, sr, n, offset = 0.05) {
  const out = new Float32Array(n);
  const modes = computeModes(preset, f0, sr / 2);
  for (const m of modes) {
    const w = 2 * Math.PI * m.freq / sr;
    for (let i = 0; i < n; i++) {
      const t = offset + i / sr;
      out[i] += m.amp * Math.exp(-t / m.tau) * Math.sin(w * i);
    }
  }
  return normalize(out);
}

export function addNoise(sig, snrDb, rand) {
  if (!isFinite(snrDb)) return sig;
  let p = 0;
  for (const s of sig) p += s * s;
  p /= sig.length;
  const sigma = Math.sqrt(p / Math.pow(10, snrDb / 10));
  const out = new Float32Array(sig.length);
  for (let i = 0; i < sig.length; i++) {
    // Box-Muller
    const u = rand() || 1e-12, v = rand();
    out[i] = sig[i] + sigma * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }
  return out;
}

export function normalize(sig) {
  let peak = 0;
  for (const s of sig) peak = Math.max(peak, Math.abs(s));
  if (peak > 0) for (let i = 0; i < sig.length; i++) sig[i] /= peak;
  return sig;
}
