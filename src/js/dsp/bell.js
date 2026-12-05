// Bell model: a modal (additive) part plus a Chowning-style FM layer.
//
// Each mode k has a frequency ratio r_k, an amplitude a_k and its own
// exponential decay. Real bells lose their upper modes much faster than the
// hum, so tau_k = decay / r_k^damping. With one shared envelope for all
// modes the result sounds like an organ chord fading out, not a bell.
//
// Inharmonicity uses the stiff-string stretch r' = r * sqrt(1 + B r^2).
// It isn't physically right for a bell, but it's a handy single knob for
// pushing a preset away from its textbook ratios.
//
// Mode ratios come from the usual sources: Fletcher & Rossing, "The Physics
// of Musical Instruments" (free-free bar modes 1 : 2.756 : 5.404 : 8.933,
// church bell partial names) and Rossing, "Science of Percussion
// Instruments". Glass, bowl, cowbell and gong ratios are rough values
// tuned by ear, not measurements of a particular instrument.

export const BELL_PRESETS = [
  {
    name: 'Church Bell',
    note: 57, // A3 prime
    // hum, prime, tierce, quint, nominal, deciem, undeciem, duodecime, upper octave
    partials: [
      { r: 0.5, a: 0.55 }, { r: 1, a: 0.6 }, { r: 1.2, a: 0.85 }, { r: 1.5, a: 0.3 },
      { r: 2, a: 1 }, { r: 2.5, a: 0.35 }, { r: 2.667, a: 0.2 }, { r: 3, a: 0.25 }, { r: 4, a: 0.15 },
    ],
    fmRatio: 1.4, fmIndex: 1.5, fmMix: 0.15,
    decay: 6, damping: 0.9, inharmonicity: 0, beat: 0.7,
  },
  {
    name: 'Tubular Bell',
    note: 72,
    partials: [{ r: 1, a: 1 }, { r: 2.756, a: 0.6 }, { r: 5.404, a: 0.35 }, { r: 8.933, a: 0.15 }],
    fmRatio: 2.756, fmIndex: 3, fmMix: 0.2,
    decay: 5, damping: 0.7, inharmonicity: 0, beat: 0,
  },
  {
    name: 'Crystal Glass',
    note: 84,
    partials: [{ r: 1, a: 1 }, { r: 2.32, a: 0.3 }, { r: 4.25, a: 0.12 }, { r: 6.63, a: 0.05 }],
    fmRatio: 3.5, fmIndex: 0.6, fmMix: 0.05,
    decay: 7, damping: 1.2, inharmonicity: 0.002, beat: 1.2,
  },
  {
    name: 'Steel Drum',
    note: 62,
    partials: [{ r: 1, a: 1 }, { r: 2, a: 0.7 }, { r: 3, a: 0.4 }, { r: 4.03, a: 0.15 }],
    fmRatio: 1, fmIndex: 2.5, fmMix: 0.35,
    decay: 1.4, damping: 0.8, inharmonicity: 0, beat: 0,
  },
  {
    name: 'Wind Chime',
    note: 88,
    partials: [{ r: 1, a: 1 }, { r: 2.756, a: 0.45 }, { r: 5.404, a: 0.2 }],
    fmRatio: 2.756, fmIndex: 1, fmMix: 0.1,
    decay: 4, damping: 0.6, inharmonicity: 0, beat: 0.4,
  },
  {
    name: 'Tibetan Bowl',
    note: 55,
    // bowls show strong beating because each mode is split into a close pair
    partials: [{ r: 1, a: 1 }, { r: 2.71, a: 0.7 }, { r: 5.15, a: 0.3 }, { r: 8.35, a: 0.12 }],
    fmRatio: 2.71, fmIndex: 0.4, fmMix: 0.05,
    decay: 11, damping: 0.5, inharmonicity: 0, beat: 2.2,
  },
  {
    name: 'Cow Bell',
    note: 76,
    partials: [{ r: 1, a: 1 }, { r: 1.48, a: 0.8 }, { r: 2.17, a: 0.35 }, { r: 3.1, a: 0.2 }],
    fmRatio: 1.48, fmIndex: 4, fmMix: 0.4,
    decay: 0.6, damping: 0.5, inharmonicity: 0, beat: 0,
  },
  {
    name: 'Gong',
    note: 43,
    partials: [
      { r: 1, a: 0.8 }, { r: 1.52, a: 0.6 }, { r: 2.11, a: 0.7 }, { r: 2.68, a: 0.5 },
      { r: 3.42, a: 0.45 }, { r: 4.17, a: 0.3 }, { r: 5.31, a: 0.2 },
    ],
    fmRatio: 1.41, fmIndex: 9, fmMix: 0.45,
    decay: 9, damping: 0.35, inharmonicity: 0.01, beat: 1.5,
  },
];

export function stretchRatio(r, B) {
  return r * Math.sqrt(1 + B * r * r);
}

// Resolve a preset into concrete modes for a given fundamental.
// Modes above `nyquist` are dropped (they'd alias into junk).
export function computeModes(preset, f0, nyquist = 22050) {
  const modes = [];
  for (const p of preset.partials) {
    if (!(p.a > 0)) continue;
    const ratio = stretchRatio(p.r, preset.inharmonicity || 0);
    const freq = f0 * ratio;
    if (freq >= nyquist * 0.95) continue;
    modes.push({
      ratio,
      freq,
      amp: p.a,
      tau: preset.decay / Math.pow(ratio, preset.damping ?? 0.8),
    });
  }
  return modes;
}

// amplitude of the summed modal envelope at time t (used for the envelope plot)
export function envelopeAt(modes, t) {
  let s = 0;
  for (const m of modes) s += m.amp * Math.exp(-t / m.tau);
  return s;
}

// t60: time for a mode to drop by 60 dB. exp(-t/tau) = 1e-3 -> t = tau * ln(1000)
export function t60(tau) {
  return tau * Math.log(1000);
}
