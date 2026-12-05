import { test } from 'node:test';
import assert from 'node:assert/strict';

import { fft, magnitudeSpectrum } from '../src/js/dsp/fft.js';
import { makeWindow } from '../src/js/dsp/windows.js';
import { yin, acf } from '../src/js/dsp/pitch.js';
import { encodeWav } from '../src/js/dsp/wav.js';
import { BELL_PRESETS, computeModes, stretchRatio, t60 } from '../src/js/dsp/bell.js';
import { freqToNote, midiToFreq, centsBetween } from '../src/js/dsp/notes.js';
import { sine, saw, missingFundamental, addNoise, rng } from '../src/js/dsp/signals.js';

const SR = 48000;

test('fft matches a direct DFT', () => {
  const n = 64;
  const r = rng(7);
  const x = Array.from({ length: n }, () => r() * 2 - 1);
  const re = Float64Array.from(x), im = new Float64Array(n);
  fft(re, im);
  for (let k = 0; k < n; k++) {
    let sr = 0, si = 0;
    for (let t = 0; t < n; t++) {
      sr += x[t] * Math.cos(-2 * Math.PI * k * t / n);
      si += x[t] * Math.sin(-2 * Math.PI * k * t / n);
    }
    assert.ok(Math.abs(sr - re[k]) < 1e-9, `re bin ${k}`);
    assert.ok(Math.abs(si - im[k]) < 1e-9, `im bin ${k}`);
  }
});

test('fft rejects non power of two', () => {
  assert.throws(() => fft(new Float64Array(12), new Float64Array(12)));
});

test('full scale bin-centred sine reads ~1.0 with every window', () => {
  const n = 1024, bin = 40;
  const sig = sine(bin * SR / n, SR, n);
  for (const w of ['rectangular', 'hann', 'hamming', 'blackman']) {
    const mag = magnitudeSpectrum(sig, makeWindow(w, n));
    assert.ok(Math.abs(mag[bin] - 1) < 0.01, `${w}: ${mag[bin]}`);
  }
});

test('hann window has expected endpoints and midpoint', () => {
  const w = makeWindow('Hann', 8);
  assert.equal(w[0], 0);
  assert.ok(Math.abs(w[4] - 1) < 1e-6);
});

test('yin is within 2 cents on clean sines across the range', () => {
  for (const f of [82.41, 110, 220, 440, 880, 1318.5]) {
    const { freq } = yin(sine(f, SR, 2048), SR);
    assert.ok(Math.abs(centsBetween(freq, f)) < 2, `${f} -> ${freq}`);
  }
});

test('yin handles a sawtooth (where acf often jumps an octave)', () => {
  const { freq } = yin(saw(196, SR, 2048), SR);
  assert.ok(Math.abs(centsBetween(freq, 196)) < 5, `got ${freq}`);
});

test('yin finds a missing fundamental', () => {
  const { freq } = yin(missingFundamental(150, SR, 4096), SR);
  assert.ok(Math.abs(centsBetween(freq, 150)) < 5, `got ${freq}`);
});

test('yin returns 0 on silence', () => {
  assert.equal(yin(new Float32Array(2048), SR).freq, 0);
});

test('yin at 10 dB SNR: no octave errors, small error with a long window', () => {
  // with a 1024-sample integration window the noise in d(tau) is about as
  // large as the curvature of the dip, so single frames wander +-25 cents.
  // Quadrupling the buffer roughly halves that. See docs/pitch-evaluation.md.
  for (let seed = 1; seed <= 10; seed++) {
    const short = yin(addNoise(sine(330, SR, 2048), 10, rng(seed)), SR).freq;
    assert.ok(Math.abs(centsBetween(short, 330)) < 50, `2048 seed ${seed}: ${short}`);
    const long = yin(addNoise(sine(330, SR, 8192), 10, rng(seed)), SR).freq;
    assert.ok(Math.abs(centsBetween(long, 330)) < 20, `8192 seed ${seed}: ${long}`);
  }
});

test('acf baseline gets a clean sine right', () => {
  const { freq } = acf(sine(440, SR, 2048), SR);
  assert.ok(Math.abs(centsBetween(freq, 440)) < 5, `got ${freq}`);
});

test('wav header and samples', () => {
  const buf = encodeWav([Float32Array.from([0, 1, -1, 0.5])], 44100);
  const v = new DataView(buf);
  const str = (o, l) => String.fromCharCode(...new Uint8Array(buf, o, l));
  assert.equal(str(0, 4), 'RIFF');
  assert.equal(str(8, 4), 'WAVE');
  assert.equal(v.getUint32(4, true), buf.byteLength - 8);
  assert.equal(v.getUint32(24, true), 44100);
  assert.equal(v.getUint32(40, true), 8);
  assert.equal(v.getInt16(46, true), 32767);
  assert.equal(v.getInt16(48, true), -32768);
});

test('wav interleaves stereo', () => {
  const buf = encodeWav([Float32Array.from([1, 1]), Float32Array.from([-1, -1])], 8000);
  const v = new DataView(buf);
  assert.equal(v.getUint16(22, true), 2);
  assert.equal(v.getInt16(44, true), 32767);
  assert.equal(v.getInt16(46, true), -32768);
});

test('stretchRatio is identity when B = 0 and grows with B', () => {
  assert.equal(stretchRatio(2.756, 0), 2.756);
  assert.ok(stretchRatio(3, 0.01) > 3);
});

test('higher bell modes decay faster', () => {
  for (const p of BELL_PRESETS) {
    const modes = computeModes(p, 220);
    for (let i = 1; i < modes.length; i++) {
      if (modes[i].ratio > modes[i - 1].ratio) {
        assert.ok(modes[i].tau <= modes[i - 1].tau, p.name);
      }
    }
  }
});

test('modes above nyquist are dropped', () => {
  const tub = BELL_PRESETS.find(p => p.name === 'Tubular Bell');
  const modes = computeModes(tub, 4000, 22050);
  assert.ok(modes.every(m => m.freq < 22050));
  assert.ok(modes.length < tub.partials.length);
});

test('t60 for tau = 1 s is ln(1000)', () => {
  assert.ok(Math.abs(t60(1) - 6.9078) < 1e-3);
});

test('note helpers', () => {
  assert.equal(freqToNote(440).name, 'A4');
  assert.equal(freqToNote(midiToFreq(60)).name, 'C4');
  assert.equal(freqToNote(445).cents, 20);
  assert.equal(freqToNote(0), null);
});

import { levels, averageSpectrum, pitchTrack, median } from '../src/js/dsp/analysis.js';

test('levels of a full scale sine', () => {
  const lv = levels(sine(1000, SR, 48000));
  assert.ok(Math.abs(lv.peakDb) < 0.01);
  assert.ok(Math.abs(lv.rmsDb + 3.01) < 0.05); // sine RMS is -3.01 dBFS
  assert.ok(Math.abs(lv.crestDb - 3.01) < 0.05);
});

test('average spectrum peaks at the tone', () => {
  const n = 4096;
  const spec = averageSpectrum(sine(1500, SR, SR), n);
  let k = 0;
  for (let i = 1; i < spec.length; i++) if (spec[i] > spec[k]) k = i;
  assert.ok(Math.abs(k * SR / n - 1500) < SR / n);
});

test('pitch track + median on a glide-free tone', () => {
  const track = pitchTrack(saw(261.63, SR, SR), SR);
  const f = median(track.filter(p => p.freq).map(p => p.freq));
  assert.ok(Math.abs(centsBetween(f, 261.63)) < 3, `got ${f}`);
  assert.equal(median([3, 1, 2, 10]), 2.5);
});
