// Effects. Every slot has the same shape:
//
//   input -> bypass ---------------------> output
//   input -> [effect] -> engaged --------> output
//
// and toggling just crossfades bypass/engaged, so there are no clicks and
// nothing has to be reconnected while audio is running.

class FxSlot {
  constructor(ctx) {
    this.ctx = ctx;
    this.input = ctx.createGain();
    this.output = ctx.createGain();
    this.bypass = ctx.createGain();
    this.engaged = ctx.createGain();
    this.input.connect(this.bypass).connect(this.output);
    this.engaged.connect(this.output);
    this.bypass.gain.value = 0;
    this.active = true;
  }

  setActive(on) {
    this.active = on;
    const t = this.ctx.currentTime;
    this.bypass.gain.setTargetAtTime(on ? 0 : 1, t, 0.015);
    this.engaged.gain.setTargetAtTime(on ? 1 : 0, t, 0.015);
  }

  param(p, v) {
    p.setTargetAtTime(v, this.ctx.currentTime, 0.02);
  }
}

export class Compressor extends FxSlot {
  constructor(ctx) {
    super(ctx);
    this.node = ctx.createDynamicsCompressor();
    this.node.threshold.value = -24;
    this.node.ratio.value = 4;
    this.node.attack.value = 0.005;
    this.node.release.value = 0.15;
    this.node.knee.value = 6;
    this.input.connect(this.node).connect(this.engaged);
  }
  set threshold(db) { this.param(this.node.threshold, db); }
  set ratio(r) { this.param(this.node.ratio, r); }
  get reduction() { return this.node.reduction; }
}

export class Filter extends FxSlot {
  constructor(ctx) {
    super(ctx);
    this.node = ctx.createBiquadFilter();
    this.node.type = 'lowpass';
    this.node.frequency.value = 8000;
    this.node.Q.value = 1;
    this.input.connect(this.node).connect(this.engaged);
  }
  set type(t) { this.node.type = t; }
  set frequency(f) { this.param(this.node.frequency, f); }
  set q(q) { this.param(this.node.Q, q); }
}

export function distortionCurve(amount, n = 2048) {
  // the usual (3+k)x / (pi + k|x|) shaper, k = 0 is close to linear
  const k = amount;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curve[i] = ((3 + k) * x * 20 * Math.PI / 180) / (Math.PI + k * Math.abs(x));
  }
  // normalise so k = 0 doesn't drop the level
  let peak = 0;
  for (const v of curve) peak = Math.max(peak, Math.abs(v));
  for (let i = 0; i < n; i++) curve[i] /= peak || 1;
  return curve;
}

export class Distortion extends FxSlot {
  constructor(ctx) {
    super(ctx);
    this.shaper = ctx.createWaveShaper();
    this.shaper.oversample = '4x';
    this.dry = ctx.createGain();
    this.wet = ctx.createGain();
    this.input.connect(this.dry).connect(this.engaged);
    this.input.connect(this.shaper).connect(this.wet).connect(this.engaged);
    this.amount = 0;
    this.mix = 0;
  }
  set amount(a) { this.shaper.curve = distortionCurve(a); }
  set mix(w) {
    this.param(this.wet.gain, w);
    this.param(this.dry.gain, 1 - w);
  }
}

export class Delay extends FxSlot {
  constructor(ctx) {
    super(ctx);
    this.delay = ctx.createDelay(2.5);
    this.delay.delayTime.value = 0.25;
    this.fb = ctx.createGain();
    this.fb.gain.value = 0.4;
    this.wet = ctx.createGain();
    this.wet.gain.value = 0.35;
    // soft clipper inside the loop so cranking feedback saturates
    // instead of running away to full scale
    this.limiter = ctx.createWaveShaper();
    const c = new Float32Array(1024);
    for (let i = 0; i < c.length; i++) c[i] = Math.tanh(((i * 2) / c.length - 1) * 1.5);
    this.limiter.curve = c;

    this.input.connect(this.engaged); // dry
    this.input.connect(this.delay);
    this.delay.connect(this.wet).connect(this.engaged);
    this.delay.connect(this.limiter).connect(this.fb).connect(this.delay);
  }
  set time(s) { this.param(this.delay.delayTime, s); }
  set feedback(f) { this.param(this.fb.gain, f); }
}

export function makeImpulse(ctx, seconds, decay = 3) {
  const rate = ctx.sampleRate;
  const len = Math.max(1, Math.floor(rate * seconds));
  const ir = ctx.createBuffer(2, len, rate);
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c);
    for (let i = 0; i < len; i++) {
      d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
  }
  return ir;
}

export class Reverb extends FxSlot {
  constructor(ctx) {
    super(ctx);
    this.conv = ctx.createConvolver();
    this.wet = ctx.createGain();
    this.wet.gain.value = 0.2;
    this.input.connect(this.engaged);
    this.input.connect(this.conv).connect(this.wet).connect(this.engaged);
    this.size = 2;
  }
  set size(s) {
    // rebuilding a 10 s stereo IR on every slider tick is slow, so debounce
    clearTimeout(this._t);
    this._t = setTimeout(() => { this.conv.buffer = makeImpulse(this.ctx, s); }, 60);
  }
  set mix(w) { this.param(this.wet.gain, w); }
}

export class Chorus extends FxSlot {
  constructor(ctx) {
    super(ctx);
    const base = 0.015;
    this.lfo = ctx.createOscillator();
    this.lfo.frequency.value = 1.5;
    this.depthL = ctx.createGain();
    this.depthR = ctx.createGain();
    this.dl = ctx.createDelay(0.1);
    this.dr = ctx.createDelay(0.1);
    this.dl.delayTime.value = base;
    this.dr.delayTime.value = base;
    this.pl = ctx.createStereoPanner(); this.pl.pan.value = -0.8;
    this.pr = ctx.createStereoPanner(); this.pr.pan.value = 0.8;
    this.wet = ctx.createGain(); this.wet.gain.value = 0.6;

    this.lfo.connect(this.depthL).connect(this.dl.delayTime);
    this.lfo.connect(this.depthR).connect(this.dr.delayTime);
    this.input.connect(this.engaged);
    this.input.connect(this.dl).connect(this.pl).connect(this.wet);
    this.input.connect(this.dr).connect(this.pr).connect(this.wet);
    this.wet.connect(this.engaged);
    this.lfo.start();
    this.depth = 0.003;
  }
  // opposite LFO polarity on each side is what makes it spread in stereo
  set depth(d) {
    this.param(this.depthL.gain, d);
    this.param(this.depthR.gain, -d);
  }
  set rate(hz) { this.param(this.lfo.frequency, hz); }
}
