// Offline analysis of a recorded take: levels, average spectrum and a
// pitch track. Pure functions on Float32Arrays so they're testable.

import { magnitudeSpectrum } from './fft.js';
import { makeWindow } from './windows.js';
import { yin } from './pitch.js';
import { gainToDb } from './notes.js';

export function levels(x) {
  let peak = 0, sum = 0;
  for (const s of x) {
    const a = Math.abs(s);
    if (a > peak) peak = a;
    sum += s * s;
  }
  const rms = Math.sqrt(sum / Math.max(1, x.length));
  return {
    peakDb: gainToDb(peak),
    rmsDb: gainToDb(rms),
    crestDb: gainToDb(peak) - gainToDb(rms),
  };
}

// Welch-style average: Hann frames with 50% overlap, power averaged
export function averageSpectrum(x, n = 4096) {
  const w = makeWindow('hann', n);
  const acc = new Float64Array(n / 2);
  let frames = 0;
  for (let start = 0; start + n <= x.length; start += n / 2) {
    const mag = magnitudeSpectrum(x.subarray(start, start + n), w);
    for (let k = 0; k < acc.length; k++) acc[k] += mag[k] * mag[k];
    frames++;
  }
  const out = new Float32Array(n / 2);
  if (!frames) return out;
  for (let k = 0; k < out.length; k++) out[k] = Math.sqrt(acc[k] / frames);
  return out;
}

// pitch every `hop` samples; only frames with decent clarity are kept
export function pitchTrack(x, sampleRate, { frame = 2048, hop = 1024, minClarity = 0.8 } = {}) {
  const track = [];
  for (let start = 0; start + frame <= x.length; start += hop) {
    const r = yin(x.subarray(start, start + frame), sampleRate, { threshold: 0.2 });
    track.push({ t: start / sampleRate, freq: r.clarity >= minClarity ? r.freq : 0 });
  }
  return track;
}

export function median(values) {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
