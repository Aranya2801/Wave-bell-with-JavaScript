// Builds one bell strike out of Web Audio nodes. Written against a plain
// BaseAudioContext so the same code renders live and in an
// OfflineAudioContext for WAV export.

import { computeModes, t60 } from '../dsp/bell.js';

const noiseCache = new WeakMap();

function noiseBuffer(ctx) {
  if (noiseCache.has(ctx)) return noiseCache.get(ctx);
  const b = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.05), ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  noiseCache.set(ctx, b);
  return b;
}

// returns { modes, duration }
export function strikeBell(ctx, dest, preset, f0, when = ctx.currentTime, level = 0.5) {
  const modes = computeModes(preset, f0, ctx.sampleRate / 2);
  if (!modes.length) return { modes, duration: 0 };

  const longest = Math.max(...modes.map(m => m.tau));
  const duration = Math.min(t60(longest), 25);
  const end = when + duration;

  const out = ctx.createGain();
  const ampSum = modes.reduce((s, m) => s + m.amp, 0);
  out.gain.value = level / Math.max(1, ampSum * 0.5);
  out.connect(dest);

  const modal = 1 - (preset.fmMix ?? 0);
  const beat = preset.beat || 0;

  for (const m of modes) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(m.amp * modal, when + 0.002);
    g.gain.setTargetAtTime(0, when + 0.002, m.tau);
    g.connect(out);

    // with beating, split each mode into a close pair (asymmetric bells
    // and bowls do this physically). Doublet spacing grows a little with
    // mode number.
    const freqs = beat > 0
      ? [m.freq - beat * Math.sqrt(m.ratio) / 2, m.freq + beat * Math.sqrt(m.ratio) / 2]
      : [m.freq];
    for (const f of freqs) {
      const osc = ctx.createOscillator();
      osc.frequency.value = f;
      const split = ctx.createGain();
      split.gain.value = 1 / freqs.length;
      osc.connect(split).connect(g);
      osc.start(when);
      osc.stop(end);
    }
  }

  // FM layer. Index decays faster than the amplitude, which is the trick
  // from Chowning's paper: bright attack, darker tail.
  const mix = preset.fmMix ?? 0;
  if (mix > 0 && preset.fmIndex > 0) {
    const car = ctx.createOscillator();
    const mod = ctx.createOscillator();
    const modDepth = ctx.createGain();
    const carAmp = ctx.createGain();
    car.frequency.value = f0;
    mod.frequency.value = f0 * preset.fmRatio;
    const peakDev = preset.fmIndex * f0 * preset.fmRatio;
    modDepth.gain.setValueAtTime(peakDev, when);
    modDepth.gain.setTargetAtTime(0, when, preset.decay * 0.25);
    carAmp.gain.setValueAtTime(0, when);
    carAmp.gain.linearRampToValueAtTime(mix * 1.5, when + 0.002);
    carAmp.gain.setTargetAtTime(0, when + 0.002, preset.decay * 0.4);
    mod.connect(modDepth).connect(car.frequency);
    car.connect(carAmp).connect(out);
    mod.start(when); car.start(when);
    mod.stop(end); car.stop(end);
  }

  // short filtered noise burst for the hit of the clapper/mallet
  const click = ctx.createBufferSource();
  click.buffer = noiseBuffer(ctx);
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = Math.min(f0 * 4, ctx.sampleRate * 0.4);
  bp.Q.value = 1.2;
  const clickAmp = ctx.createGain();
  clickAmp.gain.setValueAtTime(0.25, when);
  clickAmp.gain.exponentialRampToValueAtTime(0.0001, when + 0.03);
  click.connect(bp).connect(clickAmp).connect(out);
  click.start(when);

  setTimeoutSafe(() => out.disconnect(), (end - ctx.currentTime) * 1000 + 200, ctx);
  return { modes, duration };
}

// OfflineAudioContext doesn't need cleanup, and setTimeout there would fire
// long before rendering finishes anyway
function setTimeoutSafe(fn, ms, ctx) {
  if (typeof OfflineAudioContext !== 'undefined' && ctx instanceof OfflineAudioContext) return;
  setTimeout(fn, ms);
}

export async function renderBell(preset, f0, sampleRate = 48000) {
  const probe = computeModes(preset, f0, sampleRate / 2);
  const longest = Math.max(...probe.map(m => m.tau), 0.5);
  const seconds = Math.min(t60(longest), 25) + 0.2;
  const off = new OfflineAudioContext(2, Math.ceil(seconds * sampleRate), sampleRate);
  strikeBell(off, off.destination, preset, f0, 0, 0.8);
  return off.startRendering();
}
