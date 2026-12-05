// Polyphonic subtractive-ish synth: a user-editable bank of oscillators per
// voice, one ADSR per voice, one global LFO.

import { midiToFreq } from '../dsp/notes.js';

const MAX_VOICES = 16;

export class Synth {
  constructor(ctx, dest) {
    this.ctx = ctx;
    this.bank = [
      { type: 'sawtooth', octave: 0, detune: -6, level: 0.35 },
      { type: 'sawtooth', octave: 0, detune: 6, level: 0.35 },
      { type: 'sine', octave: -1, detune: 0, level: 0.4 },
    ];
    this.env = { attack: 0.01, decay: 0.1, sustain: 0.7, release: 0.5 };
    this.pitch = 0; // semitones
    this.voices = new Map();

    // voices -> filter (for wah) -> tremolo gain -> dest
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = 20000;
    this.filter.Q.value = 4;
    this.trem = ctx.createGain();
    this.filter.connect(this.trem).connect(dest);

    this.lfo = ctx.createOscillator();
    this.lfo.frequency.value = 2;
    this.lfoAmt = ctx.createGain();
    this.lfo.connect(this.lfoAmt);
    this.lfo.start();
    this.lfoTarget = 'pitch';
    this.lfoDepth = 20;
    this._routeLfo();
  }

  noteOn(midi, velocity = 0.9) {
    const ctx = this.ctx;
    const t = ctx.currentTime;
    if (this.voices.has(midi)) this._release(midi, t);
    if (this.voices.size >= MAX_VOICES) {
      // steal the oldest
      const oldest = this.voices.keys().next().value;
      this._release(oldest, t, 0.01);
    }

    const { attack, decay, sustain } = this.env;
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(velocity, t + attack);
    // setTarget reaches ~95% after 3 time constants, so decay/3
    amp.gain.setTargetAtTime(velocity * sustain, t + attack, Math.max(decay, 0.001) / 3);
    amp.connect(this.filter);

    const f = midiToFreq(midi);
    const oscs = this.bank.map(o => {
      const osc = ctx.createOscillator();
      osc.type = o.type;
      osc.frequency.value = f * Math.pow(2, o.octave);
      osc.detune.value = o.detune + this.pitch * 100;
      const g = ctx.createGain();
      g.gain.value = o.level / Math.max(1, this.bank.length * 0.6);
      osc.connect(g).connect(amp);
      if (this.lfoTarget === 'pitch') this.lfoAmt.connect(osc.detune);
      osc.start(t);
      return { osc, cfg: o };
    });

    this.voices.set(midi, { amp, oscs, start: t });
  }

  noteOff(midi) {
    if (this.voices.has(midi)) this._release(midi, this.ctx.currentTime);
  }

  allOff() {
    for (const m of [...this.voices.keys()]) this._release(m, this.ctx.currentTime, 0.02);
  }

  _release(midi, t, rel = this.env.release) {
    const v = this.voices.get(midi);
    if (!v) return;
    this.voices.delete(midi);
    const g = v.amp.gain;
    if (g.cancelAndHoldAtTime) g.cancelAndHoldAtTime(t);
    else { const cur = g.value; g.cancelScheduledValues(t); g.setValueAtTime(cur, t); }
    g.setTargetAtTime(0, t, Math.max(rel, 0.005) / 4);
    const stopAt = t + rel * 1.5 + 0.05;
    for (const { osc } of v.oscs) {
      osc.stop(stopAt);
      osc.onended = () => { try { this.lfoAmt.disconnect(osc.detune); } catch { /* not connected */ } };
    }
    setTimeout(() => v.amp.disconnect(), (stopAt - t) * 1000 + 100);
  }

  setPitch(semis) {
    this.pitch = semis;
    const t = this.ctx.currentTime;
    for (const v of this.voices.values()) {
      for (const { osc, cfg } of v.oscs) osc.detune.setTargetAtTime(cfg.detune + semis * 100, t, 0.01);
    }
  }

  setLfo({ rate, depth, target }) {
    if (rate != null) this.lfo.frequency.setTargetAtTime(rate, this.ctx.currentTime, 0.02);
    if (depth != null) this.lfoDepth = depth;
    if (target != null && target !== this.lfoTarget) {
      this.lfoTarget = target;
      this.lfoAmt.disconnect();
    }
    this._routeLfo();
  }

  // depth slider is 0..100; what it means depends on the target
  _routeLfo() {
    const t = this.ctx.currentTime;
    const d = this.lfoDepth;
    this.lfoAmt.disconnect();
    if (this.lfoTarget === 'pitch') {
      this.lfoAmt.gain.setTargetAtTime(d, t, 0.02); // cents
      for (const v of this.voices.values()) for (const { osc } of v.oscs) this.lfoAmt.connect(osc.detune);
      this.trem.gain.setTargetAtTime(1, t, 0.02);
      this.filter.frequency.setTargetAtTime(20000, t, 0.02);
    } else if (this.lfoTarget === 'volume') {
      const depth = d / 200; // up to +-0.5
      this.trem.gain.setTargetAtTime(1 - depth, t, 0.02);
      this.lfoAmt.gain.setTargetAtTime(depth, t, 0.02);
      this.lfoAmt.connect(this.trem.gain);
      this.filter.frequency.setTargetAtTime(20000, t, 0.02);
    } else {
      this.filter.frequency.setTargetAtTime(1400, t, 0.02);
      this.lfoAmt.gain.setTargetAtTime(d * 12, t, 0.02); // up to +-1200 Hz
      this.lfoAmt.connect(this.filter.frequency);
      this.trem.gain.setTargetAtTime(1, t, 0.02);
    }
  }
}
