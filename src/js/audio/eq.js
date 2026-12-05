// 10-band graphic EQ. Shelves at the two ends, peaking filters in between.
// Q of 1.4 is roughly an octave wide, so neighbouring bands overlap a bit
// and a few adjacent boosts don't leave holes.

export const EQ_FREQS = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];

export const EQ_PRESETS = {
  flat:     [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  bass:     [7, 6, 4, 1, 0, 0, 0, 0, 0, 0],
  vocal:    [-3, -2, -1, 1, 3, 4, 3, 1, 0, -1],
  presence: [0, 0, 0, -1, -1, 0, 2, 4, 3, 1],
  warmth:   [2, 3, 3, 2, 1, 0, -1, -2, -3, -3],
};

export class GraphicEQ {
  constructor(ctx) {
    this.ctx = ctx;
    this.bands = EQ_FREQS.map((f, i) => {
      const b = ctx.createBiquadFilter();
      b.type = i === 0 ? 'lowshelf' : i === EQ_FREQS.length - 1 ? 'highshelf' : 'peaking';
      b.frequency.value = f;
      b.Q.value = 1.4;
      b.gain.value = 0;
      return b;
    });
    for (let i = 0; i < this.bands.length - 1; i++) this.bands[i].connect(this.bands[i + 1]);
    this.input = this.bands[0];
    this.output = this.bands[this.bands.length - 1];
  }

  setBand(i, db) {
    this.bands[i].gain.setTargetAtTime(db, this.ctx.currentTime, 0.02);
  }

  gains() {
    return this.bands.map(b => b.gain.value);
  }

  // combined magnitude response in dB at the given frequencies, for drawing the curve
  response(freqs) {
    const f = Float32Array.from(freqs);
    const mag = new Float32Array(f.length), ph = new Float32Array(f.length);
    const total = new Float32Array(f.length);
    for (const b of this.bands) {
      b.getFrequencyResponse(f, mag, ph);
      for (let i = 0; i < f.length; i++) total[i] += 20 * Math.log10(mag[i]);
    }
    return total;
  }
}
