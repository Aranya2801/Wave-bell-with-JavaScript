// Note name <-> frequency helpers. A4 = 440 Hz, MIDI 69.

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export function midiToFreq(midi, a4 = 440) {
  return a4 * Math.pow(2, (midi - 69) / 12);
}

export function freqToMidi(freq, a4 = 440) {
  return 69 + 12 * Math.log2(freq / a4);
}

export function midiToName(midi) {
  const m = Math.round(midi);
  return NOTE_NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);
}

// nearest note + how far off we are in cents (-50..+50)
export function freqToNote(freq, a4 = 440) {
  if (!(freq > 0)) return null;
  const midi = freqToMidi(freq, a4);
  const nearest = Math.round(midi);
  return {
    midi: nearest,
    name: midiToName(nearest),
    cents: Math.round((midi - nearest) * 100),
  };
}

export function centsBetween(f1, f2) {
  return 1200 * Math.log2(f1 / f2);
}

export function dbToGain(db) {
  return Math.pow(10, db / 20);
}

export function gainToDb(g) {
  return 20 * Math.log10(Math.max(g, 1e-12));
}
