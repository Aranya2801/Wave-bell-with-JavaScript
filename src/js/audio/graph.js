// Master signal path.
//
//  synth bus ─┐
//  bell bus  ─┼─> master gain -> EQ -> comp -> filter -> dist -> delay -> reverb -> chorus
//  playback  ─┘                                                                       │
//                                                         safety limiter <────────────┘
//                                                                │
//                                         out ──> destination    │
//                                          └──> tap ──> analysers (main, fft, L/R)
//  mic ────────────────────────────────────────────┘ (analysers only, never to speakers)

import { GraphicEQ } from './eq.js';
import { Compressor, Filter, Distortion, Delay, Reverb, Chorus } from './fx.js';

export class AudioGraph {
  constructor() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    this.ctx = new Ctx({ latencyHint: 'interactive' });
    const ctx = this.ctx;

    this.input = ctx.createGain();
    this.input.gain.value = 0.7;

    this.eq = new GraphicEQ(ctx);
    this.fx = {
      comp: new Compressor(ctx),
      filter: new Filter(ctx),
      dist: new Distortion(ctx),
      delay: new Delay(ctx),
      reverb: new Reverb(ctx),
      chorus: new Chorus(ctx),
    };

    // last line of defence. Delay feedback + distortion + EQ boosts can
    // add up to well over 0 dBFS.
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -1;
    this.limiter.knee.value = 0;
    this.limiter.ratio.value = 20;
    this.limiter.attack.value = 0.001;
    this.limiter.release.value = 0.1;

    this.out = ctx.createGain();
    this.tap = ctx.createGain();
    // force stereo here: the splitter uses 'discrete' interpretation, so a
    // mono signal (e.g. the mic) would otherwise only show up on the left
    this.tap.channelCount = 2;
    this.tap.channelCountMode = 'explicit';
    this.tap.channelInterpretation = 'speakers';

    let node = this.input;
    node.connect(this.eq.input);
    node = this.eq.output;
    for (const key of ['comp', 'filter', 'dist', 'delay', 'reverb', 'chorus']) {
      node.connect(this.fx[key].input);
      node = this.fx[key].output;
    }
    node.connect(this.limiter).connect(this.out);
    this.out.connect(ctx.destination);
    this.out.connect(this.tap);

    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 4096;
    this.analyser.smoothingTimeConstant = 0.75;
    this.analyser.minDecibels = -100;
    this.analyser.maxDecibels = -10;

    this.fftAnalyser = ctx.createAnalyser();
    this.fftAnalyser.fftSize = 8192;

    this.splitter = ctx.createChannelSplitter(2);
    this.analyserL = ctx.createAnalyser();
    this.analyserR = ctx.createAnalyser();
    this.analyserL.fftSize = this.analyserR.fftSize = 2048;

    this.tap.connect(this.analyser);
    this.tap.connect(this.fftAnalyser);
    this.tap.connect(this.splitter);
    this.splitter.connect(this.analyserL, 0);
    this.splitter.connect(this.analyserR, 1);

    this.synthBus = ctx.createGain();
    this.bellBus = ctx.createGain();
    this.synthBus.connect(this.input);
    this.bellBus.connect(this.input);
  }

  get time() {
    return this.ctx.currentTime;
  }

  setVolume(v) {
    this.input.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02);
  }

  // output latency in ms, if the browser reports it
  latencyMs() {
    const c = this.ctx;
    return ((c.baseLatency || 0) + (c.outputLatency || 0)) * 1000;
  }
}
